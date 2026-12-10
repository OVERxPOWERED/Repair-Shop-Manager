import uuid

from django.core.files.storage import default_storage
from django.utils.text import slugify
from rest_framework import serializers

from apps.billing.models import PaymentMode
from apps.core.api.fields import ShopScopedPKField
from apps.core.time import today_ist
from apps.customers.models import Customer
from apps.customers.visibility import can_see_customer_phone, present_phone
from apps.inventory.models import Supplier
from apps.khata.models import CashRegisterSession, CustomerLedgerEntry, Expense, ExpenseCategory, RecurringExpense
from apps.khata.services import compute_session_totals

DENOMINATION_KEYS = {"500", "200", "100", "50", "20", "10", "coins_paise"}


class ExpenseCategorySerializer(serializers.ModelSerializer):
    code = serializers.SlugField(max_length=40, required=False, allow_blank=True)

    class Meta:
        model = ExpenseCategory
        fields = (
            "id",
            "code",
            "name",
            "is_system",
            "is_active",
            "sort_order",
            "version",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "is_system", "version", "created_at", "updated_at")

    def get_fields(self):
        fields = super().get_fields()
        if self.instance is not None:
            fields["code"].read_only = True
        return fields

    def _unique_derived_code(self, shop, name: str) -> str:
        existing_codes = (
            set(ExpenseCategory.objects.filter(shop=shop).values_list("code", flat=True)) if shop is not None else set()
        )
        base = slugify(name).replace("-", "_")[:30].strip("_")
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

    def validate(self, attrs):
        if self.instance is None:
            request = self.context.get("request")
            shop = getattr(request, "shop", None)
            raw_code = (attrs.get("code") or "").strip().lower()
            if raw_code:
                if shop is not None and ExpenseCategory.objects.filter(shop=shop, code=raw_code).exists():
                    raise serializers.ValidationError({"code": ["A category with this code already exists."]})
                attrs["code"] = raw_code
            else:
                attrs["code"] = self._unique_derived_code(shop, attrs.get("name", ""))
        return attrs


class ExpenseSerializer(serializers.ModelSerializer):
    category_id = ShopScopedPKField(queryset=ExpenseCategory.objects.all(), source="category")
    category_code = serializers.CharField(source="category.code", read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True)
    supplier_id = ShopScopedPKField(
        queryset=Supplier.objects.all(),
        source="supplier",
        required=False,
        allow_null=True,
    )
    supplier_name = serializers.SerializerMethodField()
    photo_url = serializers.SerializerMethodField()
    is_register_closed = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()
    amount_paise = serializers.IntegerField(min_value=1)
    expense_date = serializers.DateField(default=today_ist)
    paid_via = serializers.ChoiceField(choices=PaymentMode.choices, default=PaymentMode.CASH)

    class Meta:
        model = Expense
        fields = (
            "id",
            "category_id",
            "category_code",
            "category_name",
            "amount_paise",
            "expense_date",
            "paid_via",
            "supplier_id",
            "supplier_name",
            "note",
            "photo_url",
            "register_session_id",
            "is_register_closed",
            "recurring_id",
            "created_by_id",
            "created_by_name",
            "version",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "category_code",
            "category_name",
            "supplier_name",
            "photo_url",
            "register_session_id",
            "is_register_closed",
            "recurring_id",
            "created_by_id",
            "created_by_name",
            "version",
            "created_at",
            "updated_at",
        )

    def get_supplier_name(self, obj) -> str | None:
        return obj.supplier.name if obj.supplier else None

    def get_photo_url(self, obj) -> str | None:
        if not obj.photo_key:
            return None
        try:
            return default_storage.url(obj.photo_key)
        except Exception:
            return None

    def get_is_register_closed(self, obj) -> bool:
        return bool(obj.register_session_id and obj.register_session and obj.register_session.closed_at is not None)

    def get_created_by_name(self, obj) -> str:
        return obj.created_by.name if obj.created_by and obj.created_by.name else "Staff"


class ExpensePhotoUploadSerializer(serializers.Serializer):
    file = serializers.FileField(required=True)


class RecurringExpenseSerializer(serializers.ModelSerializer):
    category_id = ShopScopedPKField(queryset=ExpenseCategory.objects.all(), source="category")
    category_code = serializers.CharField(source="category.code", read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True)
    amount_paise = serializers.IntegerField(min_value=1)
    day_of_month = serializers.IntegerField(min_value=1, max_value=28)
    paid_via = serializers.ChoiceField(choices=PaymentMode.choices, default=PaymentMode.CASH)

    class Meta:
        model = RecurringExpense
        fields = (
            "id",
            "name",
            "category_id",
            "category_code",
            "category_name",
            "amount_paise",
            "paid_via",
            "day_of_month",
            "is_active",
            "last_generated_for",
            "note",
            "version",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "category_code",
            "category_name",
            "last_generated_for",
            "version",
            "created_at",
            "updated_at",
        )


class CashRegisterTotalsSerializer(serializers.Serializer):
    opening_cash_paise = serializers.IntegerField()
    cash_in_paise = serializers.IntegerField()
    cash_out_paise = serializers.IntegerField()
    cash_expenses_paise = serializers.IntegerField()
    upi_expenses_paise = serializers.IntegerField()
    card_expenses_paise = serializers.IntegerField()
    bank_expenses_paise = serializers.IntegerField()
    expected_cash_paise = serializers.IntegerField()
    expected_upi_paise = serializers.IntegerField()
    expected_card_paise = serializers.IntegerField()
    expected_bank_paise = serializers.IntegerField()
    outside_session_count = serializers.IntegerField()
    outside_session_paise = serializers.IntegerField()


class CashRegisterSessionSerializer(serializers.ModelSerializer):
    opened_by_name = serializers.SerializerMethodField()
    closed_by_name = serializers.SerializerMethodField()
    reopened_by_name = serializers.SerializerMethodField()
    is_open = serializers.BooleanField(read_only=True)
    totals = serializers.SerializerMethodField()

    class Meta:
        model = CashRegisterSession
        fields = (
            "id",
            "is_open",
            "opened_by_id",
            "opened_by_name",
            "opened_at",
            "opening_cash_paise",
            "closed_by_id",
            "closed_by_name",
            "closed_at",
            "expected_cash_paise",
            "expected_upi_paise",
            "expected_card_paise",
            "expected_bank_paise",
            "counted_cash_paise",
            "difference_paise",
            "denominations",
            "notes",
            "reopened_by_id",
            "reopened_by_name",
            "reopened_at",
            "reopen_reason",
            "totals",
            "version",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_opened_by_name(self, obj) -> str:
        return obj.opened_by.name if obj.opened_by and obj.opened_by.name else "Staff"

    def get_closed_by_name(self, obj) -> str | None:
        if not obj.closed_by:
            return None
        return obj.closed_by.name or "Staff"

    def get_reopened_by_name(self, obj) -> str | None:
        if not obj.reopened_by:
            return None
        return obj.reopened_by.name or "Staff"

    def get_totals(self, obj) -> dict:
        return compute_session_totals(obj)


class RegisterOpenSerializer(serializers.Serializer):
    opening_cash_paise = serializers.IntegerField(min_value=0, default=0)


class RegisterCloseSerializer(serializers.Serializer):
    counted_cash_paise = serializers.IntegerField(min_value=0)
    denominations = serializers.DictField(required=False, default=dict)
    notes = serializers.CharField(required=False, allow_blank=True, default="")

    def validate_denominations(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("Denominations must be an object.")
        cleaned: dict[str, int] = {}
        for k, v in value.items():
            key = str(k)
            if key not in DENOMINATION_KEYS:
                raise serializers.ValidationError(f"Unsupported denomination key: {key}")
            if isinstance(v, bool) or not isinstance(v, int) or v < 0:
                raise serializers.ValidationError(f"Denomination count for {key} must be a non-negative integer.")
            cleaned[key] = v
        return cleaned


class RegisterReopenSerializer(serializers.Serializer):
    reason = serializers.CharField(required=True, allow_blank=False, min_length=2, max_length=500)


class DuesCustomerSerializer(serializers.ModelSerializer):
    phone = serializers.SerializerMethodField()
    phone_masked = serializers.SerializerMethodField()
    balance_paise = serializers.IntegerField(read_only=True)
    oldest_due_date = serializers.DateField(read_only=True, allow_null=True)
    open_jobs_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Customer
        fields = (
            "id",
            "name",
            "phone",
            "phone_masked",
            "preferred_locale",
            "balance_paise",
            "oldest_due_date",
            "open_jobs_count",
        )
        read_only_fields = fields

    def _membership(self):
        request = self.context.get("request")
        return getattr(request, "membership", None) if request else None

    def get_phone(self, obj) -> str | None:
        return present_phone(obj.phone, self._membership())

    def get_phone_masked(self, obj) -> bool:
        return not can_see_customer_phone(self._membership()) if obj.phone else False


class CustomerLedgerEntrySerializer(serializers.ModelSerializer):
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = CustomerLedgerEntry
        fields = (
            "id",
            "customer_id",
            "kind",
            "amount_paise",
            "reason",
            "entry_date",
            "created_by_id",
            "created_by_name",
            "created_at",
        )
        read_only_fields = fields

    def get_created_by_name(self, obj) -> str:
        return obj.created_by.name if obj.created_by and obj.created_by.name else "Staff"


class CustomerLedgerEntryCreateSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=CustomerLedgerEntry.Kind.choices)
    amount_paise = serializers.IntegerField()
    reason = serializers.CharField(max_length=300, required=True, allow_blank=False)
    entry_date = serializers.DateField(required=False, default=today_ist)

    def validate_reason(self, value):
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("Reason is required.")
        return cleaned

    def validate(self, attrs):
        kind = attrs.get("kind")
        amount = attrs.get("amount_paise", 0)
        if amount == 0:
            raise serializers.ValidationError({"amount_paise": ["Amount must be non-zero."]})
        if kind == CustomerLedgerEntry.Kind.OPENING_BALANCE and amount <= 0:
            raise serializers.ValidationError({"amount_paise": ["Opening balance must be greater than zero."]})
        return attrs


class CollectDuesSerializer(serializers.Serializer):
    amount_paise = serializers.IntegerField(min_value=1)
    mode = serializers.ChoiceField(choices=PaymentMode.choices)
    reference = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")
    idempotency_key = serializers.UUIDField(required=False, allow_null=True)


class KhataExpenseCategorySummarySerializer(serializers.Serializer):
    category_id = serializers.CharField()
    name = serializers.CharField()
    code = serializers.CharField()
    amount = serializers.IntegerField()


class KhataMoneyInSerializer(serializers.Serializer):
    cash = serializers.IntegerField()
    upi = serializers.IntegerField()
    card = serializers.IntegerField()
    bank = serializers.IntegerField()
    total = serializers.IntegerField()


class KhataDailyPointSerializer(serializers.Serializer):
    date = serializers.DateField()
    earned = serializers.IntegerField()
    profit = serializers.IntegerField(allow_null=True)
    money_in = serializers.IntegerField()


class KhataSummarySerializer(serializers.Serializer):
    period = serializers.ChoiceField(choices=("day", "month", "custom"))
    start_date = serializers.DateField()
    end_date = serializers.DateField()
    can_see_profit = serializers.BooleanField()
    earned_jobs = serializers.IntegerField()
    earned_sales = serializers.IntegerField()
    returns = serializers.IntegerField()
    earned_total = serializers.IntegerField()
    parts_cost_jobs = serializers.IntegerField(allow_null=True)
    parts_cost_sales = serializers.IntegerField(allow_null=True)
    parts_cost_total = serializers.IntegerField(allow_null=True)
    expenses_total = serializers.IntegerField(allow_null=True)
    expenses_by_category = KhataExpenseCategorySummarySerializer(many=True, allow_null=True)
    parts_purchases_total = serializers.IntegerField(allow_null=True)
    profit = serializers.IntegerField(allow_null=True)
    money_in = KhataMoneyInSerializer()
    udhaar_given = serializers.IntegerField()
    jobs_received = serializers.IntegerField()
    jobs_delivered = serializers.IntegerField()
    sales_count = serializers.IntegerField()
    daily = KhataDailyPointSerializer(many=True, allow_null=True)
