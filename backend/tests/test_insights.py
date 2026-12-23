"""Absence warnings and attrition risk. "Now" is Thursday 2026-11-05, so the last finished working day is Wednesday the 4th."""
from datetime import date, datetime, timedelta, timezone

import pytest

from app.models.attendance import Attendance, DayStatus
from app.models.employee import EmployeeStatus, Gender
from app.models.leave import LeaveStatus
from app.models.leave_config import Holiday
from app.models.org import Department, Designation
from app.services import insights_service
from tests.test_payroll import (  # noqa: F401  (fixtures)
    add_leave, admin, auth, company, fixed_now, hr, make_employee, org, types,
)

START, END = date(2026, 8, 7), date(2026, 11, 4)  # the 90 days that count


def attend(db, emp, absent=(), late=(), half=(), start=START, end=END):
    day = start
    while day <= end:
        if day.weekday() < 5 and day not in absent:
            status = DayStatus.half_day if day in half else DayStatus.late if day in late else DayStatus.present
            begin = datetime(day.year, day.month, day.day, 4, tzinfo=timezone.utc)
            db.add(Attendance(employee_id=emp.id, date=day, check_in=begin, check_out=begin + timedelta(hours=8), status=status, is_late=day in late, source="web"))
        day += timedelta(days=1)
    db.commit()


def last_days(count, before=END):
    days, day = [], before
    while len(days) < count:
        if day.weekday() < 5:
            days.append(day)
        day -= timedelta(days=1)
    return days


def look(client, who, **params):
    res = client.get("/insights", params=params, headers=who)
    assert res.status_code == 200, res.text
    return res.json()


def warned(client, hr):
    return {w["kind"]: w for w in look(client, hr)["warnings"]}


def risk(client, hr, name="Ali Khan"):
    return next(r for r in look(client, hr)["risks"] if r["employee"]["full_name"] == name)


@pytest.fixture()
def ali(make_employee):
    return make_employee(join=date(2022, 1, 1))[1]


# ---------- warnings ----------

def test_perfect_attendance_gives_no_warning_and_no_risk(client, hr, ali, db_session):
    attend(db_session, ali)
    result = look(client, hr)
    assert result["warnings"] == [] and result["not_enough_data"] == []
    assert (risk(client, hr)["score"], risk(client, hr)["level"], risk(client, hr)["reasons"]) == (0, "low", [])


def test_a_run_of_absences_that_is_still_going_on(client, hr, ali, db_session):
    attend(db_session, ali, absent=last_days(4))
    found = warned(client, hr)
    assert found["streak"]["severity"] == "high" and "Absent 4 working days in a row, 30 Oct to 4 Nov, and not back yet." == found["streak"]["text"]
    assert "many" not in found  # the same four days are not reported twice


def test_a_run_that_ended_and_one_that_is_long_ago(client, hr, make_employee, db_session):
    _, back = make_employee(email="b@t.com", name="Back")
    _, old = make_employee(email="o@t.com", name="Old")
    attend(db_session, back, absent=last_days(3, date(2026, 10, 28)) + [date(2026, 11, 3)])
    attend(db_session, old, absent=last_days(3, date(2026, 9, 16)))
    result = [(w["employee"]["full_name"], w["kind"], w["severity"]) for w in look(client, hr)["warnings"]]
    assert ("Back", "streak", "medium") in result and not any(name == "Old" for name, *_ in result)


def test_a_weekend_or_leave_does_not_break_the_rules(client, hr, ali, db_session, types):
    fri, mon, tue = date(2026, 10, 30), date(2026, 11, 2), date(2026, 11, 3)
    attend(db_session, ali, absent=[fri, mon, tue])
    assert "3 working days in a row" in warned(client, hr)["streak"]["text"]  # the weekend between them does not count
    add_leave(db_session, ali, types["paid"], mon, mon, 1)
    assert "streak" not in warned(client, hr)  # approved leave is not an absence


def test_the_same_weekday(client, hr, ali, db_session):
    attend(db_session, ali, absent=[date(2026, 9, 7), date(2026, 9, 21), date(2026, 10, 5), date(2026, 9, 9)])
    assert warned(client, hr)["weekday"]["text"] == "3 of 4 absences in the last 90 days were on a Monday."


def test_next_to_weekends_and_holidays(client, hr, ali, db_session):
    db_session.add(Holiday(date=date(2026, 9, 16), name="Test holiday"))  # a Wednesday
    db_session.commit()
    attend(db_session, ali, absent=[date(2026, 9, 11), date(2026, 9, 21), date(2026, 9, 17), date(2026, 10, 2)] + [date(2026, 9, 16)])
    assert warned(client, hr)["days_off"]["text"].startswith("4 of 4 absences")


def test_many_absences_and_growing_lateness(client, hr, ali, db_session):
    attend(db_session, ali, absent=[date(2026, 10, d) for d in (7, 13, 22, 29)], late=[date(2026, 10, d) for d in (8, 9, 12, 14, 15)] + [date(2026, 9, 9)])
    found = warned(client, hr)
    assert found["many"]["text"] == "4 absent days in the last 30 days."
    assert found["late"]["text"] == "Late 5 times in the last 30 days, up from 1 in the 30 days before."


def test_someone_who_never_checked_in_is_not_called_absent(client, hr, ali):
    result = look(client, hr)
    assert [w["kind"] for w in result["warnings"]] == ["no_check_in"]
    assert result["risks"] == [] and len(result["not_enough_data"]) == 1


def test_days_before_the_first_check_in_do_not_count(client, hr, ali, db_session):
    attend(db_session, ali, start=date(2026, 10, 26))  # joined in 2022, but the company started using the app last week
    result = look(client, hr)
    assert result["warnings"] == [] and result["risks"] == []
    assert result["not_enough_data"][0]["full_name"] == "Ali Khan"


def test_today_is_not_an_absence_yet(client, hr, ali, db_session):
    attend(db_session, ali, absent=last_days(2))  # and no check-in this morning
    assert "streak" not in warned(client, hr)


# ---------- risk ----------

def test_every_point_has_a_reason(client, hr, make_employee, db_session, types):
    _, emp = make_employee(join=date(2026, 3, 1), basic=50000)
    for n in range(2):
        make_employee(email=f"p{n}@t.com", name=f"Peer {n}", basic=100000)
    days = last_days(42)
    attend(db_session, emp, absent=days[0:18:2], late=days[1:40:2], half=[days[19], days[21], days[23]])
    add_leave(db_session, emp, types["paid"], date(2026, 10, 1), date(2026, 10, 1), 1, LeaveStatus.rejected)
    result = risk(client, hr)
    text = " | ".join(r["text"] for r in result["reasons"])
    for part in ("Absent on 9 of", "Absences are rising", "Late on", "3 half days", "In the first year", "Basic salary is 40% below the average of 3 people", "1 leave request rejected"):
        assert part in text, text
    assert result["score"] == sum(r["points"] for r in result["reasons"]) and result["level"] == "high"


def test_the_highest_possible_score_is_100():
    assert 30 + 5 + 15 + 10 + 15 + 15 + 10 == 100
    assert insights_service._step(0.2, [(0.20, 30), (0.10, 20)]) == 30 and insights_service._step(0.01, [(0.05, 10)]) == 0


def test_leave_and_gender_never_change_the_score(client, hr, ali, db_session, types):
    attend(db_session, ali, absent=last_days(10, date(2026, 10, 20)))
    add_leave(db_session, ali, types["paid"], min(last_days(10, date(2026, 10, 20))), date(2026, 10, 20), 10)
    scores = []
    for gender in (Gender.female, Gender.male, None):
        ali.gender = gender
        db_session.commit()
        scores.append(risk(client, hr)["score"])
    assert scores == [0, 0, 0] and look(client, hr)["warnings"] == []


def test_two_people_are_too_few_to_compare_salaries(client, hr, make_employee, db_session):
    _, low = make_employee(basic=50000, join=date(2020, 1, 1))
    make_employee(email="p@t.com", name="Peer", basic=100000)
    attend(db_session, low)
    assert risk(client, hr)["reasons"] == []


# ---------- who sees it ----------

def test_only_hr_and_the_admin_see_it(client, hr, admin, make_employee):
    user, _ = make_employee()
    assert client.get("/insights", headers=auth(user)).status_code == 403
    assert client.get("/insights").status_code == 401
    assert look(client, admin)["window_days"] == 90


def test_one_department_and_people_who_left(client, hr, make_employee, db_session):
    sales = Department(name="Sales")
    db_session.add(sales)
    db_session.commit()
    make_employee(name="In Engineering")
    _, there = make_employee(email="s@t.com", name="In Sales", department_id=sales.id)
    make_employee(email="g@t.com", name="Gone", exit_date=date(2026, 10, 1))
    assert {w["employee"]["full_name"] for w in look(client, hr)["warnings"]} == {"In Engineering", "In Sales"}
    assert {w["employee"]["full_name"] for w in look(client, hr, department_id=sales.id)["warnings"]} == {"In Sales"}
    assert client.get("/insights?department_id=99", headers=hr).status_code == 404


def test_an_empty_company(client, hr, company):
    assert look(client, hr)["warnings"] == []
