"""Two-step login for the Admin: a password, then a code from an authenticator app.

The app's secret is never stored. It is worked out from SECRET_KEY and a random value kept in the database,
so a leaked database alone cannot produce codes. (Changing SECRET_KEY therefore ends two-step login:
use a recovery code, or `python -m app.reset_mfa <email>` on the server.)
"""
import hashlib
import hmac
import re
import secrets
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.config import settings
from app.core import totp
from app.core.security import verify_password
from app.models.security import AdminMfa, MfaRecoveryCode
from app.models.user import Role, User
from app.services import audit_service as audit
from app.services import session_service

RECOVERY_CODES = 10
_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no look-alike characters


class WrongPassword(Exception):
    pass


class WrongCode(Exception):
    pass


class AlreadyOn(Exception):
    pass


class NotOn(Exception):
    pass


def _secret(row: AdminMfa) -> bytes:
    text = f"mfa:{row.user_id}:{row.nonce}".encode()
    return hmac.digest(settings.SECRET_KEY.encode(), text, "sha256")[:20]


def _row(db: Session, user_id: int) -> AdminMfa | None:
    return db.query(AdminMfa).filter(AdminMfa.user_id == user_id).populate_existing().first()


def is_on(db: Session, user: User) -> bool:
    if user.role != Role.admin:
        return False
    row = _row(db, user.id)
    return row is not None and row.enabled_at is not None


def setup_required(db: Session, user: User) -> bool:
    """True while this Admin must set up two-step login before using the app."""
    return settings.admin_mfa_required and user.role == Role.admin and not is_on(db, user)


# ---------- recovery codes: 10 random codes, each works once, stored only as hashes ----------

def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()  # the codes are long and random, so a plain hash is enough


def _new_recovery_codes(db: Session, user_id: int) -> list[str]:
    db.query(MfaRecoveryCode).filter(MfaRecoveryCode.user_id == user_id).delete(synchronize_session=False)
    codes = ["".join(secrets.choice(_ALPHABET) for _ in range(12)) for _ in range(RECOVERY_CODES)]
    db.add_all([MfaRecoveryCode(user_id=user_id, code_hash=_hash(code)) for code in codes])
    return [f"{code[:4]}-{code[4:8]}-{code[8:]}" for code in codes]


def recovery_codes_left(db: Session, user_id: int) -> int:
    return db.query(MfaRecoveryCode).filter(MfaRecoveryCode.user_id == user_id, MfaRecoveryCode.used_at.is_(None)).count()


# ---------- checking a code ----------

def _use_app_code(db: Session, row: AdminMfa, code: str) -> bool:
    step = totp.matching_step(_secret(row), code)
    if step is None:
        return False
    # One UPDATE decides, so the same code cannot be used twice, even by two requests at the same moment
    used = (
        db.query(AdminMfa)
        .filter(AdminMfa.user_id == row.user_id, AdminMfa.last_step < step)
        .update({AdminMfa.last_step: step}, synchronize_session=False)
    )
    return used == 1


def _use_recovery_code(db: Session, user: User, code: str) -> bool:
    used = (
        db.query(MfaRecoveryCode)
        .filter(MfaRecoveryCode.user_id == user.id, MfaRecoveryCode.code_hash == _hash(code), MfaRecoveryCode.used_at.is_(None))
        .update({MfaRecoveryCode.used_at: datetime.now(timezone.utc)}, synchronize_session=False)
    )
    if used != 1:
        return False
    audit.record(
        db, "auth.recovery_code_used", "user", user.id,
        f"{user.email} used a recovery code ({recovery_codes_left(db, user.id)} left)", actor=user,
    )
    return True


def _check(db: Session, user: User, code: str) -> None:
    """Accepts a code from the app, or a recovery code. Not committed here."""
    row = _row(db, user.id)
    if row is None or row.enabled_at is None:
        raise NotOn()
    text = re.sub(r"[\s-]", "", code).upper()
    good = _use_app_code(db, row, text) if re.fullmatch(r"[0-9]{6}", text) else _use_recovery_code(db, user, text)
    if not good:
        raise WrongCode()


def check_login_code(db: Session, user: User, code: str) -> None:
    _check(db, user, code)
    db.commit()


# ---------- switching it on and off ----------

def begin(db: Session, user: User, password: str) -> dict:
    """Start (or restart) the setup. Nothing changes at sign-in until a first code proves the app works."""
    if not verify_password(password, user.password_hash):
        raise WrongPassword()
    row = _row(db, user.id)
    if row is not None and row.enabled_at is not None:
        raise AlreadyOn()
    if row is None:
        row = AdminMfa(user_id=user.id, last_step=0)
        db.add(row)
    row.nonce = secrets.token_hex(32)
    db.commit()
    secret = _secret(row)
    return {"secret": totp.as_text(secret), "qr_svg": totp.qr_svg(totp.app_address(secret, user.email))}


def turn_on(db: Session, user: User, code: str) -> tuple[list[str], int]:
    """Returns the recovery codes (shown once) and the new session number."""
    row = _row(db, user.id)
    if row is None:
        raise NotOn()
    if row.enabled_at is not None:
        raise AlreadyOn()
    if not _use_app_code(db, row, re.sub(r"\s", "", code)):
        raise WrongCode()
    row.enabled_at = datetime.now(timezone.utc)
    codes = _new_recovery_codes(db, user.id)
    version = session_service.revoke_sessions(db, user.id)  # sessions that never saw a code end here
    audit.record(db, "auth.mfa_on", "user", user.id, f"{user.email} turned on two-step login")
    db.commit()
    return codes, version


def new_recovery_codes(db: Session, user: User, code: str) -> list[str]:
    _check(db, user, code)
    codes = _new_recovery_codes(db, user.id)
    audit.record(db, "auth.recovery_codes_renewed", "user", user.id, f"{user.email} made new recovery codes")
    db.commit()
    return codes


def remove(db: Session, user_id: int) -> int:
    """Forget everything about two-step login and end all sessions. Not committed here."""
    db.query(MfaRecoveryCode).filter(MfaRecoveryCode.user_id == user_id).delete(synchronize_session=False)
    db.query(AdminMfa).filter(AdminMfa.user_id == user_id).delete(synchronize_session=False)
    return session_service.revoke_sessions(db, user_id)


def turn_off(db: Session, user: User, password: str, code: str) -> int:
    """Needs both the password and a code, so a borrowed open session cannot do it. Also the way to move to a new phone."""
    if not verify_password(password, user.password_hash):
        raise WrongPassword()
    _check(db, user, code)
    version = remove(db, user.id)
    audit.record(db, "auth.mfa_off", "user", user.id, f"{user.email} turned off two-step login")
    db.commit()
    return version
