"""Keeps employee names away from the AI provider, unless the Admin allows sharing them.

Before anything is sent, each name becomes a label such as PERSON_1. When the answer comes back, the labels
become names again, so the person asking sees a normal answer. The labels are made fresh for every request.

Not covered: a nickname or half a name that someone types themselves. Employee codes, departments and numbers are sent.
"""
import json
import re

from sqlalchemy.orm import Session

from app.models.ai import AiSettings
from app.models.employee import Employee
from app.services import audit_service as audit

LABEL = re.compile(r"\bPERSON_(\d+)\b", re.IGNORECASE)
NOTE = (
    "\nPeople's names are replaced by labels such as PERSON_1. Use each label exactly as written, "
    "also when you pass a name to a tool, and never comment on the labels."
)


# ---------- the Admin's choice (one row, id 1; no row means names are not shared) ----------

def shares_names(db: Session) -> bool:
    return bool(db.query(AiSettings.share_employee_names).filter(AiSettings.id == 1).scalar())


def update_settings(db: Session, share_employee_names: bool) -> bool:
    row = db.get(AiSettings, 1)
    before = bool(row and row.share_employee_names)
    if row is None:
        row = AiSettings(id=1)
        db.add(row)
    row.share_employee_names = share_employee_names
    audit.record_update(
        db, "ai_settings", 1, "Changed what is shared with the AI service",
        {"share_employee_names": before}, {"share_employee_names": share_employee_names},
    )
    db.commit()
    return share_employee_names


# ---------- hiding and restoring ----------

class NameShield:
    """One per AI request. With sharing allowed it changes nothing."""

    def __init__(self, db: Session):
        self.active = not shares_names(db)
        self._labels: dict[str, str] = {}  # lower-case name -> label
        self._names: list[str] = []        # label number - 1 -> the name to show
        self._pattern = None
        if self.active:
            known = {" ".join(name.split()) for (name,) in db.query(Employee.full_name).all()}
            longest_first = sorted((n for n in known if n), key=len, reverse=True)
            if longest_first:
                any_name = "|".join(r"\s+".join(map(re.escape, name.split())) for name in longest_first)
                self._pattern = re.compile(rf"(?<!\w)(?:{any_name})(?!\w)", re.IGNORECASE)

    def _label(self, name: str) -> str:
        key = " ".join(name.split()).lower()
        if key not in self._labels:
            self._names.append(name)
            self._labels[key] = f"PERSON_{len(self._names)}"
        return self._labels[key]

    def hide(self, text: str) -> str:
        """Replace every full employee name inside a text."""
        if self._pattern is None:
            return text
        return self._pattern.sub(lambda match: self._label(match.group(0)), text)

    def hide_in(self, data):
        """The same for a tool result or dashboard data, at any depth. A "full_name" is always hidden."""
        if not self.active:
            return data
        if isinstance(data, dict):
            return {
                key: self._label(value) if key == "full_name" and isinstance(value, str) else self.hide_in(value)
                for key, value in data.items()
            }
        if isinstance(data, (list, tuple)):
            return [self.hide_in(item) for item in data]
        return self.hide(data) if isinstance(data, str) else data

    def restore(self, text: str, inside_json: bool = False) -> str:
        """Only labels made in this request become names, so an invented label reveals nobody."""
        def name(match):
            index = int(match.group(1)) - 1
            if not 0 <= index < len(self._names):
                return match.group(0)
            return json.dumps(self._names[index])[1:-1] if inside_json else self._names[index]

        return LABEL.sub(name, text) if self.active else text
