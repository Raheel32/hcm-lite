"""The optional selfie at check-in. HR and the Admin look at it; nothing compares or recognises faces.

A photo can always be skipped, because a broken camera must not stop anyone from checking in. HR sees who had none.
"""
from datetime import date, datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.core import files
from app.models.attendance import Attendance
from app.models.files import AttendancePhoto, CameraSettings
from app.services import audit_service as audit

KEEP_DAYS = 30
MAX_BYTES = 200_000


class NoPhoto(Exception):
    pass


def asks_for_photo(db: Session) -> bool:
    row = db.get(CameraSettings, 1)
    return bool(row and row.ask_for_photo)


def update_settings(db: Session, ask: bool) -> bool:
    row = db.get(CameraSettings, 1) or CameraSettings(id=1, ask_for_photo=False)
    before = {"ask_for_photo": row.ask_for_photo}
    row.ask_for_photo = ask
    db.add(row)
    audit.record_update(db, "camera_settings", 1, "Changed the photo at check-in", before, {"ask_for_photo": ask})
    db.commit()
    return ask


def read(photo: str) -> bytes:
    return files.clean_jpeg(files.from_base64(photo, MAX_BYTES, "The photo"))


def delete_old(db: Session) -> int:
    """Not committed: the caller saves it together with its own work."""
    limit = datetime.now(timezone.utc) - timedelta(days=KEEP_DAYS)
    return db.query(AttendancePhoto).filter(AttendancePhoto.created_at < limit).delete(synchronize_session=False)


def with_photo(db: Session, day: date) -> set[int]:
    """The employees who have a photo on this day."""
    rows = db.query(Attendance.employee_id).join(AttendancePhoto, AttendancePhoto.attendance_id == Attendance.id).filter(Attendance.date == day)
    return {employee_id for (employee_id,) in rows}


def image(db: Session, employee_id: int, day: date) -> bytes:
    limit = datetime.now(timezone.utc) - timedelta(days=KEEP_DAYS)
    photo = (
        db.query(AttendancePhoto).join(Attendance, AttendancePhoto.attendance_id == Attendance.id)
        .filter(Attendance.employee_id == employee_id, Attendance.date == day, AttendancePhoto.created_at >= limit).first()
    )
    if photo is None:
        raise NoPhoto()
    return photo.image
