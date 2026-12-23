from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.deps import require_roles
from app.database import get_db
from app.models.user import Role, User
from app.schemas.payroll import (
    AdjustmentCreate, AdjustmentListOut, AdjustmentOut, InstallmentUpdate, LoanClose, LoanCreate, LoanListOut, LoanOut,
)
from app.services import employee_service
from app.services import pay_extras_service as service

router = APIRouter(prefix="/payroll", tags=["Bonuses, deductions and loans"])

hr_only = require_roles(Role.hr)
staff = require_roles(Role.admin, Role.hr)
employee_only = require_roles(Role.employee)

CAUGHT = service.ERRORS + (employee_service.EmployeeNotFound,)


def _http(exc: Exception) -> HTTPException:
    if isinstance(exc, employee_service.EmployeeNotFound):
        return HTTPException(status_code=404, detail="Employee record not found")
    if isinstance(exc, service.NotFound):
        return HTTPException(status_code=404, detail="Record not found")
    return HTTPException(status_code=400 if isinstance(exc, service.Invalid) else 409, detail=str(exc))


@router.get("/adjustments", response_model=AdjustmentListOut)
def list_adjustments(
    year: int = Query(ge=2000, le=2100),
    month: int = Query(ge=1, le=12),
    user: User = Depends(staff),
    db: Session = Depends(get_db),
):
    return service.list_adjustments(db, year, month)


@router.post("/adjustments", response_model=AdjustmentOut, status_code=201)
def add_adjustment(data: AdjustmentCreate, user: User = Depends(hr_only), db: Session = Depends(get_db)):
    try:
        return service.add_adjustment(db, user, data)
    except CAUGHT as exc:
        raise _http(exc)


@router.delete("/adjustments/{item_id}", status_code=204)
def delete_adjustment(item_id: int, user: User = Depends(hr_only), db: Session = Depends(get_db)):
    try:
        service.delete_adjustment(db, item_id)
    except CAUGHT as exc:
        raise _http(exc)


@router.get("/loans", response_model=LoanListOut)
def list_loans(user: User = Depends(staff), db: Session = Depends(get_db)):
    return service.list_loans(db)


@router.get("/loans/me", response_model=LoanListOut)
def my_loans(user: User = Depends(employee_only), db: Session = Depends(get_db)):
    try:
        return service.my_loans(db, user)
    except CAUGHT as exc:
        raise _http(exc)


@router.post("/loans", response_model=LoanOut, status_code=201)
def add_loan(data: LoanCreate, user: User = Depends(hr_only), db: Session = Depends(get_db)):
    try:
        return service.add_loan(db, user, data)
    except CAUGHT as exc:
        raise _http(exc)


@router.put("/loans/{loan_id}", response_model=LoanOut)
def change_installment(loan_id: int, data: InstallmentUpdate, user: User = Depends(hr_only), db: Session = Depends(get_db)):
    try:
        return service.change_installment(db, loan_id, data.installment)
    except CAUGHT as exc:
        raise _http(exc)


@router.post("/loans/{loan_id}/close", response_model=LoanOut)
def close_loan(loan_id: int, data: LoanClose, user: User = Depends(hr_only), db: Session = Depends(get_db)):
    try:
        return service.close_loan(db, loan_id, data.note)
    except CAUGHT as exc:
        raise _http(exc)
