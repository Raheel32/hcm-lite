"""Registering many employees from one CSV file.

HR first sees a preview with every problem, row by row. The import itself is all or nothing: if one row has a
problem, nobody is saved, so a corrected file can simply be sent again.
"""
import re
from datetime import date

from pydantic import ValidationError
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import csv_files
from app.models.employee import Employee
from app.models.org import Department, Designation
from app.models.user import User
from app.schemas.employee import EmployeeCreate
from app.services import audit_service as audit
from app.services import employee_service

MAX_ROWS = 200
REQUIRED = ["full_name", "email", "department", "designation", "join_date", "basic_salary"]
OPTIONAL = ["status", "phone", "gender", "address", "employee_code"]
ALIASES = {
    "name": "full_name", "employee_name": "full_name", "work_email": "email", "joining_date": "join_date",
    "date_of_joining": "join_date", "salary": "basic_salary", "basic": "basic_salary", "code": "employee_code",
}
LABELS = {
    "full_name": "Name", "email": "Email", "phone": "Phone", "address": "Address", "gender": "Gender",
    "join_date": "Joining date", "basic_salary": "Basic salary", "status": "Status", "employee_code": "Employee code",
}


class ImportRefused(Exception):
    """Nothing was saved. The text is for the person who uploaded the file."""


def template() -> bytes:
    return csv_files.write(REQUIRED + OPTIONAL, [])


def _date(text: str) -> date:
    """2026-12-23, or a slash date that can only mean one day. 05/12/2026 could be May or December, so it is refused:
    a wrong joining date would quietly change someone's pay."""
    if re.fullmatch(r"\d{4}-\d{1,2}-\d{1,2}", text):
        year, month, day = map(int, text.split("-"))
        return date(year, month, day)
    match = re.fullmatch(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})", text)
    if not match:
        raise ValueError
    a, b, year = map(int, match.groups())
    if a > 12 or a == b:
        return date(year, b, a)
    if b > 12:
        return date(year, a, b)
    raise ValueError


def _check_row(row: dict, departments: dict, designations: dict) -> tuple[EmployeeCreate | None, list[str]]:
    errors = []
    if row.get("_extra"):
        errors.append("This row has more cells than there are headings. Put text that contains a comma in double quotes")
    missing = [name for name in REQUIRED if not row.get(name)]
    errors += [f"{LABELS.get(name, name.capitalize())} is empty" for name in missing]

    values = {name: row[name] for name in ("full_name", "email", "phone", "address", "employee_code") if row.get(name)}
    for name in ("gender", "status"):
        if row.get(name):
            values[name] = row[name].lower()
    values["department_id"] = values["designation_id"] = 0
    for name, known in (("department", departments), ("designation", designations)):
        if row.get(name):
            found = known.get(" ".join(row[name].split()).lower())
            if found is None:
                errors.append(f'{name.capitalize()} "{row[name][:60]}" does not exist or is inactive')
            else:
                values[f"{name}_id"] = found
    if row.get("join_date"):
        try:
            values["join_date"] = _date(row["join_date"])
        except ValueError:
            errors.append(f'Joining date "{row["join_date"][:30]}" is not clear. Write it as year-month-day, like 2026-12-23')
    if row.get("basic_salary"):
        salary = re.sub(r"^(pkr|rs\.?)\s*", "", row["basic_salary"].lower()).replace(" ", "")
        if re.fullmatch(r"\d{1,3}(,\d{2,3})*(\.\d+)?|\d+(\.\d+)?", salary):  # 220000, 220,000 or 2,20,000
            values["basic_salary"] = salary.replace(",", "")
        else:
            errors.append(f'Basic salary "{row["basic_salary"][:30]}" is not a number')

    try:
        data = EmployeeCreate.model_validate(values)
    except ValidationError as exc:
        data = None
        for problem in exc.errors():
            if problem["type"] == "missing":
                continue  # already said above, in plainer words
            field = LABELS.get(str(problem["loc"][0]), str(problem["loc"][0]))
            text = problem["msg"].removeprefix("Value error, ")
            errors.append(text if text.startswith(field) else f"{field}: {text}")
    return data, errors


def _active(db: Session, model) -> dict[str, int]:
    return {row.name.lower(): row.id for row in db.query(model).filter(model.is_active.is_(True))}


def check(db: Session, text: str) -> tuple[list[dict], list[EmployeeCreate], list[str]]:
    """Every row with its problems, the usable data, and the headings that are ignored."""
    columns, rows = csv_files.read(text, ALIASES, MAX_ROWS)
    absent = [name for name in REQUIRED if name not in columns]
    if absent:
        raise csv_files.CsvProblem(f"These columns are missing: {', '.join(absent)}. Download the template to see all headings.")

    departments, designations = _active(db, Department), _active(db, Designation)
    checked = [(line, row, *_check_row(row, departments, designations)) for line, row in rows]

    emails = [data.email.lower() for _, _, data, _ in checked if data]
    codes = [data.employee_code for _, _, data, _ in checked if data and data.employee_code]
    used_emails = {email for (email,) in db.query(User.email).filter(User.email.in_(emails))}
    used_codes = {code for (code,) in db.query(Employee.employee_code).filter(Employee.employee_code.in_(codes))}
    preview, usable = [], []
    for line, row, data, errors in checked:
        if data:
            email = data.email.lower()
            if email in used_emails:
                errors.append("A user with this email already exists")
            elif emails.count(email) > 1:
                errors.append("This email is in the file more than once")
            if data.employee_code in used_codes:
                errors.append("This employee code is already used")
            elif data.employee_code and codes.count(data.employee_code) > 1:
                errors.append("This employee code is in the file more than once")
            if not errors:
                usable.append(data)
        preview.append({
            "line": line, "errors": errors,
            "full_name": data.full_name if data else row.get("full_name", ""),
            "email": data.email if data else row.get("email", ""),
            "department": row.get("department", ""), "designation": row.get("designation", ""),
            "join_date": data.join_date.isoformat() if data else row.get("join_date", ""),
            "basic_salary": data.basic_salary if data else None,
            "status": data.status.value if data else row.get("status", ""),
        })
    ignored = [name for name in columns if name and name not in REQUIRED + OPTIONAL]
    return preview, usable, ignored


def preview(db: Session, text: str) -> dict:
    rows, usable, ignored = check(db, text)
    return {"rows": rows, "total": len(rows), "valid": len(usable), "ignored_columns": ignored}


def run(db: Session, text: str) -> dict:
    rows, usable, _ = check(db, text)
    bad = len(rows) - len(usable)
    if bad:
        raise ImportRefused(f"{bad} of {len(rows)} rows have a problem, so nothing was imported. Correct the file and check it again.")
    created = []
    try:
        for data in usable:
            employee, password = employee_service.add_employee(db, data, bulk=True)
            created.append({"employee_code": employee.employee_code, "full_name": employee.full_name,
                            "email": data.email.lower(), "temporary_password": password})
        audit.record(db, "employee.import", "employee", None, f"Imported {len(created)} employees from a CSV file",
                     after={"employee_codes": [item["employee_code"] for item in created]})
        db.commit()
    except IntegrityError:  # someone registered the same email or code a moment ago
        db.rollback()
        raise ImportRefused("An email or code in this file was just used by someone else. Check the file again.")
    except Exception:
        db.rollback()
        raise
    return {"created": created}


EXPORT_COLUMNS = ["employee_code", "full_name", "email", "department", "designation", "status", "join_date", "exit_date",
                  "basic_salary", "phone", "gender", "address"]


def export(db: Session, search, department_id, designation_id, status) -> bytes:
    total = db.query(func.count(Employee.id)).scalar()
    items, _ = employee_service.list_employees(db, search, department_id, designation_id, status, limit=max(total, 1))
    rows = [{
        **{name: getattr(e, name) for name in ("employee_code", "full_name", "email", "join_date", "exit_date", "basic_salary", "phone", "address")},
        "department": e.department.name, "designation": e.designation.name,
        "status": e.status.value, "gender": e.gender.value if e.gender else None,
    } for e in items]
    audit.record(db, "employee.export", "employee", None, f"Downloaded a list of {len(rows)} employees with salaries")
    db.commit()
    return csv_files.write(EXPORT_COLUMNS, rows)
