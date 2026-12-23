"""CSV import and export, and the command that resets a forgotten Admin password."""
import csv
import io
from datetime import date, datetime, timedelta, timezone

import pytest

from app import reset_admin_password
from app.core import clock, csv_files
from app.core.security import create_access_token
from app.models.attendance import Attendance, DayStatus
from app.models.audit import AuditLog
from app.models.company import Company
from app.models.employee import Employee, EmployeeStatus
from app.models.org import Department, Designation
from app.models.user import Role, User
from app.services import employee_import_service as imports

HEAD = "full_name,email,department,designation,join_date,basic_salary"
GOOD = "Ayesha Siddiqui,ayesha@example.com,Engineering,Developer,2026-11-02,220000"


def auth(user):
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role.value)}"}


@pytest.fixture(autouse=True)
def fixed_now(monkeypatch):
    moment = datetime(2026, 11, 5, 10, 0, tzinfo=clock.office_tz())  # a Thursday
    monkeypatch.setattr(clock, "now", lambda: moment)


@pytest.fixture()
def hr(make_user):
    return auth(make_user(email="hr@t.com", role=Role.hr))


@pytest.fixture()
def admin(make_user):
    return auth(make_user(email="admin@t.com", role=Role.admin))


@pytest.fixture()
def org(db_session):
    db_session.add_all([Company(name="Test Co"), Department(name="Engineering"), Department(name="Old", is_active=False),
                        Designation(name="Developer")])
    db_session.commit()


def preview(client, who, *lines):
    return client.post("/employees/import/preview", json={"csv": "\n".join(lines)}, headers=who)


def send(client, who, *lines):
    return client.post("/employees/import", json={"csv": "\n".join(lines)}, headers=who)


def table(response):
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith("text/csv")
    return list(csv.DictReader(io.StringIO(response.content.decode("utf-8-sig"))))


def errors(client, hr, row, head=HEAD):
    return preview(client, hr, head, row).json()["rows"][0]["errors"]


# ---------- import ----------

def test_a_preview_saves_nothing(client, hr, org, db_session):
    res = preview(client, hr, HEAD, GOOD).json()
    assert (res["total"], res["valid"]) == (1, 1)
    assert res["rows"][0]["line"] == 2 and res["rows"][0]["errors"] == []
    assert db_session.query(Employee).count() == 0


def test_an_import_creates_working_logins(client, hr, org, db_session):
    res = send(client, hr, HEAD, GOOD, "Bilal Qureshi,Bilal@Example.com,engineering, DEVELOPER ,2026-11-02,\"1,20,000\"")
    assert res.status_code == 201, res.text
    created = res.json()["created"]
    assert [c["employee_code"] for c in created] == ["EMP-0001", "EMP-0002"]
    assert created[1]["email"] == "bilal@example.com"
    assert db_session.query(Employee).filter_by(full_name="Bilal Qureshi").one().basic_salary == 120000
    signed_in = client.post("/auth/login", json={"email": "ayesha@example.com", "password": created[0]["temporary_password"]})
    assert signed_in.status_code == 200 and signed_in.json()["must_change_password"] is True
    entry = db_session.query(AuditLog).filter_by(action="employee.import").one()
    assert entry.after == {"employee_codes": ["EMP-0001", "EMP-0002"]}
    assert created[0]["temporary_password"] not in str([(a.summary, a.after) for a in db_session.query(AuditLog)])


def test_one_bad_row_stops_the_whole_import(client, hr, org, db_session):
    res = send(client, hr, HEAD, GOOD, "No Email,,Engineering,Developer,2026-11-02,50000")
    assert res.status_code == 409 and "1 of 2 rows" in res.json()["detail"]
    assert db_session.query(Employee).count() == 0
    assert db_session.query(User).filter_by(role=Role.employee).count() == 0


def test_a_failure_halfway_undoes_everything(client, hr, org, db_session, monkeypatch):
    real, calls = imports.employee_service.add_employee, []

    def fail_second(*args, **kwargs):
        calls.append(1)
        if len(calls) == 2:
            raise RuntimeError("disk full")
        return real(*args, **kwargs)

    monkeypatch.setattr(imports.employee_service, "add_employee", fail_second)
    with pytest.raises(RuntimeError):
        send(client, hr, HEAD, GOOD, GOOD.replace("ayesha@", "bilal@"))
    assert db_session.query(Employee).count() == 0
    assert db_session.query(User).filter_by(role=Role.employee).count() == 0


@pytest.mark.parametrize("row, text", [
    ("A Name,not-an-email,Engineering,Developer,2026-11-02,50000", "Email"),
    ("A Name,a@example.com,Marketing,Developer,2026-11-02,50000", 'Department "Marketing" does not exist'),
    ("A Name,a@example.com,Old,Developer,2026-11-02,50000", 'Department "Old" does not exist or is inactive'),
    ("A Name,a@example.com,Engineering,Boss,2026-11-02,50000", 'Designation "Boss"'),
    ("A Name,a@example.com,Engineering,Developer,05/12/2026,50000", "is not clear"),
    ("A Name,a@example.com,Engineering,Developer,2026-02-30,50000", "is not clear"),
    ("A Name,a@example.com,Engineering,Developer,1999-01-01,50000", "Join"),
    ("A Name,a@example.com,Engineering,Developer,2026-11-02,lots", "is not a number"),
    ("A Name,a@example.com,Engineering,Developer,2026-11-02,0", "Basic salary"),
    ("A Name,a@example.com,Engineering,Developer,2026-11-02,220,000", "more cells than there are headings"),
    (",a@example.com,Engineering,Developer,2026-11-02,50000", "Name is empty"),
    ("A Name,hr@t.com,Engineering,Developer,2026-11-02,50000", "already exists"),
])
def test_problems_are_explained(client, hr, org, row, text):
    found = errors(client, hr, row)
    assert any(text in e for e in found), found


def test_optional_columns_and_their_rules(client, hr, org, db_session):
    head = HEAD + ",status,phone,gender,address,employee_code"
    assert errors(client, hr, GOOD + ",Probation,+92 300 1234567,Female,\"Block 5, Karachi\",dev-1", head) == []
    assert any("exit action" in e for e in errors(client, hr, GOOD + ",exited,,,,", head))
    assert any("Gender" in e for e in errors(client, hr, GOOD + ",,,robot,,", head))
    assert send(client, hr, head, GOOD + ",Probation,+92 300 1234567,Female,\"Block 5, Karachi\",dev-1").status_code == 201
    e = db_session.query(Employee).one()
    assert (e.status, e.phone, e.address, e.employee_code) == (EmployeeStatus.probation, "+92 300 1234567", "Block 5, Karachi", "DEV-1")
    other = GOOD.replace("ayesha@", "bilal@")
    assert "This employee code is already used" in errors(client, hr, other + ",,,,,DEV-1", head)


def test_the_same_person_twice_in_one_file(client, hr, org):
    rows = preview(client, hr, HEAD, GOOD, GOOD.replace("ayesha@", "AYESHA@")).json()["rows"]
    assert all("This email is in the file more than once" in r["errors"] for r in rows)


@pytest.mark.parametrize("written, meant", [
    ("2026-12-05", date(2026, 12, 5)), ("23/12/2026", date(2026, 12, 23)), ("12/23/2026", date(2026, 12, 23)),
    ("5/5/2026", date(2026, 5, 5)), ("23.12.2026", date(2026, 12, 23)), ("23-12-2026", date(2026, 12, 23)),
])
def test_dates_that_can_only_mean_one_day(written, meant):
    assert imports._date(written) == meant


@pytest.mark.parametrize("text, message", [
    ("", "empty"), (HEAD, "no rows"), ("full_name,email\nA,b@c.com", "These columns are missing"),
    ("email,Email\na,b", "appears twice"),
])
def test_files_that_cannot_be_read(client, hr, org, text, message):
    res = preview(client, hr, text)
    assert res.status_code == 400 and message in res.json()["detail"]


def test_excel_habits_are_understood(client, hr, org):
    text = "\ufeffName;Work Email;Department;Designation;Joining Date;Salary;Notes\r\nAli;ali@example.com;Engineering;Developer;2026-11-02;PKR 50,000;hi\r\n;;;;;;\r\n"
    res = preview(client, hr, text).json()
    assert (res["total"], res["valid"], res["ignored_columns"]) == (1, 1, ["notes"]), res


def test_too_many_rows(client, hr, org):
    res = preview(client, hr, HEAD, *[GOOD] * (imports.MAX_ROWS + 1))
    assert res.status_code == 400 and "more than 200 rows" in res.json()["detail"]


def test_only_hr_imports(client, admin, org, make_user):
    employee = auth(make_user(email="e@t.com"))
    for who in (admin, employee):
        assert preview(client, who, HEAD, GOOD).status_code == 403
        assert send(client, who, HEAD, GOOD).status_code == 403
        assert client.get("/employees/import/template", headers=who).status_code == 403


def test_the_template_has_every_heading(client, hr):
    res = client.get("/employees/import/template", headers=hr)
    assert res.content.decode("utf-8-sig").strip().split(",") == imports.REQUIRED + imports.OPTIONAL


# ---------- export ----------

def test_employees_can_be_downloaded_and_imported_again(client, hr, admin, org, db_session):
    head = HEAD + ",phone,address"
    send(client, hr, head, GOOD + ",+92 300 1234567,=HYPERLINK(\"http://evil\")", GOOD.replace("ayesha@", "bilal@").replace("Ayesha Siddiqui", "بلال"))
    res = client.get("/employees/export", headers=admin)
    rows = table(res)
    assert "employees-2026-11-05.csv" in res.headers["content-disposition"]
    assert {r["full_name"] for r in rows} == {"Ayesha Siddiqui", "بلال"}
    first = next(r for r in rows if r["full_name"] == "Ayesha Siddiqui")
    assert first["address"].startswith("'=") and first["phone"] == "'+92 300 1234567"  # shown as text, never run
    assert db_session.query(AuditLog).filter_by(action="employee.export").count() == 1

    again = res.content.decode("utf-8-sig").replace("ayesha@", "a2@").replace("bilal@", "b2@").replace("EMP-", "NEW-")
    assert send(client, hr, again).status_code == 201
    copy = db_session.query(Employee).join(User).filter(User.email == "a2@example.com").one()
    assert copy.phone == "+92 300 1234567" and copy.address.startswith("=HYPERLINK")


def test_the_download_follows_the_filters(client, hr, org):
    send(client, hr, HEAD, GOOD, GOOD.replace("ayesha@", "bilal@").replace("Ayesha Siddiqui", "Bilal Qureshi"))
    assert [r["full_name"] for r in table(client.get("/employees/export?search=bilal", headers=hr))] == ["Bilal Qureshi"]
    assert table(client.get("/employees/export?status=exited", headers=hr)) == []


def test_attendance_download(client, hr, org, db_session):
    send(client, hr, HEAD, GOOD)  # joined Monday 2 November
    emp = db_session.query(Employee).one()
    nine = datetime(2026, 11, 3, 4, 40, tzinfo=timezone.utc)  # 09:40 in Karachi
    db_session.add(Attendance(employee_id=emp.id, date=date(2026, 11, 3), check_in=nine, check_out=nine + timedelta(hours=8),
                              status=DayStatus.late, is_late=True, source="web"))
    db_session.commit()
    rows = table(client.get("/attendance/export?month=2026-11", headers=hr))
    assert [(r["date"], r["status"]) for r in rows] == [
        ("2026-11-02", "absent"), ("2026-11-03", "late"), ("2026-11-04", "absent"), ("2026-11-05", "not_checked_in")]
    assert (rows[1]["check_in"], rows[1]["check_out"], rows[1]["worked_hours"], rows[1]["late"]) == ("09:40", "17:40", "8.0", "yes")
    assert table(client.get("/attendance/export?month=2026-10", headers=hr)) == []
    assert client.get("/attendance/export?month=2026-12", headers=hr).status_code == 400


def test_payroll_download(client, hr, admin, org, db_session):
    send(client, hr, HEAD, GOOD.replace("2026-11-02", "2026-01-01"))
    run = client.post("/payroll/runs", json={"year": 2026, "month": 10}, headers=hr).json()
    res = client.get(f"/payroll/runs/{run['id']}/export", headers=admin)
    row = table(res)[0]
    slip = client.get(f"/payroll/runs/{run['id']}/payslips", headers=hr).json()["items"][0]
    assert "payroll-2026-10-draft.csv" in res.headers["content-disposition"]
    assert float(row["net_pay"]) == slip["net_pay"] and float(row["gross_salary"]) == 330000
    assert client.get("/payroll/runs/999/export", headers=hr).status_code == 404


def test_employees_cannot_download_company_files(client, make_user, org):
    who = auth(make_user(email="e@t.com"))
    for path in ("/employees/export", "/attendance/export", "/payroll/runs/1/export"):
        assert client.get(path, headers=who).status_code == 403
        assert client.get(path).status_code == 401


def test_every_formula_start_is_made_safe():
    rows = [{"a": start + "1"} for start in "=+-@\t\r"] + [{"a": -5.5}]
    lines = list(csv.reader(io.StringIO(csv_files.write(["a"], rows).decode("utf-8-sig"), newline="")))
    assert all(cell[0].startswith("'") for cell in lines[1:-1])
    assert lines[-1] == ["-5.5"]  # a real negative number stays a number


# ---------- a forgotten Admin password ----------

def test_the_server_command_resets_a_forgotten_admin_password(client, make_user, db_session):
    user = make_user(email="admin@t.com", role=Role.admin)
    make_user(email="hr@t.com", role=Role.hr)
    old = auth(user)
    assert reset_admin_password.reset(db_session, "hr@t.com") is None
    temp = reset_admin_password.reset(db_session, " Admin@T.com ")
    assert client.get("/auth/me", headers=old).status_code == 401
    assert client.post("/auth/login", json={"email": "admin@t.com", "password": "Password123"}).status_code == 401
    res = client.post("/auth/login", json={"email": "admin@t.com", "password": temp}).json()
    assert res["must_change_password"] is True
    entry = db_session.query(AuditLog).filter_by(action="user.reset_password").one()
    assert temp not in f"{entry.summary} {entry.after}"
