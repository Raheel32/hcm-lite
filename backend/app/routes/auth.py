from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core.deps import get_token_user
from app.core.security import create_access_token, create_mfa_token
from app.database import get_db
from app.models.user import User
from app.schemas.auth import (
    ChangePasswordRequest,
    LoginRequest,
    PasswordChangedOut,
    TokenResponse,
    UserOut,
)
from app.services import auth_service, mfa_service, session_service, throttle_service

router = APIRouter(prefix="/auth", tags=["Auth"])


def too_many_attempts(exc: throttle_service.Throttled) -> HTTPException:
    # The same words whether or not the account exists, so this reveals nothing
    return HTTPException(
        status_code=429,
        detail="Too many attempts. Please wait a few minutes and try again.",
        headers={"Retry-After": str(exc.retry_after)},
    )


def signed_in(db: Session, user: User) -> TokenResponse:
    return TokenResponse(
        access_token=create_access_token(user.id, user.role.value, session_service.current_version(db, user.id)),
        role=user.role.value,
        must_change_password=user.must_change_password,
    )


@router.post("/login", response_model=TokenResponse)
def login(data: LoginRequest, request: Request, db: Session = Depends(get_db)):
    ip = throttle_service.client_ip(request)
    try:
        throttle_service.check_login(db, ip, data.email)
    except throttle_service.Throttled as exc:
        raise too_many_attempts(exc)

    try:
        user = auth_service.authenticate(db, data.email, data.password)
    except auth_service.InvalidCredentials:
        throttle_service.record_login_failure(db, ip, data.email)
        raise HTTPException(status_code=401, detail="Invalid email or password")
    except auth_service.AccountDisabled:
        raise HTTPException(status_code=403, detail="This account has been deactivated")

    throttle_service.clear_login_failures(db, ip, data.email)
    if mfa_service.is_on(db, user):  # the password alone opens nothing: POST /auth/mfa/login finishes the sign-in
        return TokenResponse(
            role=user.role.value,
            must_change_password=user.must_change_password,
            mfa_required=True,
            mfa_token=create_mfa_token(user.id, user.role.value, session_service.current_version(db, user.id)),
        )
    return signed_in(db, user)


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_token_user), db: Session = Depends(get_db)):
    return UserOut(
        id=user.id,
        email=user.email,
        role=user.role.value,
        must_change_password=user.must_change_password,
        mfa_setup_required=mfa_service.setup_required(db, user),
    )


@router.post("/change-password", response_model=PasswordChangedOut)
def change_password(
    data: ChangePasswordRequest,
    request: Request,
    user: User = Depends(get_token_user),
    db: Session = Depends(get_db),
):
    ip = throttle_service.client_ip(request)
    try:
        throttle_service.check_password_change(db, ip, user.id)
    except throttle_service.Throttled as exc:
        raise too_many_attempts(exc)

    try:
        version = auth_service.change_password(db, user, data.current_password, data.new_password)
    except auth_service.WrongCurrentPassword:
        throttle_service.record_password_failure(db, ip, user.id)
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    except auth_service.SamePassword:
        raise HTTPException(status_code=400, detail="New password must be different from the current one")
    except auth_service.PasswordPolicyError as exc:
        raise HTTPException(status_code=422, detail=exc.message)

    throttle_service.clear_password_failures(db, ip, user.id)
    # The password change ended every earlier token, including the one used for this request,
    # so the response carries a fresh one and the person stays signed in.
    return PasswordChangedOut(
        message="Password changed",
        access_token=create_access_token(user.id, user.role.value, version),
    )
