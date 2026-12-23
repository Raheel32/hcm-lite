"""The late penalty and the income tax tables. Only the Admin changes them; payroll drafts read them."""
from calendar import month_name
from datetime import date

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import clock
from app.core import payroll_rules as rules
from app.models.pay_extras import PayrollSettings, TaxTable
from app.services import audit_service as audit

LATE_FIELDS = ("late_penalty_enabled", "lates_per_penalty", "penalty_days")


class TableNotFound(Exception):
    pass


class MonthTaken(Exception):
    pass


# ---------- late penalty ----------

def late_rule(db: Session) -> PayrollSettings:
    """The saved rule, or the defaults (not saved) while the Admin has never changed it."""
    return db.get(PayrollSettings, 1) or PayrollSettings(id=1, late_penalty_enabled=False, lates_per_penalty=3, penalty_days=0.5)


def update_late_rule(db: Session, enabled: bool, lates: int, days: float) -> PayrollSettings:
    rule = late_rule(db)
    before = audit.snapshot(rule, LATE_FIELDS)
    rule.late_penalty_enabled, rule.lates_per_penalty, rule.penalty_days = enabled, lates, days
    db.add(rule)
    audit.record_update(db, "payroll_settings", 1, "Changed the late penalty", before, audit.snapshot(rule, LATE_FIELDS))
    db.commit()
    db.refresh(rule)
    return rule


# ---------- tax tables ----------

def table_for(db: Session, month: date) -> TaxTable | None:
    """The newest table that had started by this month. None means the one from the brief."""
    return db.query(TaxTable).filter(TaxTable.starts_on <= month).order_by(TaxTable.starts_on.desc()).first()


def slabs_of(table: TaxTable | None) -> list:
    return rules.build_slabs(table.bands) if table else rules.TAX_SLABS


def current_slabs(db: Session) -> list:
    return slabs_of(table_for(db, clock.today().replace(day=1)))


def _out(slabs, table: TaxTable | None = None) -> dict:
    return {
        "id": table.id if table else None,
        "starts_on": table.starts_on if table else None,
        "bands": [
            {"from_amount": float(low), "up_to": None if high is None else float(high), "rate": float(rate * 100), "base_tax": float(base)}
            for low, high, base, rate in slabs
        ],
    }


def list_tables(db: Session) -> dict:
    tables = db.query(TaxTable).order_by(TaxTable.starts_on.desc()).all()
    current = table_for(db, clock.today().replace(day=1))
    return {"items": [_out(slabs_of(t), t) for t in tables], "standard": _out(rules.TAX_SLABS), "current_id": current.id if current else None}


def _label(starts_on: date) -> str:
    return f"{month_name[starts_on.month]} {starts_on.year}"


def save_table(db: Session, table_id: int | None, starts_on: date, bands: list[dict]) -> dict:
    table = db.get(TaxTable, table_id) if table_id else TaxTable()
    if table is None:
        raise TableNotFound()
    before = audit.snapshot(table, ("starts_on", "bands")) if table_id else None
    table.starts_on, table.bands = starts_on, bands
    db.add(table)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise MonthTaken()
    after = audit.snapshot(table, ("starts_on", "bands"))
    if table_id:
        audit.record_update(db, "tax_table", table.id, f"Changed the tax table from {_label(starts_on)}", before, after)
    else:
        audit.record(db, "tax_table.create", "tax_table", table.id, f"Added a tax table from {_label(starts_on)}", after=after)
    db.commit()
    db.refresh(table)
    return _out(slabs_of(table), table)


def delete_table(db: Session, table_id: int) -> None:
    table = db.get(TaxTable, table_id)
    if table is None:
        raise TableNotFound()
    audit.record(db, "tax_table.delete", "tax_table", table.id, f"Deleted the tax table from {_label(table.starts_on)}",
                 before=audit.snapshot(table, ("starts_on", "bands")))
    db.delete(table)
    db.commit()
