import re

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.audit.services import record_audit, snapshot
from apps.core.api.concurrency import save_with_version
from apps.core.api.errors import DomainError
from apps.core.validators import validate_imei_luhn
from apps.devices.models import Device, DeviceCategory, DeviceIdentifier
from apps.devices.serializers import DeviceCategorySerializer, DeviceSerializer
from apps.tenancy.viewsets import ShopScopedViewSet

CATEGORY_AUDIT_FIELDS = (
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
)


class DeviceCategoryViewSet(ShopScopedViewSet):
    queryset = DeviceCategory.objects.all()
    serializer_class = DeviceCategorySerializer
    permission_map = {
        "list": "jobs.view",
        "retrieve": "jobs.view",
        "create": "shop.settings",
        "update": "shop.settings",
        "partial_update": "shop.settings",
        "destroy": "shop.settings",
    }
    filterset_fields = ["is_active"]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def perform_create(self, serializer):
        try:
            with transaction.atomic():
                category = serializer.save(shop=self.request.shop, created_by=self.request.user)
        except IntegrityError as err:
            raise serializers.ValidationError({"code": ["A category with this code already exists."]}) from err
        record_audit(
            action="device_category.created",
            entity=category,
            request=self.request,
            after=snapshot(category, CATEGORY_AUDIT_FIELDS),
        )

    def perform_update(self, serializer):
        before = snapshot(serializer.instance, CATEGORY_AUDIT_FIELDS)
        category = save_with_version(self.request, serializer)
        after = snapshot(category, CATEGORY_AUDIT_FIELDS)
        action_name = (
            "device_category.deactivated"
            if before.get("is_active") and not after.get("is_active")
            else "device_category.updated"
        )
        record_audit(
            action=action_name,
            entity=category,
            request=self.request,
            before=before,
            after=after,
        )

    def perform_destroy(self, instance):
        if instance.is_system:
            raise DomainError(
                "System categories cannot be deleted. Deactivate it instead.",
                code="device_category.system_locked",
                status=400,
            )
        if Device.objects.filter(shop=self.request.shop, category=instance.code).exists():
            raise DomainError(
                "This category is used by existing devices. Deactivate it instead.",
                code="device_category.in_use",
                status=400,
            )
        before = snapshot(instance, CATEGORY_AUDIT_FIELDS)
        instance.soft_delete()
        record_audit(
            action="device_category.deleted",
            entity=instance,
            request=self.request,
            before=before,
        )


class DeviceViewSet(ShopScopedViewSet):
    queryset = Device.objects.all()
    serializer_class = DeviceSerializer
    permission_map = {
        "list": "customers.view",
        "retrieve": "customers.view",
        "create": "customers.create",
        "update": "customers.edit",
        "partial_update": "customers.edit",
        "destroy": "customers.delete",
        "imei_lookup": "customers.view",
    }
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        qs = super().get_queryset()
        if getattr(self, "swagger_fake_view", False):
            return qs.none()

        customer_param = self.request.query_params.get("customer")
        if customer_param:
            qs = qs.filter(customer_id=customer_param)

        imei_param = self.request.query_params.get("imei")
        if imei_param:
            norm = re.sub(r"[\s\-]", "", imei_param).upper()
            if norm.isdigit():
                qs = qs.filter(
                    identifiers__value__endswith=norm,
                    identifiers__deleted_at__isnull=True,
                ).distinct()
            elif len(norm) >= 4:
                qs = qs.filter(
                    identifiers__value__icontains=norm,
                    identifiers__deleted_at__isnull=True,
                ).distinct()

        return qs.select_related("brand", "customer").prefetch_related("identifiers")

    @action(detail=False, methods=["get"], url_path="imei-lookup")
    def imei_lookup(self, request):
        value = request.query_params.get("value", "")
        cleaned = re.sub(r"[\s\-]", "", value or "").upper()
        if not cleaned:
            raise DomainError("Value query param is required.", code="validation.failed", status=400)

        luhn_valid = None
        if len(cleaned) == 15 and cleaned.isdigit():
            try:
                validate_imei_luhn(cleaned)
                luhn_valid = True
            except DjangoValidationError:
                luhn_valid = False

        matching_identifiers = DeviceIdentifier.objects.filter(
            shop=request.shop,
            value=cleaned,
            deleted_at__isnull=True,
            device__deleted_at__isnull=True,
        ).select_related("device__customer")
        matches = []
        from apps.jobs.models import Job

        for ident in matching_identifiers:
            dev = ident.device
            last_job = Job.objects.filter(shop=request.shop, device=dev).order_by("-job_no").first()
            matches.append(
                {
                    "device_id": str(dev.id),
                    "customer_id": str(dev.customer_id),
                    "customer_name": dev.customer.name,
                    "model": dev.model,
                    "last_job_no": last_job.job_no if last_job else None,
                    "last_job_id": str(last_job.id) if last_job else None,
                }
            )

        return Response(
            {
                "value": cleaned,
                "luhn_valid": luhn_valid,
                "matches": matches,
            }
        )
