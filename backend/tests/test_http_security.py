"""Security headers, the CORS allow-list and the API docs switch."""
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings
from app.main import create_app

PRODUCTION = {
    "APP_ENV": "production",
    "DATABASE_URL": "postgresql://u:p@db.internal/hcm?sslmode=require",
    "SECRET_KEY": "f3a91c7be2d84056a1f09e6b7c2d5e8f4b6a0c1d",
    "SETUP_TOKEN": "a-long-setup-token",
}


def config(**values):
    return Settings(_env_file=None, **{"DATABASE_URL": "sqlite://", "SECRET_KEY": "x", **values})


def web(**values):
    return TestClient(create_app(config(**values)))  # no "with": the startup code would open the real database


# ---------- headers ----------

@pytest.mark.parametrize("path", ["/health", "/no-such-page", "/payroll/payslips/me"])
def test_every_answer_carries_the_security_headers(client, path):
    headers = client.get(path).headers
    assert headers["x-content-type-options"] == "nosniff"
    assert headers["x-frame-options"] == "DENY"
    assert headers["referrer-policy"] == "no-referrer"
    assert headers["cache-control"] == "no-store"
    assert "default-src 'none'" in headers["content-security-policy"]
    assert "strict-transport-security" not in headers  # development runs on plain http


def test_https_is_enforced_only_in_production():
    headers = web(**PRODUCTION).get("/health").headers
    assert headers["strict-transport-security"].startswith("max-age=31536000")


def test_the_docs_page_may_load_its_scripts_but_nothing_else_is_relaxed():
    page = web().get("/docs")
    assert page.status_code == 200
    assert "content-security-policy" not in page.headers
    assert page.headers["x-frame-options"] == "DENY"


# ---------- docs ----------

@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
def test_the_api_docs_are_hidden_in_production(path):
    assert web().get(path).status_code == 200
    assert web(**PRODUCTION).get(path).status_code == 404
    assert web(**PRODUCTION, ENABLE_API_DOCS=True).get(path).status_code == 200
    assert web(ENABLE_API_DOCS=False).get(path).status_code == 404


# ---------- CORS ----------

ASK = {"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type"}


def test_no_other_site_may_call_the_api_by_default():
    answer = web().get("/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in answer.headers


def test_only_listed_addresses_may_call_the_api():
    site = web(CORS_ORIGINS="https://hr.example.com, http://localhost:5173/")
    for origin in ("https://hr.example.com", "http://localhost:5173"):
        answer = site.options("/auth/login", headers={"Origin": origin, **ASK})
        assert answer.status_code == 200
        assert answer.headers["access-control-allow-origin"] == origin
        assert "access-control-allow-credentials" not in answer.headers
        assert answer.headers["x-content-type-options"] == "nosniff"
    for origin in ("https://evil.example", "https://hr.example.com.evil.example", "http://hr.example.com", "null"):
        answer = site.options("/auth/login", headers={"Origin": origin, **ASK})
        assert answer.status_code == 400
        assert "access-control-allow-origin" not in answer.headers


@pytest.mark.parametrize("bad", ["*", "https://*.example.com", "hr.example.com", "https://hr.example.com/app", "ftp://x.com", "https://a@b.com"])
def test_loose_addresses_are_refused(bad):
    with pytest.raises(ValidationError, match="CORS_ORIGINS"):
        config(CORS_ORIGINS=bad)


def test_production_accepts_only_https_addresses():
    assert config(**PRODUCTION, CORS_ORIGINS="https://hr.example.com").cors_origins == ["https://hr.example.com"]
    with pytest.raises(ValidationError, match="https in production"):
        config(**PRODUCTION, CORS_ORIGINS="http://hr.example.com")


def test_two_step_login_is_required_only_in_production_unless_set():
    assert config().admin_mfa_required is False
    assert config(**PRODUCTION).admin_mfa_required is True
    assert config(**PRODUCTION, ADMIN_MFA_REQUIRED=False).admin_mfa_required is False
    assert config(ADMIN_MFA_REQUIRED=True).admin_mfa_required is True
