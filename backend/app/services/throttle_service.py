"""Slows down guessing: sign-in, current-password checks and the setup token.

Only FAILED attempts are stored, in the database (so it works with several servers and needs no Redis).
Addresses and emails are stored as keyed hashes, never in plain text.

Three limits protect a sign-in at the same time, so one person cannot lock another out easily:
  - same account from the same address   (someone guessing one password)
  - same address, any account            (someone trying many accounts)
  - same account, any address            (a spread-out attack on one account)
"""
import hashlib
import hmac
import logging
import math
from datetime import datetime, timedelta, timezone

from fastapi import Request
from sqlalchemy.orm import Session

from app.config import settings
from app.models.security import AuthAttempt

log = logging.getLogger(__name__)
_proxy_count_checked = False

LOGIN, PASSWORD, SETUP, MFA = "login", "password", "setup", "mfa"


class Throttled(Exception):
    def __init__(self, retry_after: int):
        super().__init__("too many attempts")
        self.retry_after = retry_after  # seconds


def _digest(value: str) -> str:
    return hmac.new(settings.SECRET_KEY.encode("utf-8"), value.strip().lower().encode("utf-8"), hashlib.sha256).hexdigest()


def _window() -> timedelta:
    return timedelta(minutes=settings.LOGIN_LOCKOUT_MINUTES)


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _check_proxy_count(found: int, expected: int) -> None:
    """Writes one log line per server start when TRUSTED_PROXY_COUNT does not fit the host. Hosts rarely document
    the right number. Only a hint for a person: callers can fake extra entries, so it never changes the setting."""
    global _proxy_count_checked
    if _proxy_count_checked or not found:
        return
    _proxy_count_checked = True
    if found != expected:
        log.warning(
            "TRUSTED_PROXY_COUNT is %d, but X-Forwarded-For held %d address(es). If this was your own normal sign-in, "
            "set TRUSTED_PROXY_COUNT=%d.", expected, found, found)


def client_ip(request: Request) -> str:
    """The caller's address. X-Forwarded-For is anyone's to fake, so it is ignored unless TRUSTED_PROXY_COUNT
    says how many proxies you control, and then only the entry those proxies added (counted from the right) is used."""
    count = settings.TRUSTED_PROXY_COUNT
    parts = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]
    _check_proxy_count(len(parts), count)
    if 0 < count <= len(parts):
        return parts[-count]
    return request.client.host if request.client else "unknown"


def _wait_seconds(db: Session, scope: str, limit: int, now: datetime, **same) -> int | None:
    """Seconds until one more attempt is allowed, or None if the limit has not been reached."""
    if limit <= 0:
        return None
    query = db.query(AuthAttempt.created_at).filter(AuthAttempt.scope == scope, AuthAttempt.created_at >= now - _window())
    for column, value in same.items():
        query = query.filter(getattr(AuthAttempt, column) == value)
    times = [row[0] for row in query.order_by(AuthAttempt.created_at).all()]
    if len(times) < limit:
        return None
    frees_up = _utc(times[len(times) - limit]) + _window()
    return max(1, math.ceil((frees_up - now).total_seconds()))


def _check(db: Session, scope: str, ip: str, account: str | None, pair_limit: int, ip_limit: int, account_limit: int) -> None:
    now = datetime.now(timezone.utc)
    ip_hash = _digest(ip)
    waits = [_wait_seconds(db, scope, ip_limit, now, ip_hash=ip_hash)]
    if account:
        account_hash = _digest(account)
        waits.append(_wait_seconds(db, scope, account_limit, now, account_hash=account_hash))
        waits.append(_wait_seconds(db, scope, pair_limit, now, ip_hash=ip_hash, account_hash=account_hash))
    longest = max((w for w in waits if w), default=None)
    if longest:
        raise Throttled(longest)


def _record(db: Session, scope: str, ip: str, account: str | None) -> None:
    now = datetime.now(timezone.utc)
    db.add(AuthAttempt(scope=scope, ip_hash=_digest(ip), account_hash=_digest(account) if account else None, created_at=now))
    db.query(AuthAttempt).filter(AuthAttempt.created_at < now - timedelta(days=1)).delete(synchronize_session=False)  # tidy up
    db.commit()


def _clear(db: Session, scope: str, ip: str, account: str) -> None:
    """A correct password wipes the failures for that one account-and-address pair, and nothing wider,
    so an attacker cannot reset their own counter by signing in to an account they own."""
    db.query(AuthAttempt).filter(
        AuthAttempt.scope == scope, AuthAttempt.ip_hash == _digest(ip), AuthAttempt.account_hash == _digest(account)
    ).delete(synchronize_session=False)
    db.commit()


# ---------- sign-in ----------

def check_login(db: Session, ip: str, email: str) -> None:
    _check(db, LOGIN, ip, email, settings.LOGIN_MAX_FAILED_PER_ACCOUNT_AND_IP,
           settings.LOGIN_MAX_FAILED_PER_IP, settings.LOGIN_MAX_FAILED_PER_ACCOUNT)


def record_login_failure(db: Session, ip: str, email: str) -> None:
    _record(db, LOGIN, ip, email)


def clear_login_failures(db: Session, ip: str, email: str) -> None:
    _clear(db, LOGIN, ip, email)


# ---------- change password (someone with a stolen token guessing the current password) ----------

def check_password_change(db: Session, ip: str, user_id: int) -> None:
    _check(db, PASSWORD, ip, f"user:{user_id}", 0, 0, settings.LOGIN_MAX_FAILED_PER_ACCOUNT_AND_IP)


def record_password_failure(db: Session, ip: str, user_id: int) -> None:
    _record(db, PASSWORD, ip, f"user:{user_id}")


def clear_password_failures(db: Session, ip: str, user_id: int) -> None:
    _clear(db, PASSWORD, ip, f"user:{user_id}")


# ---------- two-step login codes (someone who already knows the password guessing the code) ----------

def check_mfa(db: Session, ip: str, user_id: int) -> None:
    limit = settings.LOGIN_MAX_FAILED_PER_ACCOUNT_AND_IP
    _check(db, MFA, ip, f"user:{user_id}", limit, 0, 2 * limit)


def record_mfa_failure(db: Session, ip: str, user_id: int) -> None:
    _record(db, MFA, ip, f"user:{user_id}")


def clear_mfa_failures(db: Session, ip: str, user_id: int) -> None:
    _clear(db, MFA, ip, f"user:{user_id}")


# ---------- first-run setup token ----------

def check_setup(db: Session, ip: str) -> None:
    _check(db, SETUP, ip, None, 0, settings.LOGIN_MAX_FAILED_PER_ACCOUNT_AND_IP, 0)


def record_setup_failure(db: Session, ip: str) -> None:
    _record(db, SETUP, ip, None)
