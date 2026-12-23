from typing import Literal
from urllib.parse import parse_qs, urlsplit

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Words that must not appear in a production signing key (they mean it is a placeholder)
_WEAK_KEY_WORDS = ("changeme", "change-me", "secret", "password", "example", "default", "your", "paste")
_SAFE_SSL_MODES = {"require", "verify-ca", "verify-full"}


class Settings(BaseSettings):
    # "production" switches on strict checks (see check_production_safety below)
    APP_ENV: Literal["development", "test", "production"] = "development"

    DATABASE_URL: str
    SECRET_KEY: str
    TIMEZONE: str = "Asia/Karachi"

    # First-run setup: when set, POST /setup needs this value in the X-Setup-Token header.
    # In production it must be set until the system has been initialised.
    SETUP_TOKEN: str = ""

    # Sign-in protection. Failed attempts are counted in a sliding window of LOGIN_LOCKOUT_MINUTES.
    LOGIN_MAX_FAILED_PER_ACCOUNT_AND_IP: int = 5   # one person guessing one account from one place
    LOGIN_MAX_FAILED_PER_IP: int = 20              # one place trying many accounts
    LOGIN_MAX_FAILED_PER_ACCOUNT: int = 20         # many places trying one account
    LOGIN_LOCKOUT_MINUTES: int = 15

    # How many reverse proxies sit in front of the app (the log gives a hint after a sign-in). 0 means: ignore X-Forwarded-For,
    # because anyone can fake that header unless a proxy you control adds it.
    TRUSTED_PROXY_COUNT: int = Field(default=0, ge=0, le=5)

    # Browser addresses that may call this API from another site, separated by commas,
    # for example https://hr.example.com. Empty means none (fine when the web app shares the API's address).
    CORS_ORIGINS: str = ""

    # Interactive API pages (/docs, /redoc, /openapi.json). Not set: on, except in production.
    ENABLE_API_DOCS: bool | None = None

    # Must the Admin use two-step login? Not set: only in production.
    ADMIN_MFA_REQUIRED: bool | None = None

    # AI assistant: any OpenAI-compatible chat API that supports tool calling.
    # The key lives only in this backend environment, the browser never sees it.
    AI_API_KEY: str = ""
    AI_BASE_URL: str = "https://api.groq.com/openai/v1"
    AI_MODEL: str = ""
    AI_TIMEOUT_SECONDS: float = 15.0
    AI_RATE_LIMIT_PER_HOUR: int = 20  # 0 switches the limit off (never do that in production)

    # Emails for notifications, sent through Brevo (https://www.brevo.com). Without a key the app sends none.
    EMAIL_API_KEY: str = ""
    EMAIL_FROM: str = ""  # an address that is a verified sender in Brevo
    EMAIL_FROM_NAME: str = "HCM Lite"
    APP_URL: str = ""  # the web app's address, for the link in emails. Empty: the first of CORS_ORIGINS

    # hide_input_in_errors: a configuration error must never print the secret values it was given
    model_config = SettingsConfigDict(env_file=".env", hide_input_in_errors=True)

    @property
    def docs_enabled(self) -> bool:
        return self.APP_ENV != "production" if self.ENABLE_API_DOCS is None else self.ENABLE_API_DOCS

    @property
    def admin_mfa_required(self) -> bool:
        return self.APP_ENV == "production" if self.ADMIN_MFA_REQUIRED is None else self.ADMIN_MFA_REQUIRED

    @property
    def email_enabled(self) -> bool:
        return bool(self.EMAIL_API_KEY.strip() and self.EMAIL_FROM.strip())

    @property
    def web_address(self) -> str:
        return self.APP_URL.strip().rstrip("/") or (self.cors_origins[0] if self.cors_origins else "")

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip().rstrip("/") for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @model_validator(mode="after")
    def check_cors_origins(self):
        for origin in self.cors_origins:
            parts = urlsplit(origin)
            exact = parts.scheme in ("http", "https") and parts.hostname and "*" not in origin and "@" not in origin
            if not exact or origin != f"{parts.scheme}://{parts.netloc}":
                raise ValueError("CORS_ORIGINS must list exact addresses such as https://hr.example.com (no * and no path)")
            if self.APP_ENV == "production" and parts.scheme != "https":
                raise ValueError("CORS_ORIGINS must use https in production")
        return self

    @model_validator(mode="after")
    def check_production_safety(self):
        if self.SETUP_TOKEN and len(self.SETUP_TOKEN) < 16:
            raise ValueError("SETUP_TOKEN must be at least 16 characters")
        if self.APP_ENV != "production":
            return self

        problems = []
        key = self.SECRET_KEY
        if len(key) < 32:
            problems.append("SECRET_KEY must be at least 32 characters")
        if any(word in key.lower() for word in _WEAK_KEY_WORDS) or len(set(key)) < 10:
            problems.append("SECRET_KEY looks like a placeholder or is too repetitive (use a random value)")

        url = self.DATABASE_URL
        if not url.startswith(("postgresql://", "postgresql+", "postgres://")):
            problems.append("DATABASE_URL must be a PostgreSQL address")
        else:
            sslmode = parse_qs(urlsplit(url).query).get("sslmode", [""])[0]
            if sslmode not in _SAFE_SSL_MODES:
                problems.append("DATABASE_URL must include sslmode=require (or verify-full)")

        if self.AI_RATE_LIMIT_PER_HOUR <= 0:
            problems.append("AI_RATE_LIMIT_PER_HOUR must be above 0")
        if problems:
            raise ValueError("Unsafe production configuration: " + "; ".join(problems))
        return self


settings = Settings()
