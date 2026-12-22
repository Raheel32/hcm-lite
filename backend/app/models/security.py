from datetime import datetime, timezone

from sqlalchemy import BigInteger, Column, DateTime, ForeignKey, Integer, String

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


class AdminMfa(Base):
    """Two-step login of an Admin. The row exists from the start of the setup; enabled_at says it is on."""

    __tablename__ = "admin_mfa"

    user_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    nonce = Column(String(64), nullable=False)  # mixed with SECRET_KEY to make the secret; useless on its own
    last_step = Column(BigInteger, nullable=False, default=0)  # the newest code used, so none works twice
    enabled_at = Column(DateTime(timezone=True), nullable=True)


class MfaRecoveryCode(Base):
    """One-time codes for a lost phone, stored as hashes."""

    __tablename__ = "mfa_recovery_codes"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    code_hash = Column(String(64), nullable=False)
    used_at = Column(DateTime(timezone=True), nullable=True)


class SystemState(Base):
    """A single row (id 1) that exists once first-run setup has happened.
    The primary key makes the database itself refuse a second setup, even if two requests arrive together."""

    __tablename__ = "system_state"

    id = Column(Integer, primary_key=True, autoincrement=False)
    initialized_at = Column(DateTime(timezone=True), nullable=False, default=_now)
