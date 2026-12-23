"""Contracts, ID copies and other files of an employee. HR adds and deletes them; HR, the Admin and that employee can open them."""
import re

from sqlalchemy.orm import Session, joinedload

from app.core import clock, files
from app.models.files import EmployeeDocument
from app.models.user import Role, User
from app.services import audit_service as audit
from app.services import employee_service
from app.services import notification_service as notifications

MAX_BYTES = 2_000_000
MAX_FILES = 20
KINDS = {"contract": "Contract", "id_card": "ID card", "certificate": "Certificate", "other": "Other"}


class NotFound(Exception):
    pass


class TooMany(Exception):
    pass


def _out(doc: EmployeeDocument) -> dict:
    return {"id": doc.id, "kind": doc.kind, "title": doc.title, "content_type": doc.content_type, "size": doc.size,
            "uploaded_by": doc.uploaded_by.email, "created_at": clock.to_local(doc.created_at)}


def _list(db: Session, employee_id: int) -> dict:
    docs = db.query(EmployeeDocument).options(joinedload(EmployeeDocument.uploaded_by)).filter(EmployeeDocument.employee_id == employee_id)
    return {"items": [_out(doc) for doc in docs.order_by(EmployeeDocument.id.desc())]}


def list_for(db: Session, employee_id: int) -> dict:
    return _list(db, employee_service.get_employee(db, employee_id).id)


def list_mine(db: Session, user: User) -> dict:
    return _list(db, employee_service.get_employee_by_user(db, user.id).id)


def add(db: Session, user: User, employee_id: int, kind: str, title: str, content: str) -> dict:
    employee = employee_service.get_employee(db, employee_id)
    data = files.from_base64(content, MAX_BYTES, "The file")
    content_type, _ = files.document_type(data)
    if db.query(EmployeeDocument.id).filter(EmployeeDocument.employee_id == employee.id).count() >= MAX_FILES:
        raise TooMany()
    doc = EmployeeDocument(employee_id=employee.id, kind=kind, title=title, content_type=content_type, size=len(data), content=data, uploaded_by_id=user.id)
    db.add(doc)
    db.flush()
    audit.record(db, "document.add", "document", doc.id, f"Added the document {title} of {employee.full_name} ({employee.employee_code})",
                 after={"kind": kind, "title": title, "size": len(data)})
    if employee.user.is_active:
        notifications.notify(db, employee.user_id, "document.added", "New document", f"HR added the document “{title}” to your file.",
                             entity_type="document", entity_id=doc.id)
    db.commit()
    db.refresh(doc)
    return _out(doc)


def _load(db: Session, user: User, document_id: int) -> EmployeeDocument:
    doc = db.get(EmployeeDocument, document_id)
    if doc is None:
        raise NotFound()
    if user.role == Role.employee and doc.employee.user_id != user.id:
        raise NotFound()  # someone else's document looks exactly like a missing one
    return doc


def download(db: Session, user: User, document_id: int) -> tuple[bytes, str, str]:
    """The content, its type, and a file name with plain letters only."""
    doc = _load(db, user, document_id)
    data = doc.content
    if user.role != Role.employee:  # ID copies are sensitive: it stays visible who opened them
        audit.record(db, "document.open", "document", doc.id, f"Opened the document {doc.title} of {doc.employee.full_name} ({doc.employee.employee_code})")
        db.commit()
    ending = files.document_type(data)[1]
    name = re.sub(r"[^A-Za-z0-9]+", "-", doc.title).strip("-").lower() or doc.kind
    return data, doc.content_type, f"{doc.employee.employee_code}-{name}{ending}"


def delete(db: Session, user: User, document_id: int) -> None:
    doc = _load(db, user, document_id)
    audit.record(db, "document.delete", "document", doc.id, f"Deleted the document {doc.title} of {doc.employee.full_name} ({doc.employee.employee_code})",
                 before={"kind": doc.kind, "title": doc.title, "size": doc.size})
    db.delete(doc)
    db.commit()
