from pydantic import BaseModel, EmailStr, Field


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class TokenResponse(BaseModel):
    """Either a login token, or (mfa_required) a short-lived token for the second step."""

    access_token: str | None = None
    token_type: str = "bearer"
    role: str
    must_change_password: bool
    mfa_required: bool = False
    mfa_token: str | None = None


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=12, max_length=128)


class UserOut(BaseModel):
    id: int
    email: EmailStr
    role: str
    must_change_password: bool
    mfa_setup_required: bool = False  # this Admin must turn on two-step login first


class PasswordChangedOut(BaseModel):
    message: str
    access_token: str  # a fresh token: the old one was ended by the password change
    token_type: str = "bearer"


# ---------- two-step login ----------

class MfaLogin(BaseModel):
    mfa_token: str = Field(min_length=1, max_length=2000)
    code: str = Field(min_length=6, max_length=20)


class MfaPassword(BaseModel):
    password: str = Field(min_length=1, max_length=128)


class MfaCode(BaseModel):
    code: str = Field(min_length=6, max_length=20)


class MfaOff(MfaPassword, MfaCode):
    pass


class MfaStatusOut(BaseModel):
    enabled: bool
    recovery_codes_left: int


class MfaSetupOut(BaseModel):
    secret: str
    qr_svg: str


class RecoveryCodesOut(BaseModel):
    recovery_codes: list[str]  # shown once: only hashes are kept


class MfaOnOut(RecoveryCodesOut):
    access_token: str
