from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core.deps import get_token_user
from app.core.security import create_access_token, decode_mfa_token
from app.database import get_db
from app.models.user import Role, User
from app.routes.auth import signed_in, too_many_attempts
from app.schemas.auth import (
    MfaCode,
    MfaLogin,
    MfaOff,
    MfaOnOut,
    MfaPassword,
    MfaSetupOut,
    MfaStatusOut,
    PasswordChangedOut,
    RecoveryCodesOut,
    TokenResponse,
)
from app.services import mfa_service as service
from app.services import session_service, throttle_service

router = APIRouter(prefix="/auth/mfa", tags=["Two-step login (Admin)"])


def admin_token(user: User = Depends(get_token_user)) -> User:
    """Works before two-step login is set up, but not with a temporary password."""
    if user.must_change_password:
        raise HTTPException(status_code=403, detail="Password change required")
    if user.role != Role.admin:
        raise HTTPException(status_code=403, detail="You do not have permission to do this")
    return user


class _Guard:
    """Counts wrong passwords and codes, so neither can be guessed."""

    def __init__(self, request: Request, db: Session, user_id: int):
        self.db, self.user_id, self.ip = db, user_id, throttle_service.client_ip(request)

    def run(self, action):
        try:
            throttle_service.check_password_change(self.db, self.ip, self.user_id)
            throttle_service.check_mfa(self.db, self.ip, self.user_id)
        except throttle_service.Throttled as exc:
            raise too_many_attempts(exc)
        try:
            result = action()
        except service.WrongPassword:
            self.db.rollback()
            throttle_service.record_password_failure(self.db, self.ip, self.user_id)
            raise HTTPException(status_code=400, detail="The password is incorrect")
        except service.WrongCode:
            self.db.rollback()
            throttle_service.record_mfa_failure(self.db, self.ip, self.user_id)
            raise HTTPException(status_code=400, detail="That code is not right, or it was already used. Wait for the next one and try again.")
        except service.AlreadyOn:
            raise HTTPException(status_code=409, detail="Two-step login is already on")
        except service.NotOn:
            raise HTTPException(status_code=409, detail="Two-step login is not on")
        throttle_service.clear_mfa_failures(self.db, self.ip, self.user_id)
        return result


def _fresh_token(user: User, version: int) -> str:
    return create_access_token(user.id, user.role.value, version)


# ---------- the second step of signing in ----------

@router.post("/login", response_model=TokenResponse)
def finish_login(data: MfaLogin, request: Request, db: Session = Depends(get_db)):
    payload = decode_mfa_token(data.mfa_token)
    user = db.get(User, int(payload["sub"])) if payload else None
    if user is None or not user.is_active or payload["ver"] != session_service.current_version(db, user.id):
        raise HTTPException(status_code=401, detail="This sign-in took too long. Please start again.")
    _Guard(request, db, user.id).run(lambda: service.check_login_code(db, user, data.code))
    return signed_in(db, user)


# ---------- managing it, for the signed-in Admin ----------

@router.get("", response_model=MfaStatusOut)
def status(user: User = Depends(admin_token), db: Session = Depends(get_db)):
    on = service.is_on(db, user)
    return {"enabled": on, "recovery_codes_left": service.recovery_codes_left(db, user.id) if on else 0}


@router.post("/setup", response_model=MfaSetupOut)
def begin(data: MfaPassword, request: Request, user: User = Depends(admin_token), db: Session = Depends(get_db)):
    return _Guard(request, db, user.id).run(lambda: service.begin(db, user, data.password))


@router.post("/enable", response_model=MfaOnOut)
def turn_on(data: MfaCode, request: Request, user: User = Depends(admin_token), db: Session = Depends(get_db)):
    codes, version = _Guard(request, db, user.id).run(lambda: service.turn_on(db, user, data.code))
    return {"recovery_codes": codes, "access_token": _fresh_token(user, version)}


@router.post("/recovery-codes", response_model=RecoveryCodesOut)
def renew_recovery_codes(data: MfaCode, request: Request, user: User = Depends(admin_token), db: Session = Depends(get_db)):
    return {"recovery_codes": _Guard(request, db, user.id).run(lambda: service.new_recovery_codes(db, user, data.code))}


@router.post("/disable", response_model=PasswordChangedOut)
def turn_off(data: MfaOff, request: Request, user: User = Depends(admin_token), db: Session = Depends(get_db)):
    version = _Guard(request, db, user.id).run(lambda: service.turn_off(db, user, data.password, data.code))
    return {"message": "Two-step login is off", "access_token": _fresh_token(user, version)}
