import datetime
import uuid
from decimal import Decimal

import pytest

from apps.billing.models import Payment
from apps.billing.payments import record_payment
from apps.billing.services import cancel_invoice, create_draft_from_job, issue_invoice
from apps.core.time import IST
from apps.customers.models import Customer
from apps.devices.models import Device
from apps.inventory.models import Item, ItemCategory
from apps.jobs.models import Job, JobLineItem, JobStatus
from apps.jobs.services import add_job_line_item, change_status, reopen_job
from apps.khata.models import Expense, ExpenseCategory
from apps.khata.profit import period_summary
from apps.pos.models import Sale, SaleReturn
from apps.pos.services import checkout, return_sale_items
from apps.tenancy.models import Membership, Role

pytestmark = pytest.mark.django_db


def _ist_utc(year: int, month: int, day: int, hour: int = 12, minute: int = 0) -> datetime.datetime:
    return datetime.datetime(year, month, day, hour, minute, tzinfo=IST).astimezone(datetime.UTC)


def _create_job_with_items(
    *,
    shop,
    actor,
    membership,
    customer,
    device,
    job_no: int,
    received_at: datetime.datetime,
    items: list[dict],
    deliver_at: datetime.datetime | None = None,
) -> Job:
    job = Job.objects.create(
        shop=shop,
        customer=customer,
        device=device,
        job_no=job_no,
        status=JobStatus.RECEIVED,
        fault_description="Screen / Battery",
        estimate_paise=0,
        received_at=received_at,
        created_by=actor,
    )
    for item_data in items:
        add_job_line_item(job=job, actor=actor, membership=membership, data=item_data)
    job.refresh_from_db()

    if deliver_at is not None:
        change_status(job=job, to_status=JobStatus.IN_REPAIR, actor=actor, membership=membership)
        change_status(job=job, to_status=JobStatus.REPAIRED, actor=actor, membership=membership)
        change_status(job=job, to_status=JobStatus.READY_FOR_PICKUP, actor=actor, membership=membership)
        change_status(job=job, to_status=JobStatus.DELIVERED, actor=actor, membership=membership)
        Job.objects.filter(id=job.id).update(delivered_at=deliver_at)
        job.refresh_from_db()
    return job


def test_hand_computed_day_fixture(world, client_for):
    """
    Hand-computed day fixture (Task 3F, non-GST shop, 10 Dec IST):
    - Job A delivered: labour ₹500 + battery from stock 1 x ₹800 (cost ₹350) -> earned ₹1,300, cost ₹350;
      paid ₹1,300 cash.
    - Job B delivered: market display ₹2,500 (cost ₹1,800) + labour ₹300 -> earned ₹2,800, cost ₹1,800;
      paid ₹2,000 UPI (₹800 udhaar).
    - Job C received, not delivered: advance ₹500 cash -> not earned; money_in includes ₹500.
    - Counter sale: 2 tempered glass x ₹150 (cost ₹40) -> earned ₹300, cost ₹80, paid cash;
      later same day 1 glass returned -> returns ₹150, cost back ₹40, refund ₹150 cash.
    - Quick Bill: "Speaker cleaning" ₹100 UPI -> earned ₹100, cost 0.
    - Expenses: tea ₹60 cash, rent ₹8,000 UPI (10 Dec), parts purchase ₹4,000 cash (excluded from profit).
    """
    shop = world.shop_a
    shop.gst_enabled = False
    shop.registration_type = "unregistered"
    shop.save(update_fields=["gst_enabled", "registration_type"])

    actor = world.owner_a
    membership = world.membership_owner_a
    dec10_morning = _ist_utc(2026, 12, 10, 10, 0)
    dec10_afternoon = _ist_utc(2026, 12, 10, 15, 0)
    dec10_evening = _ist_utc(2026, 12, 10, 18, 0)
    dec10 = datetime.date(2026, 12, 10)

    cust = Customer.objects.create(shop=shop, name="Arjun Verma", phone="+919800001111")
    dev = Device.objects.create(shop=shop, customer=cust, category="mobile", model="Poco X5")

    part_cat, _ = ItemCategory.objects.get_or_create(shop=shop, code="batteries", defaults={"name": "Batteries"})
    battery = Item.objects.create(
        shop=shop,
        category=part_cat,
        name="5000mAh Battery",
        qty_on_hand=Decimal("5.000"),
        cost_paise=35_000,
        price_paise=80_000,
    )
    glass = Item.objects.create(
        shop=shop,
        category=part_cat,
        name="Tempered Glass",
        qty_on_hand=Decimal("20.000"),
        cost_paise=4_000,
        price_paise=15_000,
    )

    # Job A
    job_a = _create_job_with_items(
        shop=shop,
        actor=actor,
        membership=membership,
        customer=cust,
        device=dev,
        job_no=501,
        received_at=dec10_morning,
        deliver_at=dec10_afternoon,
        items=[
            {"kind": JobLineItem.Kind.LABOUR, "description": "Battery replacement", "unit_price_paise": 50_000},
            {"kind": JobLineItem.Kind.PART, "item": battery, "quantity": Decimal("1"), "unit_price_paise": 80_000},
        ],
    )
    pay_a = record_payment(
        shop=shop, actor=actor, job=job_a, mode="cash", amount_paise=130_000, idempotency_key=uuid.uuid4()
    )
    Payment.objects.filter(id=pay_a.id).update(received_at=dec10_afternoon)

    # Job B
    job_b = _create_job_with_items(
        shop=shop,
        actor=actor,
        membership=membership,
        customer=cust,
        device=dev,
        job_no=502,
        received_at=dec10_morning,
        deliver_at=dec10_afternoon,
        items=[
            {
                "kind": JobLineItem.Kind.PART,
                "description": "Market OLED Display",
                "unit_price_paise": 250_000,
                "unit_cost_paise": 180_000,
            },
            {"kind": JobLineItem.Kind.LABOUR, "description": "Fitting", "unit_price_paise": 30_000},
        ],
    )
    pay_b = record_payment(
        shop=shop, actor=actor, job=job_b, mode="upi", amount_paise=200_000, idempotency_key=uuid.uuid4()
    )
    Payment.objects.filter(id=pay_b.id).update(received_at=dec10_afternoon)

    # Job C (received, not delivered, advance ₹500 cash)
    job_c = _create_job_with_items(
        shop=shop,
        actor=actor,
        membership=membership,
        customer=cust,
        device=dev,
        job_no=503,
        received_at=dec10_morning,
        deliver_at=None,
        items=[{"kind": JobLineItem.Kind.LABOUR, "description": "Board diagnosis", "unit_price_paise": 100_000}],
    )
    pay_c = record_payment(
        shop=shop, actor=actor, job=job_c, mode="cash", amount_paise=50_000, idempotency_key=uuid.uuid4()
    )
    Payment.objects.filter(id=pay_c.id).update(received_at=dec10_morning)

    # Counter sale: 2 tempered glass @ ₹150 (cost ₹40) paid cash, then 1 returned same day
    sale1, _, _ = checkout(
        shop=shop,
        actor=actor,
        kind=Sale.Kind.COUNTER,
        lines=[{"item_id": str(glass.id), "quantity": "2"}],
        payments=[{"mode": "cash", "amount_paise": 30_000}],
        idempotency_key=uuid.uuid4(),
    )
    Sale.objects.filter(id=sale1.id).update(sold_at=dec10_afternoon)
    Payment.objects.filter(sale=sale1).update(received_at=dec10_afternoon)

    sale1_line = sale1.lines.first()
    ret1, _, _ = return_sale_items(
        shop=shop,
        actor=actor,
        sale=sale1,
        lines=[{"sale_line_id": str(sale1_line.id), "quantity": "1"}],
        refund_mode="cash",
        reason="Customer needed only one",
        idempotency_key=uuid.uuid4(),
    )
    SaleReturn.objects.filter(id=ret1.id).update(created_at=dec10_evening)
    Payment.objects.filter(sale=sale1, direction=Payment.Direction.OUT).update(received_at=dec10_evening)

    # Quick Bill: "Speaker cleaning" ₹100 UPI
    sale2, _, _ = checkout(
        shop=shop,
        actor=actor,
        kind=Sale.Kind.QUICK,
        lines=[{"description": "Speaker cleaning", "quantity": "1", "unit_price_paise": 10_000}],
        payments=[{"mode": "upi", "amount_paise": 10_000}],
        idempotency_key=uuid.uuid4(),
    )
    Sale.objects.filter(id=sale2.id).update(sold_at=dec10_evening)
    Payment.objects.filter(sale=sale2).update(received_at=dec10_evening)

    # Expenses on 10 Dec
    tea_cat = ExpenseCategory.objects.get(shop=shop, code="tea_snacks")
    rent_cat = ExpenseCategory.objects.get(shop=shop, code="rent")
    parts_cat = ExpenseCategory.objects.get(shop=shop, code="parts_purchase")

    Expense.objects.create(shop=shop, category=tea_cat, amount_paise=6_000, expense_date=dec10, paid_via="cash")
    Expense.objects.create(shop=shop, category=rent_cat, amount_paise=800_000, expense_date=dec10, paid_via="upi")
    Expense.objects.create(shop=shop, category=parts_cat, amount_paise=400_000, expense_date=dec10, paid_via="cash")

    summary = period_summary(shop, dec10, dec10)
    assert summary["earned_jobs"] == 410_000
    assert summary["earned_sales"] == 40_000
    assert summary["returns"] == 15_000
    assert summary["earned_total"] == 435_000
    assert summary["parts_cost_jobs"] == 215_000
    assert summary["parts_cost_sales"] == 4_000
    assert summary["parts_cost_total"] == 219_000
    assert summary["expenses_total"] == 806_000
    assert summary["parts_purchases_total"] == 400_000
    assert summary["profit"] == -590_000
    assert summary["money_in"] == {
        "cash": 195_000,
        "upi": 210_000,
        "card": 0,
        "bank": 0,
        "total": 405_000,
    }
    assert summary["udhaar_given"] == 80_000
    assert summary["jobs_delivered"] == 2
    assert summary["jobs_received"] == 3
    assert summary["sales_count"] == 2
    assert summary["expenses_by_category"] == [
        {"category_id": str(rent_cat.id), "name": rent_cat.name, "code": "rent", "amount": 800_000},
        {"category_id": str(tea_cat.id), "name": tea_cat.name, "code": "tea_snacks", "amount": 6_000},
    ]

    # Also verify via HTTP API
    owner = client_for(actor, shop)
    resp = owner.get("/api/v1/khata/summary/?period=day&date=2026-12-10")
    assert resp.status_code == 200, resp.json()
    data = resp.json()["data"]
    assert data["earned_total"] == 435_000
    assert data["profit"] == -590_000
    assert data["money_in"]["total"] == 405_000
    assert data["daily"] is None


def test_delivered_dec9_paid_dec10_and_cancelled_job(world):
    """
    - Job delivered on 9 Dec and paid on 10 Dec -> earned on 9 Dec, money_in on 10 Dec, udhaar on 9 Dec becomes 0.
    - Job delivered then reopened -> cancelled -> not earned.
    """
    shop = world.shop_a
    actor = world.owner_a
    membership = world.membership_owner_a
    cust = Customer.objects.create(shop=shop, name="Kiran", phone="+919800001112")
    dev = Device.objects.create(shop=shop, customer=cust, category="mobile", model="Pixel 7")

    dec9_dt = _ist_utc(2026, 12, 9, 16, 0)
    dec10_dt = _ist_utc(2026, 12, 10, 11, 0)
    dec9 = datetime.date(2026, 12, 9)
    dec10 = datetime.date(2026, 12, 10)

    job1 = _create_job_with_items(
        shop=shop,
        actor=actor,
        membership=membership,
        customer=cust,
        device=dev,
        job_no=601,
        received_at=dec9_dt,
        deliver_at=dec9_dt,
        items=[{"kind": JobLineItem.Kind.LABOUR, "description": "Port clean", "unit_price_paise": 50_000}],
    )
    pay1 = record_payment(
        shop=shop, actor=actor, job=job1, mode="upi", amount_paise=50_000, idempotency_key=uuid.uuid4()
    )
    Payment.objects.filter(id=pay1.id).update(received_at=dec10_dt)

    # Job2: delivered on Dec 10, then reopened and cancelled
    job2 = _create_job_with_items(
        shop=shop,
        actor=actor,
        membership=membership,
        customer=cust,
        device=dev,
        job_no=602,
        received_at=dec10_dt,
        deliver_at=dec10_dt,
        items=[
            {
                "kind": JobLineItem.Kind.PART,
                "description": "Speaker",
                "unit_price_paise": 40_000,
                "unit_cost_paise": 20_000,
            }
        ],
    )
    reopen_job(job=job2, actor=actor, membership=membership, reason="Customer cancelled")
    change_status(
        job=job2,
        to_status=JobStatus.AWAITING_PARTS,
        actor=actor,
        membership=membership,
    )
    change_status(
        job=job2,
        to_status=JobStatus.CANCELLED,
        actor=actor,
        membership=membership,
        cancel_reason="Customer refused repair",
    )

    s_dec9 = period_summary(shop, dec9, dec9)
    assert s_dec9["earned_jobs"] == 50_000
    assert s_dec9["earned_total"] == 50_000
    assert s_dec9["money_in"]["total"] == 0
    assert s_dec9["udhaar_given"] == 0  # Paid today (Dec 10)

    s_dec10 = period_summary(shop, dec10, dec10)
    assert s_dec10["earned_jobs"] == 0  # job2 was cancelled
    assert s_dec10["parts_cost_jobs"] == 0
    assert s_dec10["jobs_delivered"] == 0
    assert s_dec10["jobs_received"] == 1  # job2 was received on Dec 10
    assert s_dec10["money_in"] == {"cash": 0, "upi": 50_000, "card": 0, "bank": 0, "total": 50_000}


def test_gst_invoice_excludes_gst_and_cancelled_invoice_no_double_subtract(world):
    """
    - GST shop: job with issued invoice (taxable ₹1,000 + 18% GST = ₹1,180) -> earned ₹1,000, not ₹1,180.
    - Cancelled job invoice (which creates a credit note) -> job falls back to its own total, no double-subtract.
    """
    shop = world.shop_a
    shop.gst_enabled = True
    shop.registration_type = "regular"
    shop.state_code = "23"
    shop.gstin = "23AABCU9603R1ZM"
    shop.save(update_fields=["gst_enabled", "registration_type", "state_code", "gstin"])

    actor = world.owner_a
    membership = world.membership_owner_a
    cust = Customer.objects.create(shop=shop, name="Meera", phone="+919800001113")
    dev = Device.objects.create(shop=shop, customer=cust, category="mobile", model="iPhone 14")

    dec10_dt = _ist_utc(2026, 12, 10, 12, 0)
    dec10 = datetime.date(2026, 12, 10)

    # Job 1: issued GST invoice (taxable ₹1,000 + 18% GST = ₹1,180)
    job1 = _create_job_with_items(
        shop=shop,
        actor=actor,
        membership=membership,
        customer=cust,
        device=dev,
        job_no=701,
        received_at=dec10_dt,
        deliver_at=dec10_dt,
        items=[
            {
                "kind": JobLineItem.Kind.LABOUR,
                "description": "Motherboard repair",
                "unit_price_paise": 100_000,
                "tax_rate_bp": 1800,
            }
        ],
    )
    draft1 = create_draft_from_job(job1, actor=actor)
    inv1 = issue_invoice(invoice=draft1, actor=actor)
    assert inv1.taxable_paise == 100_000
    assert inv1.total_paise == 118_000

    # Job 2: issued GST invoice, then cancelled (creates credit note)
    job2 = _create_job_with_items(
        shop=shop,
        actor=actor,
        membership=membership,
        customer=cust,
        device=dev,
        job_no=702,
        received_at=dec10_dt,
        deliver_at=dec10_dt,
        items=[
            {
                "kind": JobLineItem.Kind.LABOUR,
                "description": "Charging port",
                "unit_price_paise": 50_000,
                "tax_rate_bp": 1800,
            }
        ],
    )
    draft2 = create_draft_from_job(job2, actor=actor)
    inv2 = issue_invoice(invoice=draft2, actor=actor)
    cancel_invoice(invoice=inv2, actor=actor, reason="Wrong GSTIN")

    summary = period_summary(shop, dec10, dec10)
    # Job1 uses issued invoice taxable (100_000), Job2 falls back to job.total_paise (50_000), credit note ignored.
    assert summary["earned_jobs"] == 150_000
    assert summary["earned_total"] == 150_000

    # GST counter sale with invoice + partial return with credit note -> both ex-GST
    part_cat, _ = ItemCategory.objects.get_or_create(shop=shop, code="displays", defaults={"name": "Displays"})
    gst_item = Item.objects.create(
        shop=shop,
        category=part_cat,
        name="GST Charger",
        qty_on_hand=Decimal("10.000"),
        cost_paise=40_000,
        price_paise=100_000,
        tax_rate_bp=1800,
    )
    gst_sale, _, _ = checkout(
        shop=shop,
        actor=actor,
        kind=Sale.Kind.COUNTER,
        lines=[{"item_id": str(gst_item.id), "quantity": "2"}],
        payments=[{"mode": "upi", "amount_paise": 236_000}],
        issue_invoice=True,
        idempotency_key=uuid.uuid4(),
    )
    Sale.objects.filter(id=gst_sale.id).update(sold_at=dec10_dt)
    Payment.objects.filter(sale=gst_sale).update(received_at=dec10_dt)

    gst_sale_line = gst_sale.lines.first()
    gst_ret, _, _ = return_sale_items(
        shop=shop,
        actor=actor,
        sale=gst_sale,
        lines=[{"sale_line_id": str(gst_sale_line.id), "quantity": "1"}],
        refund_mode="upi",
        reason="One defective",
        idempotency_key=uuid.uuid4(),
    )
    SaleReturn.objects.filter(id=gst_ret.id).update(created_at=dec10_dt)
    Payment.objects.filter(sale=gst_sale, direction=Payment.Direction.OUT).update(received_at=dec10_dt)

    summary_after_sale = period_summary(shop, dec10, dec10)
    assert summary_after_sale["earned_sales"] == 200_000  # ex-GST (not 236_000)
    assert summary_after_sale["returns"] == 100_000  # ex-GST via credit note (not 118_000)
    assert summary_after_sale["earned_total"] == 250_000
    assert summary_after_sale["parts_cost_sales"] == 40_000  # 2*400 - 1*400
    assert summary_after_sale["money_in"]["upi"] == 118_000  # 236_000 in - 118_000 refund


def test_month_view_equals_sum_of_days_and_ist_boundaries(world, client_for):
    """
    - Month view = sum of its days.
    - Payment at 00:15 IST on Dec 1 (18:45 UTC on Nov 30) counts in December.
    - Payment at 23:45 IST on Dec 31 (18:15 UTC on Dec 31) counts in December.
    """
    shop = world.shop_a
    actor = world.owner_a
    membership = world.membership_owner_a
    cust = Customer.objects.create(shop=shop, name="Sita", phone="+919800001114")
    dev = Device.objects.create(shop=shop, customer=cust, category="mobile", model="OnePlus 11")

    dec1_early = _ist_utc(2026, 12, 1, 0, 15)  # 2026-11-30 18:45 UTC
    dec31_late = _ist_utc(2026, 12, 31, 23, 45)  # 2026-12-31 18:15 UTC
    nov30_late = _ist_utc(2026, 11, 30, 23, 45)  # Previous month!

    job_dec1 = _create_job_with_items(
        shop=shop,
        actor=actor,
        membership=membership,
        customer=cust,
        device=dev,
        job_no=801,
        received_at=dec1_early,
        deliver_at=dec1_early,
        items=[{"kind": JobLineItem.Kind.LABOUR, "description": "Clean", "unit_price_paise": 20_000}],
    )
    p1 = record_payment(
        shop=shop, actor=actor, job=job_dec1, mode="cash", amount_paise=20_000, idempotency_key=uuid.uuid4()
    )
    Payment.objects.filter(id=p1.id).update(received_at=dec1_early)

    job_dec31 = _create_job_with_items(
        shop=shop,
        actor=actor,
        membership=membership,
        customer=cust,
        device=dev,
        job_no=802,
        received_at=dec31_late,
        deliver_at=dec31_late,
        items=[
            {
                "kind": JobLineItem.Kind.PART,
                "description": "Cable",
                "unit_price_paise": 30_000,
                "unit_cost_paise": 10_000,
            }
        ],
    )
    p2 = record_payment(
        shop=shop, actor=actor, job=job_dec31, mode="upi", amount_paise=30_000, idempotency_key=uuid.uuid4()
    )
    Payment.objects.filter(id=p2.id).update(received_at=dec31_late)

    # November job + payment (must NOT be in December)
    job_nov = _create_job_with_items(
        shop=shop,
        actor=actor,
        membership=membership,
        customer=cust,
        device=dev,
        job_no=803,
        received_at=nov30_late,
        deliver_at=nov30_late,
        items=[{"kind": JobLineItem.Kind.LABOUR, "description": "Nov job", "unit_price_paise": 99_000}],
    )
    p_nov = record_payment(
        shop=shop, actor=actor, job=job_nov, mode="cash", amount_paise=99_000, idempotency_key=uuid.uuid4()
    )
    Payment.objects.filter(id=p_nov.id).update(received_at=nov30_late)

    owner = client_for(actor, shop)
    resp = owner.get("/api/v1/khata/summary/?period=month&date=2026-12-15")
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["start_date"] == "2026-12-01"
    assert data["end_date"] == "2026-12-31"
    assert data["earned_total"] == 50_000
    assert data["parts_cost_total"] == 10_000
    assert data["profit"] == 40_000
    assert data["money_in"]["total"] == 50_000

    daily = data["daily"]
    assert len(daily) == 31
    assert daily[0] == {"date": "2026-12-01", "earned": 20_000, "profit": 20_000, "money_in": 20_000}
    assert daily[-1] == {"date": "2026-12-31", "earned": 30_000, "profit": 20_000, "money_in": 30_000}
    assert sum(d["earned"] for d in daily) == data["earned_total"]
    assert sum(d["profit"] for d in daily) == data["profit"]
    assert sum(d["money_in"] for d in daily) == data["money_in"]["total"]


def test_permissions_and_shop_isolation(world, client_for):
    """
    - Front Desk (reports.view_basic without reports.view_profit/money.see_cost_profit): profit/cost/expenses are null.
    - Custom role with reports.view_profit WITHOUT money.see_cost_profit: profit/cost/expenses are null.
    - Engineer (no reports.view_basic): 403.
    - Shop B data does not leak into Shop A.
    """
    dec10_dt = _ist_utc(2026, 12, 10, 12, 0)
    dec10 = datetime.date(2026, 12, 10)

    cust_a = Customer.objects.create(shop=world.shop_a, name="Cust A", phone="+919800001115")
    dev_a = Device.objects.create(shop=world.shop_a, customer=cust_a, category="mobile", model="A1")
    _create_job_with_items(
        shop=world.shop_a,
        actor=world.owner_a,
        membership=world.membership_owner_a,
        customer=cust_a,
        device=dev_a,
        job_no=901,
        received_at=dec10_dt,
        deliver_at=dec10_dt,
        items=[
            {
                "kind": JobLineItem.Kind.PART,
                "description": "Screen",
                "unit_price_paise": 100_000,
                "unit_cost_paise": 60_000,
            }
        ],
    )

    # Shop B noise that must never leak to Shop A
    cust_b = Customer.objects.create(shop=world.shop_b, name="Cust B", phone="+919800001116")
    dev_b = Device.objects.create(shop=world.shop_b, customer=cust_b, category="mobile", model="B1")
    job_b = _create_job_with_items(
        shop=world.shop_b,
        actor=world.owner_b,
        membership=world.membership_owner_b,
        customer=cust_b,
        device=dev_b,
        job_no=902,
        received_at=dec10_dt,
        deliver_at=dec10_dt,
        items=[{"kind": JobLineItem.Kind.LABOUR, "description": "Fix", "unit_price_paise": 999_000}],
    )
    pay_b = record_payment(
        shop=world.shop_b,
        actor=world.owner_b,
        job=job_b,
        mode="cash",
        amount_paise=999_000,
        idempotency_key=uuid.uuid4(),
    )
    Payment.objects.filter(id=pay_b.id).update(received_at=dec10_dt)

    # 1. Owner A sees full data (only Shop A)
    r_owner = client_for(world.owner_a, world.shop_a).get("/api/v1/khata/summary/?period=day&date=2026-12-10")
    assert r_owner.status_code == 200
    d_owner = r_owner.json()["data"]
    assert d_owner["earned_total"] == 100_000
    assert d_owner["parts_cost_total"] == 60_000
    assert d_owner["profit"] == 40_000
    assert d_owner["can_see_profit"] is True

    # 2. Front Desk A sees earned & money_in, but profit/cost/expenses are null
    r_fd = client_for(world.front_desk_a, world.shop_a).get("/api/v1/khata/summary/?period=month&date=2026-12-10")
    assert r_fd.status_code == 200
    d_fd = r_fd.json()["data"]
    assert d_fd["can_see_profit"] is False
    assert d_fd["earned_total"] == 100_000
    assert d_fd["parts_cost_jobs"] is None
    assert d_fd["parts_cost_sales"] is None
    assert d_fd["parts_cost_total"] is None
    assert d_fd["expenses_total"] is None
    assert d_fd["expenses_by_category"] is None
    assert d_fd["parts_purchases_total"] is None
    assert d_fd["profit"] is None
    assert all(day["profit"] is None for day in d_fd["daily"])

    # 3. Custom role with reports.view_profit WITHOUT money.see_cost_profit -> still null
    from apps.accounts.models import User

    partial_user = User.objects.create(phone="+919800001199", name="Partial Analyst")
    partial_role = Role.objects.create(
        organization=world.shop_a.organization,
        name="Basic Profit Viewer",
        permissions=["reports.view_basic", "reports.view_profit"],
    )
    Membership.objects.create(user=partial_user, shop=world.shop_a, role=partial_role)
    r_partial = client_for(partial_user, world.shop_a).get("/api/v1/khata/summary/?period=day&date=2026-12-10")
    assert r_partial.status_code == 200
    assert r_partial.json()["data"]["profit"] is None
    assert r_partial.json()["data"]["parts_cost_total"] is None

    # 4. Engineer A -> 403
    r_eng = client_for(world.engineer_a, world.shop_a).get("/api/v1/khata/summary/?period=day&date=2026-12-10")
    assert r_eng.status_code == 403
    assert r_eng.json()["error"]["code"] == "permission.denied"

    # 5. Custom range validation
    r_bad_range = client_for(world.owner_a, world.shop_a).get(
        "/api/v1/khata/summary/?period=custom&from=2025-01-01&to=2026-12-31"
    )
    assert r_bad_range.status_code == 400
    r_ok_custom = client_for(world.owner_a, world.shop_a).get(
        f"/api/v1/khata/summary/?period=custom&from={dec10}&to={dec10}"
    )
    assert r_ok_custom.status_code == 200
    assert r_ok_custom.json()["data"]["earned_total"] == 100_000


def test_fixed_query_count_1_vs_50_jobs(world, django_assert_max_num_queries):
    """Fixed number of aggregate queries regardless of 1 vs 50 jobs."""
    shop = world.shop_a
    actor = world.owner_a
    cust = Customer.objects.create(shop=shop, name="Bulk Cust", phone="+919800001120")
    dev = Device.objects.create(shop=shop, customer=cust, category="mobile", model="Bulk M1")
    dec10_dt = _ist_utc(2026, 12, 10, 12, 0)
    dec10 = datetime.date(2026, 12, 10)
    dec1 = datetime.date(2026, 12, 1)
    dec31 = datetime.date(2026, 12, 31)

    Job.objects.create(
        shop=shop,
        customer=cust,
        device=dev,
        job_no=2000,
        status=JobStatus.DELIVERED,
        fault_description="Fix",
        total_paise=50_000,
        cost_paise=20_000,
        received_at=dec10_dt,
        delivered_at=dec10_dt,
        delivered_by=actor,
    )

    with django_assert_max_num_queries(9):
        res_1 = period_summary(shop, dec10, dec10)
    assert res_1["jobs_delivered"] == 1

    # Add 49 more delivered jobs + payments
    extra_jobs = [
        Job(
            shop=shop,
            customer=cust,
            device=dev,
            job_no=2001 + i,
            status=JobStatus.DELIVERED,
            fault_description="Fix",
            total_paise=50_000,
            cost_paise=20_000,
            received_at=dec10_dt,
            delivered_at=dec10_dt,
            delivered_by=actor,
        )
        for i in range(49)
    ]
    Job.objects.bulk_create(extra_jobs)

    with django_assert_max_num_queries(9):
        res_50 = period_summary(shop, dec10, dec10)
    assert res_50["jobs_delivered"] == 50
    assert res_50["earned_jobs"] == 2_500_000

    with django_assert_max_num_queries(16):
        res_month = period_summary(shop, dec1, dec31, include_daily=True)
    assert res_month["jobs_delivered"] == 50
    assert len(res_month["daily"]) == 31
