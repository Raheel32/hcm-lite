"""Bonuses, one-time deductions and loans: managing them, and what they mean for one payroll month."""
from calendar import month_name, monthrange
from collections import defaultdict
from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.core.payroll_rules import money
from app.models.employee import Employee, EmployeeStatus
from app.models.pay_extras import ItemKind, Loan, PayAdjustment, PayslipItem
from app.models.payroll import PayrollRun, Payslip, RunStatus
from app.models.user import User
from app.services import audit_service as audit
from app.services import employee_service


class Invalid(Exception):  # 400
    pass


class Conflict(Exception):  # 409
    pass


class NotFound(Exception):  # 404
    pass


ERRORS = (Invalid, Conflict, NotFound)


def _label(year: int, month: int) -> str:
    return f"{month_name[month]} {year}"


def _brief(employee: Employee) -> dict:
    return {"id": employee.id, "employee_code": employee.employee_code, "full_name": employee.full_name}


# ---------- bonuses and deductions ----------

def _open_run(db: Session, year: int, month: int) -> PayrollRun | None:
    """The draft of this month, if there is one. A finalized month cannot change any more."""
    run = db.query(PayrollRun).filter(PayrollRun.year == year, PayrollRun.month == month).first()
    if run is not None and run.status == RunStatus.finalized:
        raise Conflict(f"The payroll for {_label(year, month)} is finalized and locked. Choose a later month.")
    return run


def _adjustment_out(item: PayAdjustment) -> dict:
    return {
        "id": item.id, "employee": _brief(item.employee), "kind": item.kind, "title": item.title, "amount": item.amount,
        "year": item.year, "month": item.month, "period": f"{item.year}-{item.month:02d}",
    }


def list_adjustments(db: Session, year: int, month: int) -> dict:
    items = (
        db.query(PayAdjustment).join(Employee).options(joinedload(PayAdjustment.employee))
        .filter(PayAdjustment.year == year, PayAdjustment.month == month)
        .order_by(func.lower(Employee.full_name), PayAdjustment.id).all()
    )
    run = db.query(PayrollRun).filter(PayrollRun.year == year, PayrollRun.month == month).first()
    return {"items": [_adjustment_out(item) for item in items], "run_status": run.status if run else None}


def add_adjustment(db: Session, user: User, data) -> dict:
    employee = employee_service.get_employee(db, data.employee_id)
    first, last = date(data.year, data.month, 1), date(data.year, data.month, monthrange(data.year, data.month)[1])
    if employee.join_date > last or (employee.exit_date and employee.exit_date < first):
        raise Invalid(f"{employee.full_name} is not employed in {_label(data.year, data.month)}")
    _open_run(db, data.year, data.month)
    item = PayAdjustment(employee_id=employee.id, kind=ItemKind(data.kind), title=data.title, amount=data.amount,
                         year=data.year, month=data.month, created_by_id=user.id)
    db.add(item)
    db.flush()
    audit.record(db, f"payroll.add_{item.kind.value}", "pay_adjustment", item.id,
                 f"Added the {item.kind.value} {item.title} for {employee.full_name} ({employee.employee_code}) in {_label(data.year, data.month)}",
                 after={"amount": item.amount, "title": item.title, "period": f"{data.year}-{data.month:02d}"})
    db.commit()
    return _adjustment_out(item)


def delete_adjustment(db: Session, item_id: int) -> None:
    item = db.get(PayAdjustment, item_id)
    if item is None:
        raise NotFound()
    _open_run(db, item.year, item.month)
    audit.record(db, f"payroll.delete_{item.kind.value}", "pay_adjustment", item.id,
                 f"Removed the {item.kind.value} {item.title} of {item.employee.full_name} ({item.employee.employee_code})",
                 before={"amount": item.amount, "title": item.title, "period": f"{item.year}-{item.month:02d}"})
    db.delete(item)
    db.commit()


# ---------- loans ----------

def _repaid(db: Session, loan_ids, *conditions) -> dict[int, Decimal]:
    rows = (
        db.query(PayslipItem.loan_id, func.sum(PayslipItem.amount)).join(PayrollRun, PayslipItem.run_id == PayrollRun.id)
        .filter(PayslipItem.loan_id.in_(list(loan_ids)), *conditions).group_by(PayslipItem.loan_id)
    )
    return {loan_id: money(total or 0) for loan_id, total in rows}


def _loan_out(loan: Loan, repaid: Decimal) -> dict:
    balance = max(Decimal(0), money(loan.amount) - repaid)
    status = "paid" if balance == 0 else "closed" if loan.closed_at else "active"
    return {
        "id": loan.id, "employee": _brief(loan.employee), "title": loan.title, "amount": loan.amount, "installment": loan.installment,
        "starts_on": loan.starts_on, "repaid": float(repaid), "balance": float(balance), "status": status, "closed_note": loan.closed_note,
    }


def _loans_out(db: Session, loans: list[Loan]) -> list[dict]:
    repaid = _repaid(db, [loan.id for loan in loans], PayrollRun.status == RunStatus.finalized)
    return [_loan_out(loan, repaid.get(loan.id, Decimal(0))) for loan in loans]


def list_loans(db: Session) -> dict:
    loans = db.query(Loan).options(joinedload(Loan.employee)).order_by(Loan.id.desc()).all()
    return {"items": _loans_out(db, loans)}


def my_loans(db: Session, user: User) -> dict:
    employee = employee_service.get_employee_by_user(db, user.id)
    return {"items": _loans_out(db, db.query(Loan).filter(Loan.employee_id == employee.id).order_by(Loan.id.desc()).all())}


def add_loan(db: Session, user: User, data) -> dict:
    employee = employee_service.get_employee(db, data.employee_id)
    if employee.status == EmployeeStatus.exited:
        raise Conflict("This employee has already exited")
    loan = Loan(employee_id=employee.id, title=data.title, amount=data.amount, installment=data.installment,
                starts_on=date(data.year, data.month, 1), created_by_id=user.id)
    db.add(loan)
    db.flush()
    audit.record(db, "loan.create", "loan", loan.id, f"Added the loan {loan.title} for {employee.full_name} ({employee.employee_code})",
                 after=audit.snapshot(loan, ("amount", "installment", "starts_on")))
    db.commit()
    return _loans_out(db, [loan])[0]


def _active_loan(db: Session, loan_id: int) -> Loan:
    loan = db.get(Loan, loan_id)
    if loan is None:
        raise NotFound()
    if _loans_out(db, [loan])[0]["status"] != "active":
        raise Conflict("This loan has already ended")
    return loan


def change_installment(db: Session, loan_id: int, installment: float) -> dict:
    loan = _active_loan(db, loan_id)
    if installment > loan.amount:
        raise Invalid("The installment cannot be more than the loan")
    before = {"installment": loan.installment}
    loan.installment = installment
    audit.record_update(db, "loan", loan.id, f"Changed the installment of the loan {loan.title} of {loan.employee.full_name}",
                        before, {"installment": installment})
    db.commit()
    return _loans_out(db, [loan])[0]


def close_loan(db: Session, loan_id: int, note: str) -> dict:
    loan = _active_loan(db, loan_id)
    loan.closed_at, loan.closed_note = datetime.now(timezone.utc), note
    out = _loans_out(db, [loan])[0]
    audit.record(db, "loan.close", "loan", loan.id, f"Ended the loan {loan.title} of {loan.employee.full_name}",
                 after={"balance": out["balance"], "note": note})
    db.commit()
    return out


# ---------- for one payroll month ----------

def due(db: Session, run: PayrollRun) -> dict[int, list[dict]]:
    """By employee: the bonuses, deductions and loan installments this month should have, in the order they are applied."""
    items = defaultdict(list)
    order = {ItemKind.bonus: 0, ItemKind.deduction: 1}
    adjustments = db.query(PayAdjustment).filter(PayAdjustment.year == run.year, PayAdjustment.month == run.month).all()
    for a in sorted(adjustments, key=lambda a: (order[a.kind], a.id)):
        items[a.employee_id].append({"kind": a.kind, "title": a.title, "full_amount": money(a.amount), "adjustment_id": a.id, "loan_id": None})

    loans = db.query(Loan).filter(Loan.starts_on <= date(run.year, run.month, 1), Loan.closed_at.is_(None)).order_by(Loan.id).all()
    # Other drafts count too, so two open months can never take more than the loan together
    elsewhere = _repaid(db, [loan.id for loan in loans], PayrollRun.id != run.id)
    for loan in loans:
        installment = min(money(loan.installment), money(loan.amount) - elsewhere.get(loan.id, Decimal(0)))
        if installment > 0:
            items[loan.employee_id].append(
                {"kind": ItemKind.loan, "title": loan.title, "full_amount": installment, "adjustment_id": None, "loan_id": loan.id})
    return items


def changed_since(db: Session, run: PayrollRun) -> bool:
    """Were bonuses, deductions or loans changed after this draft was calculated?"""
    paid = {employee_id: slip_id for slip_id, employee_id in db.query(Payslip.id, Payslip.employee_id).filter(Payslip.run_id == run.id)}
    now = {(paid[employee_id], i["adjustment_id"], i["loan_id"], i["full_amount"])
           for employee_id, items in due(db, run).items() if employee_id in paid for i in items}
    then = {(i.payslip_id, i.adjustment_id, i.loan_id, money(i.full_amount)) for i in db.query(PayslipItem).filter(PayslipItem.run_id == run.id)}
    return now != then
