"""Selfies at check-in, and employee documents. "Now" is Thursday 2026-11-05, 10:00."""
import base64
from datetime import datetime, timedelta, timezone

import pytest

from app.core import files
from app.models.attendance import Attendance
from app.models.audit import AuditLog
from app.models.comms import Notification
from app.models.files import AttendancePhoto, EmployeeDocument
from tests.test_payroll import admin, auth, company, fixed_now, hr, make_employee, org  # noqa: F401  (fixtures)

PDF = b"%PDF-1.7\nhello"


def segment(marker, body):
    return bytes([0xFF, marker]) + (len(body) + 2).to_bytes(2, "big") + body


def jpeg(width=640, height=480, extra=b""):
    size = b"\x08" + height.to_bytes(2, "big") + width.to_bytes(2, "big") + b"\x01\x01\x11\x00"
    return b"\xff\xd8" + segment(0xE0, b"JFIF\0") + extra + segment(0xDB, b"\0" * 65) + segment(0xC0, size) + segment(0xDA, b"\0" * 6) + b"\x12\x34\xff\xd9"


def b64(data):
    return base64.b64encode(data).decode()


def camera(client, admin, on=True):
    return client.put("/settings/camera", json={"ask_for_photo": on}, headers=admin)


def photo(client, who, employee_id, day="2026-11-05"):
    return client.get(f"/attendance/photos/{employee_id}/{day}", headers=who)


# ---------- the pictures ----------

def test_place_and_device_are_removed_from_a_photo():
    dirty = jpeg(extra=segment(0xE1, b"Exif\0\0GPS 24.86 67.00") + segment(0xFE, b"made with Phone X"))
    clean = files.clean_jpeg(dirty)
    assert clean == jpeg() and b"GPS" not in clean and b"Phone X" not in clean


@pytest.mark.parametrize("data", [b"", b"hello", b"\xff\xd8", PDF, jpeg()[:-2], jpeg()[:40], b"\xff\xd8" + segment(0xDA, b"\0" * 6) + b"\xff\xd9",
                                  b"\xff\xd8\xff\xe0\x00\x00" + b"\0" * 50, b"<svg onload=alert(1)>"])
def test_broken_pictures_are_refused(data):
    with pytest.raises(files.BadFile):
        files.clean_jpeg(data)


def test_a_tiny_file_cannot_claim_a_gigantic_size():
    with pytest.raises(files.BadFile, match="unusual size"):
        files.clean_jpeg(jpeg(width=60000, height=60000))


# ---------- selfies ----------

def test_a_check_in_with_a_photo(client, hr, admin, make_employee, db_session):
    camera(client, admin)
    user, emp = make_employee()
    assert client.get("/dashboard/me", headers=auth(user)).json()["ask_for_photo"] is True
    entry = client.post("/attendance/check-in", json={"photo": b64(jpeg())}, headers=auth(user))
    assert entry.status_code == 201 and entry.json()["source"] == "camera"
    shown = photo(client, hr, emp.id)
    assert shown.content == jpeg() and shown.headers["content-type"] == "image/jpeg" and shown.headers["cache-control"] == "no-store"
    assert photo(client, admin, emp.id).status_code == 200
    assert photo(client, auth(user), emp.id).status_code == 403
    assert client.get("/attendance/board", headers=hr).json()["items"][0]["has_photo"] is True


def test_checking_in_works_without_a_photo(client, hr, admin, make_employee):
    camera(client, admin)
    user, emp = make_employee()
    assert client.post("/attendance/check-in", headers=auth(user)).json()["source"] == "web"
    assert photo(client, hr, emp.id).status_code == 404
    assert client.get("/attendance/board", headers=hr).json()["items"][0]["has_photo"] is False


def test_no_photo_is_kept_while_the_admin_does_not_ask(client, make_employee, db_session):
    user, _ = make_employee()
    assert client.post("/attendance/check-in", json={"photo": b64(jpeg())}, headers=auth(user)).json()["source"] == "web"
    assert db_session.query(AttendancePhoto).count() == 0


def test_a_bad_photo_does_not_use_up_the_check_in(client, admin, make_employee, db_session):
    camera(client, admin)
    user, _ = make_employee()
    for bad in ("not base64!", b64(PDF), b64(b"\xff\xd8" + b"\0" * 210_000)):
        assert client.post("/attendance/check-in", json={"photo": bad}, headers=auth(user)).status_code == 400
    assert db_session.query(Attendance).count() == 0
    assert client.post("/attendance/check-in", json={"photo": b64(jpeg())}, headers=auth(user)).status_code == 201
    assert client.post("/attendance/check-in", json={"photo": b64(jpeg())}, headers=auth(user)).status_code == 409


def test_photos_disappear_after_30_days(client, hr, admin, make_employee, db_session):
    camera(client, admin)
    (first, emp), (second, _) = make_employee(), make_employee(email="b@t.com", name="Bilal")
    client.post("/attendance/check-in", json={"photo": b64(jpeg())}, headers=auth(first))
    db_session.query(AttendancePhoto).one().created_at = datetime.now(timezone.utc) - timedelta(days=31)
    db_session.commit()
    assert photo(client, hr, emp.id).status_code == 404  # hidden at once, even before it is deleted
    client.post("/attendance/check-in", headers=auth(second))
    assert db_session.query(AttendancePhoto).count() == 0 and db_session.query(Attendance).count() == 2


def test_only_the_admin_switches_the_camera_on(client, hr, admin, make_employee, db_session):
    assert camera(client, hr).status_code == 403
    assert client.get("/settings/camera", headers=hr).json() == {"ask_for_photo": False}
    assert camera(client, admin).json() == {"ask_for_photo": True}
    assert db_session.query(AuditLog).filter_by(entity_type="camera_settings").count() == 1


# ---------- documents ----------

def add(client, who, employee_id, data=PDF, title="Work contract", kind="contract"):
    return client.post(f"/employees/{employee_id}/documents", json={"kind": kind, "title": title, "content": b64(data)}, headers=who)


def test_hr_adds_a_document_and_the_employee_opens_it(client, hr, admin, make_employee, db_session):
    user, emp = make_employee()
    doc = add(client, hr, emp.id)
    assert doc.status_code == 201 and (doc.json()["content_type"], doc.json()["size"]) == ("application/pdf", len(PDF))
    assert [d["title"] for d in client.get("/documents/me", headers=auth(user)).json()["items"]] == ["Work contract"]
    assert len(client.get(f"/employees/{emp.id}/documents", headers=admin).json()["items"]) == 1
    file = client.get(f"/documents/{doc.json()['id']}/file", headers=auth(user))
    assert file.content == PDF and file.headers["content-disposition"] == 'attachment; filename="EMP-0001-work-contract.pdf"'
    assert db_session.query(Notification).filter_by(user_id=user.id, kind="document.added").count() == 1
    assert db_session.query(AuditLog).filter_by(action="document.open").count() == 0  # one's own file
    client.get(f"/documents/{doc.json()['id']}/file", headers=admin)
    assert db_session.query(AuditLog).filter_by(action="document.open").count() == 1


def test_the_date_is_the_office_date(client, hr, make_employee, db_session):
    _, emp = make_employee()
    add(client, hr, emp.id)
    db_session.query(EmployeeDocument).one().created_at = datetime(2026, 11, 4, 20, 30, tzinfo=timezone.utc)  # 01:30 the next day in Karachi
    db_session.commit()
    assert client.get(f"/employees/{emp.id}/documents", headers=hr).json()["items"][0]["created_at"].startswith("2026-11-05T01:30")


def test_documents_are_private(client, hr, admin, make_employee):
    (owner, emp), (other, _) = make_employee(), make_employee(email="b@t.com", name="Bilal")
    doc = add(client, hr, emp.id).json()["id"]
    assert client.get(f"/documents/{doc}/file", headers=auth(other)).status_code == 404
    assert client.get("/documents/me", headers=auth(other)).json()["items"] == []
    for who in (auth(owner), auth(other)):
        assert client.get(f"/employees/{emp.id}/documents", headers=who).status_code == 403
        assert client.delete(f"/documents/{doc}", headers=who).status_code == 403
        assert add(client, who, emp.id).status_code == 403
    assert add(client, admin, emp.id).status_code == 403 and client.delete(f"/documents/{doc}", headers=admin).status_code == 403
    assert client.get(f"/documents/{doc}/file").status_code == 401


@pytest.mark.parametrize("data", [b"<html><script>alert(1)</script>", b"MZ\x90\x00 a program", b"PK\x03\x04 a zip", b""])
def test_only_pdf_and_pictures(client, hr, make_employee, data):
    _, emp = make_employee()
    assert add(client, hr, emp.id, data).status_code == 400


def test_the_limits(client, hr, make_employee, db_session):
    _, emp = make_employee()
    assert add(client, hr, emp.id, PDF + b"\0" * (2_000_000 - len(PDF))).status_code == 201
    too_big = add(client, hr, emp.id, PDF + b"\0" * 2_000_000)
    assert too_big.status_code == 400 and "2 MB" in too_big.json()["detail"]
    for _ in range(19):
        add(client, hr, emp.id)
    assert add(client, hr, emp.id).status_code == 409
    assert add(client, hr, 999).status_code == 404 and add(client, hr, emp.id, kind="secret").status_code == 422


def test_a_strange_title_gives_a_safe_file_name(client, hr, make_employee):
    _, emp = make_employee()
    for title, name in [('../../etc/"x"\r\nEvil: 1', "EMP-0001-etc-x-evil-1.pdf"), ("معاہدہ", "EMP-0001-contract.pdf")]:
        doc = add(client, hr, emp.id, title=title).json()
        assert client.get(f"/documents/{doc['id']}/file", headers=hr).headers["content-disposition"] == f'attachment; filename="{name}"'


def test_deleting_a_document(client, hr, make_employee, db_session):
    _, emp = make_employee()
    doc = add(client, hr, emp.id).json()["id"]
    assert client.delete(f"/documents/{doc}", headers=hr).status_code == 204
    assert db_session.query(EmployeeDocument).count() == 0 and client.get(f"/documents/{doc}/file", headers=hr).status_code == 404
    assert db_session.query(AuditLog).filter_by(action="document.delete").count() == 1
