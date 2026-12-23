from datetime import date as date_type
from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, Field, field_validator, model_validator

from app.models.pay_extras import ItemKind
from app.models.payroll import RunStatus
from app.schemas.attendance import EmployeeBrief


class RunCreate(BaseModel):
    year: int = Field(ge=2000, le=2100)
    month: int = Field(ge=1, le=12)


class RunTotals(BaseModel):
    employees: int
    gross_salary: float
    prorated_gross: float
    attendance_deduction: float
    bonus: float
    tax: float
    other_deductions: float
    loan_repayment: float
    net_pay: float


class RunOut(BaseModel):
    id: int
    year: int
    month: int
    period: str
    status: RunStatus
    working_days: int
    as_of_date: date_type
    month_in_progress: bool
    created_by: str | None
    created_at: datetime | None
    calculated_at: datetime | None
    finalized_by: str | None
    finalized_at: datetime | None
    totals: RunTotals
    needs_recalculation: bool | None = None  # only worked out when one run is opened, not in lists


class RunListOut(BaseModel):
    items: list[RunOut]
    total: int


class PayslipItemOut(BaseModel):
    kind: ItemKind
    title: str
    amount: float
    full_amount: float


class PayslipOut(BaseModel):
    id: int
    run_id: int
    year: int
    month: int
    period: str
    run_status: RunStatus
    employee: EmployeeBrief
    department: str
    designation: str
    basic: float
    hra: float
    medical: float
    gross_salary: float
    working_days: int
    payable_days: int
    absent_days: int
    unpaid_days: int
    half_days: int
    late_count: int
    late_penalty_days: float
    deduction_days: float
    per_day_rate: float
    prorated_gross: float
    attendance_deduction: float
    bonus: float
    tax: float
    other_deductions: float
    loan_repayment: float
    net_pay: float
    items: list[PayslipItemOut]


class PayslipListOut(BaseModel):
    items: list[PayslipOut]
    total: int


class SalaryUpdate(BaseModel):
    basic_salary: float = Field(gt=0, le=100_000_000)


class SalaryStructureOut(BaseModel):
    employee: EmployeeBrief
    basic_salary: float
    hra: float
    medical: float
    gross_salary: float
    annual_gross: float
    estimated_monthly_tax: float


# ---------- bonuses, deductions and loans ----------

class _Titled(BaseModel):
    title: str = Field(min_length=2, max_length=100)

    @field_validator("title")
    @classmethod
    def clean_title(cls, v):
        v = " ".join(v.split())
        if len(v) < 2:
            raise ValueError("Title must be at least 2 characters")
        return v


Amount = Annotated[float, Field(ge=1, le=100_000_000), AfterValidator(lambda v: round(v, 2))]  # whole paisa


class AdjustmentCreate(_Titled):
    employee_id: int
    kind: Literal["bonus", "deduction"]
    amount: Amount
    year: int = Field(ge=2000, le=2100)
    month: int = Field(ge=1, le=12)


class AdjustmentOut(BaseModel):
    id: int
    employee: EmployeeBrief
    kind: ItemKind
    title: str
    amount: float
    year: int
    month: int
    period: str


class AdjustmentListOut(BaseModel):
    items: list[AdjustmentOut]
    run_status: RunStatus | None  # the payroll of this month, if it exists


class LoanCreate(_Titled):
    employee_id: int
    amount: Amount
    installment: Amount
    year: int = Field(ge=2000, le=2100)
    month: int = Field(ge=1, le=12)

    @model_validator(mode="after")
    def check_installment(self):
        if self.installment > self.amount:
            raise ValueError("The installment cannot be more than the loan")
        return self


class InstallmentUpdate(BaseModel):
    installment: Amount


class LoanClose(BaseModel):
    note: str = Field(min_length=3, max_length=200)

    @field_validator("note")
    @classmethod
    def clean_note(cls, v):
        v = " ".join(v.split())
        if len(v) < 3:
            raise ValueError("Please write a short reason")
        return v


class LoanOut(BaseModel):
    id: int
    employee: EmployeeBrief
    title: str
    amount: float
    installment: float
    starts_on: date_type
    repaid: float  # by finalized payroll
    balance: float
    status: Literal["active", "paid", "closed"]
    closed_note: str | None


class LoanListOut(BaseModel):
    items: list[LoanOut]
