from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.models.security import UserSecurity


def current_version(db: Session, user_id: int) -> int:
    """The user's session number (0 if they never had one). Read straight from the database every time."""
    version = db.query(UserSecurity.token_version).filter(UserSecurity.user_id == user_id).scalar()
    return version or 0


def revoke_sessions(db: Session, user_id: int) -> int:
    """End every login token issued so far for this user, by raising their session number.
    Not committed here: the caller commits, so this happens together with the change that caused it.
    Returns the new number, which the caller can put into a fresh token."""
    now = datetime.now(timezone.utc)
    updated = (
        db.query(UserSecurity)
        .filter(UserSecurity.user_id == user_id)
        .update(
            {UserSecurity.token_version: UserSecurity.token_version + 1, UserSecurity.changed_at: now},
            synchronize_session=False,
        )
    )
    if updated == 0:
        db.add(UserSecurity(user_id=user_id, token_version=1, changed_at=now))
    db.flush()
    return current_version(db, user_id)
