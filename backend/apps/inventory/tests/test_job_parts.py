from decimal import Decimal

import pytest

from apps.billing.services import cancel_invoice, create_draft_from_job, issue_invoice
from apps.customers.models import Customer
from apps.devices.models import Device
from apps.inventory.job_stock import sync_job_stock
from apps.inventory.models import Item, StockMovement, Supplier
from apps.inventory.stock import move_stock
from apps.jobs.models import JobLineItem, JobStatus
from apps.jobs.services import create_job

pytestmark = pytest.mark.django_db


_JOB_SEQ = 0


def _make_job(world, shop=None, *, assigned_to=None):
    global _JOB_SEQ
    _JOB_SEQ += 1
    target_shop = shop or world.shop_a
    actor = world.owner_a if target_shop == world.shop_a else world.owner_b
    membership = world.membership_owner_a if target_shop == world.shop_a else world.membership_owner_b
    cust = Customer.objects.create(shop=target_shop, name="Rohan Verma", phone=f"+919876500{_JOB_SEQ:03d}")
    dev = Device.objects.create(shop=target_shop, customer=cust, category="mobile", model="Redmi Note 12")
    return create_job(
        shop=target_shop,
        actor=actor,
        membership=membership,
        data={
            "customer": cust,
            "device": dev,
            "fault_description": "Battery drain",
            "assigned_to": assigned_to,
        },
    )


def _deliver_job(client, job):
    # Transition received -> in_repair -> repaired -> ready_for_pickup -> delivered
    for target in (
        JobStatus.IN_REPAIR,
        JobStatus.REPAIRED,
        JobStatus.READY_FOR_PICKUP,
        JobStatus.DELIVERED,
    ):
        job.refresh_from_db()
        r = client.post(
            f"/api/v1/jobs/{job.id}/status/",
            {"to_status": target},
            format="json",
            HTTP_IF_MATCH=str(job.version),
        )
        assert r.status_code == 200, r.json()
    job.refresh_from_db()
    return r


def test_reserve_deliver_captured_cost_and_idempotency(world, client_for):
    shop = world.shop_a
    owner = client_for(world.owner_a, shop)

    battery = Item.objects.create(
        shop=shop,
        name="Battery",
        unit="pcs",
        cost_paise=35000,
        price_paise=80000,
        tax_rate_bp=1800,
        hsn_sac="85076000",
    )
    move_stock(
        shop=shop,
        item=battery,
        kind=StockMovement.Kind.IN,
        quantity=Decimal("10.000"),
        actor=world.owner_a,
        unit_cost_paise=35000,
        ref_type="purchase",
    )
    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("10.000")

    job = _make_job(world)

    # Add 2 x Battery to open job (autofill defaults from item)
    r_add = owner.post(
        f"/api/v1/jobs/{job.id}/line-items/",
        {"item_id": str(battery.id), "quantity": "2"},
        format="json",
    )
    assert r_add.status_code == 201, r_add.json()
    line_data = r_add.json()["data"]
    assert line_data["kind"] == "part"
    assert line_data["description"] == "Battery"
    assert line_data["unit_price_paise"] == 80000
    assert line_data["unit_cost_paise"] == 35000
    assert line_data["tax_rate_bp"] == 1800
    assert line_data["hsn_sac"] == "85076000"
    assert line_data["stock_status"] == "reserved"
    assert line_data["stock_deducted_qty"] == "0.000"
    assert line_data["negative_stock_warning"] is False

    # Open job: reserved 2, available 8, on hand 10, no repair_use movement
    r_item = owner.get(f"/api/v1/items/{battery.id}/")
    assert r_item.status_code == 200
    assert r_item.json()["data"]["qty_on_hand"] == "10.000"
    assert r_item.json()["data"]["reserved_qty"] == "2.000"
    assert r_item.json()["data"]["available_qty"] == "8.000"
    assert not StockMovement.objects.filter(shop=shop, item=battery, kind=StockMovement.Kind.REPAIR_USE).exists()

    # Later item's cost changes to ₹400 (40,000 p)
    battery.cost_paise = 40000
    battery.save(update_fields=["cost_paise"])

    # Deliver job -> one repair_use -2 at unit cost ₹350 (35,000 p, NOT ₹400)
    _deliver_job(owner, job)

    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("8.000")
    mvs = StockMovement.objects.filter(shop=shop, item=battery, kind=StockMovement.Kind.REPAIR_USE)
    assert mvs.count() == 1
    mv = mvs.first()
    assert mv.quantity == Decimal("-2.000")
    assert mv.unit_cost_paise == 35000
    assert mv.ref_type == "job"
    assert mv.ref_id == job.id
    assert f"#{job.job_no}" in mv.note

    line = JobLineItem.objects.get(id=line_data["id"])
    assert line.stock_deducted_qty == Decimal("2.000")

    r_item_after = owner.get(f"/api/v1/items/{battery.id}/")
    assert r_item_after.json()["data"]["qty_on_hand"] == "8.000"
    assert r_item_after.json()["data"]["reserved_qty"] == "0.000"
    assert r_item_after.json()["data"]["available_qty"] == "8.000"

    # Idempotent: calling sync_job_stock again creates no movement
    sync_job_stock(job, actor=world.owner_a)
    assert StockMovement.objects.filter(shop=shop, item=battery, kind=StockMovement.Kind.REPAIR_USE).count() == 1


def test_issue_invoice_first_deducts_and_deliver_later_is_noop(world, client_for):
    shop = world.shop_a
    owner = client_for(world.owner_a, shop)

    battery = Item.objects.create(shop=shop, name="Battery", cost_paise=35000, price_paise=80000)
    move_stock(
        shop=shop,
        item=battery,
        kind=StockMovement.Kind.IN,
        quantity=Decimal("10.000"),
        actor=world.owner_a,
        unit_cost_paise=35000,
    )

    job = _make_job(world)
    owner.post(f"/api/v1/jobs/{job.id}/line-items/", {"item_id": str(battery.id), "quantity": "2"}, format="json")

    # Move job to in_repair (not delivered), create & issue invoice
    job.refresh_from_db()
    owner.post(
        f"/api/v1/jobs/{job.id}/status/",
        {"to_status": JobStatus.IN_REPAIR},
        format="json",
        HTTP_IF_MATCH=str(job.version),
    )

    inv = create_draft_from_job(job, actor=world.owner_a)
    issued = issue_invoice(invoice=inv, actor=world.owner_a)
    assert issued.status == "issued"

    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("8.000")
    assert StockMovement.objects.filter(shop=shop, item=battery, kind=StockMovement.Kind.REPAIR_USE).count() == 1

    r_item = owner.get(f"/api/v1/items/{battery.id}/")
    assert r_item.json()["data"]["reserved_qty"] == "0.000"
    assert r_item.json()["data"]["available_qty"] == "8.000"

    # Delivering later deducts nothing more
    for target in (JobStatus.REPAIRED, JobStatus.READY_FOR_PICKUP, JobStatus.DELIVERED):
        job.refresh_from_db()
        r = owner.post(
            f"/api/v1/jobs/{job.id}/status/",
            {"to_status": target},
            format="json",
            HTTP_IF_MATCH=str(job.version),
        )
        assert r.status_code == 200

    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("8.000")
    assert StockMovement.objects.filter(shop=shop, item=battery, kind=StockMovement.Kind.REPAIR_USE).count() == 1


def test_delivered_unlocked_job_line_edits_and_delete(world, client_for):
    shop = world.shop_a
    shop.lock_order_after_delivery = False
    shop.save(update_fields=["lock_order_after_delivery"])
    owner = client_for(world.owner_a, shop)

    battery = Item.objects.create(shop=shop, name="Battery", cost_paise=35000, price_paise=80000)
    glue = Item.objects.create(shop=shop, name="Glue", cost_paise=5000, price_paise=15000)
    move_stock(
        shop=shop,
        item=battery,
        kind=StockMovement.Kind.IN,
        quantity=Decimal("10"),
        actor=world.owner_a,
        unit_cost_paise=35000,
    )
    move_stock(
        shop=shop,
        item=glue,
        kind=StockMovement.Kind.IN,
        quantity=Decimal("5"),
        actor=world.owner_a,
        unit_cost_paise=5000,
    )

    job = _make_job(world)
    r_add = owner.post(
        f"/api/v1/jobs/{job.id}/line-items/", {"item_id": str(battery.id), "quantity": "2"}, format="json"
    )
    line_id = r_add.json()["data"]["id"]

    _deliver_job(owner, job)
    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("8.000")

    # Change quantity 2 -> 3 -> extra -1
    r_up = owner.patch(
        f"/api/v1/jobs/{job.id}/line-items/{line_id}/",
        {"quantity": "3"},
        format="json",
        HTTP_IF_MATCH="1",
    )
    assert r_up.status_code == 200, r_up.json()
    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("7.000")
    assert JobLineItem.objects.get(id=line_id).stock_deducted_qty == Decimal("3.000")

    # Remove the line -> return_in +3 -> back to 10
    r_del = owner.delete(f"/api/v1/jobs/{job.id}/line-items/{line_id}/")
    assert r_del.status_code == 204
    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("10.000")
    ret_mv = StockMovement.objects.filter(shop=shop, item=battery, kind=StockMovement.Kind.RETURN_IN).first()
    assert ret_mv is not None
    assert ret_mv.quantity == Decimal("3.000")
    assert JobLineItem.all_objects.get(id=line_id).stock_deducted_qty == Decimal("0.000")

    # New stock part line on delivered (unlocked, not invoiced) job -> deduct at once
    r_new = owner.post(
        f"/api/v1/jobs/{job.id}/line-items/",
        {"item_id": str(glue.id), "quantity": "2"},
        format="json",
    )
    assert r_new.status_code == 201
    assert r_new.json()["data"]["stock_status"] == "used"
    glue.refresh_from_db()
    assert glue.qty_on_hand == Decimal("3.000")


def test_cancel_invoiced_credit_note_and_reopened_delivered_job_returns_parts(world, client_for):
    shop = world.shop_a
    shop.lock_order_after_delivery = False
    shop.save(update_fields=["lock_order_after_delivery"])
    owner = client_for(world.owner_a, shop)

    battery = Item.objects.create(shop=shop, name="Battery", cost_paise=35000, price_paise=80000)
    move_stock(
        shop=shop,
        item=battery,
        kind=StockMovement.Kind.IN,
        quantity=Decimal("10"),
        actor=world.owner_a,
        unit_cost_paise=35000,
    )

    # Case 1: Invoiced -> invoice cancelled by credit note -> job cancelled -> parts return
    job1 = _make_job(world)
    owner.post(f"/api/v1/jobs/{job1.id}/line-items/", {"item_id": str(battery.id), "quantity": "2"}, format="json")
    inv = create_draft_from_job(job1, actor=world.owner_a)
    issued = issue_invoice(invoice=inv, actor=world.owner_a)
    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("8.000")

    cancel_invoice(invoice=issued, actor=world.owner_a, reason="Wrong bill")
    job1.refresh_from_db()
    r_cancel1 = owner.post(
        f"/api/v1/jobs/{job1.id}/status/",
        {"to_status": JobStatus.CANCELLED, "cancel_reason": "Customer cancelled"},
        format="json",
        HTTP_IF_MATCH=str(job1.version),
    )
    assert r_cancel1.status_code == 200, r_cancel1.json()
    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("10.000")

    # Case 2: Delivered -> reopened (parts stay deducted!) -> cancelled -> parts return
    job2 = _make_job(world)
    owner.post(f"/api/v1/jobs/{job2.id}/line-items/", {"item_id": str(battery.id), "quantity": "3"}, format="json")
    _deliver_job(owner, job2)
    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("7.000")

    r_reopen = owner.post(
        f"/api/v1/jobs/{job2.id}/reopen/",
        {"reason": "Touch issue returned"},
        format="json",
    )
    assert r_reopen.status_code == 200, r_reopen.json()
    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("7.000")  # Reopen does NOT return parts

    job2.refresh_from_db()
    r_wait = owner.post(
        f"/api/v1/jobs/{job2.id}/status/",
        {"to_status": JobStatus.AWAITING_PARTS},
        format="json",
        HTTP_IF_MATCH=str(job2.version),
    )
    assert r_wait.status_code == 200, r_wait.json()

    job2.refresh_from_db()
    r_cancel2 = owner.post(
        f"/api/v1/jobs/{job2.id}/status/",
        {"to_status": JobStatus.CANCELLED, "cancel_reason": "Customer wants refund"},
        format="json",
        HTTP_IF_MATCH=str(job2.version),
    )
    assert r_cancel2.status_code == 200, r_cancel2.json()
    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("10.000")

    # Case 3: Delivered -> reopened -> returned_unrepaired -> parts return
    job3 = _make_job(world)
    owner.post(f"/api/v1/jobs/{job3.id}/line-items/", {"item_id": str(battery.id), "quantity": "2"}, format="json")
    _deliver_job(owner, job3)
    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("8.000")

    assert owner.post(f"/api/v1/jobs/{job3.id}/reopen/", {"reason": "Still dead"}, format="json").status_code == 200
    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("8.000")

    job3.refresh_from_db()
    r_ret3 = owner.post(
        f"/api/v1/jobs/{job3.id}/status/",
        {"to_status": JobStatus.RETURNED_UNREPAIRED},
        format="json",
        HTTP_IF_MATCH=str(job3.version),
    )
    assert r_ret3.status_code == 200, r_ret3.json()
    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("10.000")


def test_returned_unrepaired_before_deduction_has_no_movement(world, client_for):
    shop = world.shop_a
    owner = client_for(world.owner_a, shop)

    battery = Item.objects.create(shop=shop, name="Battery", cost_paise=35000, price_paise=80000)
    move_stock(
        shop=shop,
        item=battery,
        kind=StockMovement.Kind.IN,
        quantity=Decimal("10"),
        actor=world.owner_a,
        unit_cost_paise=35000,
    )

    job = _make_job(world)
    owner.post(f"/api/v1/jobs/{job.id}/line-items/", {"item_id": str(battery.id), "quantity": "2"}, format="json")
    assert owner.get(f"/api/v1/items/{battery.id}/").json()["data"]["reserved_qty"] == "2.000"

    job.refresh_from_db()
    owner.post(
        f"/api/v1/jobs/{job.id}/status/",
        {"to_status": JobStatus.IN_REPAIR},
        format="json",
        HTTP_IF_MATCH=str(job.version),
    )
    job.refresh_from_db()
    r_ret = owner.post(
        f"/api/v1/jobs/{job.id}/status/",
        {"to_status": JobStatus.RETURNED_UNREPAIRED},
        format="json",
        HTTP_IF_MATCH=str(job.version),
    )
    assert r_ret.status_code == 200

    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("10.000")
    assert StockMovement.objects.filter(shop=shop, item=battery, ref_type="job").count() == 0
    assert owner.get(f"/api/v1/items/{battery.id}/").json()["data"]["reserved_qty"] == "0.000"


def test_negative_stock_allowed_and_flagged(world, client_for):
    shop = world.shop_a
    owner = client_for(world.owner_a, shop)

    battery = Item.objects.create(shop=shop, name="Battery", cost_paise=35000, price_paise=80000)
    move_stock(
        shop=shop,
        item=battery,
        kind=StockMovement.Kind.IN,
        quantity=Decimal("1"),
        actor=world.owner_a,
        unit_cost_paise=35000,
    )

    job = _make_job(world)
    owner.post(f"/api/v1/jobs/{job.id}/line-items/", {"item_id": str(battery.id), "quantity": "2"}, format="json")

    r_deliver = _deliver_job(owner, job)
    assert r_deliver.status_code == 200
    deliver_data = r_deliver.json()["data"]
    assert deliver_data["negative_stock_warning"] is True
    assert deliver_data["negative_stock_items"][0]["item_id"] == str(battery.id)
    assert deliver_data["negative_stock_items"][0]["qty_on_hand"] == "-1.000"

    battery.refresh_from_db()
    assert battery.qty_on_hand == Decimal("-1.000")

    r_lines = owner.get(f"/api/v1/jobs/{job.id}/line-items/")
    assert r_lines.json()["data"][0]["negative_stock_warning"] is True


def test_free_text_part_line_never_touches_stock(world, client_for):
    shop = world.shop_a
    owner = client_for(world.owner_a, shop)

    job = _make_job(world)
    r_add = owner.post(
        f"/api/v1/jobs/{job.id}/line-items/",
        {
            "kind": "part",
            "description": "Local market flex cable",
            "quantity": "1",
            "unit_cost_paise": 5000,
            "unit_price_paise": 20000,
        },
        format="json",
    )
    assert r_add.status_code == 201
    assert r_add.json()["data"]["item_id"] is None
    assert r_add.json()["data"]["stock_status"] is None

    _deliver_job(owner, job)
    assert StockMovement.objects.filter(shop=shop, ref_type="job", ref_id=job.id).count() == 0


def test_low_stock_endpoint_supplier_suggested_qty_and_permissions(world, client_for):
    shop = world.shop_a
    owner = client_for(world.owner_a, shop)
    front_desk = client_for(world.front_desk_a, shop)
    engineer = client_for(world.engineer_a, shop)

    supp_1 = Supplier.objects.create(shop=shop, name="Alpha Spares", phone="+919876501001")
    supp_2 = Supplier.objects.create(shop=shop, name="Beta Distributors", phone="+919876501002")

    # 1. Low stock: reorder 5, on hand 2 -> suggested = 5*2 - 2 = 8; latest supplier = supp_2
    bat = Item.objects.create(
        shop=shop, name="Battery", unit="pcs", cost_paise=35000, price_paise=80000, reorder_level=Decimal("5.000")
    )
    move_stock(
        shop=shop,
        item=bat,
        kind=StockMovement.Kind.IN,
        quantity=Decimal("1"),
        actor=world.owner_a,
        supplier=supp_1,
        unit_cost_paise=34000,
    )
    move_stock(
        shop=shop,
        item=bat,
        kind=StockMovement.Kind.IN,
        quantity=Decimal("1"),
        actor=world.owner_a,
        supplier=supp_2,
        unit_cost_paise=35000,
    )

    # 2. Small reorder level: reorder 0.5, on hand 0.5 -> 0.5*2 - 0.5 = 0.5 -> at least 1.000
    wire = Item.objects.create(
        shop=shop, name="Jumper Wire", unit="m", cost_paise=2000, price_paise=5000, reorder_level=Decimal("0.500")
    )
    move_stock(
        shop=shop,
        item=wire,
        kind=StockMovement.Kind.IN,
        quantity=Decimal("0.500"),
        actor=world.owner_a,
        unit_cost_paise=2000,
    )

    # 3. Excluded: reorder_level = 0
    Item.objects.create(shop=shop, name="Glue", reorder_level=Decimal("0.000"))

    # 4. Excluded: inactive item
    Item.objects.create(shop=shop, name="Old Display", reorder_level=Decimal("5.000"), is_active=False)

    # 5. Excluded: healthy stock (on hand 6 > reorder 5)
    healthy = Item.objects.create(shop=shop, name="Healthy Part", reorder_level=Decimal("5.000"))
    move_stock(shop=shop, item=healthy, kind=StockMovement.Kind.IN, quantity=Decimal("6"), actor=world.owner_a)

    # Shop B low-stock item must not leak
    Item.objects.create(shop=world.shop_b, name="Shop B Low Part", reorder_level=Decimal("5.000"))

    r_low = owner.get("/api/v1/items/low-stock/")
    assert r_low.status_code == 200, r_low.json()
    rows = {row["id"]: row for row in r_low.json()["data"]}
    assert set(rows.keys()) == {str(bat.id), str(wire.id)}

    assert rows[str(bat.id)]["suggested_order_qty"] == "8.000"
    assert rows[str(bat.id)]["last_supplier_id"] == str(supp_2.id)
    assert rows[str(bat.id)]["last_supplier_name"] == "Beta Distributors"
    assert rows[str(bat.id)]["last_supplier_phone"] == "+919876501002"
    assert rows[str(bat.id)]["cost_paise"] == 35000

    assert rows[str(wire.id)]["suggested_order_qty"] == "1.000"
    assert rows[str(wire.id)]["last_supplier_id"] is None
    assert rows[str(wire.id)]["last_supplier_name"] is None

    # Front desk and engineer have inventory.view; cost_paise hidden for front desk
    r_fd = front_desk.get("/api/v1/items/low-stock/")
    assert r_fd.status_code == 200
    assert r_fd.json()["data"][0]["cost_paise"] is None
    assert engineer.get("/api/v1/items/low-stock/").status_code == 200


def test_other_shop_item_rejected_and_line_permissions_preserved(world, client_for):
    owner_a = client_for(world.owner_a, world.shop_a)
    engineer_a = client_for(world.engineer_a, world.shop_a)

    item_b = Item.objects.create(shop=world.shop_b, name="Shop B Battery", price_paise=90000)
    job_a = _make_job(world)

    # Other-shop item_id rejected with 400
    r_cross = owner_a.post(
        f"/api/v1/jobs/{job_a.id}/line-items/",
        {"item_id": str(item_b.id), "quantity": "1"},
        format="json",
    )
    assert r_cross.status_code == 400

    # Unassigned engineer cannot add stock line (403)
    item_a = Item.objects.create(shop=world.shop_a, name="Shop A Battery", price_paise=90000)
    r_eng = engineer_a.post(
        f"/api/v1/jobs/{job_a.id}/line-items/",
        {"item_id": str(item_a.id), "quantity": "1"},
        format="json",
    )
    assert r_eng.status_code == 403
