from datetime import date
from decimal import Decimal

import pytest

from apps.audit.models import AuditLog
from apps.core.api.errors import DomainError
from apps.core.testing import assert_other_shop_hidden
from apps.core.time import today_ist
from apps.inventory.models import (
    Item,
    ItemCategory,
    PriceHistory,
    StockMovement,
    StockPurchase,
    StockPurchaseLine,
    Supplier,
)
from apps.inventory.services import compute_line_total_paise, create_stock_purchase
from apps.khata.models import Expense
from apps.khata.services import compute_session_totals, open_register_session

pytestmark = pytest.mark.django_db


def test_purchase_with_drawer_open_and_pay_supplier_upi(world, client_for):
    shop = world.shop_a
    owner = client_for(world.owner_a, shop)

    # Open drawer with ₹5,000 (500,000 p)
    session = open_register_session(shop=shop, actor=world.owner_a, opening_cash_paise=500000)

    # Create supplier S and two items
    r_supp = owner.post(
        "/api/v1/suppliers/",
        {"name": "Surat Mobile Hub", "phone": "9876543210", "gstin": "27AAPFU0939F1ZV"},
        format="json",
    )
    assert r_supp.status_code == 201, r_supp.json()
    supp_id = r_supp.json()["data"]["id"]
    assert r_supp.json()["data"]["balance_paise"] == 0

    bat_cat = ItemCategory.objects.get(shop=shop, code="battery")
    disp_cat = ItemCategory.objects.get(shop=shop, code="display")

    r_bat = owner.post(
        "/api/v1/items/",
        {
            "name": "iPhone 13 Battery",
            "category_id": str(bat_cat.id),
            "brand": "Original",
            "unit": "pcs",
            "price_paise": 80000,
            "cost_paise": 30000,
            "reorder_level": "3.000",
        },
        format="json",
    )
    assert r_bat.status_code == 201, r_bat.json()
    bat_id = r_bat.json()["data"]["id"]

    r_disp = owner.post(
        "/api/v1/items/",
        {
            "name": "Samsung A54 Display",
            "category_id": str(disp_cat.id),
            "brand": "OLED",
            "unit": "pcs",
            "price_paise": 250000,
            "cost_paise": 100000,
            "reorder_level": "2.000",
        },
        format="json",
    )
    assert r_disp.status_code == 201, r_disp.json()
    disp_id = r_disp.json()["data"]["id"]

    # Purchase on today_ist() (or explicit 9 Dec when tested; use today_ist() so drawer same-day rule links it!)
    # 10 x Battery @ ₹350 (35,000 p) + 2 x Display @ ₹1,250.50 (125,050 p) = ₹6,001 (600,100 p)
    # Paid ₹4,000 (400,000 p) cash with drawer open.
    today = today_ist()
    r_purch = owner.post(
        "/api/v1/stock-purchases/",
        {
            "supplier_id": supp_id,
            "bill_no": "INV-S-101",
            "purchase_date": str(today),
            "amount_paid_paise": 400000,
            "paid_via": "cash",
            "note": "Morning wholesale batch",
            "lines": [
                {"item_id": bat_id, "quantity": "10", "unit_cost_paise": 35000},
                {"item_id": disp_id, "quantity": "2", "unit_cost_paise": 125050},
            ],
        },
        format="json",
    )
    assert r_purch.status_code == 201, r_purch.json()
    purch = r_purch.json()["data"]
    assert purch["total_paise"] == 600100
    assert purch["amount_paid_paise"] == 400000
    assert len(purch["lines"]) == 2
    assert purch["lines"][0]["line_total_paise"] == 350000
    assert purch["lines"][1]["line_total_paise"] == 250100

    # Verify item qtys and latest cost_paise
    bat = Item.objects.get(id=bat_id)
    disp = Item.objects.get(id=disp_id)
    assert bat.qty_on_hand == Decimal("10.000")
    assert bat.cost_paise == 35000
    assert disp.qty_on_hand == Decimal("2.000")
    assert disp.cost_paise == 125050

    # Two 'in' movements with unit costs
    bat_mv = StockMovement.objects.get(item=bat, ref_type="purchase", ref_id=purch["id"])
    disp_mv = StockMovement.objects.get(item=disp, ref_type="purchase", ref_id=purch["id"])
    assert bat_mv.kind == StockMovement.Kind.IN
    assert bat_mv.quantity == Decimal("10.000")
    assert bat_mv.unit_cost_paise == 35000
    assert disp_mv.kind == StockMovement.Kind.IN
    assert disp_mv.quantity == Decimal("2.000")
    assert disp_mv.unit_cost_paise == 125050

    # PriceHistory rows
    assert PriceHistory.objects.filter(item=bat, supplier_id=supp_id, cost_paise=35000).exists()
    assert PriceHistory.objects.filter(item=disp, supplier_id=supp_id, cost_paise=125050).exists()

    # One parts_purchase expense ₹4,000 linked to open session -> expected drawer cash drops by ₹4,000
    expenses = Expense.objects.filter(shop=shop, supplier_id=supp_id, category__code="parts_purchase")
    assert expenses.count() == 1
    exp = expenses.first()
    assert exp.amount_paise == 400000
    assert exp.register_session_id == session.id

    totals_after_cash = compute_session_totals(session)
    assert totals_after_cash["cash_expenses_paise"] == 400000
    assert totals_after_cash["expected_cash_paise"] == 100000  # 500,000 - 400,000

    # Supplier balance = ₹2,001 (200,100 p)
    r_supp_detail = owner.get(f"/api/v1/suppliers/{supp_id}/")
    assert r_supp_detail.status_code == 200
    assert r_supp_detail.json()["data"]["balance_paise"] == 200100

    # Supplier.payable_paise column remains unused (0)
    supp_obj = Supplier.objects.get(id=supp_id)
    assert supp_obj.payable_paise == 0

    # Pay supplier ₹2,001 (200,100 p) via UPI -> supplier balance ₹0; expected drawer cash unchanged
    r_pay = owner.post(
        f"/api/v1/suppliers/{supp_id}/pay/",
        {"amount_paise": 200100, "paid_via": "upi", "note": "Balance settled via GPay"},
        format="json",
    )
    assert r_pay.status_code == 201, r_pay.json()
    assert r_pay.json()["data"]["balance_paise"] == 0

    r_supp_after = owner.get(f"/api/v1/suppliers/{supp_id}/")
    assert r_supp_after.status_code == 200
    assert r_supp_after.json()["data"]["balance_paise"] == 0

    totals_after_upi = compute_session_totals(session)
    assert totals_after_upi["expected_cash_paise"] == 100000  # unchanged by UPI
    assert totals_after_upi["upi_expenses_paise"] == 200100

    # Supplier payments endpoint lists both payments
    r_payments = owner.get(f"/api/v1/suppliers/{supp_id}/payments/")
    assert r_payments.status_code == 200
    assert len(r_payments.json()["data"]) == 2

    # Purchase list & detail
    r_list = owner.get(f"/api/v1/stock-purchases/?supplier={supp_id}")
    assert r_list.status_code == 200
    assert len(r_list.json()["data"]) == 1
    r_detail = owner.get(f"/api/v1/stock-purchases/{purch['id']}/")
    assert r_detail.status_code == 200
    assert r_detail.json()["data"]["bill_no"] == "INV-S-101"


def test_purchase_date_9_dec_math_and_fractional_quantities(world, client_for):
    shop = world.shop_a
    owner = client_for(world.owner_a, shop)
    supp = Supplier.objects.create(shop=shop, name="Cable House")
    cable = Item.objects.create(shop=shop, name="Shielded Cable", unit="m", price_paise=8000)

    # Fractional quantity: 2.5 m cable @ ₹40 (4000 p) -> line total ₹100 (10000 p)
    r = owner.post(
        "/api/v1/stock-purchases/",
        {
            "supplier_id": str(supp.id),
            "purchase_date": str(date(2026, 12, 9)),
            "amount_paid_paise": 0,
            "lines": [{"item_id": str(cable.id), "quantity": "2.500", "unit_cost_paise": 4000}],
        },
        format="json",
    )
    assert r.status_code == 201, r.json()
    data = r.json()["data"]
    assert data["total_paise"] == 10000
    assert data["lines"][0]["line_total_paise"] == 10000

    cable.refresh_from_db()
    assert cable.qty_on_hand == Decimal("2.500")

    # Verify ROUND_HALF_UP helper directly (no floats)
    assert compute_line_total_paise(Decimal("0.500"), 1) == 1
    assert compute_line_total_paise(Decimal("1.255"), 100) == 126
    assert compute_line_total_paise(Decimal("2.500"), 4000) == 10000


def test_purchases_are_immutable_via_api_and_model(world, client_for):
    shop = world.shop_a
    owner = client_for(world.owner_a, shop)
    item = Item.objects.create(shop=shop, name="Speaker Module")

    r = owner.post(
        "/api/v1/stock-purchases/",
        {
            "amount_paid_paise": 0,
            "lines": [{"item_id": str(item.id), "quantity": "5", "unit_cost_paise": 10000}],
        },
        format="json",
    )
    assert r.status_code == 201
    purch_id = r.json()["data"]["id"]

    # API rejects PATCH / PUT / DELETE with 405
    assert owner.patch(f"/api/v1/stock-purchases/{purch_id}/", {"note": "hack"}, format="json").status_code == 405
    assert owner.put(f"/api/v1/stock-purchases/{purch_id}/", {"note": "hack"}, format="json").status_code == 405
    assert owner.delete(f"/api/v1/stock-purchases/{purch_id}/").status_code == 405

    # Model-level immutability guards
    purch = StockPurchase.objects.get(id=purch_id)
    purch.note = "tamper"
    with pytest.raises(RuntimeError, match="stock_purchase is immutable"):
        purch.save()
    with pytest.raises(RuntimeError, match="stock_purchase is immutable"):
        purch.delete()
    with pytest.raises(RuntimeError, match="stock_purchase is immutable"):
        purch.soft_delete()
    with pytest.raises(RuntimeError, match="stock_purchase is immutable"):
        StockPurchase.objects.filter(id=purch_id).update(note="tamper")
    with pytest.raises(RuntimeError, match="stock_purchase is immutable"):
        StockPurchase.objects.filter(id=purch_id).delete()

    line = StockPurchaseLine.objects.get(purchase=purch)
    line.unit_cost_paise = 1
    with pytest.raises(RuntimeError, match="stock_purchase_line is immutable"):
        line.save()
    with pytest.raises(RuntimeError, match="stock_purchase_line is immutable"):
        line.delete()


def test_adjust_stock_movements_history_and_permissions(world, client_for):
    shop = world.shop_a
    owner = client_for(world.owner_a, shop)
    front_desk = client_for(world.front_desk_a, shop)
    engineer = client_for(world.engineer_a, shop)

    # Create item with opening stock 10
    r_item = owner.post(
        "/api/v1/items/",
        {"name": "Charging IC", "unit": "pcs", "cost_paise": 12000, "price_paise": 40000, "opening_stock": "10"},
        format="json",
    )
    assert r_item.status_code == 201, r_item.json()
    item_id = r_item.json()["data"]["id"]
    assert r_item.json()["data"]["qty_on_hand"] == "10.000"

    # Reason is required
    r_no_reason = owner.post(f"/api/v1/items/{item_id}/adjust/", {"quantity": "-3", "reason": "   "}, format="json")
    assert r_no_reason.status_code == 400

    # Zero quantity rejected
    r_zero = owner.post(f"/api/v1/items/{item_id}/adjust/", {"quantity": "0", "reason": "Noop"}, format="json")
    assert r_zero.status_code == 400

    # Without stock.adjust -> 403
    assert (
        front_desk.post(
            f"/api/v1/items/{item_id}/adjust/",
            {"quantity": "-3", "reason": "Damaged"},
            format="json",
        ).status_code
        == 403
    )
    assert (
        engineer.post(
            f"/api/v1/items/{item_id}/adjust/",
            {"quantity": "-3", "reason": "Damaged"},
            format="json",
        ).status_code
        == 403
    )

    # Adjust -3 with reason -> qty becomes 7
    r_adj = owner.post(
        f"/api/v1/items/{item_id}/adjust/",
        {"quantity": "-3", "reason": "Broken during testing"},
        format="json",
    )
    assert r_adj.status_code == 201, r_adj.json()
    assert r_adj.json()["data"]["qty_on_hand"] == "7.000"
    assert r_adj.json()["data"]["movement"]["quantity"] == "-3.000"
    assert r_adj.json()["data"]["movement"]["note"] == "Broken during testing"
    assert AuditLog.objects.filter(shop=shop, action="stock.adjusted", entity_id=item_id).exists()

    # Movements endpoint: newest first with running quantity
    r_mvs = owner.get(f"/api/v1/items/{item_id}/movements/")
    assert r_mvs.status_code == 200
    mvs = r_mvs.json()["data"]
    assert len(mvs) == 2
    assert mvs[0]["quantity"] == "-3.000"
    assert mvs[0]["running_qty"] == "7.000"
    assert mvs[1]["quantity"] == "10.000"
    assert mvs[1]["running_qty"] == "10.000"
    assert mvs[1]["note"] == "Opening stock"


def test_cost_hidden_for_front_desk_visible_for_owner(world, client_for):
    shop = world.shop_a
    owner = client_for(world.owner_a, shop)
    front_desk = client_for(world.front_desk_a, shop)

    item = Item.objects.create(shop=shop, name="OLED Panel", cost_paise=250000, price_paise=450000)
    r_purch = owner.post(
        "/api/v1/stock-purchases/",
        {
            "amount_paid_paise": 0,
            "lines": [{"item_id": str(item.id), "quantity": "2", "unit_cost_paise": 260000}],
        },
        format="json",
    )
    assert r_purch.status_code == 201
    purch_id = r_purch.json()["data"]["id"]

    # Owner sees cost everywhere
    assert owner.get(f"/api/v1/items/{item.id}/").json()["data"]["cost_paise"] == 260000
    assert owner.get(f"/api/v1/items/{item.id}/movements/").json()["data"][0]["unit_cost_paise"] == 260000
    owner_purch = owner.get(f"/api/v1/stock-purchases/{purch_id}/").json()["data"]
    assert owner_purch["total_paise"] == 520000
    assert owner_purch["lines"][0]["unit_cost_paise"] == 260000
    assert owner_purch["lines"][0]["line_total_paise"] == 520000

    # Front Desk (no money.see_cost_profit) gets null for all cost fields
    assert front_desk.get(f"/api/v1/items/{item.id}/").json()["data"]["cost_paise"] is None
    assert front_desk.get("/api/v1/items/").json()["data"][0]["cost_paise"] is None
    assert front_desk.get(f"/api/v1/items/{item.id}/movements/").json()["data"][0]["unit_cost_paise"] is None
    fd_purch = front_desk.get(f"/api/v1/stock-purchases/{purch_id}/").json()["data"]
    assert fd_purch["total_paise"] is None
    assert fd_purch["lines"][0]["unit_cost_paise"] is None
    assert fd_purch["lines"][0]["line_total_paise"] is None


def test_filters_barcode_lookup_and_delete_vs_deactivate(world, client_for):
    shop = world.shop_a
    owner = client_for(world.owner_a, shop)
    bat_cat = ItemCategory.objects.get(shop=shop, code="battery")

    # 1. Low stock item (qty 2 <= reorder 5)
    r_low = owner.post(
        "/api/v1/items/",
        {
            "name": "Redmi Note 12 Battery",
            "category_id": str(bat_cat.id),
            "brand": "Xiaomi",
            "sku": "BAT-RN12",
            "barcode": "8901112223334",
            "price_paise": 90000,
            "reorder_level": "5",
            "opening_stock": "2",
        },
        format="json",
    )
    assert r_low.status_code == 201
    low_id = r_low.json()["data"]["id"]

    # 2. Healthy stock item (qty 10 > reorder 5)
    r_ok = owner.post(
        "/api/v1/items/",
        {
            "name": "Vivo V27 Battery",
            "category_id": str(bat_cat.id),
            "brand": "Vivo",
            "sku": "BAT-VV27",
            "barcode": "8909998887776",
            "price_paise": 95000,
            "reorder_level": "5",
            "opening_stock": "10",
        },
        format="json",
    )
    assert r_ok.status_code == 201

    # 3. Item with reorder_level = 0 (not low_stock even though qty=0)
    r_zero_reorder = owner.post(
        "/api/v1/items/",
        {"name": "Universal Glue B7000", "sku": "GLUE-B7", "price_paise": 15000, "reorder_level": "0"},
        format="json",
    )
    assert r_zero_reorder.status_code == 201
    glue_id = r_zero_reorder.json()["data"]["id"]

    # low_stock=true filter
    r_filter_low = owner.get("/api/v1/items/?low_stock=true")
    assert r_filter_low.status_code == 200
    assert [i["id"] for i in r_filter_low.json()["data"]] == [low_id]

    # Exact barcode lookup
    r_barcode = owner.get("/api/v1/items/?barcode=8901112223334")
    assert r_barcode.status_code == 200
    assert [i["id"] for i in r_barcode.json()["data"]] == [low_id]
    # Partial barcode does NOT match ?barcode=
    assert owner.get("/api/v1/items/?barcode=890111").json()["data"] == []

    # q search across name/brand/sku/barcode
    assert len(owner.get("/api/v1/items/?q=Xiaomi").json()["data"]) == 1
    assert len(owner.get("/api/v1/items/?q=BAT-VV27").json()["data"]) == 1
    assert len(owner.get("/api/v1/items/?q=890999").json()["data"]) == 1

    # Category filter by code
    assert len(owner.get("/api/v1/items/?category=battery").json()["data"]) == 2

    # Delete item WITHOUT movements -> soft deleted (204)
    r_del_glue = owner.delete(f"/api/v1/items/{glue_id}/")
    assert r_del_glue.status_code == 204
    assert not Item.objects.filter(id=glue_id).exists()
    assert Item.all_objects.filter(id=glue_id, deleted_at__isnull=False).exists()

    # Delete item WITH movements -> deactivated (200, is_active=False, deleted_at=None)
    r_del_low = owner.delete(f"/api/v1/items/{low_id}/")
    assert r_del_low.status_code == 200
    assert r_del_low.json()["data"]["is_active"] is False
    low_obj = Item.objects.get(id=low_id)
    assert low_obj.is_active is False
    assert low_obj.deleted_at is None


def test_all_endpoints_permissions_and_other_shop_isolation(world, client_for):
    owner_a = client_for(world.owner_a, world.shop_a)
    engineer_a = client_for(world.engineer_a, world.shop_a)
    front_desk_a = client_for(world.front_desk_a, world.shop_a)

    # Seed shop B objects
    cat_b = ItemCategory.objects.get(shop=world.shop_b, code="display")
    supp_b = Supplier.objects.create(shop=world.shop_b, name="Shop B Supplier")
    item_b = Item.objects.create(shop=world.shop_b, name="Shop B Part")
    purch_b = StockPurchase.objects.create(
        shop=world.shop_b,
        supplier=supp_b,
        total_paise=10000,
        amount_paid_paise=0,
    )

    # Other-shop isolation returns 404
    assert_other_shop_hidden(owner_a, f"/api/v1/item-categories/{cat_b.id}/")
    assert_other_shop_hidden(owner_a, f"/api/v1/suppliers/{supp_b.id}/")
    assert_other_shop_hidden(owner_a, f"/api/v1/items/{item_b.id}/")
    assert owner_a.get(f"/api/v1/stock-purchases/{purch_b.id}/").status_code == 404
    assert owner_a.get(f"/api/v1/items/{item_b.id}/movements/").status_code == 404
    assert owner_a.post(f"/api/v1/suppliers/{supp_b.id}/pay/", {"amount_paise": 100}, format="json").status_code == 404

    # Cross-shop FK rejected on create
    r_cross_item = owner_a.post(
        "/api/v1/items/",
        {"name": "Sneaky", "category_id": str(cat_b.id)},
        format="json",
    )
    assert r_cross_item.status_code == 400

    r_cross_purch = owner_a.post(
        "/api/v1/stock-purchases/",
        {
            "supplier_id": str(supp_b.id),
            "lines": [{"item_id": str(item_b.id), "quantity": "1", "unit_cost_paise": 100}],
        },
        format="json",
    )
    assert r_cross_purch.status_code == 400

    # Engineer can read (inventory.view) but cannot write (403)
    assert engineer_a.get("/api/v1/item-categories/").status_code == 200
    assert engineer_a.get("/api/v1/suppliers/").status_code == 200
    assert engineer_a.get("/api/v1/items/").status_code == 200
    assert engineer_a.get("/api/v1/stock-purchases/").status_code == 200

    assert engineer_a.post("/api/v1/item-categories/", {"name": "New Cat"}, format="json").status_code == 403
    assert engineer_a.post("/api/v1/suppliers/", {"name": "New Supp"}, format="json").status_code == 403
    assert engineer_a.post("/api/v1/items/", {"name": "New Item"}, format="json").status_code == 403
    assert (
        engineer_a.post(
            "/api/v1/stock-purchases/",
            {"lines": [{"item_id": str(item_b.id), "quantity": "1", "unit_cost_paise": 100}]},
            format="json",
        ).status_code
        == 403
    )

    supp_a = Supplier.objects.create(shop=world.shop_a, name="Shop A Supplier")
    assert (
        engineer_a.post(
            f"/api/v1/suppliers/{supp_a.id}/pay/",
            {"amount_paise": 100, "paid_via": "cash"},
            format="json",
        ).status_code
        == 403
    )
    assert (
        front_desk_a.post(
            f"/api/v1/suppliers/{supp_a.id}/pay/",
            {"amount_paise": 100, "paid_via": "cash"},
            format="json",
        ).status_code
        == 403
    )


def test_purchase_paid_equal_total_ok_and_overpaid_rejected(world, client_for):
    shop = world.shop_a
    owner = client_for(world.owner_a, shop)
    supp = Supplier.objects.create(shop=shop, name="Exact Pay Supplier")
    item = Item.objects.create(shop=shop, name="Display Flex", unit="pcs", price_paise=50000)

    # 1. paid > total via API -> 400 purchase.overpaid and nothing is created
    # 10 x 4000 = 40,000 p; typo 400,000 p (40000 instead of 4000 rupees, or 40001 p)
    r_over = owner.post(
        "/api/v1/stock-purchases/",
        {
            "supplier_id": str(supp.id),
            "bill_no": "BILL-OVER",
            "amount_paid_paise": 40001,
            "paid_via": "cash",
            "lines": [{"item_id": str(item.id), "quantity": "10", "unit_cost_paise": 4000}],
        },
        format="json",
    )
    assert r_over.status_code == 400, r_over.json()
    err = r_over.json()["error"]
    assert err["code"] == "purchase.overpaid"
    assert "amount_paid_paise" in err["fields"]

    # Nothing created in DB
    item.refresh_from_db()
    assert item.qty_on_hand == Decimal("0.000")
    assert StockPurchase.objects.filter(shop=shop).count() == 0
    assert StockPurchaseLine.objects.filter(shop=shop).count() == 0
    assert StockMovement.objects.filter(shop=shop, item=item).count() == 0
    assert PriceHistory.objects.filter(shop=shop, item=item).count() == 0
    assert Expense.objects.filter(shop=shop).count() == 0

    # Direct service call also rejects paid > total with purchase.overpaid
    with pytest.raises(DomainError) as exc_info:
        create_stock_purchase(
            shop=shop,
            actor=world.owner_a,
            data={
                "supplier": supp,
                "amount_paid_paise": 50000,
                "paid_via": "cash",
                "lines": [{"item": item, "quantity": Decimal("10"), "unit_cost_paise": 4000}],
            },
        )
    assert exc_info.value.error_code == "purchase.overpaid"
    assert exc_info.value.status_code == 400
    assert "amount_paid_paise" in exc_info.value.fields
    assert StockPurchase.objects.filter(shop=shop).count() == 0
    assert StockMovement.objects.filter(shop=shop, item=item).count() == 0
    assert Expense.objects.filter(shop=shop).count() == 0

    # 2. paid == total -> 201 OK, balance 0
    r_exact = owner.post(
        "/api/v1/stock-purchases/",
        {
            "supplier_id": str(supp.id),
            "bill_no": "BILL-EXACT",
            "amount_paid_paise": 40000,
            "paid_via": "cash",
            "lines": [{"item_id": str(item.id), "quantity": "10", "unit_cost_paise": 4000}],
        },
        format="json",
    )
    assert r_exact.status_code == 201, r_exact.json()
    assert r_exact.json()["data"]["total_paise"] == 40000
    assert r_exact.json()["data"]["amount_paid_paise"] == 40000

    item.refresh_from_db()
    assert item.qty_on_hand == Decimal("10.000")
    assert owner.get(f"/api/v1/suppliers/{supp.id}/").json()["data"]["balance_paise"] == 0
    assert Expense.objects.filter(shop=shop, supplier=supp, amount_paise=40000).count() == 1
