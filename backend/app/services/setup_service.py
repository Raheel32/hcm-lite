import hmac
from datetime import datetime, timezone

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.core.passwords import PasswordPolicyError, hash_password, validate_password  # noqa: F401
from app.models.company import Company
from app.models.security import SystemState
from app.models.user import User, Role
from app.schemas.setup import SetupRequest
from app.services import audit_service as audit


class SetupAlreadyDone(Exception):
    pass


def is_initialized(db: Session) -> bool:
    # The company check also covers systems that were set up before the system_state table existed
    return db.get(SystemState, 1) is not None or db.query(Company).first() is not None


def verify_setup_token(provided: str | None) -> bool:
    """True if the caller may run setup. With no SETUP_TOKEN configured setup is open in development,
    and closed in production (fail closed)."""
    expected = settings.SETUP_TOKEN
    if not expected:
        return settings.APP_ENV != "production"
    return hmac.compare_digest((provided or "").encode("utf-8"), expected.encode("utf-8"))  # constant time


def check_startup_safety(db: Session) -> None:
    """Refuse to start a production system that anyone could claim as Admin."""
    if settings.APP_ENV == "production" and not settings.SETUP_TOKEN and not is_initialized(db):
        raise RuntimeError(
            "The system is not initialised yet, so SETUP_TOKEN must be set (at least 16 characters) "
            "before it can start in production."
        )


def run_first_setup(db: Session, data: SetupRequest) -> Company:
    if is_initialized(db):
        raise SetupAlreadyDone()
    validate_password(data.admin_password, context=[data.admin_email, data.company_name])  # PasswordPolicyError

    company = Company(name=data.company_name.strip())
    admin = User(
        email=data.admin_email.lower(),
        password_hash=hash_password(data.admin_password),
        role=Role.admin,
        is_active=True,
        must_change_password=False,
    )
    try:
        # The single system_state row comes FIRST. Its fixed primary key means the database lets exactly one
        # setup through: a second request at the same moment fails right here and is refused.
        db.add(SystemState(id=1, initialized_at=datetime.now(timezone.utc)))
        db.flush()
        db.add(company)
        db.add(admin)
        db.flush()  # gives both an id
        audit.record(
            db, "setup.complete", "company", company.id,
            f"First-run setup: created company {company.name} and its Admin account",
            after={"company": company.name, "admin_email": admin.email},
            actor=admin,  # nobody is logged in yet, so the new Admin is the actor
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise SetupAlreadyDone()
    db.refresh(company)
    return company
