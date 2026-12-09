"""Inventory business services: item CRUD, adjustments, stock-in purchases, and supplier balances/payments."""

from decimal import Decimal

from django.db import transaction
from django.db.models import BigIntegerField, DecimalField, F, OuterRef, Subquery, Sum, Value, Window
from django.db.models.functions import Coalesce

from apps.audit.services import record_audit, snapshot
from apps.billing.models import PaymentMode
from apps.core.api.errors import ConflictError, DomainError
from apps.core.money import mul_qty
from apps.core.time import today_ist
from apps.inventory.models import (
    Item,
    PriceHistory,
    StockMovement,
    StockPurchase,
    StockPurchaseLine,
    Supplier,
)
from apps.inventory.stock import move_stock
from apps.khata.models import Expense, ExpenseCategory
from apps.khata.seeds import seed_expense_categories
from apps.khata.services import create_expense

ITEM_AUDIT_FIELDS = (
    "category_id",
    "sku",
    "name",
    "brand",
    "barcode",
    "hsn_sac",
    "unit",
    "cost_paise",
    "price_paise",
    "tax_rate_bp",
    "reorder_level",
    "is_service",
    "is_active",
    "qty_on_hand",
)

SUPPLIER_AUDIT_FIELDS = ("name", "phone", "address", "gstin", "notes")


def compute_line_total_paise(quantity: Decimal, unit_cost_paise: int) -> int:
    """Compute line total = round(quantity * unit_cost_paise) using Decimal ROUND_HALF_UP."""
    return mul_qty(int(unit_cost_paise), Decimal(str(quantity)))


def annotate_item_reserved(qs, shop):
    """
    Annotate Item queryset with `reserved_qty` =
    SUM(quantity - stock_deducted_qty) across non-deleted stock part lines on open jobs.
    """
    from apps.jobs.models import JobLineItem
    from apps.jobs.state_machine import TERMINAL

    dec_field = DecimalField(max_digits=10, decimal_places=3)
    zero_dec = Value(Decimal("0.000"), output_field=dec_field)
    reserved_sub = (
        JobLineItem.objects.filter(
            shop=shop,
            item=OuterRef("pk"),
            kind=JobLineItem.Kind.PART,
            deleted_at__isnull=True,
            job__deleted_at__isnull=True,
            quantity__gt=F("stock_deducted_qty"),
        )
        .exclude(job__status__in=TERMINAL)
        .values("item")
        .annotate(total=Sum(F("quantity") - F("stock_deducted_qty"), output_field=dec_field))
        .values("total")
    )
    return qs.annotate(reserved_qty=Coalesce(Subquery(reserved_sub), zero_dec))


def item_reserved_qty(item: Item) -> Decimal:
    """Authoritative reserved quantity for a single Item."""
    from apps.jobs.models import JobLineItem
    from apps.jobs.state_machine import TERMINAL

    dec_field = DecimalField(max_digits=10, decimal_places=3)
    total = (
        JobLineItem.objects.filter(
            shop=item.shop,
            item=item,
            kind=JobLineItem.Kind.PART,
            deleted_at__isnull=True,
            job__deleted_at__isnull=True,
            quantity__gt=F("stock_deducted_qty"),
        )
        .exclude(job__status__in=TERMINAL)
        .aggregate(total=Sum(F("quantity") - F("stock_deducted_qty"), output_field=dec_field))["total"]
    )
    return total if total is not None else Decimal("0.000")


def low_stock_items_queryset(shop):
    """
    Active items with reorder_level > 0 and qty_on_hand <= reorder_level,
    annotated with reserved_qty and last_supplier_* from the latest `in` movement.
    """
    latest_in = StockMovement.objects.filter(
        shop=shop,
        item=OuterRef("pk"),
        kind=StockMovement.Kind.IN,
    ).order_by("-moved_at", "-id")

    qs = (
        Item.objects.filter(
            shop=shop,
            is_active=True,
            reorder_level__gt=0,
            qty_on_hand__lte=F("reorder_level"),
        )
        .select_related("category")
        .annotate(
            last_supplier_id=Subquery(latest_in.values("supplier_id")[:1]),
            last_supplier_name=Subquery(latest_in.values("supplier__name")[:1]),
            last_supplier_phone=Subquery(latest_in.values("supplier__phone")[:1]),
        )
    )
    return annotate_item_reserved(qs, shop).order_by(F("last_supplier_name").asc(nulls_last=True), "name")


def annotate_supplier_balances(qs, shop):
    """
    Annotate Supplier queryset with `balance_paise` =
      SUM(StockPurchase.total_paise) - SUM(non-deleted Expense.amount_paise in category 'parts_purchase')
    using SQL subqueries (no Python loop).
    """
    zero_big = Value(0, output_field=BigIntegerField())

    purchase_total_sub = (
        StockPurchase.objects.filter(
            shop=shop,
            supplier=OuterRef("pk"),
            deleted_at__isnull=True,
        )
        .values("supplier")
        .annotate(total=Sum("total_paise", output_field=BigIntegerField()))
        .values("total")
    )

    expense_paid_sub = (
        Expense.objects.filter(
            shop=shop,
            supplier=OuterRef("pk"),
            category__code="parts_purchase",
            deleted_at__isnull=True,
        )
        .values("supplier")
        .annotate(total=Sum("amount_paise", output_field=BigIntegerField()))
        .values("total")
    )

    return qs.annotate(
        balance_paise=Coalesce(Subquery(purchase_total_sub), zero_big) - Coalesce(Subquery(expense_paid_sub), zero_big)
    )


def supplier_balance_paise(supplier: Supplier) -> int:
    """Authoritative balance owed to supplier in integer paise."""
    purchase_total = (
        StockPurchase.objects.filter(
            shop=supplier.shop,
            supplier=supplier,
            deleted_at__isnull=True,
        ).aggregate(total=Sum("total_paise", output_field=BigIntegerField()))["total"]
        or 0
    )
    expense_paid = (
        Expense.objects.filter(
            shop=supplier.shop,
            supplier=supplier,
            category__code="parts_purchase",
            deleted_at__isnull=True,
        ).aggregate(total=Sum("amount_paise", output_field=BigIntegerField()))["total"]
        or 0
    )
    return int(purchase_total - expense_paid)


def create_item(*, shop, actor, data: dict, request=None) -> Item:
    with transaction.atomic():
        payload = dict(data)
        opening_stock = payload.pop("opening_stock", None)
        item = Item.objects.create(shop=shop, created_by=actor, **payload)
        if opening_stock is not None and Decimal(str(opening_stock)) != 0:
            move_stock(
                shop=shop,
                item=item,
                kind=StockMovement.Kind.ADJUST,
                quantity=Decimal(str(opening_stock)),
                actor=actor,
                unit_cost_paise=item.cost_paise,
                ref_type="adjustment",
                note="Opening stock",
            )
            item.refresh_from_db()
        record_audit(
            action="item.created",
            entity=item,
            actor=actor,
            shop=shop,
            request=request,
            after=snapshot(item, ITEM_AUDIT_FIELDS),
        )
        return item


def update_item(*, item: Item, actor, data: dict, expected_ver: int, request=None) -> Item:
    with transaction.atomic():
        locked = Item.objects.select_for_update().get(pk=item.pk, shop=item.shop)
        if locked.version != expected_ver:
            raise ConflictError(
                "Someone else changed this record. Reload and try again.",
                code="concurrency.version_mismatch",
            )
        before = snapshot(locked, ITEM_AUDIT_FIELDS)
        updatable = (
            "category",
            "sku",
            "name",
            "brand",
            "barcode",
            "hsn_sac",
            "unit",
            "cost_paise",
            "price_paise",
            "tax_rate_bp",
            "reorder_level",
            "is_service",
            "is_active",
        )
        for field in updatable:
            if field in data:
                setattr(locked, field, data[field])
        locked.version += 1
        locked.save()
        after = snapshot(locked, ITEM_AUDIT_FIELDS)
        action_name = "item.deactivated" if before.get("is_active") and not after.get("is_active") else "item.updated"
        record_audit(
            action=action_name,
            entity=locked,
            actor=actor,
            shop=locked.shop,
            request=request,
            before=before,
            after=after,
        )
        return locked


def delete_or_deactivate_item(*, item: Item, actor, request=None) -> tuple[Item, bool]:
    """
    Soft delete item only if it has no stock movements; otherwise deactivate (is_active=False).
    Returns (item, was_deleted).
    """
    with transaction.atomic():
        locked = Item.objects.select_for_update().get(pk=item.pk, shop=item.shop)
        has_movements = StockMovement.objects.filter(shop=locked.shop, item=locked).exists()
        if has_movements:
            before = snapshot(locked, ITEM_AUDIT_FIELDS)
            if locked.is_active:
                locked.is_active = False
                locked.version += 1
                locked.save(update_fields=["is_active", "version", "updated_at"])
                record_audit(
                    action="item.deactivated",
                    entity=locked,
                    actor=actor,
                    shop=locked.shop,
                    request=request,
                    before=before,
                    after=snapshot(locked, ITEM_AUDIT_FIELDS),
                )
            return locked, False

        before = snapshot(locked, ITEM_AUDIT_FIELDS)
        locked.soft_delete()
        record_audit(
            action="item.deleted",
            entity=locked,
            actor=actor,
            shop=locked.shop,
            request=request,
            before=before,
        )
        return locked, True


def item_movements_with_running_qty(*, shop, item: Item):
    """Return StockMovement queryset for item ordered newest first with cumulative running_qty."""
    return (
        StockMovement.objects.filter(shop=shop, item=item)
        .select_related("supplier", "moved_by")
        .annotate(
            running_qty=Window(
                expression=Sum("quantity"),
                order_by=[F("moved_at").asc(), F("id").asc()],
            )
        )
        .order_by("-moved_at", "-id")
    )


def adjust_item_stock(
    *,
    shop,
    item: Item,
    actor,
    quantity: Decimal,
    reason: str,
    request=None,
) -> tuple[StockMovement, Item]:
    qty = Decimal(str(quantity))
    if qty == 0:
        raise DomainError("Adjustment quantity cannot be zero.", code="stock.zero_quantity", status=400)
    cleaned_reason = (reason or "").strip()
    if not cleaned_reason:
        raise DomainError("Reason is required for stock adjustments.", code="validation.failed", status=400)

    with transaction.atomic():
        locked_item = Item.objects.select_for_update().get(pk=item.pk, shop=shop)
        prev_qty = locked_item.qty_on_hand
        movement = move_stock(
            shop=shop,
            item=locked_item,
            kind=StockMovement.Kind.ADJUST,
            quantity=qty,
            actor=actor,
            ref_type="adjustment",
            note=cleaned_reason,
        )
        locked_item.refresh_from_db()
        record_audit(
            action="stock.adjusted",
            entity=locked_item,
            actor=actor,
            shop=shop,
            request=request,
            before={"qty_on_hand": str(prev_qty)},
            after={
                "qty_on_hand": str(locked_item.qty_on_hand),
                "quantity": str(qty),
                "reason": cleaned_reason,
                "movement_id": str(movement.id),
            },
        )
        return movement, locked_item


def _get_parts_purchase_category(shop) -> ExpenseCategory:
    cat = ExpenseCategory.objects.filter(shop=shop, code="parts_purchase").first()
    if cat is None:
        seed_expense_categories(shop)
        cat = ExpenseCategory.objects.get(shop=shop, code="parts_purchase")
    return cat


def create_stock_purchase(*, shop, actor, data: dict, request=None) -> StockPurchase:
    lines_data = data.get("lines") or []
    if not lines_data:
        raise DomainError(
            "At least one line item is required.",
            code="validation.failed",
            status=400,
            fields={"lines": ["At least one line item is required."]},
        )

    supplier = data.get("supplier")
    bill_no = (data.get("bill_no") or "").strip()
    purchase_date = data.get("purchase_date") or today_ist()
    amount_paid_paise = int(data.get("amount_paid_paise") or 0)
    paid_via = data.get("paid_via") or PaymentMode.CASH
    note = (data.get("note") or "").strip()

    prepared_lines = []
    total_paise = 0
    for line in lines_data:
        item = line["item"]
        qty = Decimal(str(line["quantity"]))
        unit_cost_paise = int(line["unit_cost_paise"])
        if qty <= 0:
            raise DomainError("Line quantity must be positive.", code="validation.failed", status=400)
        if unit_cost_paise < 0:
            raise DomainError("Unit cost cannot be negative.", code="validation.failed", status=400)
        line_total = compute_line_total_paise(qty, unit_cost_paise)
        total_paise += line_total
        prepared_lines.append((item, qty, unit_cost_paise, line_total))

    if amount_paid_paise > total_paise:
        raise DomainError(
            "Amount paid cannot exceed the purchase total.",
            code="purchase.overpaid",
            status=400,
            fields={"amount_paid_paise": ["Amount paid cannot exceed the purchase total."]},
        )

    with transaction.atomic():
        expense = None
        if amount_paid_paise > 0:
            parts_cat = _get_parts_purchase_category(shop)
            expense_note = note or (f"Purchase bill {bill_no}" if bill_no else "Parts purchase")
            expense = create_expense(
                shop=shop,
                actor=actor,
                data={
                    "category": parts_cat,
                    "amount_paise": amount_paid_paise,
                    "expense_date": purchase_date,
                    "paid_via": paid_via,
                    "supplier": supplier,
                    "note": expense_note,
                },
                request=request,
            )

        purchase = StockPurchase.objects.create(
            shop=shop,
            supplier=supplier,
            bill_no=bill_no,
            purchase_date=purchase_date,
            total_paise=total_paise,
            amount_paid_paise=amount_paid_paise,
            paid_via=paid_via,
            note=note,
            expense=expense,
            created_by=actor,
        )

        for item, qty, unit_cost_paise, line_total in prepared_lines:
            StockPurchaseLine.objects.create(
                shop=shop,
                purchase=purchase,
                item=item,
                quantity=qty,
                unit_cost_paise=unit_cost_paise,
                line_total_paise=line_total,
                created_by=actor,
            )
            move_stock(
                shop=shop,
                item=item,
                kind=StockMovement.Kind.IN,
                quantity=qty,
                actor=actor,
                unit_cost_paise=unit_cost_paise,
                supplier=supplier,
                ref_type="purchase",
                ref_id=purchase.id,
                note=bill_no or note,
            )
            if unit_cost_paise == 0:
                locked_item = Item.objects.select_for_update().get(pk=item.pk, shop=shop)
                PriceHistory.objects.create(
                    shop=shop,
                    item=locked_item,
                    supplier=supplier,
                    cost_paise=0,
                )
                locked_item.cost_paise = 0
                locked_item.save(update_fields=["cost_paise", "updated_at"])

        record_audit(
            action="stock_purchase.created",
            entity=purchase,
            actor=actor,
            shop=shop,
            request=request,
            after=snapshot(
                purchase,
                (
                    "supplier_id",
                    "bill_no",
                    "purchase_date",
                    "total_paise",
                    "amount_paid_paise",
                    "paid_via",
                    "expense_id",
                ),
            ),
        )
        return (
            StockPurchase.objects.filter(shop=shop, pk=purchase.pk)
            .select_related("supplier", "created_by", "expense")
            .prefetch_related("lines__item")
            .get()
        )


def pay_supplier(
    *,
    shop,
    actor,
    supplier: Supplier,
    amount_paise: int,
    paid_via: str,
    note: str = "",
    expense_date=None,
    request=None,
) -> tuple[Expense, int]:
    if amount_paise <= 0:
        raise DomainError("Payment amount must be greater than zero.", code="validation.failed", status=400)

    with transaction.atomic():
        parts_cat = _get_parts_purchase_category(shop)
        expense = create_expense(
            shop=shop,
            actor=actor,
            data={
                "category": parts_cat,
                "amount_paise": amount_paise,
                "expense_date": expense_date or today_ist(),
                "paid_via": paid_via,
                "supplier": supplier,
                "note": (note or "").strip() or f"Payment to {supplier.name}",
            },
            request=request,
        )
        return expense, supplier_balance_paise(supplier)
