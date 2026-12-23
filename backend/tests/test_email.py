"""Emails for notifications. No test sends anything: the service is replaced by a stand-in."""
import json
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from app.config import Settings, settings
from app.models.email import EmailOutbox
from app.models.user import Role
from app.services import email_service, notification_service
from tests.test_payroll import admin, auth, company, create_run, finalize, fixed_now, hr, make_employee, org  # noqa: F401  (fixtures)


class Service:
    """Stands in for Brevo and remembers what it was asked to send."""

    def __init__(self, *codes):
        self.codes, self.requests = list(codes), []

    def __call__(self, request):
        self.requests.append(request)
        code = self.codes.pop(0) if self.codes else 201
        if code == "down":
            raise httpx.ConnectError("no route")
        return httpx.Response(code, json={"message": "Key abc of ann@office.pk is not valid from 1.2.3.4"})

    @property
    def mails(self):
        return [json.loads(r.content) for r in self.requests]


@pytest.fixture()
def on(monkeypatch):
    monkeypatch.setattr(settings, "EMAIL_API_KEY", "key-123")
    monkeypatch.setattr(settings, "EMAIL_FROM", "hr@office.pk")
    monkeypatch.setattr(settings, "APP_URL", "https://hr.office.pk/")
    started = []
    monkeypatch.setattr(email_service, "start_sending", lambda: started.append(1))
    return started


def work(db, service):
    return email_service.send_waiting(db, httpx.MockTransport(service))


def tell(db, user, kind="leave.rejected"):
    notification_service.notify(db, user.id, kind, "Leave rejected", "Your Sick leave was rejected: private reason")
    db.commit()


def rows(db):
    db.expire_all()
    return [(m.status, m.error) for m in db.query(EmailOutbox).order_by(EmailOutbox.id)]


def test_nothing_is_queued_without_a_key(db_session, make_user):
    tell(db_session, make_user(email="ann@office.pk"))
    assert rows(db_session) == []


def test_an_email_is_sent_after_the_work_is_saved(db_session, make_employee, on):
    user, _ = make_employee(email="ali@office.pk", name="Ali Khan")
    tell(db_session, user)
    assert on == [1] and rows(db_session) == [("waiting", None)]
    service = Service()
    assert work(db_session, service) is False
    mail, request = service.mails[0], service.requests[0]
    assert (request.headers["api-key"], str(request.url)) == ("key-123", "https://api.brevo.com/v3/smtp/email")
    assert mail["to"] == [{"email": "ali@office.pk"}] and mail["sender"] == {"name": "HCM Lite", "email": "hr@office.pk"}
    assert mail["subject"] == "Your leave was not approved" and "Hello Ali," in mail["textContent"] and "https://hr.office.pk\n" in mail["textContent"]
    assert "private reason" not in json.dumps(mail) and "Sick" not in json.dumps(mail)
    assert rows(db_session) == [("sent", None)]
    work(db_session, service)
    assert len(service.requests) == 1  # never twice


def test_work_that_is_undone_sends_nothing(db_session, make_user, on):
    user = make_user(email="ann@office.pk")
    notification_service.notify(db_session, user.id, "leave.approved", "t", "b")
    db_session.rollback()
    db_session.commit()
    assert on == [] and rows(db_session) == []


def test_who_gets_no_email(client, db_session, make_user, on):
    made_up, off, opted_out = make_user(email="a@example.com"), make_user(email="b@office.pk", is_active=False), make_user(email="c@office.pk")
    assert client.put("/notifications/email", json={"enabled": False}, headers=auth(opted_out)).json() == {"available": True, "enabled": False, "address": "c@office.pk"}
    for user in (made_up, off, opted_out):
        tell(db_session, user)
    old = make_user(email="d@office.pk")
    tell(db_session, old)
    db_session.query(EmailOutbox).filter_by(user_id=old.id).one().created_at = datetime.now(timezone.utc) - timedelta(days=2)
    db_session.commit()
    service = Service()
    work(db_session, service)
    assert service.requests == [] and [status for status, _ in rows(db_session)] == ["skipped"] * 4


def test_an_unknown_kind_of_notification_is_not_emailed(db_session, make_user, on):
    tell(db_session, make_user(email="ann@office.pk"), "something.new")
    assert rows(db_session) == []


@pytest.mark.parametrize("code, again, text", [
    ("down", True, "could not be reached"), (500, True, "busy"), (429, True, "busy"), (401, False, "refused the key"), (402, False, "no emails left"),
])
def test_a_problem_of_the_service_keeps_the_email_waiting(db_session, make_user, on, code, again, text):
    tell(db_session, make_user(email="ann@office.pk"))
    tell(db_session, make_user(email="bob@office.pk"))
    service = Service(code)
    assert work(db_session, service) is again
    status, error = rows(db_session)[0]
    assert status == "waiting" and text in error and "1.2.3.4" not in error and "key-123" not in error
    assert len(service.requests) == 1  # the others are not tried while the service has a problem
    work(db_session, service)
    assert rows(db_session) == [("sent", None), ("sent", None)]


def test_one_refused_email_does_not_stop_the_others(db_session, make_user, on):
    tell(db_session, make_user(email="ann@office.pk"))
    tell(db_session, make_user(email="bob@office.pk"))
    work(db_session, Service(400))
    assert [status for status, _ in rows(db_session)] == ["failed", "sent"]


def test_a_finalized_payroll_emails_no_amounts(client, db_session, hr, admin, make_employee, on):
    make_employee(email="ali@office.pk")
    finalize(client, admin, create_run(client, hr).json()["id"])
    service = Service()
    work(db_session, service)
    assert "Your payslip is ready" in [m["subject"] for m in service.mails] and "PKR" not in json.dumps(service.mails)


def test_the_admin_sees_the_state_and_sends_a_test(client, hr, admin, make_user, db_session, on, monkeypatch):
    assert client.get("/settings/email", headers=hr).status_code == 403 and client.post("/settings/email/test", headers=hr).status_code == 403
    tell(db_session, make_user(email="ann@office.pk"))
    work(db_session, Service(401))
    state = client.get("/settings/email", headers=admin).json()
    assert (state["enabled"], state["sender"], state["web_address"], state["waiting"]) == (True, "hr@office.pk", "https://hr.office.pk", 1)
    assert "Authorized IPs" in state["last_problem"] and "key-123" not in json.dumps(state)
    assert client.post("/settings/email/test", headers=auth(make_user(email="x@example.com", role=Role.admin))).json()["ok"] is False
    monkeypatch.setattr(email_service, "send", lambda *a, **k: None)
    boss = make_user(email="boss@office.pk", role=Role.admin)
    assert client.post("/settings/email/test", headers=auth(boss)).json()["ok"] is True


def test_the_test_email_without_a_key(client, admin):
    assert client.post("/settings/email/test", headers=admin).json() == {"ok": False, "message": "Emails are off. Set EMAIL_API_KEY and EMAIL_FROM on the server first."}
    assert client.get("/notifications/email", headers=admin).json()["available"] is False


@pytest.mark.parametrize("address, possible", [
    ("ann@office.pk", True), ("ann@gmail.com", True), ("a@example.com", False), ("a@EXAMPLE.org", False), ("a@company.test", False), ("a@localhost", False), ("a@myexample.com", True),
])
def test_made_up_addresses(address, possible):
    assert email_service.deliverable(address) is possible


def test_the_link_falls_back_to_the_web_apps_address():
    base = {"DATABASE_URL": "sqlite://", "SECRET_KEY": "k", "_env_file": None}
    assert Settings(**base, CORS_ORIGINS="https://hr.office.pk, https://b.office.pk", APP_URL="").web_address == "https://hr.office.pk"
    assert Settings(**base, APP_URL="https://a.pk/").web_address == "https://a.pk" and Settings(**base, EMAIL_API_KEY="x", EMAIL_FROM="").email_enabled is False


def test_the_worker_tries_again_after_a_short_problem(monkeypatch, on):
    answers, pauses = [True, True, False], []
    monkeypatch.setattr(email_service, "send_waiting", lambda db: answers.pop(0))
    monkeypatch.setattr(email_service.time, "sleep", pauses.append)
    email_service._work()
    assert answers == [] and pauses == [60, 60]
