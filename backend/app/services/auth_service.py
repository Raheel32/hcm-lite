from sqlalchemy.orm import Session

from app.core.passwords import (
    PasswordPolicyError,  # noqa: F401  (routes catch it from here)
    dummy_verify,
    hash_password,
    needs_rehash,
    validate_password,
    verify_password,
)
from app.models.user import User
from app.services import audit_service as audit
from app.services import session_service


class InvalidCredentials(Exception):
    pass


class AccountDisabled(Exception):
    pass


class WrongCurrentPassword(Exception):
    pass


class SamePassword(Exception):
    pass


def authenticate(db: Session, email: str, password: str) -> User:
    user = db.query(User).filter(User.email == email.lower()).first()
    # Same error, and the same amount of work, for "no such email" and "wrong password",
    # so attackers cannot tell which emails exist.
    if user is None:
        dummy_verify(password)
        raise InvalidCredentials()
    if not verify_password(password, user.password_hash):
        raise InvalidCredentials()
    if needs_rehash(user.password_hash):  # an old-style hash: quietly upgrade it now that we know the password
        user.password_hash = hash_password(password)
        db.commit()
    if not user.is_active:
        raise AccountDisabled()
    return user


def change_password(db: Session, user: User, current_password: str, new_password: str) -> int:
    """Change the password and end every other session. Returns the new session number for a fresh token."""
    if not verify_password(current_password, user.password_hash):
        raise WrongCurrentPassword()
    if current_password == new_password:
        raise SamePassword()
    validate_password(new_password, context=[user.email])  # raises PasswordPolicyError

    was_forced = user.must_change_password
    user.password_hash = hash_password(new_password)
    user.must_change_password = False
    version = session_service.revoke_sessions(db, user.id)
    audit.record(
        db, "auth.password_changed", "user", user.id,
        f"{user.email} changed their password",
        before={"must_change_password": was_forced},
        after={"must_change_password": False},
    )
    db.commit()
    return version
