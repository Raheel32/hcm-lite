"""Turns off two-step login for an Admin who lost both the phone and the recovery codes.

Run on the server, in the backend folder:   python -m app.reset_mfa admin@example.com
It needs the server's own .env, so only someone who already controls the server can use it.
"""
import sys

from sqlalchemy.orm import Session

import app.models  # noqa: F401
from app.database import SessionLocal
from app.models.user import Role, User
from app.services import audit_service as audit
from app.services import mfa_service


def reset(db: Session, email: str) -> bool:
    user = db.query(User).filter(User.email == email.strip().lower(), User.role == Role.admin).first()
    if user is None:
        return False
    mfa_service.remove(db, user.id)
    audit.record(db, "auth.mfa_reset", "user", user.id, f"Two-step login of {user.email} was reset on the server")
    db.commit()
    return True


def main() -> int:
    if len(sys.argv) != 2:
        print("Usage: python -m app.reset_mfa admin@example.com")
        return 2
    with SessionLocal() as db:
        if not reset(db, sys.argv[1]):
            print("There is no Admin with this email.")
            return 1
    print("Done. The Admin signs in with the password and can set up two-step login again.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
