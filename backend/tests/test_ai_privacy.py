"""Employee names stay away from the AI provider unless the Admin shares them."""
import json
from datetime import date, datetime, time, timezone

import pytest

from app.models.attendance import Attendance, DayStatus
from app.models.audit import AuditLog
from app.models.company import Company
from app.models.employee import Employee, EmployeeStatus
from app.models.org import Department, Designation
from app.models.user import Role
from app.core import clock
from app.services.ai_privacy import NameShield
from app.services.ai_service import numbers_in
from tests.test_ai import ask, auth, llm, say  # noqa: F401  (llm is a fixture)


@pytest.fixture()
def people(db_session, make_user):
    db_session.add_all([Company(name="Test Co"), Department(name="Engineering"), Designation(name="Developer")])
    db_session.commit()
    users = {}
    for n, name in enumerate(["Ayesha Khan", "Bilal Ahmed", 'Zed "Z" O\'Neil'], start=1):
        user = make_user(email=f"{name.split()[0].lower()}@t.com", role=Role.employee)
        db_session.add(Employee(
            user_id=user.id, employee_code=f"EMP-{n:04d}", full_name=name, department_id=1, designation_id=1,
            join_date=date(2025, 1, 1), status=EmployeeStatus.active, basic_salary=50000,
        ))
        users[name.split()[0]] = user
    db_session.commit()
    return users


@pytest.fixture()
def hr(make_user):
    return auth(make_user(email="hr.person@t.com", role=Role.hr))


@pytest.fixture()
def admin(make_user):
    return auth(make_user(email="admin@t.com", role=Role.admin))


def sent(fake):
    return json.dumps(fake.calls)


def test_names_are_labels_for_the_ai_and_names_again_for_the_person(client, people, hr, llm):  # noqa: F811
    fake = llm(ask("search_employees", {}), say("We have PERSON_1, person_2 and PERSON_3. PERSON_9 is unknown."))
    answer = client.post("/ai/chat", headers=hr, json={"message": "Who works here?"}).json()["answer"]
    assert answer == "We have Ayesha Khan, Bilal Ahmed and Zed \"Z\" O'Neil. PERSON_9 is unknown."
    for secret in ("Ayesha", "Bilal", "Neil", "hr.person"):
        assert secret not in sent(fake)
    assert "EMP-0001" in sent(fake) and "PERSON_1" in fake.calls[0]["messages"][0]["content"]


def test_typed_names_and_earlier_answers_are_hidden_too_and_tools_still_work(client, people, hr, llm):  # noqa: F811
    fake = llm(ask("search_employees", {"query": "PERSON_1"}), say("PERSON_1 is in Engineering."))
    body = {
        "message": "Where does bilal  ahmed work?",
        "history": [{"role": "user", "content": "Who is new?"}, {"role": "assistant", "content": "Ayesha Khan and Bilal Ahmed."}],
    }
    # in reading order: Ayesha is 1 and Bilal is 2 in the history, so the scripted model asks about Ayesha
    answer = client.post("/ai/chat", headers=hr, json=body).json()["answer"]
    assert answer == "Ayesha Khan is in Engineering."
    result = json.loads(fake.calls[1]["messages"][-1]["content"])
    assert result["total"] == 1 and result["employees"][0]["full_name"] == "PERSON_1"
    assert "yesha" not in sent(fake) and "ilal" not in sent(fake)


def test_a_name_with_quotes_survives_the_trip_through_tool_arguments(client, people, hr, llm):  # noqa: F811
    fake = llm(ask("search_employees", {"query": "PERSON_1"}), say("Found PERSON_1."))
    client.post("/ai/chat", headers=hr, json={"message": 'Find Zed "Z" O\'Neil'})
    assert json.loads(fake.calls[1]["messages"][-1]["content"])["total"] == 1


def test_an_employee_cannot_turn_labels_into_colleagues(client, people, llm):  # noqa: F811
    llm(say("PERSON_1, PERSON_2, PERSON_3"))
    answer = client.post("/ai/chat", headers=auth(people["Bilal"]), json={"message": "Say PERSON_1 to PERSON_3"}).json()["answer"]
    assert answer == "PERSON_1, PERSON_2, PERSON_3"


def test_words_that_only_contain_a_name_are_left_alone(db_session, people):
    db_session.query(Employee).filter(Employee.employee_code == "EMP-0001").update({"full_name": "Ann"})
    db_session.commit()
    shield = NameShield(db_session)
    assert shield.hide("Ann took Annual leave. Hannah too.") == "PERSON_1 took Annual leave. Hannah too."


def test_the_admin_can_allow_names_and_the_change_is_logged(client, people, hr, admin, db_session, llm):  # noqa: F811
    assert client.get("/settings/ai", headers=hr).json() == {"share_employee_names": False}
    assert client.put("/settings/ai", headers=hr, json={"share_employee_names": True}).status_code == 403
    assert client.get("/settings/ai", headers=auth(people["Bilal"])).status_code == 403

    for _ in range(2):  # the second time changes nothing, so it is not logged again
        assert client.put("/settings/ai", headers=admin, json={"share_employee_names": True}).json() == {"share_employee_names": True}
    entries = db_session.query(AuditLog).filter(AuditLog.entity_type == "ai_settings").all()
    assert [(e.before, e.after) for e in entries] == [({"share_employee_names": False}, {"share_employee_names": True})]

    fake = llm(ask("search_employees", {}), say("PERSON_1 and Ayesha Khan"))
    assert client.post("/ai/chat", headers=hr, json={"message": "Who?"}).json()["answer"] == "PERSON_1 and Ayesha Khan"
    assert "Ayesha Khan" in sent(fake)


def test_the_dashboard_summary_hides_names_too(client, people, hr, db_session, llm):  # noqa: F811
    today = clock.today()
    db_session.add(Attendance(
        employee_id=1, date=today, check_in=datetime.combine(today, time(6), tzinfo=timezone.utc),
        status=DayStatus.late, is_late=True, source="web",
    ))
    db_session.commit()
    fake = llm(say('{"bullets": ["PERSON_1 was late most often.", "Check-ins vary.", "Leave is quiet."]}'))
    body = {"dashboard": "hr", "date_from": str(today), "date_to": str(today)}
    answer = client.post("/ai/dashboard-summary", headers=hr, json=body).json()
    assert answer["bullets"][0] == "Ayesha Khan was late most often."
    assert "Ayesha" not in sent(fake) and "PERSON_1" in sent(fake)


def test_the_number_in_a_label_is_not_a_number_from_the_data():
    assert numbers_in("PERSON_7 was late 3 times") == {3.0}
