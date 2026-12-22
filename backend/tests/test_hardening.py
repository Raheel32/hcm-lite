"""Tests for the Batch 1 security hardening: password policy and hashing, token checks, ended sessions,
sign-in throttling, protected first-run setup, and strict production settings."""
import secrets
import threading
from datetime import date, datetime, timedelta, timezone

import bcrypt
import jwt
import pytest
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from starlette.requests import Request

from app.config import Settings, settings
from app.core.passwords import (
    PasswordPolicyError,
    dummy_verify,
    hash_password,
    needs_rehash,
    validate_password,
    verify_password,
)
from app.core.security import ALGORITHM, AUDIENCE, ISSUER, create_access_token, decode_access_token
from app.database import Base
from app.models.company import Company
from app.models.employee import EmployeeStatus  # noqa: F401
from app.models.org import Department, Designation
from app.models.security import AuthAttempt, SystemState
from app.models.user import Role, User
from app.schemas.setup import SetupRequest
from app.services import auth_service, session_service, setup_service, throttle_service

GOOD = "Strong-Passphrase-2026"
OLD = "Original-Passphrase-2026"
NEW = "Another-Good-Passphrase-31"


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def login(client, email, password, ip=None):
    headers = {"X-Forwarded-For": ip} if ip else {}
    return client.post("/auth/login", json={"email": email, "password": password}, headers=headers)


def token_for(db, user):
    return create_access_token(user.id, user.role.value, session_service.current_version(db, user.id))


def me(client, token):
    return client.get("/auth/me", headers=bearer(token)).status_code


@pytest.fixture()
def limits(monkeypatch):
    """Small limits so the tests stay short."""
    monkeypatch.setattr(settings, "LOGIN_MAX_FAILED_PER_ACCOUNT_AND_IP", 3)
    monkeypatch.setattr(settings, "LOGIN_MAX_FAILED_PER_IP", 6)
    monkeypatch.setattr(settings, "LOGIN_MAX_FAILED_PER_ACCOUNT", 6)
    monkeypatch.setattr(settings, "LOGIN_LOCKOUT_MINUTES", 15)


# =====================================================================================================
# Password policy
# =====================================================================================================

LONG_GOOD = "".join(chr(97 + (i * 7) % 26) + str(i % 10) for i in range(64))  # exactly 128 characters


@pytest.mark.parametrize(
    "password",
    [
        "correct horse battery staple",
        "Tr1cky-passphrase-2026",
        "contraseña-muy-larga-2026",
        "  spaces  are  fine  here ",
        "日本語のパスフレーズです1234567",
        "x9Kq-72mPz-LLw4-bN8e",
        LONG_GOOD,
        GOOD,
        "MyOwnPass123",
    ],
)
def test_good_passwords_are_accepted(password):
    assert len(LONG_GOOD) == 128
    validate_password(password)  # does not raise


@pytest.mark.parametrize(
    "password,message",
    [
        ("short-pw-1!", "at least 12 characters"),
        ("a" * 129, "at most 128 characters"),
        ("aaaaaaaaaaaa", "too easy"),
        ("abababababab", "too easy"),
        ("123456789012", "too easy"),
        ("987654321098", "too easy"),
        ("abcdefghijkl", "too easy"),
        ("qwertyuiopas", "too easy"),
        ("1q2w3e4r5t6y", "too easy"),
        ("Password123456", "too easy"),
        ("Welcome2026!!!", "too easy"),
        ("P@ssw0rd1234!", "too easy"),
        ("Admin12345678", "too easy"),
        ("iloveyou1234!", "too easy"),
        ("Karachi-2026-2026", "too easy"),
        ("passwordpassword", "too easy"),
        ("pass123wordpass123word", "too easy"),
    ],
)
def test_weak_passwords_are_rejected_with_a_friendly_message(password, message):
    with pytest.raises(PasswordPolicyError) as caught:
        validate_password(password)
    assert message in caught.value.message


def test_a_password_must_not_contain_the_email_name_or_the_company():
    context = ["ahmed.raza@example.com", "Acme Rockets"]
    for password in ("my-ahmedraza-2026-ok", "Acme-Rockets-2026-x", "xx-AHMED.RAZA-xx-99", "the-rockets-are-going-up"):
        with pytest.raises(PasswordPolicyError) as caught:
            validate_password(password, context)
        assert "email name or the company name" in caught.value.message
    validate_password("my-unrelated-passphrase-2026", context)   # fine
    validate_password("bo-and-jo-and-flo-and-cy-9", ["bo@jo.co"])  # words under 4 letters are ignored


def test_long_passphrases_made_of_common_words_are_allowed():
    validate_password("correct horse battery staple")
    validate_password("password-is-a-bad-idea-2026")


# =====================================================================================================
# Hashing
# =====================================================================================================

def test_hashes_have_a_version_prefix_and_round_trip():
    first, second = hash_password(GOOD), hash_password(GOOD)
    assert first.startswith("bcrypt-sha256$") and first != second  # different salt every time
    assert verify_password(GOOD, first) and verify_password(GOOD, second)
    assert not verify_password(GOOD + "x", first)
    assert not needs_rehash(first)
    assert GOOD not in first


def test_every_character_counts_even_in_very_long_passwords():
    long_unicode = "é" * 100  # 200 bytes: the old bcrypt-only scheme would have crashed or ignored most of it
    hashed = hash_password(long_unicode)
    assert verify_password(long_unicode, hashed)
    assert not verify_password("é" * 99 + "x", hashed)
    assert verify_password(LONG_GOOD, hash_password(LONG_GOOD))


@pytest.mark.parametrize(
    "password,stored",
    [
        ("pw\x00x", "$2b$04$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz01234"),
        ("x" * 10000, hash_password(GOOD)),
        (GOOD, "not-a-hash"),
        (GOOD, ""),
        (GOOD, "bcrypt-sha256$"),
        (GOOD, "bcrypt-sha256$not-a-real-hash"),
        (GOOD, "bcrypt-sha256$é"),
        ("é" * 60, "$2b$04$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz01234"),
    ],
)
def test_verifying_never_raises(password, stored):
    assert verify_password(password, stored) is False


def test_old_style_hashes_still_verify():
    legacy = bcrypt.hashpw(b"Legacy-Password-2026", bcrypt.gensalt(rounds=4)).decode()
    assert verify_password("Legacy-Password-2026", legacy)
    assert not verify_password("Legacy-Password-2027", legacy)
    assert needs_rehash(legacy)
    assert not verify_password("é" * 60, legacy)  # more than 72 bytes can never match an old-style hash


def test_an_old_style_hash_is_upgraded_at_the_next_login(client, db_session):
    legacy = bcrypt.hashpw(b"Legacy-Password-2026", bcrypt.gensalt(rounds=4)).decode()
    user = User(email="old@example.com", password_hash=legacy, role=Role.employee, is_active=True)
    db_session.add(user)
    db_session.commit()

    assert login(client, "old@example.com", "Legacy-Password-2026").status_code == 200
    db_session.refresh(user)
    assert user.password_hash.startswith("bcrypt-sha256$")
    assert login(client, "old@example.com", "Legacy-Password-2026").status_code == 200  # still works afterwards
    assert login(client, "old@example.com", "Wrong-Password-2026").status_code == 401


def test_long_non_ascii_passwords_give_401_not_a_server_error(client, make_user):
    make_user(email="ann@example.com", password=GOOD)
    r = login(client, "ann@example.com", "é" * 60)
    assert r.status_code == 401
    assert login(client, "ann@example.com", "x" * 128).status_code == 401
    assert client.post("/auth/login", json={"email": "ann@example.com", "password": "x" * 129}).status_code == 422


def test_long_non_ascii_passphrases_work_for_real(client, make_user):
    make_user(email="ann@example.com", password=GOOD)
    token = login(client, "ann@example.com", GOOD).json()["access_token"]
    passphrase = "é" * 60 + "-passphrase-2026"
    r = client.post("/auth/change-password", json={"current_password": GOOD, "new_password": passphrase}, headers=bearer(token))
    assert r.status_code == 200
    assert login(client, "ann@example.com", passphrase).status_code == 200
    assert login(client, "ann@example.com", "é" * 59 + "x-passphrase-2026").status_code == 401


def test_unknown_emails_cost_the_same_work_as_real_ones(client, make_user, monkeypatch):
    make_user(email="ann@example.com", password=GOOD)
    calls = []
    monkeypatch.setattr(auth_service, "dummy_verify", lambda password: calls.append(password))
    assert login(client, "nobody@example.com", "Whatever-Password-1").status_code == 401
    assert calls == ["Whatever-Password-1"]  # the stand-in check ran
    calls.clear()
    assert login(client, "ann@example.com", "Wrong-Password-2026").status_code == 401
    assert login(client, "ann@example.com", GOOD).status_code == 200
    assert calls == []  # real accounts get their real check instead


def test_dummy_verify_runs_without_error():
    dummy_verify("anything at all")


# =====================================================================================================
# Tokens
# =====================================================================================================

MISSING = object()


def make_token(**override):
    now = datetime.now(timezone.utc)
    claims = {
        "iss": ISSUER, "aud": AUDIENCE, "sub": "1", "role": "admin", "typ": "access", "ver": 0,
        "jti": "abc123", "iat": now, "exp": now + timedelta(minutes=5),
    }
    claims.update(override)
    claims = {key: value for key, value in claims.items() if value is not MISSING}
    return jwt.encode(claims, settings.SECRET_KEY, algorithm="HS256")


def test_a_fresh_token_carries_the_expected_claims():
    token = create_access_token(5, "hr", 3)
    claims = jwt.decode(token, settings.SECRET_KEY, algorithms=["HS256"], audience=AUDIENCE, issuer=ISSUER)
    assert set(claims) == {"iss", "aud", "sub", "role", "typ", "ver", "jti", "iat", "exp"}
    assert (claims["sub"], claims["role"], claims["typ"], claims["ver"]) == ("5", "hr", "access", 3)
    assert claims["exp"] - claims["iat"] == 3600
    assert create_access_token(5, "hr", 3) != token  # every token has its own id
    assert jwt.get_unverified_header(token)["alg"] == ALGORITHM == "HS256"
    assert decode_access_token(token)["sub"] == "5"


def test_a_valid_token_decodes():
    assert decode_access_token(make_token())["sub"] == "1"


@pytest.mark.parametrize(
    "override",
    [
        {"exp": datetime.now(timezone.utc) - timedelta(hours=1)},
        {"iss": "someone-else"},
        {"aud": "another-app"},
        {"typ": "refresh"},
        {"ver": "0"},
        {"ver": 1.5},
        {"iat": datetime.now(timezone.utc) + timedelta(hours=1), "exp": datetime.now(timezone.utc) + timedelta(hours=2)},
        *[{claim: MISSING} for claim in ("exp", "iat", "iss", "aud", "sub", "typ", "ver", "jti")],
    ],
)
def test_bad_claims_are_rejected(override):
    assert decode_access_token(make_token(**override)) is None


def test_forged_and_broken_tokens_are_rejected():
    now = datetime.now(timezone.utc)
    claims = {
        "iss": ISSUER, "aud": AUDIENCE, "sub": "1", "role": "admin", "typ": "access", "ver": 0,
        "jti": "x", "iat": now, "exp": now + timedelta(minutes=5),
    }
    assert decode_access_token(jwt.encode(claims, "a-completely-different-secret-key-123456", algorithm="HS256")) is None
    assert decode_access_token(jwt.encode(claims, settings.SECRET_KEY * 2, algorithm="HS512")) is None  # other algorithm
    assert decode_access_token(jwt.encode(claims, key=None, algorithm="none")) is None                   # unsigned
    good = make_token()
    head, body, signature = good.split(".")
    tampered = jwt.encode({**claims, "role": "hr"}, "x" * 40, algorithm="HS256").split(".")[1]
    assert decode_access_token(f"{head}.{tampered}.{signature}") is None
    for junk in ("", "abc", "a.b.c", "....", good[:-3], good + "x", None):
        assert decode_access_token(junk) is None


def test_old_format_tokens_without_the_new_claims_are_refused(client, make_user):
    user = make_user(email="ann@example.com")
    now = datetime.now(timezone.utc)
    old_style = jwt.encode(
        {"sub": str(user.id), "role": "employee", "exp": now + timedelta(minutes=5)}, settings.SECRET_KEY, algorithm="HS256"
    )
    assert me(client, old_style) == 401  # people simply sign in again after the upgrade


def test_the_role_comes_from_the_database_not_from_the_token(client, make_user, db_session):
    employee = make_user(email="emp@example.com", role=Role.employee)
    token = make_token(sub=str(employee.id), role="admin")   # a token that CLAIMS to be admin, with a valid signature
    assert client.get("/users", headers=bearer(token)).status_code == 403
    assert me(client, token) == 200


def test_tokens_for_missing_users_or_the_wrong_type_are_refused(client, make_user):
    user = make_user(email="ann@example.com")
    assert me(client, make_token(sub="9999")) == 401
    assert me(client, make_token(sub="not-a-number")) == 401
    assert me(client, make_token(sub=str(user.id), typ="refresh")) == 401
    assert me(client, make_token(sub=str(user.id))) == 200


# =====================================================================================================
# Ending sessions
# =====================================================================================================

def test_changing_the_password_ends_every_old_session(client, make_user):
    make_user(email="ann@example.com", password=OLD)
    laptop = login(client, "ann@example.com", OLD).json()["access_token"]
    phone = login(client, "ann@example.com", OLD).json()["access_token"]
    assert me(client, laptop) == me(client, phone) == 200

    r = client.post("/auth/change-password", json={"current_password": OLD, "new_password": NEW}, headers=bearer(laptop))
    assert r.status_code == 200
    assert set(r.json()) == {"message", "access_token", "token_type"}
    assert r.json()["message"] == "Password changed" and r.json()["token_type"] == "bearer"
    fresh = r.json()["access_token"]

    assert me(client, laptop) == 401 and me(client, phone) == 401     # both old sessions are over
    assert me(client, fresh) == 200                                    # the new token keeps this person signed in
    assert login(client, "ann@example.com", OLD).status_code == 401
    assert login(client, "ann@example.com", NEW).status_code == 200


def test_other_peoples_sessions_are_not_affected(client, make_user):
    make_user(email="ann@example.com", password=OLD)
    make_user(email="bob@example.com", password=OLD)
    ann = login(client, "ann@example.com", OLD).json()["access_token"]
    bob = login(client, "bob@example.com", OLD).json()["access_token"]
    client.post("/auth/change-password", json={"current_password": OLD, "new_password": NEW}, headers=bearer(ann))
    assert me(client, bob) == 200


def test_the_password_policy_applies_when_changing_a_password(client, make_user):
    make_user(email="ahmedraza@example.com", password=OLD)
    token = login(client, "ahmedraza@example.com", OLD).json()["access_token"]

    for weak in ("Welcome2026!!!", "my-ahmedraza-2026-ok", "123456789012"):
        r = client.post("/auth/change-password", json={"current_password": OLD, "new_password": weak}, headers=bearer(token))
        assert r.status_code == 422
    assert "too easy" in client.post(
        "/auth/change-password", json={"current_password": OLD, "new_password": "Welcome2026!!!"}, headers=bearer(token)
    ).json()["detail"]
    assert me(client, token) == 200                                   # nothing changed: the old token still works
    assert login(client, "ahmedraza@example.com", OLD).status_code == 200


def test_an_admin_reset_ends_the_persons_sessions(client, make_user):
    admin = make_user(email="admin@example.com", role=Role.admin)
    emp = make_user(email="emp@example.com", password=OLD)
    employee_token = login(client, "emp@example.com", OLD).json()["access_token"]
    assert me(client, employee_token) == 200

    r = client.post(f"/users/{emp.id}/reset-password", headers=bearer(create_access_token(admin.id, "admin", 0)))
    assert r.status_code == 200
    assert me(client, employee_token) == 401
    assert login(client, "emp@example.com", OLD).status_code == 401
    again = login(client, "emp@example.com", r.json()["temporary_password"])
    assert again.status_code == 200 and again.json()["must_change_password"] is True


def test_deactivating_ends_sessions_for_good_even_if_the_login_comes_back(client, make_user, db_session):
    admin = make_user(email="admin@example.com", role=Role.admin)
    hr = make_user(email="hr@example.com", password=OLD, role=Role.hr)
    old_token = login(client, "hr@example.com", OLD).json()["access_token"]
    admin_headers = bearer(create_access_token(admin.id, "admin", 0))

    assert client.post(f"/users/{hr.id}/deactivate", headers=admin_headers).status_code == 200
    assert me(client, old_token) == 401
    assert client.post(f"/users/{hr.id}/activate", headers=admin_headers).status_code == 200
    assert me(client, old_token) == 401                                # the old token does not come back to life
    assert me(client, login(client, "hr@example.com", OLD).json()["access_token"]) == 200


def test_leaving_the_company_ends_sessions(client, make_user, db_session):
    hr = make_user(email="hr@example.com", role=Role.hr)
    db_session.add_all([Department(name="Engineering"), Designation(name="Developer")])
    db_session.commit()
    body = {
        "email": "leaver@example.com", "full_name": "Lee Leaver", "department_id": 1, "designation_id": 1,
        "join_date": "2025-01-01", "basic_salary": 50000,
    }
    created = client.post("/employees", json=body, headers=bearer(create_access_token(hr.id, "hr", 0)))
    assert created.status_code == 201
    employee_user = db_session.query(User).filter(User.email == "leaver@example.com").one()
    before = session_service.current_version(db_session, employee_user.id)

    exit_body = {"exit_date": date.today().isoformat()}
    r = client.post(f"/employees/{created.json()['employee']['id']}/exit", json=exit_body, headers=bearer(create_access_token(hr.id, "hr", 0)))
    assert r.status_code == 200
    assert session_service.current_version(db_session, employee_user.id) == before + 1


def test_session_numbers(client, make_user, db_session):
    ann = make_user(email="ann@example.com")
    bob = make_user(email="bob@example.com")
    assert session_service.current_version(db_session, ann.id) == 0           # no row yet means version 0
    assert me(client, create_access_token(ann.id, "employee", 0)) == 200      # so a token with version 0 works

    assert session_service.revoke_sessions(db_session, ann.id) == 1
    db_session.commit()
    assert session_service.revoke_sessions(db_session, ann.id) == 2
    assert session_service.revoke_sessions(db_session, ann.id) == 3
    db_session.commit()
    assert session_service.current_version(db_session, ann.id) == 3
    assert session_service.current_version(db_session, bob.id) == 0           # nobody else is touched

    assert me(client, create_access_token(ann.id, "employee", 2)) == 401      # an out-of-date number
    assert me(client, create_access_token(ann.id, "employee", 99)) == 401     # and a made-up one
    assert me(client, create_access_token(ann.id, "employee", 3)) == 200


# =====================================================================================================
# Sign-in throttling
# =====================================================================================================

def failures(db_session):
    return db_session.query(AuthAttempt).count()


def test_repeated_wrong_passwords_are_throttled_for_that_account_and_address(client, make_user, db_session, limits):
    make_user(email="ann@example.com", password=GOOD)
    for _ in range(3):
        assert login(client, "ann@example.com", "Wrong-Password-2026").status_code == 401
    blocked = login(client, "ann@example.com", "Wrong-Password-2026")
    assert blocked.status_code == 429
    assert blocked.json()["detail"] == "Too many attempts. Please wait a few minutes and try again."
    assert 1 <= int(blocked.headers["retry-after"]) <= 15 * 60
    assert login(client, "ann@example.com", GOOD).status_code == 429      # even the right password waits
    assert failures(db_session) == 3                                       # blocked requests are not counted again


def test_unknown_emails_are_throttled_in_exactly_the_same_way(client, make_user, limits):
    make_user(email="ann@example.com", password=GOOD)
    real, fake = [], []
    for email, results in (("ann@example.com", real), ("nobody@example.com", fake)):
        for _ in range(4):
            r = login(client, email, "Wrong-Password-2026")
            results.append((r.status_code, r.json()["detail"]))
    assert real == fake                     # nothing tells a real account from a made-up one
    assert [code for code, _ in real] == [401, 401, 401, 429]


def test_a_correct_password_resets_the_counter_for_that_pair(client, make_user, limits):
    make_user(email="ann@example.com", password=GOOD)
    for _ in range(2):
        assert login(client, "ann@example.com", "Wrong-Password-2026").status_code == 401
    assert login(client, "ann@example.com", GOOD).status_code == 200
    for _ in range(3):
        assert login(client, "ann@example.com", "Wrong-Password-2026").status_code == 401
    assert login(client, "ann@example.com", "Wrong-Password-2026").status_code == 429


def test_many_good_logins_are_never_throttled(client, make_user, limits):
    make_user(email="ann@example.com", password=GOOD)
    assert all(login(client, "ann@example.com", GOOD).status_code == 200 for _ in range(10))


def test_the_email_is_not_case_sensitive(client, make_user, limits):
    make_user(email="ann@example.com", password=GOOD)
    for email in ("Ann@Example.com", "ann@example.com", "ANN@EXAMPLE.COM"):
        assert login(client, email, "Wrong-Password-2026").status_code == 401
    assert login(client, "ann@example.com", "Wrong-Password-2026").status_code == 429


def test_one_address_cannot_lock_the_owner_out_from_somewhere_else(client, make_user, limits, monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_COUNT", 1)
    make_user(email="ann@example.com", password=GOOD)
    for _ in range(3):
        assert login(client, "ann@example.com", "Wrong-Password-2026", ip="10.0.0.1").status_code == 401
    assert login(client, "ann@example.com", GOOD, ip="10.0.0.1").status_code == 429   # the guesser is stopped
    assert login(client, "ann@example.com", GOOD, ip="10.0.0.2").status_code == 200   # the owner is not


def test_one_address_trying_many_accounts_is_stopped(client, make_user, limits, monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_COUNT", 1)
    make_user(email="ann@example.com", password=GOOD)
    for i in range(6):
        assert login(client, f"victim{i}@example.com", "Wrong-Password-2026", ip="10.0.0.1").status_code == 401
    assert login(client, "another@example.com", "Wrong-Password-2026", ip="10.0.0.1").status_code == 429
    assert login(client, "ann@example.com", GOOD, ip="10.0.0.1").status_code == 429
    assert login(client, "ann@example.com", GOOD, ip="10.0.0.9").status_code == 200


def test_a_spread_out_attack_on_one_account_is_stopped(client, make_user, limits, monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_COUNT", 1)
    make_user(email="ann@example.com", password=GOOD)
    for i in range(6):
        assert login(client, "ann@example.com", "Wrong-Password-2026", ip=f"10.0.1.{i}").status_code == 401
    assert login(client, "ann@example.com", GOOD, ip="10.0.2.1").status_code == 429


def test_a_faked_forwarded_header_is_ignored_unless_a_proxy_is_trusted(client, make_user, limits):
    make_user(email="ann@example.com", password=GOOD)
    for i in range(3):  # the attacker changes the header every time, hoping to look like someone new
        assert login(client, "ann@example.com", "Wrong-Password-2026", ip=f"203.0.113.{i}").status_code == 401
    assert login(client, "ann@example.com", "Wrong-Password-2026", ip="203.0.113.99").status_code == 429


def test_with_a_trusted_proxy_only_the_entry_the_proxy_added_counts(client, make_user, limits, monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_COUNT", 1)
    make_user(email="ann@example.com", password=GOOD)
    for i in range(3):  # the attacker invents the left part of the header, the proxy adds 5.5.5.5 on the right
        assert login(client, "ann@example.com", "Wrong-Password-2026", ip=f"9.9.9.{i}, 5.5.5.5").status_code == 401
    assert login(client, "ann@example.com", "Wrong-Password-2026", ip="9.9.9.77, 5.5.5.5").status_code == 429
    assert login(client, "ann@example.com", GOOD, ip="9.9.9.77, 6.6.6.6").status_code == 200


def test_a_wrong_proxy_count_is_logged_once_without_addresses(monkeypatch, caplog):
    def ask(header):
        return throttle_service.client_ip(
            Request({"type": "http", "headers": [(b"x-forwarded-for", header)] if header else [], "client": ("7.7.7.7", 1)}))

    monkeypatch.setattr(settings, "TRUSTED_PROXY_COUNT", 1)
    monkeypatch.setattr(throttle_service, "_proxy_count_checked", False)
    ask(None)  # the host's own health check has no such header and must not use up the one hint
    assert caplog.records == []
    assert ask(b"1.1.1.1, 2.2.2.2, 3.3.3.3") == "3.3.3.3"  # the hint never changes which address counts
    ask(b"1.1.1.1, 2.2.2.2")
    assert [r.getMessage() for r in caplog.records] == [
        "TRUSTED_PROXY_COUNT is 1, but X-Forwarded-For held 3 address(es). If this was your own normal sign-in, "
        "set TRUSTED_PROXY_COUNT=3."]

    caplog.clear()
    monkeypatch.setattr(throttle_service, "_proxy_count_checked", False)
    ask(b"1.1.1.1")  # the setting fits: nothing to say
    assert caplog.records == []


def test_finding_the_client_address():
    def request(header=None, client=("7.7.7.7", 1234)):
        headers = [(b"x-forwarded-for", header.encode())] if header else []
        return Request({"type": "http", "headers": headers, "client": client})

    chain = "1.1.1.1, 2.2.2.2, 3.3.3.3"
    original = settings.TRUSTED_PROXY_COUNT
    try:
        settings.TRUSTED_PROXY_COUNT = 0
        assert throttle_service.client_ip(request(chain)) == "7.7.7.7"       # header ignored
        settings.TRUSTED_PROXY_COUNT = 1
        assert throttle_service.client_ip(request(chain)) == "3.3.3.3"
        settings.TRUSTED_PROXY_COUNT = 2
        assert throttle_service.client_ip(request(chain)) == "2.2.2.2"
        settings.TRUSTED_PROXY_COUNT = 5
        assert throttle_service.client_ip(request(chain)) == "7.7.7.7"       # shorter than expected: use the real address
        assert throttle_service.client_ip(request()) == "7.7.7.7"            # no header at all
        assert throttle_service.client_ip(request(client=None)) == "unknown"
    finally:
        settings.TRUSTED_PROXY_COUNT = original


def test_the_lockout_ends_after_the_window(client, make_user, db_session, limits):
    make_user(email="ann@example.com", password=GOOD)
    for _ in range(3):
        login(client, "ann@example.com", "Wrong-Password-2026")
    assert login(client, "ann@example.com", GOOD).status_code == 429

    def age_failures(minutes):
        db_session.query(AuthAttempt).update({AuthAttempt.created_at: datetime.now(timezone.utc) - timedelta(minutes=minutes)})
        db_session.commit()

    age_failures(10)
    blocked = login(client, "ann@example.com", GOOD)
    assert blocked.status_code == 429
    assert 290 <= int(blocked.headers["retry-after"]) <= 301               # about 5 more minutes of the 15
    age_failures(16)
    assert login(client, "ann@example.com", GOOD).status_code == 200      # the window has passed


def test_a_deactivated_account_is_not_counted_as_a_failure(client, make_user, db_session, limits):
    make_user(email="gone@example.com", password=GOOD, is_active=False)
    for _ in range(5):
        assert login(client, "gone@example.com", GOOD).status_code == 403
    assert failures(db_session) == 0


def test_only_hashes_are_stored_and_old_rows_are_tidied_up(client, make_user, db_session, limits):
    make_user(email="ann@example.com", password=GOOD)
    db_session.add(AuthAttempt(
        scope="login", ip_hash="0" * 64, account_hash="1" * 64, created_at=datetime.now(timezone.utc) - timedelta(days=2)
    ))
    db_session.commit()
    login(client, "ann@example.com", "Wrong-Password-2026")

    rows = db_session.query(AuthAttempt).all()
    assert len(rows) == 1                                   # the two-day-old row was removed
    row = rows[0]
    assert row.scope == "login" and len(row.ip_hash) == 64 and len(row.account_hash) == 64
    assert "ann@example.com" not in (row.account_hash + row.ip_hash) and "testclient" not in row.ip_hash
    assert row.account_hash == throttle_service._digest("Ann@Example.com")   # same email in any case gives the same hash


def test_guessing_the_current_password_is_throttled_too(client, make_user, limits):
    make_user(email="ann@example.com", password=OLD)
    token = login(client, "ann@example.com", OLD).json()["access_token"]
    guess = {"current_password": "Wrong-Password-2026", "new_password": NEW}
    for _ in range(3):
        assert client.post("/auth/change-password", json=guess, headers=bearer(token)).status_code == 400
    r = client.post("/auth/change-password", json=guess, headers=bearer(token))
    assert r.status_code == 429 and "retry-after" in r.headers
    right = {"current_password": OLD, "new_password": NEW}
    assert client.post("/auth/change-password", json=right, headers=bearer(token)).status_code == 429
    assert login(client, "ann@example.com", OLD).status_code == 200      # signing in is a separate allowance


# =====================================================================================================
# First-run setup
# =====================================================================================================

SETUP_BODY = {"company_name": "Nimbus Works", "admin_email": "owner@example.com", "admin_password": GOOD}
TOKEN = "setup-token-for-tests-1234"


@pytest.fixture()
def protected(monkeypatch):
    monkeypatch.setattr(settings, "SETUP_TOKEN", TOKEN)


def setup(client, token=None, **over):
    headers = {"X-Setup-Token": token} if token is not None else {}
    return client.post("/setup", json={**SETUP_BODY, **over}, headers=headers)


def test_setup_without_a_configured_token_works_in_development(client, db_session):
    assert setup(client).status_code == 201
    assert client.get("/setup/status").json() == {"initialized": True}


def test_setup_needs_the_token_when_one_is_configured(client, protected, db_session):
    assert setup(client).status_code == 403
    assert setup(client, token="wrong-token-wrong-token").status_code == 403
    assert setup(client, token="").status_code == 403
    assert db_session.query(Company).count() == 0 and db_session.query(User).count() == 0
    assert client.get("/setup/status").json() == {"initialized": False}     # a failed try changes nothing

    r = setup(client, token=TOKEN)
    assert r.status_code == 201 and r.json()["admin_email"] == "owner@example.com"
    assert login(client, "owner@example.com", GOOD).json()["role"] == "admin"


def test_setup_closes_for_good_even_for_the_right_token(client, protected, db_session):
    assert setup(client, token=TOKEN).status_code == 201
    assert setup(client, token=TOKEN, admin_email="second@example.com").status_code == 409
    assert setup(client, token="wrong-token-wrong-token").status_code == 403
    assert db_session.query(Company).count() == 1
    assert db_session.query(User).filter(User.role == Role.admin).count() == 1


def test_setup_token_guesses_are_throttled(client, protected, limits):
    for _ in range(3):
        assert setup(client, token="wrong-token-wrong-token").status_code == 403
    assert setup(client, token="wrong-token-wrong-token").status_code == 429
    assert setup(client, token=TOKEN).status_code == 429   # the right token waits as well


def test_comparing_the_setup_token(monkeypatch):
    monkeypatch.setattr(settings, "SETUP_TOKEN", TOKEN)
    assert setup_service.verify_setup_token(TOKEN) is True
    for bad in (None, "", "x", TOKEN + "x", TOKEN[:-1], "é" * 30, "setup-token-for-tests-123é"):
        assert setup_service.verify_setup_token(bad) is False
    monkeypatch.setattr(settings, "SETUP_TOKEN", "")
    assert setup_service.verify_setup_token(None) is True                    # development: open
    monkeypatch.setattr(settings, "APP_ENV", "production")
    assert setup_service.verify_setup_token(None) is False                   # production with no token: closed
    assert setup_service.verify_setup_token("anything") is False


def test_production_refuses_setup_and_startup_without_a_token(client, db_session, monkeypatch):
    monkeypatch.setattr(settings, "APP_ENV", "production")
    monkeypatch.setattr(settings, "SETUP_TOKEN", "")
    assert setup(client, token="anything").status_code == 403
    with pytest.raises(RuntimeError, match="SETUP_TOKEN"):
        setup_service.check_startup_safety(db_session)

    monkeypatch.setattr(settings, "SETUP_TOKEN", TOKEN)
    setup_service.check_startup_safety(db_session)                          # a token is set: fine

    monkeypatch.setattr(settings, "SETUP_TOKEN", "")
    db_session.add(Company(name="Already Set Up"))
    db_session.commit()
    setup_service.check_startup_safety(db_session)                          # already initialised: nothing to protect
    monkeypatch.setattr(settings, "APP_ENV", "development")
    db_session.query(Company).delete()
    db_session.commit()
    setup_service.check_startup_safety(db_session)                          # development is never blocked


def test_a_weak_admin_password_is_refused_and_nothing_is_created(client, db_session):
    assert setup(client, admin_password="Welcome2026!!!").status_code == 422
    assert "too easy" in setup(client, admin_password="Welcome2026!!!").json()["detail"]
    assert setup(client, admin_password="short").status_code == 422
    assert setup(client, admin_password="owner-passphrase-2026").status_code == 422     # contains the email name
    assert setup(client, admin_password="Nimbus-Rocket-2026-x").status_code == 422      # contains the company name
    assert setup(client, admin_password="x" * 129).status_code == 422
    assert db_session.query(Company).count() == 0
    assert db_session.query(User).count() == 0
    assert db_session.query(SystemState).count() == 0
    assert setup(client).status_code == 201                                             # and a good one still works


def test_setup_records_the_single_system_state_row(client, db_session):
    assert db_session.get(SystemState, 1) is None
    assert setup(client).status_code == 201
    state = db_session.get(SystemState, 1)
    assert state is not None and state.initialized_at is not None
    assert db_session.query(SystemState).count() == 1


def test_a_system_set_up_before_this_update_counts_as_initialised(client, db_session):
    db_session.add(Company(name="Old Company"))   # created before the system_state table existed
    db_session.commit()
    assert client.get("/setup/status").json() == {"initialized": True}
    assert setup(client).status_code == 409
    assert db_session.query(SystemState).count() == 0


def test_a_failed_setup_leaves_nothing_behind(client, db_session):
    db_session.add(User(email="owner@example.com", password_hash=hash_password(GOOD), role=Role.hr, is_active=True))
    db_session.commit()
    assert setup(client).status_code == 409           # the Admin email is taken, so the whole setup is cancelled
    assert db_session.query(Company).count() == 0
    assert db_session.query(SystemState).count() == 0
    assert db_session.query(User).count() == 1


def test_two_simultaneous_setups_create_only_one_admin(tmp_path, monkeypatch):
    """Two requests pass the 'not initialised yet' check at the same moment. The database lets only one through."""
    engine = create_engine(f"sqlite:///{tmp_path / 'race.db'}", connect_args={"check_same_thread": False, "timeout": 30})
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)

    barrier = threading.Barrier(2, timeout=20)
    original = setup_service.is_initialized

    def in_step(db):
        result = original(db)
        barrier.wait()          # hold both requests here until each has seen "not initialised"
        return result

    monkeypatch.setattr(setup_service, "is_initialized", in_step)
    outcomes, errors = [], []

    def attempt(number):
        db = Session()
        try:
            data = SetupRequest(
                company_name=f"Company {number}", admin_email=f"admin{number}@example.com", admin_password=GOOD
            )
            setup_service.run_first_setup(db, data)
            outcomes.append("created")
        except setup_service.SetupAlreadyDone:
            outcomes.append("refused")
        except Exception as exc:  # pragma: no cover - reported below
            errors.append(repr(exc))
        finally:
            db.close()

    threads = [threading.Thread(target=attempt, args=(n,)) for n in (1, 2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=60)

    assert errors == []
    assert sorted(outcomes) == ["created", "refused"]
    db = Session()
    try:
        assert db.query(Company).count() == 1
        assert db.query(User).filter(User.role == Role.admin).count() == 1
        assert db.query(SystemState).count() == 1
    finally:
        db.close()
        engine.dispose()


# =====================================================================================================
# Strict production settings
# =====================================================================================================

NEON_URL = "postgresql://user:pw@db.example.com/app?sslmode=require"


def build(**over):
    base = {"_env_file": None, "APP_ENV": "production", "DATABASE_URL": NEON_URL, "SECRET_KEY": secrets.token_hex(32)}
    base.update(over)
    return Settings(**base)


def test_a_sound_production_configuration_is_accepted():
    assert build().APP_ENV == "production"
    build(DATABASE_URL="postgresql://user:pw@h.example.com/app?sslmode=require&channel_binding=require")
    build(DATABASE_URL="postgresql+psycopg://user:pw@h.example.com/app?sslmode=verify-full")
    build(SETUP_TOKEN="a-long-enough-token-1234")


@pytest.mark.parametrize(
    "override,message",
    [
        ({"SECRET_KEY": "a" * 31}, "at least 32 characters"),
        ({"SECRET_KEY": "this-is-a-secret-key-that-is-long-enough-12345"}, "placeholder"),
        ({"SECRET_KEY": "paste_a_random_key_here_paste_a_random_key_here"}, "placeholder"),
        ({"SECRET_KEY": "changeme" + "x" * 30}, "placeholder"),
        ({"SECRET_KEY": "ab" * 20}, "too repetitive"),
        ({"SECRET_KEY": ""}, "at least 32 characters"),
        ({"DATABASE_URL": "sqlite:///./local.db"}, "PostgreSQL"),
        ({"DATABASE_URL": "postgresql://user:pw@h.example.com/app"}, "sslmode"),
        ({"DATABASE_URL": "postgresql://user:pw@h.example.com/app?sslmode=disable"}, "sslmode"),
        ({"DATABASE_URL": "postgresql://user:pw@h.example.com/app?sslmode=prefer"}, "sslmode"),
        ({"AI_RATE_LIMIT_PER_HOUR": 0}, "AI_RATE_LIMIT_PER_HOUR"),
    ],
)
def test_unsafe_production_settings_stop_the_app_from_starting(override, message):
    with pytest.raises(ValidationError, match=message):
        build(**override)


def test_all_the_problems_are_listed_together():
    with pytest.raises(ValidationError) as caught:
        build(SECRET_KEY="short", DATABASE_URL="sqlite://")
    text = str(caught.value)
    assert "at least 32 characters" in text and "PostgreSQL" in text


def test_a_configuration_error_never_prints_the_secrets():
    with pytest.raises(ValidationError) as caught:
        build(SECRET_KEY="weak-marker-ZZZ-123", DATABASE_URL="postgresql://user:hunter2-marker@h.example.com/app")
    assert "weak-marker-ZZZ-123" not in str(caught.value)
    assert "hunter2-marker" not in str(caught.value)


def test_development_and_test_stay_relaxed():
    assert build(APP_ENV="development", SECRET_KEY="test-secret-key", DATABASE_URL="sqlite://").APP_ENV == "development"
    assert build(APP_ENV="test", SECRET_KEY="short", DATABASE_URL="sqlite://").APP_ENV == "test"
    assert settings.APP_ENV == "development"   # what these tests themselves run with


def test_other_settings_are_range_checked():
    with pytest.raises(ValidationError):
        build(APP_ENV="staging")
    for short in ("short", "x" * 15):
        with pytest.raises(ValidationError, match="SETUP_TOKEN"):
            build(APP_ENV="development", SETUP_TOKEN=short)
    build(APP_ENV="development", SETUP_TOKEN="x" * 16)
    for bad in (-1, 6):
        with pytest.raises(ValidationError):
            build(TRUSTED_PROXY_COUNT=bad)
    for good in (0, 1, 5):
        assert build(TRUSTED_PROXY_COUNT=good).TRUSTED_PROXY_COUNT == good
