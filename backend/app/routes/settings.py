from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.deps import require_roles
from app.database import get_db
from app.models.user import Role, User
from app.schemas.settings import (
    AiSettingsIn, AiSettingsOut, CameraSettingsIn, EmailOverviewOut, EmailTestOut, LatePenalty, SettingsOut, SettingsUpdate, TaxTableIn, TaxTableListOut, TaxTableOut,
)
from app.services import ai_privacy, email_service, pay_settings_service, photo_service, settings_service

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


# ---------- photo at check-in, and emails ----------

@router.get("/camera", response_model=CameraSettingsIn)
def read_camera_settings(user: User = Depends(require_roles(Role.admin, Role.hr)), db: Session = Depends(get_db)):
    return {"ask_for_photo": photo_service.asks_for_photo(db)}


@router.put("/camera", response_model=CameraSettingsIn)
def update_camera_settings(data: CameraSettingsIn, user: User = Depends(require_roles(Role.admin)), db: Session = Depends(get_db)):
    return {"ask_for_photo": photo_service.update_settings(db, data.ask_for_photo)}


@router.get("/email", response_model=EmailOverviewOut)
def read_email_overview(user: User = Depends(require_roles(Role.admin)), db: Session = Depends(get_db)):
    return email_service.overview(db)


@router.post("/email/test", response_model=EmailTestOut)
def send_test_email(user: User = Depends(require_roles(Role.admin))):
    return email_service.send_test(user)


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
