from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class DocumentCreate(BaseModel):
    kind: Literal["contract", "id_card", "certificate", "other"]
    title: str = Field(min_length=2, max_length=100)
    content: str = Field(max_length=2_800_000)  # the file as base64, up to 2 MB

    @field_validator("title")
    @classmethod
    def clean_title(cls, v):
        v = " ".join(v.split())
        if len(v) < 2:
            raise ValueError("Title must be at least 2 characters")
        return v


class DocumentOut(BaseModel):
    id: int
    kind: str
    title: str
    content_type: str
    size: int
    uploaded_by: str
    created_at: datetime


class DocumentListOut(BaseModel):
    items: list[DocumentOut]
