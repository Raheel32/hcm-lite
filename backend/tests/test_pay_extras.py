"""Late penalty, tax tables, bonuses, deductions and loans.

February 2026 has 20 working days. Basic 50,000: gross 75,000, 3,750 a day, tax 1,250, net 73,750 with full attendance.
"""
from datetime import date
from decimal import Decimal

import pytest

from app.core import payroll_rules as rules
from app.models.attendance import Attendance, DayStatus
from app.models.audit import AuditLog
from app.models.pay_extras import PayslipExtra, PayslipItem
from tests.test_payroll import (  # noqa: F401  (fixtures)
    FEB, add_record, admin, attend, auth, company, create_run, finalize, fixed_now, hr, make_employee, org, slips, types,
)

NET = 73750


@pytest.fixture()
def ali(make_employee, db_session):
    user, emp = make_employee()
    attend(db_session, emp, *FEB)
    return user, emp


def late(db, emp, days, status=DayStatus.late):
    for record in db.query(Attendance).filter(Attendance.employee_id == emp.id, Attendance.date.in_([date(2026, 2, d) for d in days])):
        record.is_late, record.status = True, status
    db.commit()


def penalty(client, admin, enabled=True, lates=3, days=0.5):
    return client.put("/settings/late-penalty", headers=admin, json={"late_penalty_enabled": enabled, "lates_per_penalty": lates, "penalty_days": days})


def adjust(client, hr, emp, kind="bonus", amount=10000, month=2, title="Eid"):
    return client.post("/payroll/adjustments", headers=hr, json={"employee_id": emp.id, "kind": kind, "title": title, "amount": amount, "year": 2026, "month": month})


def lend(client, hr, emp, amount=12000, installment=5000, month=2, title="Bike"):
    return client.post("/payroll/loans", headers=hr, json={"employee_id": emp.id, "title": title, "amount": amount, "installment": installment, "year": 2026, "month": month})


def pay(client, hr, month=2):
    run = create_run(client, hr, month=month).json()
    return run, slips(client, hr, run["id"])["Ali Khan"]


def loan(client, hr):
    return client.get("/payroll/loans", headers=hr).json()["items"][0]


# ---------- late penalty ----------

def test_late_arrivals_cost_nothing_until_the_admin_switches_it_on(client, hr, ali, db_session):
    late(db_session, ali[1], [2, 3, 4])
    _, slip = pay(client, hr)
    assert (slip["late_count"], slip["late_penalty_days"], slip["net_pay"]) == (3, 0, NET)


@pytest.mark.parametrize("days, expected", [([2, 3], 0), ([2, 3, 4], 0.5), ([2, 3, 4, 5, 6], 0.5), ([2, 3, 4, 5, 6, 9], 1)])
def test_every_three_lates_cost_half_a_day(client, hr, admin, ali, db_session, days, expected):
    penalty(client, admin)
    late(db_session, ali[1], days)
    _, slip = pay(client, hr)
    assert (slip["late_penalty_days"], slip["deduction_days"]) == (expected, expected)
    assert slip["net_pay"] == NET - expected * 3750


def test_a_late_half_day_is_not_charged_twice(client, hr, admin, ali, db_session):
    penalty(client, admin, lates=1)
    late(db_session, ali[1], [2], DayStatus.half_day)
    _, slip = pay(client, hr)
    assert (slip["half_days"], slip["late_count"], slip["deduction_days"]) == (1, 0, 0.5)


def test_the_penalty_never_exceeds_the_days_employed(client, hr, admin, ali, db_session):
    penalty(client, admin, lates=1, days=1)
    late(db_session, ali[1], range(2, 28))
    _, slip = pay(client, hr)
    assert slip["deduction_days"] == 20 and slip["net_pay"] == 0


def test_who_may_change_the_penalty_and_what_is_accepted(client, hr, admin, ali):
    assert penalty(client, hr).status_code == 403
    assert client.get("/settings/late-penalty", headers=auth(ali[0])).status_code == 403
    assert penalty(client, admin, lates=0).status_code == 422
    assert penalty(client, admin, days=0.3).status_code == 422
    assert penalty(client, admin, lates=4, days=1).json() == {"late_penalty_enabled": True, "lates_per_penalty": 4, "penalty_days": 1.0}
    assert client.get("/settings/late-penalty", headers=hr).json()["lates_per_penalty"] == 4


# ---------- tax tables ----------

FLAT = [{"up_to": 600000, "rate": 0}, {"up_to": None, "rate": 10}]


def tax(client, who, bands=FLAT, month=2, year=2026):
    return client.post("/settings/tax-tables", headers=who, json={"year": year, "month": month, "bands": bands})


def test_the_fixed_amounts_are_worked_out_from_the_bands():
    bands = [{"up_to": high and float(high), "rate": float(rate * 100)} for _, high, _, rate in rules.TAX_SLABS]
    assert rules.build_slabs(bands) == rules.TAX_SLABS  # the table from the brief comes out exactly
    real = [(600000, 0), (1200000, 1), (2200000, 11), (3200000, 20), (4100000, 25), (5600000, 29), (7000000, 32), (None, 35)]
    slabs = rules.build_slabs([{"up_to": u, "rate": r} for u, r in real])
    assert [int(base) for _, _, base, _ in slabs] == [0, 0, 6000, 116000, 316000, 541000, 976000, 1424000]
    assert rules.monthly_tax(180000, slabs) == Decimal("9300.00")


def test_a_table_counts_from_its_month_on(client, hr, admin, ali, db_session):
    attend(db_session, ali[1], date(2026, 1, 1), date(2026, 1, 31))
    assert tax(client, admin).status_code == 201
    assert pay(client, hr, month=1)[1]["tax"] == 1250  # January: still the table from the brief
    assert pay(client, hr, month=2)[1]["tax"] == 2500  # 10% of 300,000 / 12
    assert client.get(f"/payroll/salary-structure/{ali[1].id}", headers=hr).json()["estimated_monthly_tax"] == 2500


def test_a_draft_must_be_recalculated_after_the_tax_changed(client, hr, admin, ali):
    run, _ = pay(client, hr)
    table = tax(client, admin).json()
    assert client.get(f"/payroll/runs/{run['id']}", headers=hr).json()["needs_recalculation"] is True
    refused = finalize(client, admin, run["id"])
    assert refused.status_code == 409 and "recalculate" in refused.json()["detail"]
    assert client.post(f"/payroll/runs/{run['id']}/recalculate", headers=hr).json()["needs_recalculation"] is False
    edited = {"year": 2026, "month": 2, "bands": [{"up_to": None, "rate": 5}]}
    assert client.put(f"/settings/tax-tables/{table['id']}", json=edited, headers=admin).status_code == 200
    assert finalize(client, admin, run["id"]).status_code == 409  # the same table, but edited
    client.post(f"/payroll/runs/{run['id']}/recalculate", headers=hr)
    client.delete(f"/settings/tax-tables/{table['id']}", headers=admin)
    assert finalize(client, admin, run["id"]).status_code == 409  # deleted
    client.post(f"/payroll/runs/{run['id']}/recalculate", headers=hr)
    assert finalize(client, admin, run["id"]).status_code == 200


def test_a_finalized_payslip_never_changes(client, hr, admin, ali):
    run, _ = pay(client, hr)
    finalize(client, admin, run["id"])
    tax(client, admin)
    penalty(client, admin)
    after = client.get(f"/payroll/runs/{run['id']}", headers=hr).json()
    assert after["needs_recalculation"] is False and slips(client, hr, run["id"])["Ali Khan"]["tax"] == 1250


@pytest.mark.parametrize("bands", [
    [], [{"up_to": 600000, "rate": 0}], [{"up_to": None, "rate": 0}, {"up_to": None, "rate": 5}],
    [{"up_to": 600000, "rate": 0}, {"up_to": 500000, "rate": 5}, {"up_to": None, "rate": 9}], [{"up_to": None, "rate": 101}],
])
def test_broken_tax_tables_are_refused(client, admin, company, bands):
    assert tax(client, admin, bands).status_code == 422


def test_tax_tables_are_for_the_admin(client, hr, admin, ali, db_session):
    assert tax(client, hr).status_code == 403
    first = tax(client, admin).json()
    assert tax(client, admin).status_code == 409  # one table per month
    listed = client.get("/settings/tax-tables", headers=hr).json()
    assert listed["current_id"] == first["id"] and [b["base_tax"] for b in listed["standard"]["bands"]] == [0, 0, 30000, 210000, 510000]
    assert client.get("/settings/tax-tables", headers=auth(ali[0])).status_code == 403
    assert client.delete("/settings/tax-tables/99", headers=admin).status_code == 404
    assert db_session.query(AuditLog).filter_by(action="tax_table.create").count() == 1


# ---------- bonuses and deductions ----------

def test_a_bonus_is_paid_and_taxed_in_its_month(client, hr, ali):
    assert adjust(client, hr, ali[1], amount=100000).status_code == 201
    run, slip = pay(client, hr)
    assert slip["bonus"] == 100000 and slip["tax"] == 1250 + 5000  # yearly income 900,000: the bonus falls in the 5% band
    assert slip["net_pay"] == 75000 + 100000 - 6250
    assert run["totals"]["bonus"] == 100000 and run["totals"]["net_pay"] == slip["net_pay"]


def test_a_bonus_that_reaches_a_higher_band():
    assert rules.bonus_tax(75000, 400000) == Decimal("30000.00")  # 300,000 at 5% and 100,000 at 15%


def test_a_deduction_never_makes_the_pay_negative(client, hr, admin, ali, db_session):
    adjust(client, hr, ali[1], kind="deduction", amount=500000, title="Laptop")
    lend(client, hr, ali[1])
    run, slip = pay(client, hr)
    assert slip["net_pay"] == 0 and slip["other_deductions"] == NET and slip["loan_repayment"] == 0
    assert [(i["amount"], i["full_amount"]) for i in slip["items"]] == [(NET, 500000), (0, 5000)]
    assert finalize(client, admin, run["id"]).status_code == 200
    assert loan(client, hr)["balance"] == 12000  # nothing was taken, so nothing was paid back


def test_changes_after_the_draft_block_finalizing(client, hr, admin, ali):
    run, _ = pay(client, hr)
    item = adjust(client, hr, ali[1]).json()
    assert finalize(client, admin, run["id"]).status_code == 409
    client.post(f"/payroll/runs/{run['id']}/recalculate", headers=hr)
    assert client.delete(f"/payroll/adjustments/{item['id']}", headers=hr).status_code == 204
    assert finalize(client, admin, run["id"]).status_code == 409
    client.post(f"/payroll/runs/{run['id']}/recalculate", headers=hr)
    assert finalize(client, admin, run["id"]).status_code == 200
    late_item = adjust(client, hr, ali[1])
    assert late_item.status_code == 409 and "finalized" in late_item.json()["detail"]


def test_a_paid_bonus_cannot_be_removed(client, hr, admin, ali):
    item = adjust(client, hr, ali[1]).json()
    run, _ = pay(client, hr)
    finalize(client, admin, run["id"])
    assert client.delete(f"/payroll/adjustments/{item['id']}", headers=hr).status_code == 409
    listed = client.get("/payroll/adjustments?year=2026&month=2", headers=admin).json()
    assert listed["run_status"] == "finalized" and len(listed["items"]) == 1


def test_bonus_rules(client, hr, admin, ali, make_employee):
    _, new = make_employee(email="new@t.com", name="New", join=date(2026, 3, 1))
    assert adjust(client, hr, new).status_code == 400  # joined in March
    assert adjust(client, admin, ali[1]).status_code == 403
    assert adjust(client, hr, ali[1], amount=0).status_code == 422
    assert adjust(client, hr, ali[1], kind="loan").status_code == 422
    assert adjust(client, hr, ali[1], title="  ").status_code == 422
    assert client.delete("/payroll/adjustments/99", headers=hr).status_code == 404


# ---------- loans ----------

def test_a_loan_is_paid_back_month_by_month(client, hr, admin, ali, db_session):
    assert lend(client, hr, ali[1]).json()["status"] == "active"
    taken = []
    for month in (2, 3, 4, 5):
        attend(db_session, ali[1], date(2026, month, 1), date(2026, month, 28)) if month > 2 else None
        run, slip = pay(client, hr, month)
        taken.append(slip["loan_repayment"])
        assert finalize(client, admin, run["id"]).status_code == 200
    assert taken == [5000, 5000, 2000, 0]
    assert (loan(client, hr)["status"], loan(client, hr)["balance"]) == ("paid", 0)


def test_two_open_drafts_never_take_more_than_the_loan(client, hr, admin, ali, db_session):
    attend(db_session, ali[1], date(2026, 3, 1), date(2026, 3, 31))
    lend(client, hr, ali[1], amount=6000)
    (feb, a), (mar, b) = pay(client, hr, 2), pay(client, hr, 3)
    assert (a["loan_repayment"], b["loan_repayment"]) == (5000, 1000)
    assert loan(client, hr)["balance"] == 6000  # drafts are not payments yet
    assert client.post(f"/payroll/runs/{feb['id']}/recalculate", headers=hr).json()["totals"]["loan_repayment"] == 5000
    assert finalize(client, admin, feb["id"]).status_code == 200 and finalize(client, admin, mar["id"]).status_code == 200
    assert loan(client, hr)["balance"] == 0


def test_a_loan_starts_in_its_month(client, hr, ali):
    lend(client, hr, ali[1], month=3)
    assert pay(client, hr, 2)[1]["loan_repayment"] == 0


def test_changing_and_ending_a_loan(client, hr, admin, ali):
    item = lend(client, hr, ali[1]).json()
    run, _ = pay(client, hr)
    assert client.put(f"/payroll/loans/{item['id']}", json={"installment": 20000}, headers=hr).status_code == 400
    assert client.put(f"/payroll/loans/{item['id']}", json={"installment": 12000}, headers=hr).json()["installment"] == 12000
    assert finalize(client, admin, run["id"]).status_code == 409
    done = client.post(f"/payroll/loans/{item['id']}/close", json={"note": "Paid in cash"}, headers=hr).json()
    assert (done["status"], done["closed_note"]) == ("closed", "Paid in cash")
    assert client.post(f"/payroll/loans/{item['id']}/close", json={"note": "Again"}, headers=hr).status_code == 409
    assert client.post(f"/payroll/runs/{run['id']}/recalculate", headers=hr).json()["totals"]["loan_repayment"] == 0
    assert finalize(client, admin, run["id"]).status_code == 200


def test_who_sees_loans(client, hr, admin, ali, make_employee):
    other, _ = make_employee(email="other@t.com", name="Other")
    lend(client, hr, ali[1])
    assert lend(client, admin, ali[1]).status_code == 403
    assert client.get("/payroll/loans", headers=auth(ali[0])).status_code == 403
    assert len(client.get("/payroll/loans/me", headers=auth(ali[0])).json()["items"]) == 1
    assert client.get("/payroll/loans/me", headers=auth(other)).json()["items"] == []
    assert lend(client, hr, ali[1], amount=100, installment=200).status_code == 422


# ---------- where the numbers show up ----------

def test_the_pdf_dashboard_and_export_include_them(client, hr, admin, ali, db_session):
    penalty(client, admin)
    late(db_session, ali[1], [2, 3, 4])
    adjust(client, hr, ali[1], amount=100000, title="Eid bonus")
    lend(client, hr, ali[1])
    run, slip = pay(client, hr)
    finalize(client, admin, run["id"])
    text = client.get(f"/payroll/payslips/{slip['id']}/pdf", headers=auth(ali[0])).content
    for part in (b"Bonus: Eid bonus", b"Loan installment: Bike", b"Late penalty days", b"3 late arrivals"):
        assert part in text
    mine = client.get("/dashboard/me", headers=auth(ali[0])).json()["last_payslip"]
    assert mine["gross_pay"] == 175000 and mine["net_pay"] == slip["net_pay"] == 75000 - 1875 + 100000 - 6250 - 5000
    export = client.get(f"/payroll/runs/{run['id']}/export", headers=admin).content.decode("utf-8-sig")
    assert "loan_repayment" in export and "100000" in export


def test_a_long_payslip_continues_on_a_second_page(client, hr, ali):
    for n in range(25):
        adjust(client, hr, ali[1], amount=100, title=f"Bonus number {n} with a rather long explanation to read")
    _, slip = pay(client, hr)
    pdf = client.get(f"/payroll/payslips/{slip['id']}/pdf", headers=hr).content
    assert pdf.count(b"/Type /Page\n") == 2 and b"Bonus number 24" in pdf and b"Net pay" in pdf


def test_deleting_and_recalculating_leave_nothing_behind(client, hr, ali, db_session):
    adjust(client, hr, ali[1])
    lend(client, hr, ali[1])
    run, _ = pay(client, hr)
    client.post(f"/payroll/runs/{run['id']}/recalculate", headers=hr)
    assert (db_session.query(PayslipExtra).count(), db_session.query(PayslipItem).count()) == (1, 2)
    assert client.delete(f"/payroll/runs/{run['id']}", headers=hr).status_code == 204
    assert (db_session.query(PayslipExtra).count(), db_session.query(PayslipItem).count()) == (0, 0)


def test_the_assistant_knows_the_current_rules(client, admin, company, db_session):
    from app.services.ai_prompts import policy_text
    assert "do not reduce the pay" in policy_text(db_session)
    penalty(client, admin)
    tax(client, admin)
    text = policy_text(db_session)
    assert "Every 3 late arrivals in a month cost 0.5 day" in text and "10% of the part above 600,000" in text
