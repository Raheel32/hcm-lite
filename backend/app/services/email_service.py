"""Emails for notifications, through Brevo's web API. Render's free plan blocks normal email ports, so SMTP is no option.

  - An email never says what happened in detail: no amounts, reasons or notes. It says that something is new and links to the app.
  - It is queued in the same transaction as the notification and sent afterwards in the background, so a slow or broken email
    service can never delay or undo someone's work.
  - Passwords are never sent by email.
"""
import logging
import threading
import time
from datetime import datetime, timedelta, timezone

import httpx
from sqlalchemy import event, func
from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal
from app.models.email import EmailOutbox, EmailPreference
from app.models.employee import Employee
from app.models.user import User

log = logging.getLogger(__name__)

URL = "https://api.brevo.com/v3/smtp/email"
TIMEOUT_SECONDS = 15
GIVE_UP_AFTER = timedelta(hours=24)  # an older email would only confuse
KEEP = timedelta(days=30)
TRIES, PAUSE_SECONDS = 3, 60

# Subject and sentence for each kind of notification that also goes out as an email
MESSAGES = {
    "leave.submitted": ("New leave request", "A leave request is waiting for your decision."),
    "leave.approved": ("Your leave was approved", "HR approved your leave request."),
    "leave.rejected": ("Your leave was not approved", "HR decided on your leave request. The reason is in the app."),
    "correction.submitted": ("New attendance correction request", "An attendance correction is waiting for your decision."),
    "correction.approved": ("Your attendance was corrected", "HR approved your attendance correction."),
    "correction.rejected": ("Your attendance correction was not approved", "HR decided on your attendance correction. The reason is in the app."),
    "payslip.ready": ("Your payslip is ready", "A new payslip is ready for you."),
    "payroll.finalized": ("Payroll finalized", "The Admin finalized a payroll month."),
    "document.added": ("New document in your file", "HR added a document to your file."),
}
# Addresses that can never receive an email. Sending there would harm the sender's reputation.
_NOWHERE = ("example.com", "example.org", "example.net", "test.com", ".test", ".example", ".invalid", ".localhost", "@localhost")

ACCOUNT_PROBLEM = ("The email service refused the key. Check EMAIL_API_KEY, and in Brevo switch off the blocking of unknown IP addresses "
                   "for API keys (Settings, Security, Authorized IPs).")


class Refused(Exception):
    """This one email cannot be sent, and trying again would not help."""


class NotNow(Exception):
    """The service or the account has a problem. The email keeps waiting."""

    def __init__(self, message: str, retry: bool):
        super().__init__(message)
        self.retry = retry  # is it worth trying again in a minute?


def deliverable(address: str) -> bool:
    domain = address.lower().rpartition("@")[2]
    return not any(domain == end.lstrip("@.") or (end.startswith(".") and domain.endswith(end)) for end in _NOWHERE)


# ---------- sending one email ----------

def _text(name: str, sentence: str) -> str:
    where = f"Open HCM Lite: {settings.web_address}" if settings.web_address else "Open HCM Lite to see it."
    return (f"Hello {name},\n\n{sentence}\n\n{where}\n\n"
            "You get this email because you have an HCM Lite login. You can switch these emails off in the app, under Announcements.\n")


def send(address: str, subject: str, text: str, transport: httpx.BaseTransport | None = None) -> None:
    body = {
        "sender": {"name": settings.EMAIL_FROM_NAME, "email": settings.EMAIL_FROM},
        "to": [{"email": address}],
        "subject": subject,
        "textContent": text,
    }
    try:
        with httpx.Client(timeout=TIMEOUT_SECONDS, transport=transport) as http:
            code = http.post(URL, json=body, headers={"api-key": settings.EMAIL_API_KEY}).status_code
    except httpx.HTTPError:
        raise NotNow("The email service could not be reached.", retry=True)
    if code in (200, 201, 202):
        return
    # Only the number is kept: the service's own text can contain addresses
    if code in (401, 403):
        raise NotNow(ACCOUNT_PROBLEM, retry=False)
    if code == 402:
        raise NotNow("The email service has no emails left today.", retry=False)
    if code == 429 or code >= 500:
        raise NotNow(f"The email service is busy (HTTP {code}).", retry=True)
    raise Refused(f"The email service refused the email (HTTP {code}). Is EMAIL_FROM a verified sender in Brevo?")


# ---------- the queue ----------

def queue(db: Session, user_id: int, kind: str) -> None:
    """Called for every notification. The caller commits."""
    if settings.email_enabled and kind in MESSAGES:
        db.add(EmailOutbox(user_id=user_id, kind=kind))
        db.info["emails_waiting"] = True


@event.listens_for(Session, "after_commit")
def _after_commit(session):
    if session.info.pop("emails_waiting", False):
        start_sending()


@event.listens_for(Session, "after_rollback")
def _after_rollback(session):
    session.info.pop("emails_waiting", None)


def wants_email(db: Session, user_id: int) -> bool:
    row = db.get(EmailPreference, user_id)
    return row is None or row.enabled


def _utc(moment: datetime) -> datetime:
    return moment.replace(tzinfo=timezone.utc) if moment.tzinfo is None else moment


def _reason_to_skip(db: Session, user: User | None, mail: EmailOutbox, now: datetime) -> str | None:
    if user is None or not user.is_active:
        return "The login is off."
    if _utc(mail.created_at) < now - GIVE_UP_AFTER:
        return "It waited for more than a day."
    if not deliverable(user.email):
        return "This is a made-up address."
    if not wants_email(db, user.id):
        return "The person switched emails off."
    return None


def send_waiting(db: Session, transport: httpx.BaseTransport | None = None) -> bool:
    """Sends everything that waits. True means: try again in a minute, the service had a short problem."""
    now = datetime.now(timezone.utc)
    db.query(EmailOutbox).filter(EmailOutbox.status != "waiting", EmailOutbox.created_at < now - KEEP).delete(synchronize_session=False)
    db.commit()
    for mail in db.query(EmailOutbox).filter(EmailOutbox.status == "waiting").order_by(EmailOutbox.id).all():
        user = db.get(User, mail.user_id)
        skip = _reason_to_skip(db, user, mail, now)
        try:
            if skip:
                mail.status, mail.error = "skipped", skip
            else:
                name = db.query(Employee.full_name).filter(Employee.user_id == user.id).scalar()
                subject, sentence = MESSAGES[mail.kind]
                send(user.email, subject, _text(name.split()[0] if name else "there", sentence), transport)
                mail.status, mail.error = "sent", None
            mail.done_at = datetime.now(timezone.utc)
        except Refused as exc:
            mail.status, mail.error, mail.done_at = "failed", str(exc)[:200], datetime.now(timezone.utc)
        except NotNow as exc:
            mail.error = str(exc)[:200]
            db.commit()
            return exc.retry
        db.commit()  # after every email, so a restart never sends one twice
    return False


_one_at_a_time = threading.Lock()


def _work() -> None:
    with _one_at_a_time:
        for turn in range(TRIES):
            try:
                with SessionLocal() as db:
                    if not send_waiting(db):
                        return
            except Exception:
                log.exception("Sending emails stopped")  # the emails keep waiting; the next one starts it again
                return
            if turn < TRIES - 1:
                time.sleep(PAUSE_SECONDS)


def start_sending() -> None:
    if settings.email_enabled:
        threading.Thread(target=_work, name="emails", daemon=True).start()


# ---------- settings ----------

def preference(db: Session, user: User) -> dict:
    return {"available": settings.email_enabled, "enabled": wants_email(db, user.id), "address": user.email}


def update_preference(db: Session, user: User, enabled: bool) -> dict:
    row = db.get(EmailPreference, user.id) or EmailPreference(user_id=user.id)
    row.enabled = enabled
    db.add(row)
    db.commit()
    return preference(db, user)


def overview(db: Session) -> dict:
    counts = dict(db.query(EmailOutbox.status, func.count(EmailOutbox.id)).group_by(EmailOutbox.status))
    problem = (
        db.query(EmailOutbox.error).filter(EmailOutbox.status.in_(["waiting", "failed"]), EmailOutbox.error.isnot(None))
        .order_by(EmailOutbox.id.desc()).first()
    )
    return {
        "enabled": settings.email_enabled, "sender": settings.EMAIL_FROM or None, "web_address": settings.web_address or None,
        "waiting": counts.get("waiting", 0), "sent": counts.get("sent", 0), "failed": counts.get("failed", 0),
        "last_problem": problem[0] if problem else None,
    }


def send_test(user: User) -> dict:
    if not settings.email_enabled:
        return {"ok": False, "message": "Emails are off. Set EMAIL_API_KEY and EMAIL_FROM on the server first."}
    if not deliverable(user.email):
        return {"ok": False, "message": f"{user.email} is a made-up address, so nothing was sent."}
    try:
        send(user.email, "HCM Lite test email", _text("there", "This is a test. Emails from HCM Lite work."))
    except (NotNow, Refused) as exc:
        return {"ok": False, "message": str(exc)}
    return {"ok": True, "message": f"A test email is on its way to {user.email}. Look in the spam folder too."}
