import secrets
from datetime import datetime, timedelta, timezone

import jwt

from app.config import settings
from app.core.passwords import hash_password, verify_password  # noqa: F401  (re-exported: other code imports them from here)

ALGORITHM = "HS256"
ALLOWED_ALGORITHMS = [ALGORITHM]  # decoding accepts exactly this one, so "none" or a swapped algorithm is refused
ACCESS_TOKEN_EXPIRE_MINUTES = 60
ISSUER = "hcm-lite"
AUDIENCE = "hcm-lite-api"
TOKEN_TYPE = "access"
MFA_TOKEN_TYPE = "mfa"  # proves only that the password was right; opens nothing by itself
MFA_TOKEN_EXPIRE_MINUTES = 5
REQUIRED_CLAIMS = ["exp", "iat", "iss", "aud", "sub", "typ", "ver", "jti"]


def create_access_token(user_id: int, role: str, token_version: int = 0) -> str:
    """Create a signed login token that expires after 60 minutes.

    token_version is the user's current session number: changing or resetting a password raises it,
    which makes every token issued earlier stop working.
    """
    return _create_token(user_id, role, token_version, TOKEN_TYPE, ACCESS_TOKEN_EXPIRE_MINUTES)


def create_mfa_token(user_id: int, role: str, token_version: int = 0) -> str:
    """Handed out after a correct password when a code is still needed. Only the second step accepts it."""
    return _create_token(user_id, role, token_version, MFA_TOKEN_TYPE, MFA_TOKEN_EXPIRE_MINUTES)


def _create_token(user_id: int, role: str, token_version: int, token_type: str, minutes: int) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "iss": ISSUER,
        "aud": AUDIENCE,
        "sub": str(user_id),
        "role": role,  # for information only: the server always reads the real role from the database
        "typ": token_type,
        "ver": token_version,
        "jti": secrets.token_hex(8),
        "iat": now,
        "exp": now + timedelta(minutes=minutes),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=ALGORITHM)


def decode_access_token(token: str):
    """Return the token's data, or None if it is fake, expired, tampered with, or not an access token for this app."""
    return _decode_token(token, TOKEN_TYPE)


def decode_mfa_token(token: str):
    return _decode_token(token, MFA_TOKEN_TYPE)


def _decode_token(token: str, token_type: str):
    try:
        payload = jwt.decode(
            token,
            settings.SECRET_KEY,
            algorithms=ALLOWED_ALGORITHMS,
            audience=AUDIENCE,
            issuer=ISSUER,
            leeway=5,  # seconds of allowed clock difference
            options={"require": REQUIRED_CLAIMS},
        )
    except jwt.PyJWTError:
        return None
    if payload.get("typ") != token_type or not isinstance(payload.get("ver"), int):
        return None
    return payload


# No look-alike characters (0/O, 1/l/I) so the password is easy to read out loud
_TEMP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"


def generate_temp_password(length: int = 12) -> str:
    """Random password with at least one uppercase letter, one lowercase letter and one digit."""
    while True:
        password = "".join(secrets.choice(_TEMP_ALPHABET) for _ in range(length))
        if (
            any(c.isupper() for c in password)
            and any(c.islower() for c in password)
            and any(c.isdigit() for c in password)
        ):
            return password
