"""Late penalty, tax tables, bonuses, deductions and loans.

Everything here is in its own tables. A payslip keeps a copy of what was applied (PayslipExtra and PayslipItem),
so later changes to a loan or a rule never change a payslip that was already made.
"""
import enum
from datetime import datetime, timezone

from sqlalchemy import (
    JSON, Boolean, Column, Date, DateTime, Enum, ForeignKey, Integer, Numeric, String, UniqueConstraint,
)
from sqlalchemy.orm import relationship

from app.database import Base


def _now():
    return datetime.now(timezone.utc)


def _money():
    return Numeric(12, 2, asdecimal=False)


class PayrollSettings(Base):
    """One row (id 1): the late penalty. Off until the Admin switches it on."""

    __tablename__ = "payroll_settings"

    id = Column(Integer, primary_key=True, autoincrement=False)
    late_penalty_enabled = Column(Boolean, nullable=False, default=False)
    lates_per_penalty = Column(Integer, nullable=False, default=3)
    penalty_days = Column(Numeric(3, 1, asdecimal=False), nullable=False, default=0.5)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)


class TaxTable(Base):
    """Income tax bands from a certain month on. Without any row, the table from the brief is used."""

    __tablename__ = "tax_tables"

    id = Column(Integer, primary_key=True)
    starts_on = Column(Date, unique=True, nullable=False)  # always the first day of a month
    bands = Column(JSON, nullable=False)  # [{"up_to": 600000, "rate": 0}, ..., {"up_to": null, "rate": 35}]
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)


class ItemKind(str, enum.Enum):
    bonus = "bonus"
    deduction = "deduction"
    loan = "loan"


class PayAdjustment(Base):
    """A one-time bonus or deduction for one employee in one payroll month."""

    __tablename__ = "pay_adjustments"

    id = Column(Integer, primary_key=True)
    employee_id = Column(Integer, ForeignKey("employees.id"), nullable=False, index=True)
    kind = Column(Enum(ItemKind, native_enum=False, length=20), nullable=False)
    title = Column(String(100), nullable=False)
    amount = Column(_money(), nullable=False)
    year = Column(Integer, nullable=False, index=True)
    month = Column(Integer, nullable=False)
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_now)

    employee = relationship("Employee")


class Loan(Base):
    """Money the company lent. Payroll takes one installment a month until it is paid back."""

    __tablename__ = "loans"

    id = Column(Integer, primary_key=True)
    employee_id = Column(Integer, ForeignKey("employees.id"), nullable=False, index=True)
    title = Column(String(100), nullable=False)
    amount = Column(_money(), nullable=False)
    installment = Column(_money(), nullable=False)
    starts_on = Column(Date, nullable=False)  # the first day of the first payroll month
    closed_at = Column(DateTime(timezone=True), nullable=True)  # ended by HR before payroll had taken everything
    closed_note = Column(String(200), nullable=True)
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_now)

    employee = relationship("Employee")


class PayslipExtra(Base):
    """What was added to one payslip. Payslips from before this feature have no row, which means all zero."""

    __tablename__ = "payslip_extras"

    payslip_id = Column(Integer, ForeignKey("payslips.id"), primary_key=True, autoincrement=False)
    run_id = Column(Integer, ForeignKey("payroll_runs.id"), nullable=False, index=True)
    late_count = Column(Integer, nullable=False, default=0)
    late_penalty_days = Column(Numeric(6, 1, asdecimal=False), nullable=False, default=0)  # already inside deduction_days
    bonus = Column(_money(), nullable=False, default=0)
    other_deductions = Column(_money(), nullable=False, default=0)
    loan_repayment = Column(_money(), nullable=False, default=0)
    tax_table_id = Column(Integer, nullable=True)  # which table was used; empty means the one from the brief

    payslip = relationship("Payslip", back_populates="extra")


class PayslipItem(Base):
    """One bonus, deduction or loan installment on a payslip."""

    __tablename__ = "payslip_items"
    __table_args__ = (UniqueConstraint("run_id", "loan_id", name="uq_payslip_item_loan"),)

    id = Column(Integer, primary_key=True)
    payslip_id = Column(Integer, ForeignKey("payslips.id"), nullable=False, index=True)
    run_id = Column(Integer, ForeignKey("payroll_runs.id"), nullable=False, index=True)
    kind = Column(Enum(ItemKind, native_enum=False, length=20), nullable=False)
    title = Column(String(100), nullable=False)
    amount = Column(_money(), nullable=False)  # really paid or taken
    full_amount = Column(_money(), nullable=False)  # what it should have been: more than amount when the pay was too low
    adjustment_id = Column(Integer, nullable=True)
    loan_id = Column(Integer, ForeignKey("loans.id"), nullable=True, index=True)

    payslip = relationship("Payslip", back_populates="items")
