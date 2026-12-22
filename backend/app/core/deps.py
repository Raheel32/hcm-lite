from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from app.models.user import User, Role
from app.services import mfa_service, session_service
from app.core.security import decode_access_token
from app.database import get_db

bearer_scheme = HTTPBearer(auto_error=False)


def _unauthorized(detail: str = "Not authenticated") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_token_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    """Valid token + active user. Used by routes that must work even before the password is changed."""
    if credentials is None:
        raise _unauthorized()
    payload = decode_access_token(credentials.credentials)
    if payload is None:
        raise _unauthorized("Invalid or expired token")
    try:
        user_id = int(payload["sub"])
    except (KeyError, ValueError):
        raise _unauthorized("Invalid token")
    user = db.get(User, user_id)
    if user is None or not user.is_active:
        raise _unauthorized("User not found or deactivated")
    if payload["ver"] != session_service.current_version(db, user.id):
        raise _unauthorized("Your session has ended. Please sign in again.")  # password changed or reset, or login ended
    # Remember who is calling on this request's database session, so the audit log knows the actor
    db.info["actor"] = {"id": user.id, "email": user.email, "role": user.role.value}
    return user


def get_current_user(user: User = Depends(get_token_user), db: Session = Depends(get_db)) -> User:
    """The normal guard: blocks users who still have a temporary password, and an Admin who must set up two-step login."""
    if user.must_change_password:
        raise HTTPException(status_code=403, detail="Password change required")
    if mfa_service.setup_required(db, user):
        raise HTTPException(status_code=403, detail="Two-step login setup required")
    return user

def require_roles(*allowed: Role):
    """Use as: Depends(require_roles(Role.admin)) or Depends(require_roles(Role.admin, Role.hr))."""

    def checker(user: User = Depends(get_current_user)) -> User:
        if user.role not in allowed:
            raise HTTPException(status_code=403, detail="You do not have permission to do this")
        return user

    return checker