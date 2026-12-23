from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core.deps import require_roles
from app.core.files import BadFile
from app.database import get_db
from app.models.user import Role, User
from app.schemas.documents import DocumentCreate, DocumentListOut, DocumentOut
from app.services import document_service as service
from app.services import employee_service

router = APIRouter(tags=["Employee documents"])

hr_only = require_roles(Role.hr)
staff = require_roles(Role.admin, Role.hr)
employee_only = require_roles(Role.employee)
anyone = require_roles(Role.admin, Role.hr, Role.employee)


@router.get("/documents/me", response_model=DocumentListOut)
def my_documents(user: User = Depends(employee_only), db: Session = Depends(get_db)):
    try:
        return service.list_mine(db, user)
    except employee_service.EmployeeNotFound:
        raise HTTPException(status_code=404, detail="Employee record not found")


@router.get("/employees/{employee_id}/documents", response_model=DocumentListOut)
def employee_documents(employee_id: int, user: User = Depends(staff), db: Session = Depends(get_db)):
    try:
        return service.list_for(db, employee_id)
    except employee_service.EmployeeNotFound:
        raise HTTPException(status_code=404, detail="Employee not found")


@router.post("/employees/{employee_id}/documents", response_model=DocumentOut, status_code=201)
def add_document(employee_id: int, data: DocumentCreate, user: User = Depends(hr_only), db: Session = Depends(get_db)):
    try:
        return service.add(db, user, employee_id, data.kind, data.title, data.content)
    except employee_service.EmployeeNotFound:
        raise HTTPException(status_code=404, detail="Employee not found")
    except BadFile as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except service.TooMany:
        raise HTTPException(status_code=409, detail=f"An employee can have {service.MAX_FILES} documents. Delete one first.")


@router.get("/documents/{document_id}/file", response_class=Response)
def document_file(document_id: int, user: User = Depends(anyone), db: Session = Depends(get_db)):
    try:
        content, content_type, filename = service.download(db, user, document_id)
    except service.NotFound:
        raise HTTPException(status_code=404, detail="Document not found")
    # Always a download, never a page of ours: a file must not be able to run anything here
    return Response(content=content, media_type=content_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.delete("/documents/{document_id}", status_code=204)
def delete_document(document_id: int, user: User = Depends(hr_only), db: Session = Depends(get_db)):
    try:
        service.delete(db, user, document_id)
    except service.NotFound:
        raise HTTPException(status_code=404, detail="Document not found")
