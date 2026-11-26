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

    # How many reverse proxies sit in front of the app (Render = 1). 0 means: ignore X-Forwarded-For,
    # because anyone can fake that header unless a proxy you control adds it.
    TRUSTED_PROXY_COUNT: int = Field(default=0, ge=0, le=5)

    # AI assistant: any OpenAI-compatible chat API that supports tool calling.
    # The key lives only in this backend environment, the browser never sees it.
    AI_API_KEY: str = ""
    AI_BASE_URL: str = "https://api.groq.com/openai/v1"
    AI_MODEL: str = ""
    AI_TIMEOUT_SECONDS: float = 15.0
    AI_RATE_LIMIT_PER_HOUR: int = 20  # 0 switches the limit off (never do that in production)

    # hide_input_in_errors: a configuration error must never print the secret values it was given
    model_config = SettingsConfigDict(env_file=".env", hide_input_in_errors=True)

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
