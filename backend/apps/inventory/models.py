"""
Inventory models for FixPro (Phase 2).
Implements items, categories, suppliers, stock ledger movements, hardware compatibility, and customer demands.
"""

import uuid
from decimal import Decimal

from django.conf import settings
from django.contrib.postgres.indexes import GinIndex
from django.db import models
from django.utils import timezone
from django.utils.text import slugify
from django.utils.translation import gettext_lazy as _

from apps.billing.models import PaymentMode
from apps.core.models import (
    AllShopScopedManager,
    ShopScopedManager,
    ShopScopedModel,
    ShopScopedQuerySet,
    UUIDModel,
)
from apps.core.time import today_ist


def derive_category_code(shop, name: str) -> str:
    """Derive a unique slug code for an ItemCategory within a shop."""
    existing_codes = (
        set(ItemCategory.objects.filter(shop=shop).values_list("code", flat=True)) if shop is not None else set()
    )
    base = slugify(name or "").replace("-", "_")[:30].strip("_")
    if not base:
        while True:
            candidate = f"custom_{uuid.uuid4().hex[:8]}"
            if candidate not in existing_codes:
                return candidate
    if base not in existing_codes:
        return base
    idx = 2
    while True:
        suffix = f"_{idx}"
        candidate = f"{base[: 30 - len(suffix)].rstrip('_')}{suffix}"
        if candidate not in existing_codes:
            return candidate
        idx += 1


class ItemCategory(ShopScopedModel):
    """Hierarchical category for inventory parts, accessories, and consumables."""

    code = models.SlugField(max_length=40, blank=True, default="")
    name = models.CharField(max_length=100)
    is_system = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveSmallIntegerField(default=100)
    parent = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="children",
    )

    class Meta:
        verbose_name = _("Item Category")
        verbose_name_plural = _("Item Categories")
        ordering = ["sort_order", "name"]
        constraints = [
            models.UniqueConstraint(
                fields=["shop", "name"],
                condition=models.Q(deleted_at__isnull=True),
                name="item_category_unique_shop_name",
            ),
            models.UniqueConstraint(
                fields=["shop", "code"],
                condition=models.Q(deleted_at__isnull=True),
                name="itemcat_uniq_code_per_shop",
            ),
        ]
        indexes = [
            models.Index(fields=["shop", "name"], name="item_cat_shop_name_idx"),
        ]

    def save(self, *args, **kwargs):
        if not self.code:
            self.code = derive_category_code(self.shop, self.name)
        super().save(*args, **kwargs)

    def __str__(self):
        if self.parent:
            return f"{self.parent.name} > {self.name}"
        return self.name


class Supplier(ShopScopedModel):
    """Wholesale supplier/vendor providing parts, accessories, or consumables."""

    name = models.CharField(max_length=150)
    phone = models.CharField(max_length=16, blank=True, default="")
    address = models.TextField(blank=True, default="")
    gstin = models.CharField(max_length=15, blank=True, null=True)
    notes = models.TextField(blank=True, default="")
    payable_paise = models.BigIntegerField(
        default=0,
        help_text="Cached running balance payable to supplier in integer paise",
    )

    class Meta:
        verbose_name = _("Supplier")
        verbose_name_plural = _("Suppliers")
        indexes = [
            models.Index(fields=["shop", "name"], name="supplier_shop_name_idx"),
            models.Index(fields=["shop", "phone"], name="supplier_shop_phone_idx"),
        ]

    def __str__(self):
        return self.name


class Item(ShopScopedModel):
    """
    Physical spare part, retail accessory, or shop consumable.
    Tracks SKU, barcode, pricing, and cached quantity on hand.
    """

    category = models.ForeignKey(
        ItemCategory,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="items",
    )
    sku = models.CharField(max_length=64, blank=True, default="", db_index=True)
    name = models.CharField(max_length=200, db_index=True)
    brand = models.CharField(max_length=100, blank=True, default="", db_index=True)
    barcode = models.CharField(max_length=64, blank=True, default="", db_index=True)
    hsn_sac = models.CharField(max_length=16, blank=True, default="")
    unit = models.CharField(max_length=20, default="pcs")
    cost_paise = models.BigIntegerField(
        default=0,
        help_text="Latest purchase cost price in integer paise (protected by money.see_cost_profit)",
    )
    price_paise = models.BigIntegerField(
        default=0,
        help_text="Selling price in integer paise",
    )
    tax_rate_bp = models.PositiveIntegerField(
        default=1800,
        help_text="GST tax rate in basis points (e.g. 1800 = 18.00%)",
    )
    reorder_level = models.DecimalField(
        max_digits=10,
        decimal_places=3,
        default=Decimal("0.000"),
        help_text="Stock threshold triggering low-stock alert",
    )
    is_service = models.BooleanField(
        default=False,
        help_text="True if this is a labor/service item rather than physical stock",
    )
    is_active = models.BooleanField(default=True)
    qty_on_hand = models.DecimalField(
        max_digits=10,
        decimal_places=3,
        default=Decimal("0.000"),
        help_text="Cached stock quantity on hand, updated atomically by move_stock",
    )

    class Meta:
        verbose_name = _("Item")
        verbose_name_plural = _("Items")
        constraints = [
            models.UniqueConstraint(
                fields=["shop", "sku"],
                condition=~models.Q(sku="") & models.Q(deleted_at__isnull=True),
                name="item_unique_shop_sku",
            ),
            models.UniqueConstraint(
                fields=["shop", "barcode"],
                condition=~models.Q(barcode="") & models.Q(deleted_at__isnull=True),
                name="item_unique_shop_barcode",
            ),
        ]
        indexes = [
            models.Index(fields=["shop", "-created_at"], name="item_shop_created_idx"),
            models.Index(fields=["shop", "category"], name="item_shop_category_idx"),
            GinIndex(fields=["name"], name="item_name_trgm_idx", opclasses=["gin_trgm_ops"]),
        ]

    def __str__(self):
        if self.sku:
            return f"{self.name} ({self.sku})"
        return self.name


class ItemCompatibility(ShopScopedModel):
    """
    Hardware compatibility (H/W Match) linking parts to specific phone/device models.
    """

    item = models.ForeignKey(
        Item,
        on_delete=models.CASCADE,
        related_name="compatibilities",
    )
    device_brand = models.CharField(max_length=100, db_index=True)
    device_model = models.CharField(max_length=100, db_index=True)
    notes = models.TextField(blank=True, default="")

    class Meta:
        verbose_name = _("Item Compatibility")
        verbose_name_plural = _("Item Compatibilities")
        constraints = [
            models.UniqueConstraint(
                fields=["item", "device_brand", "device_model"],
                condition=models.Q(deleted_at__isnull=True),
                name="item_compat_unique_triple",
            )
        ]
        indexes = [
            models.Index(fields=["shop", "device_brand", "device_model"], name="compat_shop_brand_model_idx"),
        ]

    def __str__(self):
        return f"{self.item.name} ↔ {self.device_brand} {self.device_model}"


class AppendOnlyStockQuerySet(ShopScopedQuerySet):
    """Guarantees that stock ledger entries cannot be mutated or deleted."""

    def update(self, **kwargs):
        raise RuntimeError("stock_movement is append-only")

    def delete(self):
        raise RuntimeError("stock_movement is append-only")


class StockMovement(UUIDModel):
    """
    Append-only inventory transaction ledger.
    Every addition, deduction, adjustment, repair consumption, or sale is logged here.
    """

    class Kind(models.TextChoices):
        IN = "in", _("Stock In (Purchase)")
        OUT = "out", _("Stock Out")
        ADJUST = "adjust", _("Adjustment")
        RETURN_IN = "return_in", _("Customer Return In")
        RETURN_OUT = "return_out", _("Supplier Return Out")
        REPAIR_USE = "repair_use", _("Used in Repair Job")
        SALE = "sale", _("POS Counter Sale")

    shop = models.ForeignKey(
        "tenancy.Shop",
        on_delete=models.PROTECT,
        related_name="+",
    )
    item = models.ForeignKey(
        Item,
        on_delete=models.PROTECT,
        related_name="movements",
    )
    kind = models.CharField(max_length=20, choices=Kind.choices)
    quantity = models.DecimalField(
        max_digits=10,
        decimal_places=3,
        help_text="Signed quantity (+ for additions, - for deductions)",
    )
    unit_cost_paise = models.BigIntegerField(
        default=0,
        help_text="Unit cost price at the time of movement in integer paise",
    )
    supplier = models.ForeignKey(
        Supplier,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    ref_type = models.CharField(
        max_length=32,
        blank=True,
        default="",
        help_text="Source reference kind: job, sale, purchase, adjustment",
    )
    ref_id = models.UUIDField(null=True, blank=True, help_text="ID of linked Job, Sale, or Purchase record")
    note = models.TextField(blank=True, default="")
    moved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    moved_at = models.DateTimeField(default=timezone.now, db_index=True)

    objects = AppendOnlyStockQuerySet.as_manager()

    class Meta:
        verbose_name = _("Stock Movement")
        verbose_name_plural = _("Stock Movements")
        ordering = ["-moved_at"]
        constraints = [
            models.CheckConstraint(
                check=~models.Q(quantity=0),
                name="stock_movement_quantity_nonzero",
            )
        ]
        indexes = [
            models.Index(fields=["shop", "-moved_at"], name="stock_mv_shop_date_idx"),
            models.Index(fields=["item", "-moved_at"], name="stock_mv_item_date_idx"),
            models.Index(fields=["ref_type", "ref_id"], name="stock_mv_ref_idx"),
        ]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise RuntimeError("stock_movement is append-only")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise RuntimeError("stock_movement is append-only")

    def __str__(self):
        return f"{self.kind.upper()} {self.quantity:+} {self.item.name} on {self.moved_at:%Y-%m-%d}"


class PriceHistory(UUIDModel):
    """
    Historical cost pricing log for items per supplier.
    Powers wholesale price-trend tracking and price drop alerts.
    """

    shop = models.ForeignKey(
        "tenancy.Shop",
        on_delete=models.PROTECT,
        related_name="+",
    )
    item = models.ForeignKey(
        Item,
        on_delete=models.CASCADE,
        related_name="price_history",
    )
    supplier = models.ForeignKey(
        Supplier,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    cost_paise = models.BigIntegerField(help_text="Cost price in integer paise at recording time")
    recorded_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        verbose_name = _("Price History")
        verbose_name_plural = _("Price Histories")
        ordering = ["-recorded_at"]
        indexes = [
            models.Index(fields=["item", "-recorded_at"], name="price_hist_item_date_idx"),
            models.Index(fields=["shop", "-recorded_at"], name="price_hist_shop_date_idx"),
        ]

    def __str__(self):
        return f"{self.item.name}: ₹{self.cost_paise / 100:.2f} on {self.recorded_at:%Y-%m-%d}"


class Demand(ShopScopedModel):
    """
    Customer parts request / demand tracker when a requested item is out of stock.
    """

    class Status(models.TextChoices):
        OPEN = "open", _("Open")
        FULFILLED = "fulfilled", _("Fulfilled")
        DROPPED = "dropped", _("Dropped / Cancelled")

    item_text = models.CharField(max_length=200, help_text="Requested part or accessory description")
    customer = models.ForeignKey(
        "customers.Customer",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="demands",
    )
    quantity = models.DecimalField(
        max_digits=10,
        decimal_places=3,
        default=Decimal("1.000"),
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.OPEN,
    )
    note = models.TextField(blank=True, default="")

    class Meta:
        verbose_name = _("Demand")
        verbose_name_plural = _("Demands")
        indexes = [
            models.Index(fields=["shop", "status", "-created_at"], name="demand_shop_status_idx"),
        ]

    def __str__(self):
        return f"{self.item_text} x{self.quantity} ({self.status})"


class ImmutablePurchaseQuerySet(ShopScopedQuerySet):
    """Guarantees that purchase records cannot be mutated or deleted."""

    def update(self, **kwargs):
        raise RuntimeError("stock_purchase is immutable")

    def delete(self):
        raise RuntimeError("stock_purchase is immutable")

    def hard_delete(self):
        raise RuntimeError("stock_purchase is immutable")


class ImmutablePurchaseManager(ShopScopedManager.from_queryset(ImmutablePurchaseQuerySet)):
    pass


class AllImmutablePurchaseManager(AllShopScopedManager.from_queryset(ImmutablePurchaseQuerySet)):
    pass


class StockPurchase(ShopScopedModel):
    """
    Immutable stock-in / wholesale purchase header.
    Mistakes are corrected via manual stock adjustments, never by editing/deleting the purchase.
    """

    supplier = models.ForeignKey(
        Supplier,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="purchases",
    )
    bill_no = models.CharField(max_length=64, blank=True, default="")
    purchase_date = models.DateField(default=today_ist, db_index=True)
    total_paise = models.BigIntegerField()
    amount_paid_paise = models.BigIntegerField(default=0)
    paid_via = models.CharField(max_length=8, choices=PaymentMode.choices, default=PaymentMode.CASH)
    note = models.TextField(blank=True, default="")
    expense = models.ForeignKey(
        "khata.Expense",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )

    objects = ImmutablePurchaseManager()
    all_objects = AllImmutablePurchaseManager()

    class Meta:
        verbose_name = _("Stock Purchase")
        verbose_name_plural = _("Stock Purchases")
        ordering = ["-purchase_date", "-created_at"]
        constraints = [
            models.CheckConstraint(condition=models.Q(total_paise__gte=0), name="stkpurch_total_nonneg"),
            models.CheckConstraint(condition=models.Q(amount_paid_paise__gte=0), name="stkpurch_paid_nonneg"),
        ]
        indexes = [
            models.Index(fields=["shop", "-purchase_date"], name="stkpurch_shop_date_idx"),
            models.Index(fields=["shop", "supplier", "-purchase_date"], name="stkpurch_shop_supp_date_idx"),
        ]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise RuntimeError("stock_purchase is immutable")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise RuntimeError("stock_purchase is immutable")

    def soft_delete(self):
        raise RuntimeError("stock_purchase is immutable")

    def hard_delete(self, *args, **kwargs):
        raise RuntimeError("stock_purchase is immutable")

    def restore(self):
        raise RuntimeError("stock_purchase is immutable")

    def __str__(self):
        label = self.bill_no or str(self.purchase_date)
        return f"Purchase {label} ({self.total_paise}p)"


class StockPurchaseLine(ShopScopedModel):
    """Immutable line item belonging to a StockPurchase."""

    purchase = models.ForeignKey(
        StockPurchase,
        on_delete=models.PROTECT,
        related_name="lines",
    )
    item = models.ForeignKey(
        Item,
        on_delete=models.PROTECT,
        related_name="purchase_lines",
    )
    quantity = models.DecimalField(max_digits=10, decimal_places=3)
    unit_cost_paise = models.BigIntegerField()
    line_total_paise = models.BigIntegerField()

    objects = ImmutablePurchaseManager()
    all_objects = AllImmutablePurchaseManager()

    class Meta:
        verbose_name = _("Stock Purchase Line")
        verbose_name_plural = _("Stock Purchase Lines")
        ordering = ["created_at"]
        constraints = [
            models.CheckConstraint(condition=models.Q(quantity__gt=0), name="stkpurchln_qty_positive"),
            models.CheckConstraint(condition=models.Q(unit_cost_paise__gte=0), name="stkpurchln_cost_nonneg"),
            models.CheckConstraint(condition=models.Q(line_total_paise__gte=0), name="stkpurchln_total_nonneg"),
        ]
        indexes = [
            models.Index(fields=["shop", "purchase"], name="stkpurchln_shop_purch_idx"),
            models.Index(fields=["shop", "item"], name="stkpurchln_shop_item_idx"),
        ]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise RuntimeError("stock_purchase_line is immutable")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise RuntimeError("stock_purchase_line is immutable")

    def soft_delete(self):
        raise RuntimeError("stock_purchase_line is immutable")

    def hard_delete(self, *args, **kwargs):
        raise RuntimeError("stock_purchase_line is immutable")

    def restore(self):
        raise RuntimeError("stock_purchase_line is immutable")

    def __str__(self):
        return f"{self.item.name} x{self.quantity} @ {self.unit_cost_paise}p"
