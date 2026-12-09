import uuid
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from unittest.mock import patch

import pytest
from django.db import connections
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.billing.models import Invoice, Payment
from apps.core.time import today_ist
from apps.customers.models import Customer
from apps.devices.models import Device
from apps.inventory.models import Item, StockMovement
from apps.inventory.stock import move_stock
from apps.jobs.models import Job, JobStatus
from apps.khata.dues import collect_dues, customer_balance_paise
from apps.khata.services import compute_session_totals, open_register_session
from apps.pos.models import Sale, SaleReturn
from apps.pos.services import checkout, return_sale_items, sale_balance_paise

pytestmark = pytest.mark.django_db


def _setup_glass_item(shop, actor, *, price_paise=15_000, cost_paise=4_000, qty=Decimal("10.000"), tax_rate_bp=0):
    item = Item.objects.create(
        shop=shop,
        name="Tempered glass",
        barcode="TG-1001",
        unit="pcs",
        price_paise=price_paise,
        cost_paise=cost_paise,
        tax_rate_bp=tax_rate_bp,
        hsn_sac="7007" if tax_rate_bp else "",
    )
    if qty > 0:
        move_stock(
            shop=shop,
            item=item,
            kind=StockMovement.Kind.IN,
            quantity=qty,
            actor=actor,
            unit_cost_paise=cost_paise,
            ref_type="opening",
        )
        item.refresh_from_db()
    return item


def test_counter_sale_split_pay_idempotency_and_return(world, client_for):
    """
    Fixture from Task 3E:
    Non-GST shop; drawer open with ₹500; item Tempered glass price ₹150, cost ₹40, stock 10.
    - Counter sale: 2 x glass + free-text 'Speaker cleaning' ₹100 -> total ₹400;
      pay ₹300 cash + ₹100 UPI -> stock 8, one sale movement -2 at cost ₹40,
      two payments with sale set linked to session, drawer expected cash ₹800, sale balance 0.
    - Same idempotency key again -> same sale, no extra rows.
    - Return 1 glass (cash) -> returned value ₹150, refund ₹150 cash, stock 9,
      return_in at cost ₹40, drawer expected cash ₹650.
    - Returning 2 more glasses -> 400 sale.return_exceeds.
    - Return without pos.refund (Front Desk) -> 403.
    """
    shop = world.shop_a
    shop.gst_enabled = False
    shop.registration_type = "unregistered"
    shop.save(update_fields=["gst_enabled", "registration_type"])

    session = open_register_session(shop=shop, actor=world.owner_a, opening_cash_paise=50_000)
    glass = _setup_glass_item(shop, world.owner_a)

    owner = client_for(world.owner_a, shop)
    fd = client_for(world.front_desk_a, shop)

    idem = str(uuid.uuid4())
    payload = {
        "kind": "counter",
        "lines": [
            {"item_id": str(glass.id), "quantity": "2"},
            {"description": "Speaker cleaning", "quantity": "1", "unit_price_paise": 10_000},
        ],
        "payments": [
            {"mode": "cash", "amount_paise": 30_000},
            {"mode": "upi", "amount_paise": 10_000, "reference": "UPI123"},
        ],
        "idempotency_key": idem,
    }
    r1 = owner.post("/api/v1/sales/checkout/", payload, HTTP_IDEMPOTENCY_KEY=idem, format="json")
    assert r1.status_code == 201, r1.json()
    sale_data = r1.json()["data"]
    sale_id = sale_data["id"]

    assert sale_data["sale_no"] == 1
    assert sale_data["total_paise"] == 40_000
    assert sale_data["paid_paise"] == 40_000
    assert sale_data["balance_paise"] == 0
    assert len(sale_data["payments"]) == 2
    assert all(p["sale_id"] == sale_id for p in sale_data["payments"])
    assert all(p["register_session_id"] == str(session.id) for p in sale_data["payments"])

    glass.refresh_from_db()
    assert glass.qty_on_hand == Decimal("8.000")

    sale_mvs = StockMovement.objects.filter(shop=shop, item=glass, kind=StockMovement.Kind.SALE)
    assert sale_mvs.count() == 1
    mv = sale_mvs.first()
    assert mv.quantity == Decimal("-2.000")
    assert mv.unit_cost_paise == 4_000
    assert mv.ref_type == "sale"
    assert str(mv.ref_id) == sale_id

    totals = compute_session_totals(session)
    assert totals["expected_cash_paise"] == 80_000
    assert totals["expected_upi_paise"] == 10_000

    assert AuditLog.objects.filter(shop=shop, action="sale.completed", entity_id=sale_id).exists()

    # Replay same idempotency key -> same sale, no extra rows
    r_replay = owner.post("/api/v1/sales/checkout/", payload, HTTP_IDEMPOTENCY_KEY=idem, format="json")
    assert r_replay.status_code == 201
    assert r_replay["Idempotent-Replayed"] == "true"
    assert r_replay.json()["data"]["id"] == sale_id
    assert Sale.objects.filter(shop=shop).count() == 1
    assert Payment.objects.filter(shop=shop).count() == 2
    assert StockMovement.objects.filter(shop=shop, kind=StockMovement.Kind.SALE).count() == 1

    # Also check service-level idempotency directly
    sale_obj, replayed, _ = checkout(
        shop=shop,
        actor=world.owner_a,
        kind="counter",
        lines=[{"item_id": str(glass.id), "quantity": "2"}],
        payments=[{"mode": "cash", "amount_paise": 30_000}],
        idempotency_key=idem,
    )
    assert replayed is True
    assert str(sale_obj.id) == sale_id
    assert Sale.objects.filter(shop=shop).count() == 1

    # Return 1 glass in cash
    glass_line = next(ln for ln in sale_data["lines"] if ln["item_id"] == str(glass.id))

    # Missing idempotency_key -> 400 idempotency.key_required
    r_missing_key = owner.post(
        f"/api/v1/sales/{sale_id}/return/",
        {
            "lines": [{"sale_line_id": glass_line["id"], "quantity": "1"}],
            "refund_mode": "cash",
            "reason": "Missing key",
        },
        format="json",
    )
    assert r_missing_key.status_code == 400
    assert r_missing_key.json()["error"]["code"] == "idempotency.key_required"

    # Front Desk lacks pos.refund -> 403
    r_fd_ret = fd.post(
        f"/api/v1/sales/{sale_id}/return/",
        {
            "lines": [{"sale_line_id": glass_line["id"], "quantity": "1"}],
            "refund_mode": "cash",
            "reason": "Customer changed mind",
            "idempotency_key": str(uuid.uuid4()),
        },
        format="json",
    )
    assert r_fd_ret.status_code == 403
    assert r_fd_ret.json()["error"]["code"] == "permission.denied"

    ret_idem = uuid.uuid4()
    r_ret = owner.post(
        f"/api/v1/sales/{sale_id}/return/",
        {
            "lines": [{"sale_line_id": glass_line["id"], "quantity": "1"}],
            "refund_mode": "cash",
            "reason": "Wrong model",
            "idempotency_key": str(ret_idem),
        },
        format="json",
    )
    assert r_ret.status_code == 201, r_ret.json()
    ret_data = r_ret.json()["data"]["sale_return"]
    updated_sale = r_ret.json()["data"]["sale"]
    assert ret_data["returned_value_paise"] == 15_000
    assert ret_data["refund_paise"] == 15_000
    assert updated_sale["status"] == "completed"
    assert updated_sale["balance_paise"] == 0

    glass.refresh_from_db()
    assert glass.qty_on_hand == Decimal("9.000")

    ret_mvs = StockMovement.objects.filter(shop=shop, item=glass, kind=StockMovement.Kind.RETURN_IN)
    assert ret_mvs.count() == 1
    assert ret_mvs.first().quantity == Decimal("1.000")
    assert ret_mvs.first().unit_cost_paise == 4_000
    assert ret_mvs.first().ref_type == "sale_return"

    refund_pay = Payment.objects.get(shop=shop, sale_id=sale_id, direction=Payment.Direction.OUT)
    assert refund_pay.idempotency_key == uuid.uuid5(ret_idem, "refund")

    totals_after = compute_session_totals(session)
    assert totals_after["expected_cash_paise"] == 65_000

    assert AuditLog.objects.filter(shop=shop, action="sale.returned", entity_id=sale_id).exists()

    # Same idempotency key twice -> one return, stock and drawer changed once
    r_ret_replay = owner.post(
        f"/api/v1/sales/{sale_id}/return/",
        {
            "lines": [{"sale_line_id": glass_line["id"], "quantity": "1"}],
            "refund_mode": "cash",
            "reason": "Wrong model",
            "idempotency_key": str(ret_idem),
        },
        format="json",
    )
    assert r_ret_replay.status_code == 201
    assert r_ret_replay["Idempotent-Replayed"] == "true"
    assert r_ret_replay.json()["data"]["sale_return"]["id"] == ret_data["id"]
    assert SaleReturn.objects.filter(shop=shop).count() == 1
    assert StockMovement.objects.filter(shop=shop, kind=StockMovement.Kind.RETURN_IN).count() == 1
    assert Payment.objects.filter(shop=shop, direction=Payment.Direction.OUT).count() == 1
    glass.refresh_from_db()
    assert glass.qty_on_hand == Decimal("9.000")
    assert compute_session_totals(session)["expected_cash_paise"] == 65_000

    # Service-level replay with same key also returns existing SaleReturn
    sr_replay, _, sr_replayed = return_sale_items(
        shop=shop,
        actor=world.owner_a,
        sale=Sale.objects.get(id=sale_id),
        lines=[{"sale_line_id": glass_line["id"], "quantity": "1"}],
        refund_mode="cash",
        reason="Wrong model",
        idempotency_key=ret_idem,
    )
    assert sr_replayed is True
    assert str(sr_replay.id) == ret_data["id"]
    assert SaleReturn.objects.filter(shop=shop).count() == 1

    # Returning 2 more glasses (only 1 remaining) -> 400 sale.return_exceeds
    r_exceed = owner.post(
        f"/api/v1/sales/{sale_id}/return/",
        {
            "lines": [{"sale_line_id": glass_line["id"], "quantity": "2"}],
            "refund_mode": "cash",
            "reason": "Too many",
            "idempotency_key": str(uuid.uuid4()),
        },
        format="json",
    )
    assert r_exceed.status_code == 400
    assert r_exceed.json()["error"]["code"] == "sale.return_exceeds"


def test_udhaar_sale_dues_collect_oldest_first_and_return(world, client_for):
    """
    - Udhaar sale to customer C: total ₹400, paid ₹100 -> C's balance ₹300 (appears in dues).
    - collect_dues(₹300) allocates to that sale -> balance 0.
    - With an older delivered job owing ₹200 as well, collecting ₹250 pays the job first, then ₹50 to the sale.
    - Return both glasses from a ₹400 udhaar sale (paid ₹100) -> returned ₹300, refund ₹0, balance ₹0.
    """
    shop = world.shop_a
    glass = _setup_glass_item(shop, world.owner_a)
    cust = Customer.objects.create(shop=shop, name="Customer C", phone="+919800010001")
    owner = client_for(world.owner_a, shop)

    # 1. Udhaar sale: total ₹400, paid ₹100
    sale1, _, _ = checkout(
        shop=shop,
        actor=world.owner_a,
        kind="counter",
        customer=cust,
        lines=[
            {"item_id": str(glass.id), "quantity": "2"},
            {"description": "Speaker cleaning", "quantity": "1", "unit_price_paise": 10_000},
        ],
        payments=[{"mode": "cash", "amount_paise": 10_000}],
        idempotency_key=uuid.uuid4(),
    )
    assert sale_balance_paise(sale1) == 30_000
    assert customer_balance_paise(cust) == 30_000

    # Appears in dues list and has_due=true
    r_dues = owner.get("/api/v1/dues/")
    assert r_dues.status_code == 200
    assert any(row["id"] == str(cust.id) and row["balance_paise"] == 30_000 for row in r_dues.json()["data"])
    r_has_due = owner.get("/api/v1/customers/?has_due=true")
    assert any(row["id"] == str(cust.id) for row in r_has_due.json()["data"])

    # collect_dues(₹300) pays sale1 -> balance 0
    res_full = collect_dues(
        shop=shop,
        actor=world.owner_a,
        customer=cust,
        amount_paise=30_000,
        mode="upi",
        idempotency_key=uuid.uuid4(),
    )
    assert res_full["balance_paise"] == 0
    assert sale_balance_paise(sale1) == 0
    assert len(res_full["payments"]) == 1
    assert res_full["payments"][0].sale_id == sale1.id

    # 2. Older delivered job owing ₹200 + newer udhaar sale owing ₹300
    dev = Device.objects.create(shop=shop, customer=cust, category="mobile", model="Redmi 12")
    older_ts = timezone.now() - timezone.timedelta(days=2)
    old_job = Job.objects.create(
        shop=shop,
        customer=cust,
        device=dev,
        job_no=901,
        status=JobStatus.DELIVERED,
        fault_description="Charging port",
        estimate_paise=20_000,
        total_paise=20_000,
        received_at=older_ts,
        delivered_at=older_ts,
        delivered_by=world.owner_a,
    )
    sale2, _, _ = checkout(
        shop=shop,
        actor=world.owner_a,
        kind="counter",
        customer=cust,
        lines=[
            {"item_id": str(glass.id), "quantity": "2"},
            {"description": "Speaker cleaning", "quantity": "1", "unit_price_paise": 10_000},
        ],
        payments=[{"mode": "cash", "amount_paise": 10_000}],
        idempotency_key=uuid.uuid4(),
    )
    assert customer_balance_paise(cust) == 50_000

    res_split = collect_dues(
        shop=shop,
        actor=world.owner_a,
        customer=cust,
        amount_paise=25_000,
        mode="cash",
        idempotency_key=uuid.uuid4(),
    )
    assert len(res_split["payments"]) == 2
    assert res_split["payments"][0].job_id == old_job.id
    assert res_split["payments"][0].amount_paise == 20_000
    assert res_split["payments"][1].sale_id == sale2.id
    assert res_split["payments"][1].amount_paise == 5_000
    assert sale_balance_paise(sale2) == 25_000
    assert res_split["balance_paise"] == 25_000

    # 3. Return both glasses from a ₹400 udhaar sale (paid ₹100) -> returned ₹300, refund ₹0, balance ₹0
    cust2 = Customer.objects.create(shop=shop, name="Customer D", phone="+919800010002")
    sale3, _, _ = checkout(
        shop=shop,
        actor=world.owner_a,
        kind="counter",
        customer=cust2,
        lines=[
            {"item_id": str(glass.id), "quantity": "2"},
            {"description": "Speaker cleaning", "quantity": "1", "unit_price_paise": 10_000},
        ],
        payments=[{"mode": "cash", "amount_paise": 10_000}],
        idempotency_key=uuid.uuid4(),
    )
    glass_line = sale3.lines.get(item=glass)
    r_ret = owner.post(
        f"/api/v1/sales/{sale3.id}/return/",
        {
            "lines": [{"sale_line_id": str(glass_line.id), "quantity": "2"}],
            "refund_mode": "cash",
            "reason": "Returned both",
            "idempotency_key": str(uuid.uuid4()),
        },
        format="json",
    )
    assert r_ret.status_code == 201, r_ret.json()
    assert r_ret.json()["data"]["sale_return"]["returned_value_paise"] == 30_000
    assert r_ret.json()["data"]["sale_return"]["refund_paise"] == 0
    assert r_ret.json()["data"]["sale"]["balance_paise"] == 0
    assert sale_balance_paise(sale3) == 0
    assert customer_balance_paise(cust2) == 0

    # Ledger lists sales, payments, and returns
    r_ledger = owner.get(f"/api/v1/customers/{cust2.id}/ledger/")
    assert r_ledger.status_code == 200
    kinds = [ev["kind"] for ev in r_ledger.json()["data"]["items"]]
    assert "sale_completed" in kinds
    assert "payment" in kinds
    assert "sale_return" in kinds
    assert r_ledger.json()["data"]["balance_paise"] == 0


def test_checkout_payment_short_and_overpaid_create_nothing(world, client_for):
    shop = world.shop_a
    glass = _setup_glass_item(shop, world.owner_a)
    cust = Customer.objects.create(shop=shop, name="Cust P", phone="+919800010003")
    owner = client_for(world.owner_a, shop)

    # No customer and paid < total -> 400 sale.payment_short
    r_short = owner.post(
        "/api/v1/sales/checkout/",
        {
            "kind": "counter",
            "lines": [{"item_id": str(glass.id), "quantity": "1"}],
            "payments": [{"mode": "cash", "amount_paise": 10_000}],
            "idempotency_key": str(uuid.uuid4()),
        },
        format="json",
    )
    assert r_short.status_code == 400
    assert r_short.json()["error"]["code"] == "sale.payment_short"

    # Paid > total -> 400 sale.overpaid
    r_over = owner.post(
        "/api/v1/sales/checkout/",
        {
            "kind": "counter",
            "customer_id": str(cust.id),
            "lines": [{"item_id": str(glass.id), "quantity": "1"}],
            "payments": [{"mode": "cash", "amount_paise": 20_000}],
            "idempotency_key": str(uuid.uuid4()),
        },
        format="json",
    )
    assert r_over.status_code == 400
    assert r_over.json()["error"]["code"] == "sale.overpaid"

    assert Sale.objects.filter(shop=shop).count() == 0
    assert Payment.objects.filter(shop=shop).count() == 0
    glass.refresh_from_db()
    assert glass.qty_on_hand == Decimal("10.000")


def test_gst_invoice_credit_note_on_partial_return_and_atomicity(world, client_for):
    """
    GST shop:
    - checkout with issue_invoice=True -> issued invoice with sale set, kind per invoice_kind_for
    - partial return -> credit note for returned line only (with GST), original invoice unchanged
    - forced failure inside issue_invoice -> rolls back sale, payments, stock movements
    """
    shop = world.shop_a
    shop.gst_enabled = True
    shop.registration_type = "regular"
    shop.state_code = "23"
    shop.gstin = "23AABCU9603R1ZM"
    shop.save(update_fields=["gst_enabled", "registration_type", "state_code", "gstin"])

    glass = _setup_glass_item(shop, world.owner_a, price_paise=10_000, cost_paise=4_000, tax_rate_bp=1800)
    cust = Customer.objects.create(shop=shop, name="GST Cust", phone="+919800010004")
    owner = client_for(world.owner_a, shop)

    # 2 x ₹100 + 18% GST = ₹200 taxable + ₹18 CGST + ₹18 SGST = ₹236 total
    r = owner.post(
        "/api/v1/sales/checkout/",
        {
            "kind": "counter",
            "customer_id": str(cust.id),
            "lines": [
                {"item_id": str(glass.id), "quantity": "2"},
                {"description": "Fitting", "quantity": "1", "unit_price_paise": 10_000, "tax_rate_bp": 1800},
            ],
            "payments": [{"mode": "upi", "amount_paise": 35_400}],
            "issue_invoice": True,
            "idempotency_key": str(uuid.uuid4()),
        },
        format="json",
    )
    assert r.status_code == 201, r.json()
    sale_data = r.json()["data"]
    assert sale_data["taxable_paise"] == 30_000
    assert sale_data["cgst_paise"] == 2_700
    assert sale_data["sgst_paise"] == 2_700
    assert sale_data["total_paise"] == 35_400
    assert sale_data["invoice_id"] is not None

    orig_inv = Invoice.objects.get(id=sale_data["invoice_id"])
    assert orig_inv.status == Invoice.Status.ISSUED
    assert orig_inv.kind == Invoice.Kind.TAX_INVOICE
    assert orig_inv.sale_id == uuid.UUID(sale_data["id"])
    assert orig_inv.total_paise == 35_400
    assert orig_inv.amount_paid_paise == 35_400

    # Partial return of 1 glass (₹100 + ₹18 GST = ₹118)
    glass_line = next(ln for ln in sale_data["lines"] if ln["item_id"] == str(glass.id))
    r_ret = owner.post(
        f"/api/v1/sales/{sale_data['id']}/return/",
        {
            "lines": [{"sale_line_id": glass_line["id"], "quantity": "1"}],
            "refund_mode": "upi",
            "reason": "One piece scratched",
            "idempotency_key": str(uuid.uuid4()),
        },
        format="json",
    )
    assert r_ret.status_code == 201, r_ret.json()
    cn_id = r_ret.json()["data"]["sale_return"]["credit_note_id"]
    assert cn_id is not None
    cn = Invoice.objects.get(id=cn_id)
    assert cn.kind == Invoice.Kind.CREDIT_NOTE
    assert cn.status == Invoice.Status.ISSUED
    assert cn.original_invoice_id == orig_inv.id
    assert cn.sale_id == uuid.UUID(sale_data["id"])
    assert cn.lines.count() == 1
    assert cn.taxable_paise == 10_000
    assert cn.cgst_paise == 900
    assert cn.sgst_paise == 900
    assert cn.total_paise == 11_800

    # Original invoice remains ISSUED and untouched
    orig_inv.refresh_from_db()
    assert orig_inv.status == Invoice.Status.ISSUED
    assert orig_inv.total_paise == 35_400
    assert orig_inv.lines.count() == 2

    # Atomicity: forced failure inside issue_invoice rolls back sale, payments, stock
    glass.refresh_from_db()
    stock_before = glass.qty_on_hand
    sales_before = Sale.objects.filter(shop=shop).count()
    pays_before = Payment.objects.filter(shop=shop).count()
    mvs_before = StockMovement.objects.filter(shop=shop).count()

    with (
        patch("apps.pos.services.issue_invoice", side_effect=RuntimeError("Boom inside invoice")),
        pytest.raises(RuntimeError, match="Boom inside invoice"),
    ):
        checkout(
            shop=shop,
            actor=world.owner_a,
            kind="counter",
            lines=[{"item_id": str(glass.id), "quantity": "1"}],
            payments=[{"mode": "cash", "amount_paise": 11_800}],
            issue_invoice=True,
            idempotency_key=uuid.uuid4(),
        )

    glass.refresh_from_db()
    assert glass.qty_on_hand == stock_before
    assert Sale.objects.filter(shop=shop).count() == sales_before
    assert Payment.objects.filter(shop=shop).count() == pays_before
    assert StockMovement.objects.filter(shop=shop).count() == mvs_before


@pytest.mark.django_db(transaction=True)
def test_concurrent_checkouts_consecutive_sale_numbers(world):
    """20 concurrent checkouts on one shop -> 20 unique consecutive sale numbers."""
    shop = world.shop_a
    item = _setup_glass_item(shop, world.owner_a, qty=Decimal("50.000"))

    def do_one(idx: int):
        connections.close_all()
        try:
            sale, _, _ = checkout(
                shop=shop,
                actor=world.owner_a,
                kind="counter",
                lines=[{"item_id": str(item.id), "quantity": "1"}],
                payments=[{"mode": "cash", "amount_paise": 15_000}],
                idempotency_key=uuid.uuid4(),
            )
            return sale.sale_no
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=8) as pool:
        nos = list(pool.map(do_one, range(20)))

    assert sorted(nos) == list(range(1, 21))
    item.refresh_from_db()
    assert item.qty_on_hand == Decimal("30.000")


def test_permissions_cost_visibility_tenant_isolation_quick_bill_and_filters(world, client_for):
    """
    - Happy path + Quick Bill free-text lines never touch stock
    - Engineer forbidden on all POS endpoints
    - Front Desk can sell/list/retrieve/receipt, cannot return, cannot see unit_cost_paise
    - Owner/Manager can see unit_cost_paise
    - Negative stock allowed with warning flag
    - Cross-shop isolation (other shop's item, customer, sale id)
    - Filters: date range IST, kind, customer, q
    """
    shop_a = world.shop_a
    shop_b = world.shop_b

    glass_a = _setup_glass_item(shop_a, world.owner_a, qty=Decimal("1.000"))
    glass_b = _setup_glass_item(shop_b, world.owner_b, qty=Decimal("5.000"))
    cust_a = Customer.objects.create(shop=shop_a, name="Rohan A", phone="+919800020001")
    cust_b = Customer.objects.create(shop=shop_b, name="Mohan B", phone="+919800020002")

    owner_a = client_for(world.owner_a, shop_a)
    fd_a = client_for(world.front_desk_a, shop_a)
    eng_a = client_for(world.engineer_a, shop_a)
    owner_b = client_for(world.owner_b, shop_b)

    # Engineer forbidden on checkout, list, detail, receipt, return
    assert (
        eng_a.post(
            "/api/v1/sales/checkout/",
            {
                "kind": "quick",
                "lines": [{"description": "Speaker cleaning", "quantity": "1", "unit_price_paise": 10_000}],
                "payments": [{"mode": "upi", "amount_paise": 10_000}],
                "idempotency_key": str(uuid.uuid4()),
            },
            format="json",
        ).status_code
        == 403
    )
    assert eng_a.get("/api/v1/sales/").status_code == 403

    # Quick Bill by Front Desk (never touches stock, cost hidden)
    r_qb = fd_a.post(
        "/api/v1/sales/checkout/",
        {
            "kind": "quick",
            "customer_id": str(cust_a.id),
            "lines": [{"description": "Speaker cleaning", "quantity": "1", "unit_price_paise": 10_000}],
            "payments": [{"mode": "upi", "amount_paise": 10_000}],
            "idempotency_key": str(uuid.uuid4()),
        },
        format="json",
    )
    assert r_qb.status_code == 201, r_qb.json()
    qb_data = r_qb.json()["data"]
    assert qb_data["kind"] == "quick"
    assert "unit_cost_paise" not in qb_data["lines"][0]
    assert StockMovement.objects.filter(shop=shop_a, ref_id=qb_data["id"]).count() == 0

    # Negative stock allowed with warning flag (sell 3 when stock is 1 -> -2)
    r_neg = fd_a.post(
        "/api/v1/sales/checkout/",
        {
            "kind": "counter",
            "lines": [{"item_id": str(glass_a.id), "quantity": "3"}],
            "payments": [{"mode": "cash", "amount_paise": 45_000}],
            "idempotency_key": str(uuid.uuid4()),
        },
        format="json",
    )
    assert r_neg.status_code == 201, r_neg.json()
    neg_data = r_neg.json()["data"]
    assert neg_data["negative_stock_warning"] is True
    assert len(neg_data["negative_stock_items"]) == 1
    assert "unit_cost_paise" not in neg_data["lines"][0]

    # Owner sees unit_cost_paise on detail
    r_detail = owner_a.get(f"/api/v1/sales/{neg_data['id']}/")
    assert r_detail.status_code == 200
    assert r_detail.json()["data"]["lines"][0]["unit_cost_paise"] == 4_000

    # Receipt endpoint works for Front Desk, forbidden for Engineer
    r_rec = fd_a.get(f"/api/v1/sales/{neg_data['id']}/receipt/")
    assert r_rec.status_code == 200
    assert r_rec.json()["data"]["sale_no"] == neg_data["sale_no"]
    assert eng_a.get(f"/api/v1/sales/{neg_data['id']}/receipt/").status_code == 403
    assert eng_a.get(f"/api/v1/sales/{neg_data['id']}/").status_code == 403
    assert (
        eng_a.post(
            f"/api/v1/sales/{neg_data['id']}/return/",
            {
                "lines": [{"sale_line_id": neg_data["lines"][0]["id"], "quantity": "1"}],
                "refund_mode": "cash",
                "reason": "Test",
                "idempotency_key": str(uuid.uuid4()),
            },
            format="json",
        ).status_code
        == 403
    )

    # Other-shop isolation: other shop's item, customer, sale id
    r_other_item = owner_a.post(
        "/api/v1/sales/checkout/",
        {
            "kind": "counter",
            "lines": [{"item_id": str(glass_b.id), "quantity": "1"}],
            "payments": [{"mode": "cash", "amount_paise": 15_000}],
            "idempotency_key": str(uuid.uuid4()),
        },
        format="json",
    )
    assert r_other_item.status_code == 400

    r_other_cust = owner_a.post(
        "/api/v1/sales/checkout/",
        {
            "kind": "quick",
            "customer_id": str(cust_b.id),
            "lines": [{"description": "Test", "quantity": "1", "unit_price_paise": 5_000}],
            "payments": [{"mode": "cash", "amount_paise": 5_000}],
            "idempotency_key": str(uuid.uuid4()),
        },
        format="json",
    )
    assert r_other_cust.status_code == 400

    assert owner_b.get(f"/api/v1/sales/{neg_data['id']}/").status_code == 404
    assert owner_b.get(f"/api/v1/sales/{neg_data['id']}/receipt/").status_code == 404
    assert (
        owner_b.post(
            f"/api/v1/sales/{neg_data['id']}/return/",
            {
                "lines": [{"sale_line_id": neg_data["lines"][0]["id"], "quantity": "1"}],
                "refund_mode": "cash",
                "reason": "Hack",
                "idempotency_key": str(uuid.uuid4()),
            },
            format="json",
        ).status_code
        == 404
    )

    # Filters: kind, customer, q, IST date range
    today_str = today_ist().isoformat()
    r_quick_only = owner_a.get(f"/api/v1/sales/?kind=quick&date_from={today_str}&date_to={today_str}")
    assert r_quick_only.status_code == 200
    assert [s["id"] for s in r_quick_only.json()["data"]] == [qb_data["id"]]
    assert r_quick_only.json()["meta"]["total_paise"] == 10_000

    r_q = owner_a.get("/api/v1/sales/?q=Rohan")
    assert [s["id"] for s in r_q.json()["data"]] == [qb_data["id"]]

    r_q_no = owner_a.get(f"/api/v1/sales/?q={neg_data['sale_no']}")
    assert [s["id"] for s in r_q_no.json()["data"]] == [neg_data["id"]]


def test_composition_shop_decimal_qty_and_register_cash_gate(world, client_for):
    """
    - Composition GST shop -> invoice_kind_for returns bill_of_supply (no tax charged)
    - Decimal quantities (1.250 m cable @ ₹80/m = ₹100)
    - require_open_register_for_cash enforces open drawer for cash checkout & cash refund
    """
    shop = world.shop_a
    shop.gst_enabled = True
    shop.registration_type = "composition"
    shop.require_open_register_for_cash = True
    shop.save(update_fields=["gst_enabled", "registration_type", "require_open_register_for_cash"])

    cable = Item.objects.create(
        shop=shop,
        name="Charging Cable Roll",
        unit="m",
        price_paise=8_000,
        cost_paise=3_000,
        tax_rate_bp=1800,
    )
    move_stock(
        shop=shop,
        item=cable,
        kind=StockMovement.Kind.IN,
        quantity=Decimal("10.000"),
        actor=world.owner_a,
        unit_cost_paise=3_000,
        ref_type="opening",
    )
    owner = client_for(world.owner_a, shop)

    # Closed register -> cash checkout rejected 409 register.not_open
    r_fail = owner.post(
        "/api/v1/sales/checkout/",
        {
            "kind": "counter",
            "lines": [{"item_id": str(cable.id), "quantity": "1.250"}],
            "payments": [{"mode": "cash", "amount_paise": 10_000}],
            "idempotency_key": str(uuid.uuid4()),
        },
        format="json",
    )
    assert r_fail.status_code == 409
    assert r_fail.json()["error"]["code"] == "register.not_open"

    # Open drawer -> checkout with issue_invoice=True produces bill_of_supply with 0 tax
    open_register_session(shop=shop, actor=world.owner_a, opening_cash_paise=0)
    r_ok = owner.post(
        "/api/v1/sales/checkout/",
        {
            "kind": "counter",
            "lines": [{"item_id": str(cable.id), "quantity": "1.250"}],
            "payments": [{"mode": "cash", "amount_paise": 10_000}],
            "issue_invoice": True,
            "idempotency_key": str(uuid.uuid4()),
        },
        format="json",
    )
    assert r_ok.status_code == 201, r_ok.json()
    d = r_ok.json()["data"]
    assert d["total_paise"] == 10_000
    assert d["cgst_paise"] == 0
    assert d["sgst_paise"] == 0
    assert d["igst_paise"] == 0
    inv = Invoice.objects.get(id=d["invoice_id"])
    assert inv.kind == Invoice.Kind.BILL_OF_SUPPLY
    cable.refresh_from_db()
    assert cable.qty_on_hand == Decimal("8.750")
