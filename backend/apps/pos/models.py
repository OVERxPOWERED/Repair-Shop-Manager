from decimal import Decimal

from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.billing.models import PaymentMode
from apps.core.models import ShopScopedModel


class SaleCounter(models.Model):
    shop = models.OneToOneField("tenancy.Shop", on_delete=models.PROTECT, primary_key=True, related_name="+")
    last_sale_no = models.PositiveIntegerField(default=0)

    def __str__(self):
        return f"SaleCounter({self.shop_id}: {self.last_sale_no})"


class Sale(ShopScopedModel):
    class Kind(models.TextChoices):
        COUNTER = "counter", "Counter Sale"
        QUICK = "quick", "Quick Bill"

    class Status(models.TextChoices):
        COMPLETED = "completed", "Completed"
        RETURNED = "returned", "Returned"

    sale_no = models.PositiveIntegerField()
    kind = models.CharField(max_length=12, choices=Kind.choices, default=Kind.COUNTER)
    customer = models.ForeignKey(
        "customers.Customer",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="sales",
    )
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.COMPLETED)

    subtotal_paise = models.BigIntegerField(default=0)
    discount_paise = models.BigIntegerField(default=0)
    taxable_paise = models.BigIntegerField(default=0)
    cgst_paise = models.BigIntegerField(default=0)
    sgst_paise = models.BigIntegerField(default=0)
    igst_paise = models.BigIntegerField(default=0)
    round_off_paise = models.BigIntegerField(default=0)
    total_paise = models.BigIntegerField(default=0)

    invoice = models.ForeignKey(
        "billing.Invoice",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="+",
    )
    sold_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    sold_at = models.DateTimeField(default=timezone.now)
    note = models.TextField(blank=True, default="")
    idempotency_key = models.UUIDField()

    class Meta:
        ordering = ["-sold_at", "-sale_no"]
        constraints = [
            models.UniqueConstraint(fields=["shop", "sale_no"], name="sale_uniq_no_per_shop"),
            models.UniqueConstraint(fields=["shop", "idempotency_key"], name="sale_uniq_idem_per_shop"),
            models.CheckConstraint(
                condition=models.Q(
                    total_paise=models.F("taxable_paise")
                    + models.F("cgst_paise")
                    + models.F("sgst_paise")
                    + models.F("igst_paise")
                    + models.F("round_off_paise")
                ),
                name="sale_total_paise_sum",
            ),
        ]
        indexes = [
            models.Index(fields=["shop", "-sold_at"], name="sale_shop_sold_idx"),
            models.Index(fields=["shop", "customer"], name="sale_shop_customer_idx"),
            models.Index(fields=["shop", "kind", "-sold_at"], name="sale_shop_kind_sold_idx"),
        ]

    def __str__(self):
        return f"Sale #{self.sale_no} ({self.kind} - {self.status})"


class SaleLine(ShopScopedModel):
    sale = models.ForeignKey(Sale, on_delete=models.CASCADE, related_name="lines")
    position = models.PositiveIntegerField(default=0)
    item = models.ForeignKey(
        "inventory.Item",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="sale_lines",
    )
    description = models.CharField(max_length=255)
    quantity = models.DecimalField(max_digits=10, decimal_places=3)
    unit_price_paise = models.BigIntegerField(default=0)
    discount_paise = models.BigIntegerField(default=0)
    unit_cost_paise = models.BigIntegerField(default=0)
    tax_rate_bp = models.IntegerField(default=0)
    hsn_sac = models.CharField(max_length=16, blank=True, default="")
    taxable_paise = models.BigIntegerField(default=0)
    cgst_paise = models.BigIntegerField(default=0)
    sgst_paise = models.BigIntegerField(default=0)
    igst_paise = models.BigIntegerField(default=0)
    line_total_paise = models.BigIntegerField(default=0)
    returned_qty = models.DecimalField(max_digits=10, decimal_places=3, default=Decimal("0.000"))

    class Meta:
        ordering = ["position", "created_at"]
        constraints = [
            models.CheckConstraint(condition=models.Q(quantity__gt=0), name="saleline_qty_positive"),
            models.CheckConstraint(condition=models.Q(returned_qty__gte=0), name="saleline_ret_nonneg"),
            models.CheckConstraint(
                condition=models.Q(returned_qty__lte=models.F("quantity")),
                name="saleline_ret_lte_qty",
            ),
        ]
        indexes = [
            models.Index(fields=["sale", "position"], name="saleline_sale_pos_idx"),
        ]

    def __str__(self):
        return f"{self.description} ({self.quantity} x {self.unit_price_paise}p)"


class SaleReturn(ShopScopedModel):
    sale = models.ForeignKey(Sale, on_delete=models.PROTECT, related_name="returns")
    reason = models.CharField(max_length=500)
    returned_value_paise = models.BigIntegerField(default=0)
    refund_paise = models.BigIntegerField(default=0)
    refund_mode = models.CharField(max_length=8, choices=PaymentMode.choices, default=PaymentMode.CASH)
    credit_note = models.ForeignKey(
        "billing.Invoice",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="+",
    )
    idempotency_key = models.UUIDField()

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["shop", "idempotency_key"], name="saleret_uniq_idem_per_shop"),
            models.CheckConstraint(condition=models.Q(returned_value_paise__gte=0), name="saleret_val_nonneg"),
            models.CheckConstraint(condition=models.Q(refund_paise__gte=0), name="saleret_refund_nonneg"),
        ]
        indexes = [
            models.Index(fields=["shop", "sale", "-created_at"], name="saleret_shop_sale_idx"),
        ]

    def __str__(self):
        return f"Return on Sale #{self.sale_id} ({self.returned_value_paise}p)"


class SaleReturnLine(ShopScopedModel):
    sale_return = models.ForeignKey(SaleReturn, on_delete=models.CASCADE, related_name="lines")
    sale_line = models.ForeignKey(SaleLine, on_delete=models.PROTECT, related_name="return_lines")
    quantity = models.DecimalField(max_digits=10, decimal_places=3)
    value_paise = models.BigIntegerField(default=0)

    class Meta:
        ordering = ["created_at"]
        constraints = [
            models.CheckConstraint(condition=models.Q(quantity__gt=0), name="saleretline_qty_positive"),
            models.CheckConstraint(condition=models.Q(value_paise__gte=0), name="saleretline_val_nonneg"),
        ]

    def __str__(self):
        return f"{self.sale_line_id} x{self.quantity}"
