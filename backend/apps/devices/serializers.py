import uuid

from django.utils.text import slugify
from rest_framework import serializers

from apps.core.api.fields import ShopScopedPKField
from apps.customers.models import Customer
from apps.devices.models import Device, DeviceCategory, DeviceIdentifier
from apps.devices.services import create_device, update_device
from apps.tenancy.models import ShopBrand

ALLOWED_IDENTIFIER_TYPES = {"imei", "serial", "model_no"}


def _validate_string_list(value, *, max_items: int = 30, max_len: int = 40) -> list[str]:
    if not isinstance(value, list):
        raise serializers.ValidationError("Must be a list of strings.")
    if len(value) > max_items:
        raise serializers.ValidationError(f"At most {max_items} items are allowed.")
    cleaned: list[str] = []
    seen: set[str] = set()
    for item in value:
        if not isinstance(item, str):
            raise serializers.ValidationError("Every item must be a string.")
        s = item.strip()
        if not s or len(s) > max_len:
            raise serializers.ValidationError(f"Each item must be between 1 and {max_len} characters.")
        key = s.casefold()
        if key in seen:
            raise serializers.ValidationError("Items must be unique (ignoring case).")
        seen.add(key)
        cleaned.append(s)
    return cleaned


class DeviceCategorySerializer(serializers.ModelSerializer):
    code = serializers.SlugField(max_length=30, required=False, allow_blank=True)
    identifier_types = serializers.JSONField(default=lambda: ["serial", "model_no"])
    fault_chips = serializers.JSONField(default=list)
    condition_tags = serializers.JSONField(default=list)

    class Meta:
        model = DeviceCategory
        fields = (
            "id",
            "code",
            "name",
            "is_system",
            "is_active",
            "sort_order",
            "icon",
            "identifier_types",
            "supports_lock",
            "fault_chips",
            "condition_tags",
            "default_warranty_days",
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

    def validate_fault_chips(self, value):
        return _validate_string_list(value)

    def validate_condition_tags(self, value):
        return _validate_string_list(value)

    def validate_identifier_types(self, value):
        if not isinstance(value, list) or not value:
            raise serializers.ValidationError("Must be a non-empty list of identifier types.")
        cleaned: list[str] = []
        seen: set[str] = set()
        for item in value:
            if not isinstance(item, str) or item not in ALLOWED_IDENTIFIER_TYPES:
                raise serializers.ValidationError(
                    f"Invalid identifier type {item!r}. Allowed: {', '.join(sorted(ALLOWED_IDENTIFIER_TYPES))}."
                )
            if item not in seen:
                seen.add(item)
                cleaned.append(item)
        return cleaned

    def _unique_derived_code(self, shop, name: str) -> str:
        existing_codes = (
            set(DeviceCategory.objects.filter(shop=shop).values_list("code", flat=True)) if shop is not None else set()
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
                if shop is not None and DeviceCategory.objects.filter(shop=shop, code=raw_code).exists():
                    raise serializers.ValidationError({"code": ["A category with this code already exists."]})
                attrs["code"] = raw_code
            else:
                attrs["code"] = self._unique_derived_code(shop, attrs.get("name", ""))
        return attrs


class DeviceIdentifierSerializer(serializers.ModelSerializer):
    confirm_invalid = serializers.BooleanField(required=False, write_only=True, default=False)
    captured_via = serializers.ChoiceField(
        choices=DeviceIdentifier.CapturedVia.choices,
        default=DeviceIdentifier.CapturedVia.MANUAL,
        required=False,
    )

    class Meta:
        model = DeviceIdentifier
        fields = ("id", "type", "value", "luhn_valid", "captured_via", "confirm_invalid")
        read_only_fields = ("id", "luhn_valid")


class DeviceSerializer(serializers.ModelSerializer):
    customer_id = ShopScopedPKField(queryset=Customer.objects.all(), source="customer")
    brand_id = ShopScopedPKField(queryset=ShopBrand.objects.all(), source="brand", required=False, allow_null=True)
    brand_name = serializers.SerializerMethodField()
    identifiers = DeviceIdentifierSerializer(many=True, required=False)

    class Meta:
        model = Device
        fields = (
            "id",
            "customer_id",
            "category",
            "brand_id",
            "brand_name",
            "brand_text",
            "model",
            "color",
            "notes",
            "identifiers",
            "version",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "brand_name", "version", "created_at", "updated_at")
        ref_name = "RepairDevice"

    def get_brand_name(self, obj) -> str:
        return obj.brand.name if obj.brand else (obj.brand_text or "")

    def validate_identifiers(self, value):
        types = [item["type"] for item in value]
        if len(types) != len(set(types)):
            raise serializers.ValidationError("Duplicate identifier type on device.")
        return value

    def create(self, validated_data):
        identifiers_data = validated_data.pop("identifiers", [])
        request = self.context.get("request")
        shop = validated_data.pop("shop", getattr(request, "shop", None))
        user = validated_data.pop("created_by", getattr(request, "user", None))
        customer = validated_data.pop("customer")
        validated_data["identifiers"] = identifiers_data
        return create_device(shop=shop, actor=user, customer=customer, data=validated_data)

    def update(self, instance, validated_data):
        request = self.context.get("request")
        user = request.user if request else None
        return update_device(instance, actor=user, data=validated_data)
