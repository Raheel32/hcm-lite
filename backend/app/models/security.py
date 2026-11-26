from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String

from app.database import Base


def _now():
    return datetime.now(timezone.utc)


class UserSecurity(Base):
    """Session state per user. Kept in its own table so the existing users table does not change.
    A user with no row here is at version 0."""

    __tablename__ = "user_security"

    user_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    token_version = Column(Integer, nullable=False, default=0)  # login tokens carry this number
    changed_at = Column(DateTime(timezone=True), nullable=False, default=_now)


class AuthAttempt(Base):
    """One row per FAILED attempt (sign-in, password check, setup token). Addresses and emails are stored hashed."""

    __tablename__ = "auth_attempts"

    id = Column(Integer, primary_key=True)
    scope = Column(String(20), nullable=False, index=True)       # login, password, setup
    ip_hash = Column(String(64), nullable=False, index=True)
    account_hash = Column(String(64), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), nullable=False, index=True, default=_now)


class SystemState(Base):
    """A single row (id 1) that exists once first-run setup has happened.
    The primary key makes the database itself refuse a second setup, even if two requests arrive together."""

    __tablename__ = "system_state"

    id = Column(Integer, primary_key=True, autoincrement=False)
    initialized_at = Column(DateTime(timezone=True), nullable=False, default=_now)
