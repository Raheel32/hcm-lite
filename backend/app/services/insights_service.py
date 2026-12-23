"""Absence warnings and the attrition risk score, for HR and the Admin.

Plain rules, no machine learning and no AI service: every result says why it is there. They are hints for a conversation,
never proof. On purpose they do not look at approved leave (sick leave included), gender, age or anything medical.

A person's days count from their first check-in. Someone who joined long before the company started using the app would
otherwise look absent for all that time.
"""
from collections import Counter, defaultdict
from datetime import date, timedelta

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core import clock
from app.models.attendance import Attendance
from app.models.employee import Employee, EmployeeStatus
from app.models.leave import LeaveRequest, LeaveStatus
from app.services import calendar_service, settings_service
from app.services import metrics_service as metrics

WINDOW_DAYS = 90
RISK_DAYS = 60          # attendance used for the score
MIN_WORKING_DAYS = 20   # fewer finished working days than this say nothing about a person
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
HIGH, MEDIUM = "high", "medium"


def _plural(count: int, word: str) -> str:
    return f"{count} {word}" if count == 1 else f"{count} {word}s"


def _day(day: date) -> str:
    return f"{day.day} {day:%b}"


# ---------- the data ----------

def _collect(db: Session, department_id: int | None):
    """Current employees, and for each their finished working days as (date, status, was late), oldest first."""
    today = clock.today()
    start, end = today - timedelta(days=WINDOW_DAYS), today - timedelta(days=1)
    cfg = settings_service.get_settings(db)
    query = db.query(Employee).filter(Employee.status != EmployeeStatus.exited, Employee.join_date <= end)
    if department_id is not None:
        query = query.filter(Employee.department_id == department_id)
    employees = query.order_by(func.lower(Employee.full_name), Employee.id).all()
    first_seen = dict(db.query(Attendance.employee_id, func.min(Attendance.date)).group_by(Attendance.employee_id))

    days = defaultdict(list)
    for emp, entry, working in metrics.iter_day_entries(db, employees, start, end, cfg):
        status = entry["status"].value
        if working and status in metrics.COUNTED and emp.id in first_seen and entry["date"] >= first_seen[emp.id]:
            days[emp.id].append((entry["date"], status, entry["is_late"] and status in metrics.WORKED))
    return employees, days, first_seen, cfg


# ---------- absence warnings ----------

def _warnings_for(emp: Employee, days: list, seen: bool, days_off, today: date) -> list[dict]:
    found = []

    def add(kind: str, severity: str, text: str):
        found.append({"kind": kind, "severity": severity, "text": text})

    if not seen:
        waited = days_off.working_days(emp.join_date, today - timedelta(days=1))
        if waited >= 3:
            add("no_check_in", MEDIUM, f"Has never checked in, {_plural(waited, 'working day')} after joining. Does this person use the app?")
        return found

    absent = [day for day, status, _ in days if status == "absent"]
    month_ago = today - timedelta(days=30)

    # The newest run of three or more working days, if it is recent
    run, streak = [], []
    for day, status, _ in days:
        run = [*run, day] if status == "absent" else []
        if len(run) >= 3:
            streak = run
    if streak and streak[-1] >= today - timedelta(days=14):
        still = streak[-1] == days[-1][0]
        add("streak", HIGH if still else MEDIUM,
            f"Absent {len(streak)} working days in a row, {_day(streak[0])} to {_day(streak[-1])}" + (", and not back yet." if still else "."))
    else:
        streak = []

    recent = [day for day in absent if day >= month_ago]
    if len(recent) >= 4 and not set(recent) <= set(streak):  # not when the run above already says it all
        add("many", HIGH if len(recent) >= 7 else MEDIUM, f"{len(recent)} absent days in the last 30 days.")

    # The same weekday again and again, or always next to a weekend or holiday
    if absent:
        weekday, count = Counter(day.weekday() for day in absent).most_common(1)[0]
        if count >= 3 and count / len(absent) >= 0.6:
            add("weekday", MEDIUM, f"{count} of {len(absent)} absences in the last {WINDOW_DAYS} days were on a {WEEKDAYS[weekday]}.")
        else:
            beside = [day for day in absent if days_off.is_off(day - timedelta(days=1)) or days_off.is_off(day + timedelta(days=1))]
            if len(beside) >= 4 and len(beside) / len(absent) >= 0.75:
                add("days_off", MEDIUM, f"{len(beside)} of {len(absent)} absences in the last {WINDOW_DAYS} days were next to a weekend or holiday.")

    late_now = sum(1 for day, _, late in days if late and day >= month_ago)
    late_before = sum(1 for day, _, late in days if late and month_ago - timedelta(days=30) <= day < month_ago)
    if late_now >= 5 and late_now >= 2 * late_before:
        add("late", MEDIUM, f"Late {late_now} times in the last 30 days" + (f", up from {late_before} in the 30 days before." if late_before else "."))
    return found


class _DaysOff:
    """Which days are weekends or holidays."""

    def __init__(self, db: Session, cfg, start: date, end: date):
        self.weekend = cfg.weekend_days or []
        self.holidays = calendar_service.holiday_dates(db, start, end)

    def is_off(self, day: date) -> bool:
        return not calendar_service.is_working_day(day, self.weekend, self.holidays)

    def working_days(self, start: date, end: date) -> int:
        return calendar_service.count_working_days(start, end, self.weekend, self.holidays)


# ---------- attrition risk ----------
# The points of all reasons add up to 100 at most: 30 + 5 + 15 + 10 + 15 + 15 + 10

def _step(value: float, steps) -> int:
    """The points of the highest step that was reached. steps: (at least, points), highest first."""
    return next((points for at_least, points in steps if value >= at_least), 0)


def _years(start: date, today: date) -> float:
    return (today - start).days / 365.25


def _risk_for(emp: Employee, days: list, peers: list[float], rejected: int, today: date) -> dict:
    window = [d for d in days if d[0] >= today - timedelta(days=RISK_DAYS)]
    reasons = []

    def add(points: int, text: str):
        if points:
            reasons.append({"points": points, "text": text})

    absent = [day for day, status, _ in window if status == "absent"]
    share = len(absent) / len(window)
    add(_step(share, [(0.20, 30), (0.10, 20), (0.05, 10)]),
        f"Absent on {len(absent)} of {len(window)} working days ({share:.0%}) in the last {RISK_DAYS} days")

    month_ago = today - timedelta(days=30)
    now = sum(1 for day in absent if day >= month_ago)
    before = len(absent) - now
    add(5 if now >= 2 and now > 2 * before else 0, f"Absences are rising: {now} in the last 30 days, {before} in the 30 days before")

    worked = [d for d in window if d[1] in metrics.WORKED]
    lates = sum(1 for d in worked if d[2])
    late_share = lates / len(worked) if worked else 0
    add(_step(late_share, [(0.40, 15), (0.25, 10), (0.10, 5)]) if lates >= 2 else 0, f"Late on {lates} of {len(worked)} days worked ({late_share:.0%})")

    halves = sum(1 for d in worked if d[1] == "half_day")
    add(10 if halves >= 3 else 0, f"{halves} half days in the last {RISK_DAYS} days")

    years = _years(emp.join_date, today)
    add(15 if years < 1 else 10 if years < 2 else 0, "In the first year with the company" if years < 1 else "In the second year with the company")

    if len(peers) >= 3:  # with fewer people the average says more about them than about this salary
        average = sum(peers) / len(peers)
        below = 1 - emp.basic_salary / average
        add(15 if below >= 0.15 else 0, f"Basic salary is {below:.0%} below the average of {len(peers)} people with the same designation")

    add(min(rejected * 5, 10), f"{_plural(rejected, 'leave request')} rejected in the last {WINDOW_DAYS} days")

    score = sum(r["points"] for r in reasons)
    reasons.sort(key=lambda r: -r["points"])
    return {"score": score, "level": "high" if score >= 55 else "medium" if score >= 30 else "low", "reasons": reasons}


# ---------- together ----------

def _brief(emp: Employee) -> dict:
    return {"id": emp.id, "employee_code": emp.employee_code, "full_name": emp.full_name, "department": emp.department.name,
            "designation": emp.designation.name}


def insights(db: Session, department_id: int | None = None) -> dict:
    metrics.check_department(db, department_id)
    today = clock.today()
    employees, days, first_seen, cfg = _collect(db, department_id)
    earliest = min([e.join_date for e in employees], default=today)
    days_off = _DaysOff(db, cfg, min(earliest, today - timedelta(days=WINDOW_DAYS + 1)), today)

    salaries = defaultdict(list)  # of the whole company, also when one department is shown
    for designation_id, basic in db.query(Employee.designation_id, Employee.basic_salary).filter(Employee.status != EmployeeStatus.exited):
        salaries[designation_id].append(float(basic))
    rejected = dict(
        db.query(LeaveRequest.employee_id, func.count(LeaveRequest.id))
        .filter(LeaveRequest.status == LeaveStatus.rejected, LeaveRequest.start_date >= today - timedelta(days=WINDOW_DAYS))
        .group_by(LeaveRequest.employee_id)
    )

    warnings, risks, too_new = [], [], []
    for emp in employees:
        mine = days[emp.id]
        warnings += [{"employee": _brief(emp), **w} for w in _warnings_for(emp, mine, emp.id in first_seen, days_off, today)]
        if sum(1 for d in mine if d[0] >= today - timedelta(days=RISK_DAYS)) < MIN_WORKING_DAYS:
            too_new.append(_brief(emp))
        else:
            risks.append({"employee": _brief(emp), **_risk_for(emp, mine, salaries[emp.designation_id], rejected.get(emp.id, 0), today)})
    warnings.sort(key=lambda w: w["severity"] != HIGH)  # stable: by name inside each group
    risks.sort(key=lambda r: -r["score"])
    return {
        "as_of": today, "window_days": WINDOW_DAYS, "risk_days": RISK_DAYS, "min_working_days": MIN_WORKING_DAYS,
        "warnings": warnings, "risks": risks, "not_enough_data": too_new,
    }
