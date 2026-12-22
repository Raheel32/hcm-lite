"""Two-step login for the Admin."""
import base64
import time

import pytest

from app import reset_mfa
from app.config import settings
from app.core import totp
from app.core.security import create_access_token
from app.models.audit import AuditLog
from app.models.security import AdminMfa, MfaRecoveryCode
from app.models.user import Role

PASSWORD = "Password123"


@pytest.fixture()
def admin(make_user):
    return make_user(email="admin@t.com", role=Role.admin)


@pytest.fixture()
def clock(monkeypatch):
    """Time for the codes. Every use moves on by one step, because a code never works twice."""
    now = {"t": 1_800_000_000.0}
    monkeypatch.setattr(totp.time, "time", lambda: now["t"])
    return now


@pytest.fixture()
def phone(clock):
    class Phone:
        secret = b""

        def scan(self, text):
            self.secret = base64.b32decode(text + "=" * (-len(text) % 8))

        def code(self, move=1):
            clock["t"] += 30 * move
            return totp.code_at(self.secret, totp.current_step())

    return Phone()


def sign_in(client, password=PASSWORD):
    return client.post("/auth/login", json={"email": "admin@t.com", "password": password})


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def turn_on(client, phone):
    headers = bearer(sign_in(client).json()["access_token"])
    phone.scan(client.post("/auth/mfa/setup", headers=headers, json={"password": PASSWORD}).json()["secret"])
    done = client.post("/auth/mfa/enable", headers=headers, json={"code": phone.code()})
    assert done.status_code == 200, done.text
    return headers, done.json()


def finish(client, code, mfa_token=None):
    mfa_token = mfa_token or sign_in(client).json()["mfa_token"]
    return client.post("/auth/mfa/login", json={"mfa_token": mfa_token, "code": code})


# ---------- the maths ----------

@pytest.mark.parametrize("moment, code", [(59, "287082"), (1111111109, "081804"), (1234567890, "005924"), (20000000000, "353130")])
def test_codes_match_the_published_examples(moment, code):  # RFC 6238, last 6 digits
    secret = b"12345678901234567890"
    assert totp.code_at(secret, moment // 30) == code
    assert totp.matching_step(secret, code, now=moment) == moment // 30
    assert totp.matching_step(secret, code, now=moment + 30) == moment // 30  # a clock that is a little off
    assert totp.matching_step(secret, code, now=moment + 90) is None


def test_the_qr_code_is_a_plain_drawing():
    svg = totp.qr_svg(totp.app_address(b"x" * 20, "a@b.com"))
    assert svg.startswith("<svg") and "script" not in svg and "http" not in svg.replace("http://www.w3.org/2000/svg", "")


# ---------- turning it on ----------

def test_nothing_changes_until_a_first_code_proves_the_app_works(client, admin, phone):
    headers = bearer(sign_in(client).json()["access_token"])
    assert client.get("/auth/mfa", headers=headers).json() == {"enabled": False, "recovery_codes_left": 0}
    assert client.post("/auth/mfa/setup", headers=headers, json={"password": "wrong"}).status_code == 400
    client.post("/auth/mfa/setup", headers=headers, json={"password": PASSWORD})
    assert client.post("/auth/mfa/enable", headers=headers, json={"code": "000000"}).status_code == 400
    assert sign_in(client).json()["access_token"]


def test_turning_it_on_gives_recovery_codes_and_ends_other_sessions(client, admin, phone, db_session):
    old, done = turn_on(client, phone)
    assert len(set(done["recovery_codes"])) == 10
    assert client.get("/auth/me", headers=old).status_code == 401
    fresh = bearer(done["access_token"])
    assert client.get("/auth/mfa", headers=fresh).json() == {"enabled": True, "recovery_codes_left": 10}
    assert client.post("/auth/mfa/setup", headers=fresh, json={"password": PASSWORD}).status_code == 409
    assert db_session.query(AuditLog).filter(AuditLog.action == "auth.mfa_on").count() == 1


def test_secrets_and_recovery_codes_are_not_in_the_database(client, admin, phone, db_session):
    _, done = turn_on(client, phone)
    row = db_session.query(AdminMfa).one()
    assert totp.as_text(phone.secret) not in row.nonce and phone.secret.hex() not in row.nonce
    stored = {c.code_hash for c in db_session.query(MfaRecoveryCode)}
    assert not stored & {c.replace("-", "") for c in done["recovery_codes"]}


# ---------- signing in ----------

def test_the_password_alone_opens_nothing(client, admin, phone):
    turn_on(client, phone)
    first = sign_in(client).json()
    assert first["mfa_required"] is True and first["access_token"] is None
    assert client.get("/auth/me", headers=bearer(first["mfa_token"])).status_code == 401  # not a login token

    done = finish(client, phone.code(), first["mfa_token"])
    assert done.status_code == 200
    assert client.get("/users", headers=bearer(done.json()["access_token"])).status_code == 200


def test_a_wrong_password_says_nothing_about_two_step_login(client, admin, phone):
    turn_on(client, phone)
    answer = sign_in(client, "wrong")
    assert answer.status_code == 401 and answer.json() == {"detail": "Invalid email or password"}


def test_a_code_works_only_once(client, admin, phone):
    turn_on(client, phone)
    code = phone.code()
    assert finish(client, code).status_code == 200
    assert finish(client, code).status_code == 400


def test_a_recovery_code_works_once_in_any_spelling(client, admin, phone, db_session):
    _, done = turn_on(client, phone)
    code = done["recovery_codes"][0]
    assert finish(client, code.lower().replace("-", " ")).status_code == 200
    assert finish(client, code).status_code == 400
    entry = db_session.query(AuditLog).filter(AuditLog.action == "auth.recovery_code_used").one()
    assert entry.actor_email == "admin@t.com" and "9 left" in entry.summary


def test_other_tokens_cannot_finish_a_sign_in(client, admin, phone):
    turn_on(client, phone)
    for token in ("rubbish", create_access_token(admin.id, "admin", 1)):
        assert finish(client, phone.code(), token).status_code == 401


def test_a_password_change_ends_a_half_finished_sign_in(client, admin, phone):
    _, done = turn_on(client, phone)
    half = sign_in(client).json()["mfa_token"]
    body = {"current_password": PASSWORD, "new_password": "orange kettle drifts slowly"}
    assert client.post("/auth/change-password", headers=bearer(done["access_token"]), json=body).status_code == 200
    assert finish(client, phone.code(), half).status_code == 401


def test_guessing_codes_is_stopped_even_for_the_right_code(client, admin, phone):
    turn_on(client, phone)
    half = sign_in(client).json()["mfa_token"]
    for _ in range(settings.LOGIN_MAX_FAILED_PER_ACCOUNT_AND_IP):
        assert finish(client, "000000", half).status_code == 400
    blocked = finish(client, phone.code(), half)
    assert blocked.status_code == 429 and int(blocked.headers["retry-after"]) > 0


# ---------- managing it ----------

def test_turning_it_off_needs_the_password_and_a_code(client, admin, phone, db_session):
    _, done = turn_on(client, phone)
    headers = bearer(done["access_token"])
    assert client.post("/auth/mfa/disable", headers=headers, json={"password": "wrong", "code": phone.code()}).status_code == 400
    assert client.post("/auth/mfa/disable", headers=headers, json={"password": PASSWORD, "code": "000000"}).status_code == 400
    assert client.post("/auth/mfa/disable", headers=headers, json={"password": PASSWORD, "code": phone.code()}).status_code == 200
    assert sign_in(client).json()["mfa_required"] is False
    assert db_session.query(AdminMfa).count() == db_session.query(MfaRecoveryCode).count() == 0


def test_new_recovery_codes_replace_the_old_ones(client, admin, phone):
    _, done = turn_on(client, phone)
    new = client.post("/auth/mfa/recovery-codes", headers=bearer(done["access_token"]), json={"code": phone.code()}).json()
    assert finish(client, done["recovery_codes"][0]).status_code == 400
    assert finish(client, new["recovery_codes"][0]).status_code == 200


def test_only_the_admin_has_two_step_login(client, make_user):
    hr = make_user(email="hr@t.com", role=Role.hr)
    headers = bearer(create_access_token(hr.id, "hr"))
    assert client.get("/auth/mfa", headers=headers).status_code == 403
    assert client.post("/auth/mfa/setup", headers=headers, json={"password": PASSWORD}).status_code == 403


# ---------- when it is required ----------

def test_when_required_the_admin_must_set_it_up_first(client, admin, make_user, phone, monkeypatch):
    monkeypatch.setattr(settings, "ADMIN_MFA_REQUIRED", True)
    headers = bearer(sign_in(client).json()["access_token"])
    assert client.get("/auth/me", headers=headers).json()["mfa_setup_required"] is True
    blocked = client.get("/users", headers=headers)
    assert blocked.status_code == 403 and blocked.json()["detail"] == "Two-step login setup required"

    _, done = turn_on(client, phone)
    fresh = bearer(done["access_token"])
    assert client.get("/auth/me", headers=fresh).json()["mfa_setup_required"] is False
    assert client.get("/users", headers=fresh).status_code == 200

    hr = make_user(email="hr@t.com", role=Role.hr)
    assert client.get("/employees", headers=bearer(create_access_token(hr.id, "hr"))).status_code == 200


# ---------- the way back in ----------

def test_the_server_command_resets_a_lost_phone(client, admin, make_user, phone, db_session):
    _, done = turn_on(client, phone)
    make_user(email="hr@t.com", role=Role.hr)
    assert reset_mfa.reset(db_session, "hr@t.com") is False
    assert reset_mfa.reset(db_session, "Admin@T.com ") is True
    assert client.get("/auth/me", headers=bearer(done["access_token"])).status_code == 401
    assert sign_in(client).json()["access_token"]


def test_the_real_clock_is_used():
    assert abs(totp.current_step() - int(time.time() // 30)) <= 1
