from datetime import date
from typing import Literal

from pydantic import BaseModel


class PersonBrief(BaseModel):
    id: int
    employee_code: str
    full_name: str
    department: str
    designation: str


class AbsenceWarning(BaseModel):
    employee: PersonBrief
    kind: Literal["no_check_in", "streak", "many", "weekday", "days_off", "late"]
    severity: Literal["high", "medium"]
    text: str


class RiskReason(BaseModel):
    points: int
    text: str


class AttritionRisk(BaseModel):
    employee: PersonBrief
    score: int  # 0 to 100
    level: Literal["low", "medium", "high"]
    reasons: list[RiskReason]


class InsightsOut(BaseModel):
    as_of: date
    window_days: int
    risk_days: int
    min_working_days: int
    warnings: list[AbsenceWarning]
    risks: list[AttritionRisk]
    not_enough_data: list[PersonBrief]
