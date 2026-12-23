"""Gives an Admin who forgot the password a new temporary one. HR and employees ask the Admin instead.

Run in the backend folder:   python -m app.reset_admin_password admin@example.com
It needs the database address from .env, so only someone who already controls the server can use it.
Two-step login stays on: a lost phone is a separate command (app.reset_mfa).
"""
import sys

from sqlalchemy.orm import Session

import app.models  # noqa: F401
from app.core.security import generate_temp_password, hash_password
from app.database import SessionLocal
from app.models.user import Role, User
from app.services import audit_service as audit
from app.services import session_service


def reset(db: Session, email: str) -> str | None:
    """The new temporary password, or None if there is no Admin with this email."""
    user = db.query(User).filter(User.email == email.strip().lower(), User.role == Role.admin).first()
    if user is None:
        return None
    temp_password = generate_temp_password()
    user.password_hash = hash_password(temp_password)
    user.must_change_password = True
    session_service.revoke_sessions(db, user.id)  # whoever is signed in with the old password is signed out
    audit.record(db, "user.reset_password", "user", user.id, f"The password of {user.email} was reset on the server",
                 after={"must_change_password": True})
    db.commit()
    return temp_password


def main() -> int:
    if len(sys.argv) != 2:
        print("Usage: python -m app.reset_admin_password admin@example.com")
        return 2
    with SessionLocal() as db:
        temp_password = reset(db, sys.argv[1])
    if temp_password is None:
        print("There is no Admin with this email.")
        return 1
    print(f"Temporary password: {temp_password}")
    print("It is shown only now. Sign in with it, and the app asks you to choose your own.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
