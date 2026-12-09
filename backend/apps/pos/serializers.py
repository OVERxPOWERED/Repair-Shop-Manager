from decimal import Decimal

from rest_framework import serializers

from apps.billing.models import PaymentMode
from apps.billing.serializers import PaymentSerializer
from apps.core.api.fields import ShopScopedPKField
from apps.core.money import mul_qty
from apps.core.validators import validate_gstin, validate_state_code
from apps.customers.models import Customer
from apps.customers.visibility import can_see_customer_phone, present_phone
from apps.inventory.models import Item
from apps.pos.models import Sale, SaleLine, SaleReturn, SaleReturnLine
from apps.pos.services import sale_balance_paise, sale_negative_stock_items, sale_paid_paise, sale_returned_value_paise


class SaleLineInputSerializer(serializers.Serializer):
    item_id = ShopScopedPKField(queryset=Item.objects.all(), source="item", required=False, allow_null=True)
    description = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    quantity = serializers.DecimalField(
        max_digits=10,
        decimal_places=3,
        min_value=Decimal("0.001"),
        default=Decimal("1"),
    )
    unit_price_paise = serializers.IntegerField(min_value=0, required=False, allow_null=True)
    discount_paise = serializers.IntegerField(min_value=0, default=0)
    tax_rate_bp = serializers.IntegerField(min_value=0, max_value=10000, required=False, allow_null=True)
    hsn_sac = serializers.CharField(max_length=16, required=False, allow_blank=True, allow_null=True)

    def validate(self, attrs):
        item = attrs.get("item")
        desc = (attrs.get("description") or "").strip()
        unit_price = attrs.get("unit_price_paise")
        if item is None:
            if not desc:
                raise serializers.ValidationError({"description": ["Description is required for free-text lines."]})
            if unit_price is None:
                raise serializers.ValidationError({"unit_price_paise": ["Unit price is required."]})
        else:
            unit_price = item.price_paise if unit_price is None else unit_price

        qty = attrs.get("quantity", Decimal("1"))
        discount = attrs.get("discount_paise", 0)
        gross = mul_qty(unit_price, qty)
        if discount > gross:
            raise serializers.ValidationError({"discount_paise": ["Discount cannot exceed gross amount."]})
        return attrs


class SalePaymentInputSerializer(serializers.Serializer):
    mode = serializers.ChoiceField(choices=PaymentMode.choices)
    amount_paise = serializers.IntegerField(min_value=1)
    reference = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")


class SaleCheckoutSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=Sale.Kind.choices, default=Sale.Kind.COUNTER)
    customer_id = ShopScopedPKField(queryset=Customer.objects.all(), source="customer", required=False, allow_null=True)
    lines = SaleLineInputSerializer(many=True, min_length=1)
    payments = SalePaymentInputSerializer(many=True, required=False, default=list)
    issue_invoice = serializers.BooleanField(default=False)
    customer_gstin = serializers.CharField(max_length=15, required=False, allow_blank=True, default="")
    place_of_supply_state = serializers.CharField(max_length=2, required=False, allow_blank=True, default="")
    note = serializers.CharField(required=False, allow_blank=True, default="")
    idempotency_key = serializers.UUIDField(required=False, allow_null=True)

    def validate_customer_gstin(self, value):
        if value:
            validate_gstin(value.strip().upper())
        return value.strip().upper() if value else ""

    def validate_place_of_supply_state(self, value):
        if value:
            validate_state_code(value.strip())
        return value.strip() if value else ""


class SaleReturnLineInputSerializer(serializers.Serializer):
    sale_line_id = serializers.UUIDField()
    quantity = serializers.DecimalField(max_digits=10, decimal_places=3, min_value=Decimal("0.001"))


class SaleReturnCreateSerializer(serializers.Serializer):
    lines = SaleReturnLineInputSerializer(many=True, min_length=1)
    refund_mode = serializers.ChoiceField(choices=PaymentMode.choices)
    reason = serializers.CharField(max_length=500, required=True, allow_blank=False)
    idempotency_key = serializers.UUIDField(required=False, allow_null=True)

    def validate_reason(self, value):
        clean = (value or "").strip()
        if not clean:
            raise serializers.ValidationError("Reason is required.")
        return clean


class SaleLineSerializer(serializers.ModelSerializer):
    item_name = serializers.SerializerMethodField()
    item_unit = serializers.SerializerMethodField()
    item_qty_on_hand = serializers.SerializerMethodField()
    remaining_qty = serializers.SerializerMethodField()
    negative_stock_warning = serializers.SerializerMethodField()

    class Meta:
        model = SaleLine
        fields = (
            "id",
            "position",
            "item_id",
            "item_name",
            "item_unit",
            "item_qty_on_hand",
            "description",
            "quantity",
            "unit_price_paise",
            "discount_paise",
            "unit_cost_paise",
            "tax_rate_bp",
            "hsn_sac",
            "taxable_paise",
            "cgst_paise",
            "sgst_paise",
            "igst_paise",
            "line_total_paise",
            "returned_qty",
            "remaining_qty",
            "negative_stock_warning",
        )
        read_only_fields = fields

    def get_item_name(self, obj) -> str | None:
        return obj.item.name if obj.item else None

    def get_item_unit(self, obj) -> str | None:
        return obj.item.unit if obj.item else None

    def get_item_qty_on_hand(self, obj) -> str | None:
        return f"{obj.item.qty_on_hand:.3f}" if obj.item else None

    def get_remaining_qty(self, obj) -> str:
        rem = max(Decimal("0.000"), obj.quantity - obj.returned_qty)
        return f"{rem:.3f}"

    def get_negative_stock_warning(self, obj) -> bool:
        return bool(obj.item_id and obj.item and not obj.item.is_service and obj.item.qty_on_hand < 0)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get("request")
        membership = getattr(request, "membership", None) if request else None
        if not membership or not membership.has_perm("money.see_cost_profit"):
            data.pop("unit_cost_paise", None)
        return data


class SaleReturnLineSerializer(serializers.ModelSerializer):
    description = serializers.CharField(source="sale_line.description", read_only=True)

    class Meta:
        model = SaleReturnLine
        fields = ("id", "sale_line_id", "description", "quantity", "value_paise")
        read_only_fields = fields


class SaleReturnSerializer(serializers.ModelSerializer):
    credit_note_number_display = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()
    lines = SaleReturnLineSerializer(many=True, read_only=True)

    class Meta:
        model = SaleReturn
        fields = (
            "id",
            "sale_id",
            "reason",
            "returned_value_paise",
            "refund_paise",
            "refund_mode",
            "credit_note_id",
            "credit_note_number_display",
            "created_by_id",
            "created_by_name",
            "created_at",
            "lines",
        )
        read_only_fields = fields

    def get_credit_note_number_display(self, obj) -> str | None:
        return obj.credit_note.number_display if obj.credit_note else None

    def get_created_by_name(self, obj) -> str:
        return obj.created_by.name if obj.created_by and obj.created_by.name else "Staff"


class SaleListSerializer(serializers.ModelSerializer):
    customer_name = serializers.SerializerMethodField()
    sold_by_name = serializers.SerializerMethodField()
    invoice_number_display = serializers.SerializerMethodField()
    paid_paise = serializers.SerializerMethodField()
    returned_value_paise = serializers.SerializerMethodField()
    balance_paise = serializers.SerializerMethodField()
    items_count = serializers.SerializerMethodField()
    negative_stock_warning = serializers.SerializerMethodField()

    class Meta:
        model = Sale
        fields = (
            "id",
            "sale_no",
            "kind",
            "customer_id",
            "customer_name",
            "status",
            "total_paise",
            "paid_paise",
            "returned_value_paise",
            "balance_paise",
            "invoice_id",
            "invoice_number_display",
            "items_count",
            "sold_by_id",
            "sold_by_name",
            "sold_at",
            "note",
            "negative_stock_warning",
            "version",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_customer_name(self, obj) -> str | None:
        return obj.customer.name if obj.customer else None

    def get_sold_by_name(self, obj) -> str:
        return obj.sold_by.name if obj.sold_by and obj.sold_by.name else "Staff"

    def get_invoice_number_display(self, obj) -> str | None:
        return obj.invoice.number_display if obj.invoice else None

    def get_paid_paise(self, obj) -> int:
        if hasattr(obj, "annotated_paid_paise"):
            return int(obj.annotated_paid_paise or 0)
        return sale_paid_paise(obj)

    def get_returned_value_paise(self, obj) -> int:
        if hasattr(obj, "annotated_returned_value_paise"):
            return int(obj.annotated_returned_value_paise or 0)
        return sale_returned_value_paise(obj)

    def get_balance_paise(self, obj) -> int:
        return (obj.total_paise - self.get_returned_value_paise(obj)) - self.get_paid_paise(obj)

    def get_items_count(self, obj) -> int:
        if hasattr(obj, "annotated_items_count"):
            return int(obj.annotated_items_count or 0)
        return obj.lines.filter(deleted_at__isnull=True).count()

    def get_negative_stock_warning(self, obj) -> bool:
        return bool(sale_negative_stock_items(obj))


class SaleDetailSerializer(SaleListSerializer):
    customer_phone = serializers.SerializerMethodField()
    customer_phone_masked = serializers.SerializerMethodField()
    credit_note_ids = serializers.SerializerMethodField()
    negative_stock_items = serializers.SerializerMethodField()
    lines = SaleLineSerializer(many=True, read_only=True)
    payments = PaymentSerializer(many=True, read_only=True)
    returns = SaleReturnSerializer(many=True, read_only=True)

    class Meta(SaleListSerializer.Meta):
        fields = SaleListSerializer.Meta.fields + (
            "customer_phone",
            "customer_phone_masked",
            "subtotal_paise",
            "discount_paise",
            "taxable_paise",
            "cgst_paise",
            "sgst_paise",
            "igst_paise",
            "round_off_paise",
            "credit_note_ids",
            "negative_stock_items",
            "lines",
            "payments",
            "returns",
        )
        read_only_fields = fields

    def _membership(self):
        request = self.context.get("request")
        return getattr(request, "membership", None) if request else None

    def get_customer_phone(self, obj) -> str | None:
        if not obj.customer or not obj.customer.phone:
            return None
        return present_phone(obj.customer.phone, self._membership())

    def get_customer_phone_masked(self, obj) -> bool:
        if not obj.customer or not obj.customer.phone:
            return False
        return not can_see_customer_phone(self._membership())

    def get_credit_note_ids(self, obj) -> list[str]:
        return [str(ret.credit_note_id) for ret in obj.returns.all() if ret.credit_note_id]

    def get_negative_stock_items(self, obj) -> list[dict]:
        return sale_negative_stock_items(obj)

    def get_balance_paise(self, obj) -> int:
        if hasattr(obj, "annotated_paid_paise") and hasattr(obj, "annotated_returned_value_paise"):
            return super().get_balance_paise(obj)
        return sale_balance_paise(obj)
