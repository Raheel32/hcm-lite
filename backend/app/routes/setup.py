from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas.setup import SetupRequest, SetupStatus
from app.services import setup_service, throttle_service

router = APIRouter(prefix="/setup", tags=["Setup"])


@router.get("/status", response_model=SetupStatus)
def setup_status(db: Session = Depends(get_db)):
    return {"initialized": setup_service.is_initialized(db)}


@router.post("", status_code=status.HTTP_201_CREATED)
def first_run_setup(
    data: SetupRequest,
    request: Request,
    x_setup_token: str | None = Header(default=None, description="The one-time setup token (SETUP_TOKEN) from the server settings"),
    db: Session = Depends(get_db),
):
    ip = throttle_service.client_ip(request)
    try:
        throttle_service.check_setup(db, ip)
    except throttle_service.Throttled as exc:
        raise HTTPException(
            status_code=429,
            detail="Too many attempts. Please wait a few minutes and try again.",
            headers={"Retry-After": str(exc.retry_after)},
        )

    if not setup_service.verify_setup_token(x_setup_token):
        throttle_service.record_setup_failure(db, ip)
        raise HTTPException(status_code=403, detail="A valid setup token is required")

    try:
        company = setup_service.run_first_setup(db, data)
    except setup_service.SetupAlreadyDone:
        raise HTTPException(status_code=409, detail="Setup has already been completed")
    except setup_service.PasswordPolicyError as exc:
        raise HTTPException(status_code=422, detail=exc.message)
    return {"message": "Setup complete", "company": company.name, "admin_email": data.admin_email.lower()}
