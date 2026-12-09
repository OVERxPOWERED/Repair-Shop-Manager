from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.billing.models import PaymentMode
from apps.core.models import (
    AllShopScopedManager,
    ShopScopedManager,
    ShopScopedModel,
    ShopScopedQuerySet,
)
from apps.core.time import today_ist


class ExpenseCategory(ShopScopedModel):
    code = models.SlugField(max_length=40)
    name = models.CharField(max_length=60)
    is_system = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveSmallIntegerField(default=100)

    class Meta:
        ordering = ["sort_order", "name"]
        constraints = [
            models.UniqueConstraint(
                fields=["shop", "code"],
                condition=Q(deleted_at__isnull=True),
                name="expcat_uniq_code_per_shop",
            ),
        ]

    def __str__(self):
        return f"{self.name} ({self.code})"


class CashRegisterSession(ShopScopedModel):
    opened_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="+",
    )
    opened_at = models.DateTimeField(default=timezone.now)
    opening_cash_paise = models.BigIntegerField(default=0)
    closed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="+",
    )
    closed_at = models.DateTimeField(null=True, blank=True)
    expected_cash_paise = models.BigIntegerField(default=0)
    expected_upi_paise = models.BigIntegerField(default=0)
    expected_card_paise = models.BigIntegerField(default=0)
    expected_bank_paise = models.BigIntegerField(default=0)
    counted_cash_paise = models.BigIntegerField(null=True, blank=True)
    difference_paise = models.BigIntegerField(null=True, blank=True)
    denominations = models.JSONField(default=dict, blank=True)
    notes = models.TextField(blank=True, default="")
    reopened_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="+",
    )
    reopened_at = models.DateTimeField(null=True, blank=True)
    reopen_reason = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-opened_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["shop"],
                condition=Q(closed_at__isnull=True, deleted_at__isnull=True),
                name="cashreg_one_open_per_shop",
            ),
            models.CheckConstraint(
                condition=Q(opening_cash_paise__gte=0),
                name="cashreg_opening_nonneg",
            ),
        ]
        indexes = [
            models.Index(fields=["shop", "-opened_at"], name="cashreg_shop_opened_idx"),
        ]

    @property
    def is_open(self) -> bool:
        return self.closed_at is None

    def __str__(self):
        state = "open" if self.is_open else "closed"
        return f"Register {self.shop_id} ({state} @ {self.opened_at:%Y-%m-%d %H:%M})"


class RecurringExpense(ShopScopedModel):
    name = models.CharField(max_length=120)
    category = models.ForeignKey(
        ExpenseCategory,
        on_delete=models.PROTECT,
        related_name="recurring_expenses",
    )
    amount_paise = models.BigIntegerField()
    paid_via = models.CharField(max_length=8, choices=PaymentMode.choices, default=PaymentMode.CASH)
    day_of_month = models.PositiveSmallIntegerField()
    is_active = models.BooleanField(default=True)
    last_generated_for = models.DateField(null=True, blank=True)
    note = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["day_of_month", "name"]
        constraints = [
            models.CheckConstraint(
                condition=Q(amount_paise__gt=0),
                name="recexp_amount_positive",
            ),
            models.CheckConstraint(
                condition=Q(day_of_month__gte=1, day_of_month__lte=28),
                name="recexp_day_1_28",
            ),
        ]
        indexes = [
            models.Index(fields=["shop", "is_active"], name="recexp_shop_active_idx"),
        ]

    def __str__(self):
        return f"{self.name} (day {self.day_of_month})"


class Expense(ShopScopedModel):
    category = models.ForeignKey(
        ExpenseCategory,
        on_delete=models.PROTECT,
        related_name="expenses",
    )
    amount_paise = models.BigIntegerField()
    expense_date = models.DateField(default=today_ist, db_index=True)
    paid_via = models.CharField(max_length=8, choices=PaymentMode.choices, default=PaymentMode.CASH)
    supplier = models.ForeignKey(
        "inventory.Supplier",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="expenses",
    )
    note = models.TextField(blank=True, default="")
    photo_key = models.CharField(max_length=255, blank=True, default="")
    register_session = models.ForeignKey(
        CashRegisterSession,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="expenses",
    )
    recurring = models.ForeignKey(
        RecurringExpense,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="generated_expenses",
    )

    class Meta:
        ordering = ["-expense_date", "-created_at"]
        constraints = [
            models.CheckConstraint(
                condition=Q(amount_paise__gt=0),
                name="expense_amount_positive",
            ),
        ]
        indexes = [
            models.Index(fields=["shop", "-expense_date"], name="expense_shop_date_idx"),
            models.Index(fields=["shop", "category"], name="expense_shop_cat_idx"),
        ]

    def __str__(self):
        return f"{self.category.name}: {self.amount_paise}p on {self.expense_date}"


class AppendOnlyCustomerLedgerQuerySet(ShopScopedQuerySet):
    """Guarantees that customer ledger entries cannot be mutated or deleted."""

    def update(self, **kwargs):
        raise RuntimeError("customer_ledger_entry is append-only")

    def delete(self):
        raise RuntimeError("customer_ledger_entry is append-only")

    def hard_delete(self):
        raise RuntimeError("customer_ledger_entry is append-only")


class AppendOnlyCustomerLedgerManager(ShopScopedManager.from_queryset(AppendOnlyCustomerLedgerQuerySet)):
    pass


class AllAppendOnlyCustomerLedgerManager(AllShopScopedManager.from_queryset(AppendOnlyCustomerLedgerQuerySet)):
    pass


class CustomerLedgerEntry(ShopScopedModel):
    """Append-only manual customer udhaar entries (opening balance or signed adjustment)."""

    class Kind(models.TextChoices):
        OPENING_BALANCE = "opening_balance", "Opening Balance"
        ADJUSTMENT = "adjustment", "Adjustment"

    customer = models.ForeignKey(
        "customers.Customer",
        on_delete=models.PROTECT,
        related_name="ledger_entries",
    )
    kind = models.CharField(max_length=20, choices=Kind.choices)
    amount_paise = models.BigIntegerField()
    reason = models.CharField(max_length=300)
    entry_date = models.DateField(default=today_ist, db_index=True)

    objects = AppendOnlyCustomerLedgerManager()
    all_objects = AllAppendOnlyCustomerLedgerManager()

    class Meta:
        ordering = ["entry_date", "created_at"]
        constraints = [
            models.CheckConstraint(
                condition=~Q(amount_paise=0),
                name="custledger_amount_nonzero",
            ),
            models.CheckConstraint(
                condition=~Q(kind="opening_balance") | Q(amount_paise__gt=0),
                name="custledger_opening_positive",
            ),
        ]
        indexes = [
            models.Index(fields=["shop", "customer", "entry_date"], name="custledger_shop_cust_date_idx"),
            models.Index(fields=["shop", "-created_at"], name="custledger_shop_created_idx"),
        ]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise RuntimeError("customer_ledger_entry is append-only")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise RuntimeError("customer_ledger_entry is append-only")

    def soft_delete(self):
        raise RuntimeError("customer_ledger_entry is append-only")

    def hard_delete(self, *args, **kwargs):
        raise RuntimeError("customer_ledger_entry is append-only")

    def restore(self):
        raise RuntimeError("customer_ledger_entry is append-only")

    def __str__(self):
        return f"{self.customer_id} {self.kind} {self.amount_paise}p on {self.entry_date}"
