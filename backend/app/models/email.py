from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String

from app.database import Base


class EmailOutbox(Base):
    """One email to send. It is written together with the notification it belongs to, and sent after that is saved.
    It holds no text and no address: both are worked out when it is sent."""

    __tablename__ = "email_outbox"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    kind = Column(String(40), nullable=False)
    status = Column(String(10), nullable=False, default="waiting", index=True)  # waiting, sent, skipped, failed
    error = Column(String(200), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    done_at = Column(DateTime(timezone=True), nullable=True)


class EmailPreference(Base):
    """Only people who changed the setting have a row. Without one, emails are on."""

    __tablename__ = "email_preferences"

    user_id = Column(Integer, ForeignKey("users.id"), primary_key=True, autoincrement=False)
    enabled = Column(Boolean, nullable=False, default=True)
