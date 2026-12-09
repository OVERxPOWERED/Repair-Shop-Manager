from decimal import Decimal

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from apps.billing.models import PaymentMode
from apps.core.api.errors import DomainError
from apps.core.api.fields import ShopScopedPKField
from apps.core.phone import normalize_phone
from apps.core.time import today_ist
from apps.core.validators import validate_gstin
from apps.inventory.models import (
    Item,
    ItemCategory,
    StockMovement,
    StockPurchase,
    StockPurchaseLine,
    Supplier,
    derive_category_code,
)
from apps.inventory.services import compute_line_total_paise, item_reserved_qty, supplier_balance_paise


def _can_see_cost(request) -> bool:
    membership = getattr(request, "membership", None) if request else None
    return bool(membership and membership.has_perm("money.see_cost_profit"))


class ItemCategorySerializer(serializers.ModelSerializer):
    code = serializers.SlugField(max_length=40, required=False, allow_blank=True)
    parent_id = ShopScopedPKField(
        queryset=ItemCategory.objects.all(),
        source="parent",
        required=False,
        allow_null=True,
    )

    class Meta:
        model = ItemCategory
        fields = (
            "id",
            "code",
            "name",
            "parent_id",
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

    def validate_name(self, value):
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("Category name is required.")
        return cleaned

    def validate(self, attrs):
        request = self.context.get("request")
        shop = getattr(request, "shop", None) or getattr(self.instance, "shop", None)

        if self.instance is not None and "parent" in attrs and attrs["parent"] == self.instance:
            raise serializers.ValidationError({"parent_id": ["Category cannot be its own parent."]})

        name = attrs.get("name")
        if name and shop is not None:
            qs = ItemCategory.objects.filter(shop=shop, name=name)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({"name": ["A category with this name already exists."]})

        if self.instance is None:
            raw_code = (attrs.get("code") or "").strip().lower()
            if raw_code:
                if shop is not None and ItemCategory.objects.filter(shop=shop, code=raw_code).exists():
                    raise serializers.ValidationError({"code": ["A category with this code already exists."]})
                attrs["code"] = raw_code
            else:
                attrs["code"] = derive_category_code(shop, attrs.get("name", ""))
        return attrs


class SupplierSerializer(serializers.ModelSerializer):
    balance_paise = serializers.SerializerMethodField()

    class Meta:
        model = Supplier
        fields = (
            "id",
            "name",
            "phone",
            "address",
            "gstin",
            "notes",
            "balance_paise",
            "version",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "balance_paise", "version", "created_at", "updated_at")

    def get_balance_paise(self, obj) -> int:
        if hasattr(obj, "balance_paise"):
            return int(obj.balance_paise or 0)
        return supplier_balance_paise(obj)

    def validate_name(self, value):
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("Supplier name is required.")
        return cleaned

    def validate_phone(self, value):
        if not value or not str(value).strip():
            return ""
        try:
            return normalize_phone(str(value).strip())
        except ValueError as err:
            raise serializers.ValidationError(str(err)) from err

    def validate_gstin(self, value):
        if not value or not str(value).strip():
            return None
        try:
            return validate_gstin(str(value).strip())
        except DjangoValidationError as err:
            raise serializers.ValidationError(err.messages) from err


class SupplierPaySerializer(serializers.Serializer):
    amount_paise = serializers.IntegerField(min_value=1)
    paid_via = serializers.ChoiceField(choices=PaymentMode.choices, default=PaymentMode.CASH)
    note = serializers.CharField(required=False, allow_blank=True, default="")
    expense_date = serializers.DateField(required=False, default=today_ist)


class ItemSerializer(serializers.ModelSerializer):
    category_id = ShopScopedPKField(
        queryset=ItemCategory.objects.all(),
        source="category",
        required=False,
        allow_null=True,
    )
    category_code = serializers.SerializerMethodField()
    category_name = serializers.SerializerMethodField()
    reserved_qty = serializers.SerializerMethodField()
    available_qty = serializers.SerializerMethodField()
    is_low_stock = serializers.SerializerMethodField()
    opening_stock = serializers.DecimalField(
        max_digits=10,
        decimal_places=3,
        required=False,
        write_only=True,
        min_value=Decimal("0.000"),
    )
    cost_paise = serializers.IntegerField(min_value=0, required=False, default=0)
    price_paise = serializers.IntegerField(min_value=0, required=False, default=0)
    tax_rate_bp = serializers.IntegerField(min_value=0, max_value=10000, required=False, default=1800)
    reorder_level = serializers.DecimalField(
        max_digits=10,
        decimal_places=3,
        min_value=Decimal("0.000"),
        required=False,
        default=Decimal("0.000"),
    )

    class Meta:
        model = Item
        fields = (
            "id",
            "category_id",
            "category_code",
            "category_name",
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
            "reserved_qty",
            "available_qty",
            "is_low_stock",
            "opening_stock",
            "version",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "category_code",
            "category_name",
            "qty_on_hand",
            "reserved_qty",
            "available_qty",
            "is_low_stock",
            "version",
            "created_at",
            "updated_at",
        )

    def get_category_code(self, obj) -> str | None:
        return obj.category.code if obj.category else None

    def get_category_name(self, obj) -> str | None:
        return obj.category.name if obj.category else None

    def get_is_low_stock(self, obj) -> bool:
        return bool(obj.reorder_level > 0 and obj.qty_on_hand <= obj.reorder_level)

    def _get_reserved_decimal(self, obj) -> Decimal:
        val = getattr(obj, "reserved_qty", None)
        if val is None:
            val = item_reserved_qty(obj)
        return Decimal(str(val))

    def get_reserved_qty(self, obj) -> str:
        return f"{self._get_reserved_decimal(obj):.3f}"

    def get_available_qty(self, obj) -> str:
        avail = Decimal(str(obj.qty_on_hand)) - self._get_reserved_decimal(obj)
        return f"{avail:.3f}"

    def validate_name(self, value):
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("Item name is required.")
        return cleaned

    def validate_sku(self, value):
        return (value or "").strip()

    def validate_barcode(self, value):
        return (value or "").strip()

    def validate_unit(self, value):
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("Unit is required.")
        return cleaned

    def validate(self, attrs):
        request = self.context.get("request")
        shop = getattr(request, "shop", None) or getattr(self.instance, "shop", None)
        if shop is not None:
            sku = attrs.get("sku")
            if sku:
                qs = Item.objects.filter(shop=shop, sku=sku)
                if self.instance is not None:
                    qs = qs.exclude(pk=self.instance.pk)
                if qs.exists():
                    raise serializers.ValidationError({"sku": ["An item with this SKU already exists."]})

            barcode = attrs.get("barcode")
            if barcode:
                qs = Item.objects.filter(shop=shop, barcode=barcode)
                if self.instance is not None:
                    qs = qs.exclude(pk=self.instance.pk)
                if qs.exists():
                    raise serializers.ValidationError({"barcode": ["An item with this barcode already exists."]})
        return attrs

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not _can_see_cost(self.context.get("request")):
            data["cost_paise"] = None
        return data


class LowStockItemSerializer(ItemSerializer):
    last_supplier_id = serializers.SerializerMethodField()
    last_supplier_name = serializers.SerializerMethodField()
    last_supplier_phone = serializers.SerializerMethodField()
    suggested_order_qty = serializers.SerializerMethodField()

    class Meta(ItemSerializer.Meta):
        fields = ItemSerializer.Meta.fields + (
            "last_supplier_id",
            "last_supplier_name",
            "last_supplier_phone",
            "suggested_order_qty",
        )
        read_only_fields = fields

    def get_last_supplier_id(self, obj) -> str | None:
        sup_id = getattr(obj, "last_supplier_id", None)
        return str(sup_id) if sup_id else None

    def get_last_supplier_name(self, obj) -> str | None:
        return getattr(obj, "last_supplier_name", None) or None

    def get_last_supplier_phone(self, obj) -> str:
        return getattr(obj, "last_supplier_phone", None) or ""

    def get_suggested_order_qty(self, obj) -> str:
        suggested = max(Decimal("1.000"), (obj.reorder_level * 2) - obj.qty_on_hand)
        return f"{suggested:.3f}"


class StockMovementSerializer(serializers.ModelSerializer):
    running_qty = serializers.SerializerMethodField()
    supplier_name = serializers.SerializerMethodField()
    moved_by_name = serializers.SerializerMethodField()

    class Meta:
        model = StockMovement
        fields = (
            "id",
            "item_id",
            "kind",
            "quantity",
            "running_qty",
            "unit_cost_paise",
            "supplier_id",
            "supplier_name",
            "ref_type",
            "ref_id",
            "note",
            "moved_by_id",
            "moved_by_name",
            "moved_at",
        )
        read_only_fields = fields

    def get_running_qty(self, obj) -> str | None:
        val = getattr(obj, "running_qty", None)
        return f"{val:.3f}" if val is not None else None

    def get_supplier_name(self, obj) -> str | None:
        return obj.supplier.name if obj.supplier else None

    def get_moved_by_name(self, obj) -> str:
        return obj.moved_by.name if obj.moved_by and obj.moved_by.name else "Staff"

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not _can_see_cost(self.context.get("request")):
            data["unit_cost_paise"] = None
        return data


class StockAdjustSerializer(serializers.Serializer):
    quantity = serializers.DecimalField(max_digits=10, decimal_places=3)
    reason = serializers.CharField(required=True, allow_blank=False, max_length=300)

    def validate_quantity(self, value):
        if value == 0:
            raise serializers.ValidationError("Quantity cannot be zero.")
        return value

    def validate_reason(self, value):
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("Reason is required.")
        return cleaned


class StockPurchaseLineCreateSerializer(serializers.Serializer):
    item_id = ShopScopedPKField(queryset=Item.objects.all(), source="item")
    quantity = serializers.DecimalField(max_digits=10, decimal_places=3, min_value=Decimal("0.001"))
    unit_cost_paise = serializers.IntegerField(min_value=0)


class StockPurchaseCreateSerializer(serializers.Serializer):
    supplier_id = ShopScopedPKField(
        queryset=Supplier.objects.all(),
        source="supplier",
        required=False,
        allow_null=True,
    )
    bill_no = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")
    purchase_date = serializers.DateField(required=False, default=today_ist)
    amount_paid_paise = serializers.IntegerField(min_value=0, required=False, default=0)
    paid_via = serializers.ChoiceField(choices=PaymentMode.choices, required=False, default=PaymentMode.CASH)
    note = serializers.CharField(required=False, allow_blank=True, default="")
    lines = StockPurchaseLineCreateSerializer(many=True, min_length=1)

    def validate(self, attrs):
        lines = attrs.get("lines") or []
        total_paise = sum(
            compute_line_total_paise(Decimal(str(line["quantity"])), int(line["unit_cost_paise"])) for line in lines
        )
        amount_paid_paise = int(attrs.get("amount_paid_paise") or 0)
        if amount_paid_paise > total_paise:
            raise DomainError(
                "Amount paid cannot exceed the purchase total.",
                code="purchase.overpaid",
                status=400,
                fields={"amount_paid_paise": ["Amount paid cannot exceed the purchase total."]},
            )
        return attrs


class StockPurchaseLineSerializer(serializers.ModelSerializer):
    item_name = serializers.CharField(source="item.name", read_only=True)
    item_unit = serializers.CharField(source="item.unit", read_only=True)

    class Meta:
        model = StockPurchaseLine
        fields = (
            "id",
            "item_id",
            "item_name",
            "item_unit",
            "quantity",
            "unit_cost_paise",
            "line_total_paise",
        )
        read_only_fields = fields

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not _can_see_cost(self.context.get("request")):
            data["unit_cost_paise"] = None
            data["line_total_paise"] = None
        return data


class StockPurchaseSerializer(serializers.ModelSerializer):
    supplier_name = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()
    lines = StockPurchaseLineSerializer(many=True, read_only=True)

    class Meta:
        model = StockPurchase
        fields = (
            "id",
            "supplier_id",
            "supplier_name",
            "bill_no",
            "purchase_date",
            "total_paise",
            "amount_paid_paise",
            "paid_via",
            "note",
            "expense_id",
            "created_by_id",
            "created_by_name",
            "lines",
            "version",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_supplier_name(self, obj) -> str | None:
        return obj.supplier.name if obj.supplier else None

    def get_created_by_name(self, obj) -> str:
        return obj.created_by.name if obj.created_by and obj.created_by.name else "Staff"

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not _can_see_cost(self.context.get("request")):
            data["total_paise"] = None
        return data
