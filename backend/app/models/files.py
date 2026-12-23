"""Selfies taken at check-in, and employee documents. Kept in the database: a free server has no lasting disk."""
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, LargeBinary, String
from sqlalchemy.orm import deferred, relationship

from app.database import Base


def _now():
    return datetime.now(timezone.utc)


class CameraSettings(Base):
    """One row (id 1). Off until the Admin switches it on."""

    __tablename__ = "camera_settings"

    id = Column(Integer, primary_key=True, autoincrement=False)
    ask_for_photo = Column(Boolean, nullable=False, default=False)


class AttendancePhoto(Base):
    """Deleted after 30 days (services/photo_service.py)."""

    __tablename__ = "attendance_photos"

    attendance_id = Column(Integer, ForeignKey("attendance.id"), primary_key=True, autoincrement=False)
    image = deferred(Column(LargeBinary, nullable=False))
    created_at = Column(DateTime(timezone=True), nullable=False, default=_now, index=True)


class EmployeeDocument(Base):
    __tablename__ = "employee_documents"

    id = Column(Integer, primary_key=True)
    employee_id = Column(Integer, ForeignKey("employees.id"), nullable=False, index=True)
    kind = Column(String(20), nullable=False)  # contract, id_card, certificate, other
    title = Column(String(100), nullable=False)
    content_type = Column(String(40), nullable=False)
    size = Column(Integer, nullable=False)
    content = deferred(Column(LargeBinary, nullable=False))  # read only for a download, never for a list
    uploaded_by_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_now)

    employee = relationship("Employee")
    uploaded_by = relationship("User")
