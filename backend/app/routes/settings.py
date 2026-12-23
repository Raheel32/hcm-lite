from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.deps import require_roles
from app.database import get_db
from app.models.user import Role, User
from app.schemas.settings import (
    AiSettingsIn, AiSettingsOut, LatePenalty, SettingsOut, SettingsUpdate, TaxTableIn, TaxTableListOut, TaxTableOut,
)
from app.services import ai_privacy, pay_settings_service, settings_service

router = APIRouter(prefix="/settings", tags=["Company settings"])


@router.get("", response_model=SettingsOut)
def read_settings(
    user: User = Depends(require_roles(Role.admin, Role.hr)),
    db: Session = Depends(get_db),
):
    try:
        return settings_service.get_settings(db)
    except settings_service.NotInitialized:
        raise HTTPException(status_code=409, detail="Complete first-run setup first")


@router.put("", response_model=SettingsOut)
def update_settings(
    data: SettingsUpdate,
    user: User = Depends(require_roles(Role.admin)),
    db: Session = Depends(get_db),
):
    try:
        return settings_service.update_settings(db, data)
    except settings_service.NotInitialized:
        raise HTTPException(status_code=409, detail="Complete first-run setup first")


@router.get("/ai", response_model=AiSettingsOut)
def read_ai_settings(user: User = Depends(require_roles(Role.admin, Role.hr)), db: Session = Depends(get_db)):
    return {"share_employee_names": ai_privacy.shares_names(db)}


@router.put("/ai", response_model=AiSettingsOut)
def update_ai_settings(data: AiSettingsIn, user: User = Depends(require_roles(Role.admin)), db: Session = Depends(get_db)):
    return {"share_employee_names": ai_privacy.update_settings(db, data.share_employee_names)}


# ---------- payroll rules ----------

staff = require_roles(Role.admin, Role.hr)
admin_only = require_roles(Role.admin)


@router.get("/late-penalty", response_model=LatePenalty)
def read_late_penalty(user: User = Depends(staff), db: Session = Depends(get_db)):
    return pay_settings_service.late_rule(db)


@router.put("/late-penalty", response_model=LatePenalty)
def update_late_penalty(data: LatePenalty, user: User = Depends(admin_only), db: Session = Depends(get_db)):
    return pay_settings_service.update_late_rule(db, data.late_penalty_enabled, data.lates_per_penalty, data.penalty_days)


@router.get("/tax-tables", response_model=TaxTableListOut)
def read_tax_tables(user: User = Depends(staff), db: Session = Depends(get_db)):
    return pay_settings_service.list_tables(db)


def _save_table(db: Session, table_id: int | None, data: TaxTableIn) -> dict:
    try:
        return pay_settings_service.save_table(db, table_id, date(data.year, data.month, 1), [band.model_dump() for band in data.bands])
    except pay_settings_service.TableNotFound:
        raise HTTPException(status_code=404, detail="Tax table not found")
    except pay_settings_service.MonthTaken:
        raise HTTPException(status_code=409, detail="A tax table already starts in this month. Edit that one instead.")


@router.post("/tax-tables", response_model=TaxTableOut, status_code=201)
def add_tax_table(data: TaxTableIn, user: User = Depends(admin_only), db: Session = Depends(get_db)):
    return _save_table(db, None, data)


@router.put("/tax-tables/{table_id}", response_model=TaxTableOut)
def update_tax_table(table_id: int, data: TaxTableIn, user: User = Depends(admin_only), db: Session = Depends(get_db)):
    return _save_table(db, table_id, data)


@router.delete("/tax-tables/{table_id}", status_code=204)
def delete_tax_table(table_id: int, user: User = Depends(admin_only), db: Session = Depends(get_db)):
    try:
        pay_settings_service.delete_table(db, table_id)
    except pay_settings_service.TableNotFound:
        raise HTTPException(status_code=404, detail="Tax table not found")
