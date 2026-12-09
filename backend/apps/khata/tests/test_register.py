import uuid

import pytest
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.billing.payments import record_payment, refund_payment
from apps.core.testing import assert_other_shop_hidden
from apps.customers.models import Customer
from apps.devices.models import Device
from apps.jobs.models import Job
from apps.khata.models import CashRegisterSession, ExpenseCategory

pytestmark = pytest.mark.django_db


def test_hand_computed_register_fixture_and_outside_session_payments(world, client_for):
    """
    Hand-computed fixture (Task 3A):
    - Opening: ₹500 (50_000p)
    - Cash payment in: ₹1,200 (120_000p)
    - UPI payment in: ₹800 (80_000p)
    - Cash refund out: ₹200 (20_000p)
    - Cash expense: ₹150 (15_000p)
    - UPI expense: ₹100 (10_000p)
    -> Expected cash = ₹1,350 (135_000p)
    -> Expected UPI = ₹800 (80_000p) [UPI expense does not reduce UPI received; shown separately as upi_expenses_paise]
    -> Counted cash = ₹1,300 (130_000p)
    -> Difference = -₹50 (-5_000p)
    """
    owner = client_for(world.owner_a, world.shop_a)
    tea_cat = ExpenseCategory.objects.get(shop=world.shop_a, code="tea_snacks")
    cust = Customer.objects.create(shop=world.shop_a, name="Fixture Customer", phone="+919800002211")
    dev = Device.objects.create(shop=world.shop_a, customer=cust, category="mobile", model="Galaxy")
    job = Job.objects.create(
        shop=world.shop_a,
        customer=cust,
        device=dev,
        job_no=1,
        fault_description="Display",
        estimate_paise=300_000,
        received_at=timezone.now(),
    )

    # Record a payment BEFORE opening the register (should appear as outside_session)
    record_payment(
        shop=world.shop_a,
        actor=world.owner_a,
        job=job,
        mode="cash",
        amount_paise=30_000,
        idempotency_key=uuid.uuid4(),
    )

    # 1. Open register with ₹500 (50_000 paise)
    r_open = owner.post("/api/v1/register/open/", {"opening_cash_paise": 50_000}, format="json")
    assert r_open.status_code == 201
    session_id = r_open.json()["data"]["id"]

    # 2. Cash payment in ₹1,200 (120_000 paise)
    cash_pay = record_payment(
        shop=world.shop_a,
        actor=world.owner_a,
        job=job,
        mode="cash",
        amount_paise=120_000,
        idempotency_key=uuid.uuid4(),
    )
    assert str(cash_pay.register_session_id) == session_id

    # 3. UPI payment in ₹800 (80_000 paise)
    upi_pay = record_payment(
        shop=world.shop_a,
        actor=world.owner_a,
        job=job,
        mode="upi",
        amount_paise=80_000,
        idempotency_key=uuid.uuid4(),
    )
    assert str(upi_pay.register_session_id) == session_id

    # 4. Cash refund out ₹200 (20_000 paise)
    refund = refund_payment(
        payment=cash_pay,
        actor=world.owner_a,
        amount_paise=20_000,
        reason="Partial adjustment",
        idempotency_key=uuid.uuid4(),
    )
    assert str(refund.register_session_id) == session_id

    # 5. Cash expense ₹150 (15_000 paise)
    r_cash_exp = owner.post(
        "/api/v1/expenses/",
        {"category_id": str(tea_cat.id), "amount_paise": 15_000, "paid_via": "cash", "note": "Snacks"},
        format="json",
    )
    assert r_cash_exp.status_code == 201

    # 6. UPI expense ₹100 (10_000 paise)
    r_upi_exp = owner.post(
        "/api/v1/expenses/",
        {"category_id": str(tea_cat.id), "amount_paise": 10_000, "paid_via": "upi", "note": "Online tea"},
        format="json",
    )
    assert r_upi_exp.status_code == 201

    # Check live totals on /register/current/
    r_curr = owner.get("/api/v1/register/current/")
    assert r_curr.status_code == 200
    totals = r_curr.json()["data"]["totals"]
    assert totals["opening_cash_paise"] == 50_000
    assert totals["cash_in_paise"] == 120_000
    assert totals["cash_out_paise"] == 20_000
    assert totals["cash_expenses_paise"] == 15_000
    assert totals["upi_expenses_paise"] == 10_000
    assert totals["expected_cash_paise"] == 135_000  # ₹1,350
    assert totals["expected_upi_paise"] == 80_000  # ₹800 (UPI expense does NOT reduce UPI received)
    assert totals["outside_session_count"] == 1
    assert totals["outside_session_paise"] == 30_000

    # 7. Close register counting ₹1,300 (2x₹500 + 1x₹200 + 1x₹100 = ₹1,300)
    r_close = owner.post(
        "/api/v1/register/close/",
        {
            "counted_cash_paise": 130_000,
            "denominations": {"500": 2, "200": 1, "100": 1, "50": 0, "20": 0, "10": 0, "coins_paise": 0},
            "notes": "Short by 50",
        },
        format="json",
    )
    assert r_close.status_code == 200
    closed = r_close.json()["data"]
    assert closed["expected_cash_paise"] == 135_000
    assert closed["expected_upi_paise"] == 80_000
    assert closed["counted_cash_paise"] == 130_000
    assert closed["difference_paise"] == -5_000  # -₹50
    assert closed["denominations"]["500"] == 2
    assert closed["is_open"] is False

    # Current is now null
    r_curr_after = owner.get("/api/v1/register/current/")
    assert r_curr_after.status_code == 200
    assert r_curr_after.json()["data"] is None


def test_only_one_open_session_close_twice_fails_and_reopen_permissions_audited(world, client_for):
    owner = client_for(world.owner_a, world.shop_a)
    manager = client_for(world.manager_a, world.shop_a)
    front_desk = client_for(world.front_desk_a, world.shop_a)
    engineer = client_for(world.engineer_a, world.shop_a)

    # Engineer forbidden on all register endpoints
    assert engineer.get("/api/v1/register/current/").status_code == 403
    assert engineer.post("/api/v1/register/open/", {"opening_cash_paise": 0}, format="json").status_code == 403
    assert engineer.post("/api/v1/register/close/", {"counted_cash_paise": 0}, format="json").status_code == 403
    assert engineer.get("/api/v1/register/sessions/").status_code == 403

    # Front desk can open
    r_open = front_desk.post("/api/v1/register/open/", {"opening_cash_paise": 10_000}, format="json")
    assert r_open.status_code == 201
    session_id = r_open.json()["data"]["id"]

    # Opening a second session while one is open fails
    r_open_twice = manager.post("/api/v1/register/open/", {"opening_cash_paise": 20_000}, format="json")
    assert r_open_twice.status_code == 409
    assert r_open_twice.json()["error"]["code"] == "register.already_open"

    # Close session
    r_close = front_desk.post("/api/v1/register/close/", {"counted_cash_paise": 10_000}, format="json")
    assert r_close.status_code == 200

    # Closing twice fails
    r_close_twice = owner.post("/api/v1/register/close/", {"counted_cash_paise": 10_000}, format="json")
    assert r_close_twice.status_code == 409
    assert r_close_twice.json()["error"]["code"] == "register.not_open"

    # Reopen requires register.reopen (Manager, Front Desk, Engineer all get 403)
    for role_client in (manager, front_desk, engineer):
        r_reopen_denied = role_client.post(
            f"/api/v1/register/sessions/{session_id}/reopen/",
            {"reason": "Forgot bill"},
            format="json",
        )
        assert r_reopen_denied.status_code == 403

    # Owner can reopen with reason
    r_reopen = owner.post(
        f"/api/v1/register/sessions/{session_id}/reopen/",
        {"reason": "Missed cash entry"},
        format="json",
    )
    assert r_reopen.status_code == 200
    reopened = r_reopen.json()["data"]
    assert reopened["is_open"] is True
    assert reopened["reopen_reason"] == "Missed cash entry"

    # Audit logs recorded for open, close, reopen
    assert AuditLog.objects.filter(shop=world.shop_a, action="register.opened").exists()
    assert AuditLog.objects.filter(shop=world.shop_a, action="register.closed").exists()
    assert AuditLog.objects.filter(shop=world.shop_a, action="register.reopened").exists()

    # Other shop isolation
    other_session = CashRegisterSession.objects.create(
        shop=world.shop_b,
        opened_by=world.owner_b,
        opening_cash_paise=10_000,
    )
    assert_other_shop_hidden(owner, f"/api/v1/register/sessions/{other_session.id}/", methods=("get",))
    r_cross_reopen = owner.post(
        f"/api/v1/register/sessions/{other_session.id}/reopen/",
        {"reason": "Hacked"},
        format="json",
    )
    assert r_cross_reopen.status_code == 404
