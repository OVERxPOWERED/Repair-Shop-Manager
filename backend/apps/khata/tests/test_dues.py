import datetime
import uuid

import pytest
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.billing.models import Payment
from apps.billing.payments import job_balance_paise, record_payment
from apps.core.api.errors import DomainError
from apps.core.time import IST
from apps.customers.models import Customer
from apps.devices.models import Device
from apps.jobs.models import Job, JobStatus
from apps.khata.dues import collect_dues, customer_balance_paise
from apps.khata.models import CustomerLedgerEntry

pytestmark = pytest.mark.django_db


def _make_job(
    shop,
    actor,
    customer,
    device,
    *,
    job_no: int,
    status: str,
    total_paise: int,
    estimate_paise: int = 0,
    delivered_at=None,
    received_at=None,
):
    return Job.objects.create(
        shop=shop,
        customer=customer,
        device=device,
        job_no=job_no,
        status=status,
        fault_description="Display issue",
        estimate_paise=estimate_paise or total_paise,
        total_paise=total_paise,
        received_at=received_at or timezone.now(),
        delivered_at=delivered_at,
        delivered_by=actor if status == JobStatus.DELIVERED else None,
    )


def test_hand_computed_udhaar_fixture(world, client_for):
    """
    Hand-computed fixture (Task 3B):
    - Job A delivered 1 Dec: total ₹1,500 (150_000p), advance ₹500 (50_000p) paid before delivery -> due ₹1,000.
    - Job B delivered 5 Dec: total ₹800 (80_000p), nothing paid -> due ₹800.
    - Job C not delivered: total ₹2,000 (200_000p), advance ₹300 (30_000p) -> NOT in dues.
    - Opening balance from paper khata: ₹400 (40_000p).
    - Balance = 1,000 + 800 + 400 = ₹2,200 (220_000p).
    - Collect ₹1,500 cash -> ₹1,000 on Job A (oldest) + ₹500 on Job B; balance ₹700 (Job B ₹300 + opening ₹400).
    - Collect ₹700 UPI -> ₹300 on Job B + ₹400 customer-level; balance ₹0.
    - Adjustment -₹50 (write-off, reason given) -> balance -₹50 (credit).
    """
    owner = client_for(world.owner_a, world.shop_a)
    cust = Customer.objects.create(shop=world.shop_a, name="Ramesh Trader", phone="+919800003301")
    dev = Device.objects.create(shop=world.shop_a, customer=cust, category="mobile", model="Redmi Note 12")

    dec1 = datetime.datetime(2026, 12, 1, 14, 0, tzinfo=IST).astimezone(datetime.UTC)
    nov29 = datetime.datetime(2026, 11, 29, 11, 0, tzinfo=IST).astimezone(datetime.UTC)
    dec5 = datetime.datetime(2026, 12, 5, 16, 0, tzinfo=IST).astimezone(datetime.UTC)

    job_a = _make_job(
        world.shop_a,
        world.owner_a,
        cust,
        dev,
        job_no=101,
        status=JobStatus.DELIVERED,
        total_paise=150_000,
        delivered_at=dec1,
        received_at=nov29,
    )
    adv_a = record_payment(
        shop=world.shop_a,
        actor=world.owner_a,
        job=job_a,
        mode="cash",
        amount_paise=50_000,
        idempotency_key=uuid.uuid4(),
        notes="Advance before delivery",
    )
    Payment.objects.filter(id=adv_a.id).update(received_at=nov29)

    job_b = _make_job(
        world.shop_a,
        world.owner_a,
        cust,
        dev,
        job_no=102,
        status=JobStatus.DELIVERED,
        total_paise=80_000,
        delivered_at=dec5,
    )

    # Job C not delivered: must NOT be counted in dues or ledger running balance
    job_c = _make_job(
        world.shop_a,
        world.owner_a,
        cust,
        dev,
        job_no=103,
        status=JobStatus.IN_REPAIR,
        total_paise=200_000,
    )
    record_payment(
        shop=world.shop_a,
        actor=world.owner_a,
        job=job_c,
        mode="upi",
        amount_paise=30_000,
        idempotency_key=uuid.uuid4(),
        notes="Advance on open job",
    )

    # Opening balance ₹400 from paper khata
    r_open_bal = owner.post(
        f"/api/v1/customers/{cust.id}/ledger/entries/",
        {
            "kind": "opening_balance",
            "amount_paise": 40_000,
            "reason": "Paper khata balance brought forward",
            "entry_date": "2026-11-01",
        },
        format="json",
    )
    assert r_open_bal.status_code == 201, r_open_bal.json()
    assert r_open_bal.json()["data"]["balance_paise"] == 220_000

    # Check customer detail API includes balance_paise = ₹2,200
    r_cust = owner.get(f"/api/v1/customers/{cust.id}/")
    assert r_cust.status_code == 200
    assert r_cust.json()["data"]["balance_paise"] == 220_000

    # Check dues/ lists the customer with ₹2,200, oldest_due_date = 2026-12-01, open_jobs_count = 1
    r_dues = owner.get("/api/v1/dues/")
    assert r_dues.status_code == 200
    assert r_dues.json()["meta"]["total_paise"] == 220_000
    row = r_dues.json()["data"][0]
    assert row["id"] == str(cust.id)
    assert row["balance_paise"] == 220_000
    assert row["oldest_due_date"] == "2026-12-01"
    assert row["open_jobs_count"] == 1

    # Check has_due agrees with dues/
    r_has_due = owner.get("/api/v1/customers/?has_due=true")
    assert [c["id"] for c in r_has_due.json()["data"]] == [str(cust.id)]

    # Open register so cash collect attaches to open session
    r_reg = owner.post("/api/v1/register/open/", {"opening_cash_paise": 0}, format="json")
    assert r_reg.status_code == 201
    session_id = r_reg.json()["data"]["id"]

    # Collect ₹1,500 cash -> ₹1,000 on Job A (oldest) + ₹500 on Job B; balance ₹700
    idem1 = str(uuid.uuid4())
    r_c1 = owner.post(
        f"/api/v1/customers/{cust.id}/ledger/collect/",
        {"amount_paise": 150_000, "mode": "cash", "reference": "", "idempotency_key": idem1},
        HTTP_IDEMPOTENCY_KEY=idem1,
        format="json",
    )
    assert r_c1.status_code == 201, r_c1.json()
    d1 = r_c1.json()["data"]
    assert d1["balance_paise"] == 70_000
    assert len(d1["payments"]) == 2
    assert d1["payments"][0]["job_id"] == str(job_a.id)
    assert d1["payments"][0]["amount_paise"] == 100_000
    assert d1["payments"][0]["register_session_id"] == session_id
    assert d1["payments"][1]["job_id"] == str(job_b.id)
    assert d1["payments"][1]["amount_paise"] == 50_000
    assert d1["payments"][1]["register_session_id"] == session_id

    assert job_balance_paise(job_a) == 0
    assert job_balance_paise(job_b) == 30_000

    # Now oldest due job is Job B (2026-12-05)
    r_dues_mid = owner.get("/api/v1/dues/")
    assert r_dues_mid.json()["data"][0]["oldest_due_date"] == "2026-12-05"
    assert r_dues_mid.json()["data"][0]["balance_paise"] == 70_000

    # Collect ₹700 UPI -> ₹300 on Job B + ₹400 customer-level; balance ₹0
    idem2 = str(uuid.uuid4())
    r_c2 = owner.post(
        f"/api/v1/customers/{cust.id}/ledger/collect/",
        {"amount_paise": 70_000, "mode": "upi", "reference": "UTR123456", "idempotency_key": idem2},
        HTTP_IDEMPOTENCY_KEY=idem2,
        format="json",
    )
    assert r_c2.status_code == 201, r_c2.json()
    d2 = r_c2.json()["data"]
    assert d2["balance_paise"] == 0
    assert len(d2["payments"]) == 2
    assert d2["payments"][0]["job_id"] == str(job_b.id)
    assert d2["payments"][0]["amount_paise"] == 30_000
    assert d2["payments"][1]["job_id"] is None
    assert d2["payments"][1]["customer_id"] == str(cust.id)
    assert d2["payments"][1]["amount_paise"] == 40_000

    assert job_balance_paise(job_b) == 0
    assert customer_balance_paise(cust) == 0

    # Dues list is now empty, has_due is empty
    assert owner.get("/api/v1/dues/").json()["data"] == []
    assert owner.get("/api/v1/customers/?has_due=true").json()["data"] == []

    # Adjustment -₹50 (write-off, reason given) -> balance -₹50 (credit)
    r_adj = owner.post(
        f"/api/v1/customers/{cust.id}/ledger/entries/",
        {"kind": "adjustment", "amount_paise": -5_000, "reason": "Goodwill write-off"},
        format="json",
    )
    assert r_adj.status_code == 201, r_adj.json()
    assert r_adj.json()["data"]["balance_paise"] == -5_000
    assert customer_balance_paise(cust) == -5_000

    # Ledger statement running balance matches -₹50 at the end
    r_ledger = owner.get(f"/api/v1/customers/{cust.id}/ledger/")
    assert r_ledger.status_code == 200
    ledger_data = r_ledger.json()["data"]
    assert ledger_data["balance_paise"] == -5_000
    items = ledger_data["items"]
    assert items[-1]["running_balance_paise"] == -5_000
    # Job C must not appear in ledger
    assert all(item["job_id"] != str(job_c.id) for item in items)


def test_collect_overpayment_creates_credit_and_overcollect_1000(world, client_for):
    """Collecting more than the current balance leaves remainder as customer-level credit (negative balance)."""
    owner = client_for(world.owner_a, world.shop_a)
    cust = Customer.objects.create(shop=world.shop_a, name="Overpay Customer", phone="+919800003302")
    dev = Device.objects.create(shop=world.shop_a, customer=cust, category="mobile", model="iPhone 14")
    job_b = _make_job(
        world.shop_a,
        world.owner_a,
        cust,
        dev,
        job_no=201,
        status=JobStatus.DELIVERED,
        total_paise=30_000,
        delivered_at=timezone.now(),
    )
    CustomerLedgerEntry.objects.create(
        shop=world.shop_a,
        customer=cust,
        kind=CustomerLedgerEntry.Kind.OPENING_BALANCE,
        amount_paise=40_000,
        reason="Old due",
        created_by=world.owner_a,
    )
    assert customer_balance_paise(cust) == 70_000

    # Collect ₹1,000 (100_000p) -> ₹300 on Job B + ₹700 customer-level -> balance -₹300 credit
    key = str(uuid.uuid4())
    r = owner.post(
        f"/api/v1/customers/{cust.id}/ledger/collect/",
        {"amount_paise": 100_000, "mode": "upi", "reference": "UTR999", "idempotency_key": key},
        HTTP_IDEMPOTENCY_KEY=key,
        format="json",
    )
    assert r.status_code == 201
    data = r.json()["data"]
    assert data["balance_paise"] == -30_000
    assert len(data["payments"]) == 2
    assert data["payments"][0]["job_id"] == str(job_b.id)
    assert data["payments"][0]["amount_paise"] == 30_000
    assert data["payments"][1]["job_id"] is None
    assert data["payments"][1]["amount_paise"] == 70_000


def test_collect_idempotency_replay_http_and_service(world, client_for):
    owner = client_for(world.owner_a, world.shop_a)
    cust = Customer.objects.create(shop=world.shop_a, name="Idem Cust", phone="+919800003303")
    dev = Device.objects.create(shop=world.shop_a, customer=cust, category="mobile", model="OnePlus")
    _make_job(
        world.shop_a,
        world.owner_a,
        cust,
        dev,
        job_no=301,
        status=JobStatus.DELIVERED,
        total_paise=50_000,
        delivered_at=timezone.now(),
    )
    _make_job(
        world.shop_a,
        world.owner_a,
        cust,
        dev,
        job_no=302,
        status=JobStatus.DELIVERED,
        total_paise=50_000,
        delivered_at=timezone.now(),
    )

    # 1. HTTP replay with header + body
    key1 = str(uuid.uuid4())
    payload = {"amount_paise": 80_000, "mode": "upi", "reference": "UPI1", "idempotency_key": key1}
    r1 = owner.post(
        f"/api/v1/customers/{cust.id}/ledger/collect/",
        payload,
        HTTP_IDEMPOTENCY_KEY=key1,
        format="json",
    )
    assert r1.status_code == 201
    r2 = owner.post(
        f"/api/v1/customers/{cust.id}/ledger/collect/",
        payload,
        HTTP_IDEMPOTENCY_KEY=key1,
        format="json",
    )
    assert r2.status_code == 201
    assert r2["Idempotent-Replayed"] == "true"
    assert [p["id"] for p in r2.json()["data"]["payments"]] == [p["id"] for p in r1.json()["data"]["payments"]]
    assert Payment.objects.filter(shop=world.shop_a, customer=cust).count() == 2

    # 2. Direct service replay with multi-job + remainder
    key2 = uuid.uuid4()
    res1 = collect_dues(
        shop=world.shop_a,
        actor=world.owner_a,
        customer=cust,
        amount_paise=30_000,
        mode="bank",
        reference="NEFT1",
        idempotency_key=key2,
    )
    res2 = collect_dues(
        shop=world.shop_a,
        actor=world.owner_a,
        customer=cust,
        amount_paise=30_000,
        mode="bank",
        reference="NEFT1",
        idempotency_key=key2,
    )
    assert [p.id for p in res1["payments"]] == [p.id for p in res2["payments"]]
    assert res1["balance_paise"] == -10_000
    assert res2["replayed"] is True


def test_collect_cash_requires_open_register_when_enabled(world, client_for):
    world.shop_a.require_open_register_for_cash = True
    world.shop_a.save(update_fields=["require_open_register_for_cash"])

    owner = client_for(world.owner_a, world.shop_a)
    cust = Customer.objects.create(shop=world.shop_a, name="Cash Gate Cust", phone="+919800003304")
    dev = Device.objects.create(shop=world.shop_a, customer=cust, category="mobile", model="Vivo")
    _make_job(
        world.shop_a,
        world.owner_a,
        cust,
        dev,
        job_no=401,
        status=JobStatus.DELIVERED,
        total_paise=40_000,
        delivered_at=timezone.now(),
    )

    # Cash collect without open drawer -> 409 register.not_open, nothing recorded
    key = str(uuid.uuid4())
    r_fail = owner.post(
        f"/api/v1/customers/{cust.id}/ledger/collect/",
        {"amount_paise": 60_000, "mode": "cash", "idempotency_key": key},
        HTTP_IDEMPOTENCY_KEY=key,
        format="json",
    )
    assert r_fail.status_code == 409
    assert r_fail.json()["error"]["code"] == "register.not_open"
    assert Payment.objects.filter(shop=world.shop_a, customer=cust).count() == 0

    # UPI works even without open drawer
    key_upi = str(uuid.uuid4())
    r_upi = owner.post(
        f"/api/v1/customers/{cust.id}/ledger/collect/",
        {"amount_paise": 20_000, "mode": "upi", "idempotency_key": key_upi},
        HTTP_IDEMPOTENCY_KEY=key_upi,
        format="json",
    )
    assert r_upi.status_code == 201
    assert r_upi.json()["data"]["balance_paise"] == 20_000


def test_ledger_entry_append_only_and_validation(world, client_for):
    owner = client_for(world.owner_a, world.shop_a)
    cust = Customer.objects.create(shop=world.shop_a, name="Append Only Cust", phone="+919800003305")

    entry = CustomerLedgerEntry.objects.create(
        shop=world.shop_a,
        customer=cust,
        kind=CustomerLedgerEntry.Kind.OPENING_BALANCE,
        amount_paise=25_000,
        reason="Initial paper khata",
        created_by=world.owner_a,
    )

    entry.reason = "Tamper"
    with pytest.raises(RuntimeError, match="append-only"):
        entry.save()
    with pytest.raises(RuntimeError, match="append-only"):
        entry.delete()
    with pytest.raises(RuntimeError, match="append-only"):
        entry.soft_delete()
    with pytest.raises(RuntimeError, match="append-only"):
        entry.hard_delete()
    with pytest.raises(RuntimeError, match="append-only"):
        CustomerLedgerEntry.objects.filter(id=entry.id).update(amount_paise=1)
    with pytest.raises(RuntimeError, match="append-only"):
        CustomerLedgerEntry.objects.filter(id=entry.id).delete()

    # API validation: opening_balance <= 0 rejected; zero adjustment rejected; blank reason rejected
    assert (
        owner.post(
            f"/api/v1/customers/{cust.id}/ledger/entries/",
            {"kind": "opening_balance", "amount_paise": -100, "reason": "Neg"},
            format="json",
        ).status_code
        == 400
    )
    assert (
        owner.post(
            f"/api/v1/customers/{cust.id}/ledger/entries/",
            {"kind": "adjustment", "amount_paise": 0, "reason": "Zero"},
            format="json",
        ).status_code
        == 400
    )
    assert (
        owner.post(
            f"/api/v1/customers/{cust.id}/ledger/entries/",
            {"kind": "adjustment", "amount_paise": -500, "reason": "   "},
            format="json",
        ).status_code
        == 400
    )

    # Audited when created via API
    r_ok = owner.post(
        f"/api/v1/customers/{cust.id}/ledger/entries/",
        {"kind": "adjustment", "amount_paise": -5_000, "reason": "Discount"},
        format="json",
    )
    assert r_ok.status_code == 201
    assert AuditLog.objects.filter(
        shop=world.shop_a,
        action="customer_ledger_entry.created",
        entity_id=r_ok.json()["data"]["id"],
    ).exists()

    # Direct DomainError check for service
    with pytest.raises(DomainError):
        collect_dues(
            shop=world.shop_a,
            actor=world.owner_a,
            customer=cust,
            amount_paise=0,
            mode="cash",
            idempotency_key=uuid.uuid4(),
        )


def test_dues_excludes_cancelled_soft_deleted_and_sorts_and_masks(world, client_for):
    world.shop_a.mask_phone_for_engineers = True
    world.shop_a.save(update_fields=["mask_phone_for_engineers"])

    owner = client_for(world.owner_a, world.shop_a)

    c1 = Customer.objects.create(shop=world.shop_a, name="Alpha Older Small", phone="+919800003311")
    d1 = Device.objects.create(shop=world.shop_a, customer=c1, category="mobile", model="M1")
    _make_job(
        world.shop_a,
        world.owner_a,
        c1,
        d1,
        job_no=501,
        status=JobStatus.DELIVERED,
        total_paise=20_000,
        delivered_at=datetime.datetime(2026, 11, 10, 12, 0, tzinfo=IST).astimezone(datetime.UTC),
    )

    c2 = Customer.objects.create(shop=world.shop_a, name="Beta Newer Big", phone="+919800003312")
    d2 = Device.objects.create(shop=world.shop_a, customer=c2, category="mobile", model="M2")
    _make_job(
        world.shop_a,
        world.owner_a,
        c2,
        d2,
        job_no=502,
        status=JobStatus.DELIVERED,
        total_paise=90_000,
        delivered_at=datetime.datetime(2026, 12, 1, 12, 0, tzinfo=IST).astimezone(datetime.UTC),
    )

    # Cancelled & soft-deleted jobs must be excluded
    c3 = Customer.objects.create(shop=world.shop_a, name="Gamma Excluded", phone="+919800003313")
    d3 = Device.objects.create(shop=world.shop_a, customer=c3, category="mobile", model="M3")
    _make_job(
        world.shop_a,
        world.owner_a,
        c3,
        d3,
        job_no=503,
        status=JobStatus.CANCELLED,
        total_paise=50_000,
    )
    soft_del_job = _make_job(
        world.shop_a,
        world.owner_a,
        c3,
        d3,
        job_no=504,
        status=JobStatus.DELIVERED,
        total_paise=60_000,
        delivered_at=timezone.now(),
    )
    soft_del_job.soft_delete()

    # Manual-entry-only customer: oldest_due_date falls back to manual entry date
    c4 = Customer.objects.create(shop=world.shop_a, name="Delta Manual", phone="+919800003314")
    CustomerLedgerEntry.objects.create(
        shop=world.shop_a,
        customer=c4,
        kind=CustomerLedgerEntry.Kind.OPENING_BALANCE,
        amount_paise=50_000,
        reason="Manual opening",
        entry_date=datetime.date(2026, 10, 15),
        created_by=world.owner_a,
    )

    # Default sort = balance desc (c2: 900, c4: 500, c1: 200)
    r_bal = owner.get("/api/v1/dues/")
    assert r_bal.status_code == 200
    assert r_bal.json()["meta"]["total_paise"] == 160_000
    assert [x["id"] for x in r_bal.json()["data"]] == [str(c2.id), str(c4.id), str(c1.id)]

    # Sort = age asc (c4: Oct 15, c1: Nov 10, c2: Dec 1)
    r_age = owner.get("/api/v1/dues/?sort=age")
    assert r_age.status_code == 200
    assert [x["id"] for x in r_age.json()["data"]] == [str(c4.id), str(c1.id), str(c2.id)]
    assert r_age.json()["data"][0]["oldest_due_date"] == "2026-10-15"

    # has_due agrees with dues/
    r_has = owner.get("/api/v1/customers/?has_due=true")
    assert {x["id"] for x in r_has.json()["data"]} == {str(c1.id), str(c2.id), str(c4.id)}


def test_dues_bounded_queries_for_50_customers(world, client_for, django_assert_max_num_queries):
    owner = client_for(world.owner_a, world.shop_a)
    now = timezone.now()
    for i in range(50):
        c = Customer.objects.create(
            shop=world.shop_a,
            name=f"Bulk Cust {i:02d}",
            phone=f"+9198001{i:05d}",
        )
        d = Device.objects.create(shop=world.shop_a, customer=c, category="mobile", model="Phone")
        _make_job(
            world.shop_a,
            world.owner_a,
            c,
            d,
            job_no=1000 + i,
            status=JobStatus.DELIVERED,
            total_paise=10_000 + i * 100,
            delivered_at=now,
        )

    # Constant query count regardless of 50 customers (auth/shop + total_paise + count + list)
    with django_assert_max_num_queries(6):
        r = owner.get("/api/v1/dues/?page_size=50")
    assert r.status_code == 200
    assert len(r.json()["data"]) == 50


def test_permissions_masking_tenant_isolation_and_statement_pdf(world, client_for):
    world.shop_a.upi_id = "shopa@upi"
    world.shop_a.mask_phone_for_engineers = True
    world.shop_a.save(update_fields=["upi_id", "mask_phone_for_engineers"])

    owner_a = client_for(world.owner_a, world.shop_a)
    fd_a = client_for(world.front_desk_a, world.shop_a)
    eng_a = client_for(world.engineer_a, world.shop_a)
    owner_b = client_for(world.owner_b, world.shop_b)

    cust = Customer.objects.create(shop=world.shop_a, name="Perm Cust", phone="+919876543210")
    dev = Device.objects.create(shop=world.shop_a, customer=cust, category="mobile", model="Galaxy A54")
    _make_job(
        world.shop_a,
        world.owner_a,
        cust,
        dev,
        job_no=701,
        status=JobStatus.DELIVERED,
        total_paise=120_000,
        delivered_at=timezone.now(),
    )

    # Engineer lacks payments.view, payments.record, payments.refund -> 403 on all endpoints
    assert eng_a.get("/api/v1/dues/").status_code == 403
    assert eng_a.get(f"/api/v1/customers/{cust.id}/ledger/").status_code == 403
    assert (
        eng_a.post(
            f"/api/v1/customers/{cust.id}/ledger/collect/",
            {"amount_paise": 10_000, "mode": "cash", "idempotency_key": str(uuid.uuid4())},
            format="json",
        ).status_code
        == 403
    )
    assert (
        eng_a.post(
            f"/api/v1/customers/{cust.id}/ledger/entries/",
            {"kind": "opening_balance", "amount_paise": 10_000, "reason": "Test"},
            format="json",
        ).status_code
        == 403
    )
    assert eng_a.get(f"/api/v1/customers/{cust.id}/ledger/statement.pdf").status_code == 403

    # Front desk has payments.view & payments.record, but lacks payments.refund
    assert fd_a.get("/api/v1/dues/").status_code == 200
    assert fd_a.get(f"/api/v1/customers/{cust.id}/ledger/").status_code == 200
    key_fd = str(uuid.uuid4())
    assert (
        fd_a.post(
            f"/api/v1/customers/{cust.id}/ledger/collect/",
            {"amount_paise": 20_000, "mode": "upi", "idempotency_key": key_fd},
            HTTP_IDEMPOTENCY_KEY=key_fd,
            format="json",
        ).status_code
        == 201
    )
    assert (
        fd_a.post(
            f"/api/v1/customers/{cust.id}/ledger/entries/",
            {"kind": "adjustment", "amount_paise": -1_000, "reason": "Forbidden for FD"},
            format="json",
        ).status_code
        == 403
    )
    assert fd_a.get(f"/api/v1/customers/{cust.id}/ledger/statement.pdf").status_code == 200

    # Other shop isolation -> 404 everywhere
    assert owner_b.get(f"/api/v1/customers/{cust.id}/ledger/").status_code == 404
    assert (
        owner_b.post(
            f"/api/v1/customers/{cust.id}/ledger/collect/",
            {"amount_paise": 10_000, "mode": "cash", "idempotency_key": str(uuid.uuid4())},
            format="json",
        ).status_code
        == 404
    )
    assert (
        owner_b.post(
            f"/api/v1/customers/{cust.id}/ledger/entries/",
            {"kind": "opening_balance", "amount_paise": 10_000, "reason": "Cross tenant"},
            format="json",
        ).status_code
        == 404
    )
    assert owner_b.get(f"/api/v1/customers/{cust.id}/ledger/statement.pdf").status_code == 404

    # Statement PDF happy path (with VPA & balance > 0)
    r_pdf = owner_a.get(f"/api/v1/customers/{cust.id}/ledger/statement.pdf")
    assert r_pdf.status_code == 200
    assert r_pdf["Content-Type"] == "application/pdf"
    assert r_pdf.content.startswith(b"%PDF-")

    # If a custom role has payments.view without customers.see_phone, phone is masked in dues & ledger
    eng_role = world.role_engineer
    eng_role.permissions = list(set(eng_role.permissions) | {"payments.view"})
    eng_role.save(update_fields=["permissions"])
    r_eng_dues = eng_a.get("/api/v1/dues/")
    assert r_eng_dues.status_code == 200
    assert r_eng_dues.json()["data"][0]["phone"] == "+91XXXXXX3210"
    assert r_eng_dues.json()["data"][0]["phone_masked"] is True

    r_eng_ledger = eng_a.get(f"/api/v1/customers/{cust.id}/ledger/")
    assert r_eng_ledger.status_code == 200
    assert r_eng_ledger.json()["data"]["customer"]["phone"] == "+91XXXXXX3210"
    assert r_eng_ledger.json()["data"]["customer"]["phone_masked"] is True

    # Statement PDF context: UPI QR + link when VPA set, omitted when VPA empty, phone masked when lacking see_phone
    from apps.documents.services import build_customer_statement_context

    ctx_with_vpa = build_customer_statement_context(world.shop_a, cust, membership=world.membership_owner_a)
    assert ctx_with_vpa["upi_uri"].startswith("upi://pay?pa=shopa%40upi")
    assert ctx_with_vpa["upi_qr_svg"] is not None
    assert ctx_with_vpa["customer"]["phone"] == "+919876543210"
    assert ctx_with_vpa["closing_balance_paise"] == 100_000

    ctx_masked = build_customer_statement_context(world.shop_a, cust, membership=world.membership_engineer_a)
    assert ctx_masked["customer"]["phone"] == "+91XXXXXX3210"

    world.shop_a.upi_id = ""
    world.shop_a.save(update_fields=["upi_id"])
    ctx_no_vpa = build_customer_statement_context(world.shop_a, cust, membership=world.membership_owner_a)
    assert ctx_no_vpa["upi_uri"] == ""
    assert ctx_no_vpa["upi_qr_svg"] is None
