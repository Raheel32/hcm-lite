from datetime import date, datetime, time
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class SettingsBase(BaseModel):
    office_start: time
    grace_minutes: int = Field(ge=0, le=120)
    half_day_hours: float = Field(gt=0, le=12)
    weekend_days: list[int]
    office_lat: float | None = Field(default=None, ge=-90, le=90)
    office_lng: float | None = Field(default=None, ge=-180, le=180)
    radius_m: int = Field(ge=10, le=5000)

    @field_validator("weekend_days")
    @classmethod
    def check_weekend_days(cls, v):
        if any(d < 0 or d > 6 for d in v):
            raise ValueError("weekend_days must be numbers from 0 (Monday) to 6 (Sunday)")
        if len(set(v)) != len(v):
            raise ValueError("weekend_days must not repeat a day")
        if len(v) > 3:
            raise ValueError("weekend_days can have at most 3 days")
        return sorted(v)

    @model_validator(mode="after")
    def check_location_pair(self):
        if (self.office_lat is None) != (self.office_lng is None):
            raise ValueError("office_lat and office_lng must be set together")
        return self


class SettingsUpdate(SettingsBase):
    pass


class SettingsOut(SettingsBase):
    model_config = ConfigDict(from_attributes=True)
    updated_at: datetime | None = None


class AiSettingsIn(BaseModel):
    share_employee_names: bool


class AiSettingsOut(AiSettingsIn):
    pass


class CameraSettingsIn(BaseModel):
    ask_for_photo: bool


class EmailOverviewOut(BaseModel):
    enabled: bool
    sender: str | None
    web_address: str | None
    waiting: int
    sent: int
    failed: int
    last_problem: str | None


class EmailTestOut(BaseModel):
    ok: bool
    message: str


# ---------- payroll rules ----------

class LatePenalty(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    late_penalty_enabled: bool
    lates_per_penalty: int = Field(ge=1, le=31)
    penalty_days: Literal[0.5, 1.0]


class TaxBand(BaseModel):
    up_to: float | None = Field(default=None, ge=1, le=1_000_000_000)  # yearly income; empty in the last band
    rate: float = Field(ge=0, le=100)  # percent

    @field_validator("up_to", "rate")
    @classmethod
    def two_decimals(cls, v):
        return None if v is None else round(v, 2)


class TaxTableIn(BaseModel):
    year: int = Field(ge=2000, le=2100)
    month: int = Field(ge=1, le=12)
    bands: list[TaxBand] = Field(min_length=1, max_length=15)

    @model_validator(mode="after")
    def check_bands(self):
        limits = [band.up_to for band in self.bands]
        if limits[-1] is not None or None in limits[:-1]:
            raise ValueError("Only the last band has no upper limit")
        if any(b <= a for a, b in zip(limits, limits[1:-1])):
            raise ValueError("Each limit must be higher than the one before it")
        return self


class TaxBandOut(BaseModel):
    from_amount: float
    up_to: float | None
    rate: float
    base_tax: float


class TaxTableOut(BaseModel):
    id: int | None
    starts_on: date | None
    bands: list[TaxBandOut]


class TaxTableListOut(BaseModel):
    items: list[TaxTableOut]
    standard: TaxTableOut  # the table from the brief, used for months before the first saved table
    current_id: int | None
