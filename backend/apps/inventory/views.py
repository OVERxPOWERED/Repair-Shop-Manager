from django.db import IntegrityError, transaction
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import extend_schema
from rest_framework import filters, mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.audit.services import record_audit, snapshot
from apps.core.api.concurrency import expected_version, save_with_version
from apps.core.api.errors import DomainError
from apps.core.api.idempotency import idempotent
from apps.inventory.filters import ItemFilter, StockPurchaseFilter, SupplierFilter
from apps.inventory.models import Item, ItemCategory, StockPurchase, Supplier
from apps.inventory.serializers import (
    ItemCategorySerializer,
    ItemSerializer,
    LowStockItemSerializer,
    StockAdjustSerializer,
    StockMovementSerializer,
    StockPurchaseCreateSerializer,
    StockPurchaseSerializer,
    SupplierPaySerializer,
    SupplierSerializer,
)
from apps.inventory.services import (
    SUPPLIER_AUDIT_FIELDS,
    adjust_item_stock,
    annotate_item_reserved,
    annotate_supplier_balances,
    create_item,
    create_stock_purchase,
    delete_or_deactivate_item,
    item_movements_with_running_qty,
    low_stock_items_queryset,
    pay_supplier,
    update_item,
)
from apps.khata.models import Expense
from apps.khata.serializers import ExpenseSerializer
from apps.tenancy.viewsets import ShopScopedMixin, ShopScopedViewSet

CATEGORY_AUDIT_FIELDS = ("code", "name", "parent_id", "is_system", "is_active", "sort_order")


@extend_schema(tags=["Inventory"])
class ItemCategoryViewSet(ShopScopedViewSet):
    queryset = ItemCategory.objects.all()
    serializer_class = ItemCategorySerializer
    permission_map = {
        "list": "inventory.view",
        "retrieve": "inventory.view",
        "create": "inventory.edit",
        "update": "inventory.edit",
        "partial_update": "inventory.edit",
        "destroy": "inventory.edit",
    }
    filterset_fields = ["is_active"]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def perform_create(self, serializer):
        try:
            with transaction.atomic():
                category = serializer.save(shop=self.request.shop, created_by=self.request.user)
        except IntegrityError as err:
            raise serializers.ValidationError({"name": ["A category with this name or code already exists."]}) from err
        record_audit(
            action="item_category.created",
            entity=category,
            request=self.request,
            after=snapshot(category, CATEGORY_AUDIT_FIELDS),
        )

    def perform_update(self, serializer):
        before = snapshot(serializer.instance, CATEGORY_AUDIT_FIELDS)
        try:
            category = save_with_version(self.request, serializer)
        except IntegrityError as err:
            raise serializers.ValidationError({"name": ["A category with this name already exists."]}) from err
        after = snapshot(category, CATEGORY_AUDIT_FIELDS)
        action_name = (
            "item_category.deactivated"
            if before.get("is_active") and not after.get("is_active")
            else "item_category.updated"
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
                code="item_category.system_locked",
                status=400,
            )
        if (
            Item.objects.filter(shop=self.request.shop, category=instance).exists()
            or ItemCategory.objects.filter(shop=self.request.shop, parent=instance).exists()
        ):
            raise DomainError(
                "This category is used by existing items. Deactivate it instead.",
                code="item_category.in_use",
                status=400,
            )
        before = snapshot(instance, CATEGORY_AUDIT_FIELDS)
        instance.soft_delete()
        record_audit(
            action="item_category.deleted",
            entity=instance,
            request=self.request,
            before=before,
        )


@extend_schema(tags=["Inventory"])
class SupplierViewSet(ShopScopedViewSet):
    queryset = Supplier.objects.all()
    serializer_class = SupplierSerializer
    filterset_class = SupplierFilter
    filter_backends = [DjangoFilterBackend, filters.OrderingFilter]
    ordering_fields = ["name", "created_at"]
    ordering = ["name"]
    permission_map = {
        "list": "inventory.view",
        "retrieve": "inventory.view",
        "create": "inventory.edit",
        "update": "inventory.edit",
        "partial_update": "inventory.edit",
        "destroy": "inventory.edit",
        "pay": "expenses.manage",
        "payments": "inventory.view",
    }
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        qs = super().get_queryset()
        if getattr(self, "swagger_fake_view", False) or self._in_trash_mode():
            return qs
        return annotate_supplier_balances(qs, self.request.shop)

    def perform_create(self, serializer):
        supplier = serializer.save(shop=self.request.shop, created_by=self.request.user)
        record_audit(
            action="supplier.created",
            entity=supplier,
            request=self.request,
            after=snapshot(supplier, SUPPLIER_AUDIT_FIELDS),
        )

    def perform_update(self, serializer):
        before = snapshot(serializer.instance, SUPPLIER_AUDIT_FIELDS)
        supplier = save_with_version(self.request, serializer)
        record_audit(
            action="supplier.updated",
            entity=supplier,
            request=self.request,
            before=before,
            after=snapshot(supplier, SUPPLIER_AUDIT_FIELDS),
        )

    def perform_destroy(self, instance):
        before = snapshot(instance, SUPPLIER_AUDIT_FIELDS)
        instance.soft_delete()
        record_audit(
            action="supplier.deleted",
            entity=instance,
            request=self.request,
            before=before,
        )

    @extend_schema(request=SupplierPaySerializer)
    @action(detail=True, methods=["post"])
    @idempotent(required=False)
    def pay(self, request, pk=None):
        supplier = self.get_object()
        serializer = SupplierPaySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        expense, balance_paise = pay_supplier(
            shop=request.shop,
            actor=request.user,
            supplier=supplier,
            amount_paise=serializer.validated_data["amount_paise"],
            paid_via=serializer.validated_data["paid_via"],
            note=serializer.validated_data.get("note", ""),
            expense_date=serializer.validated_data.get("expense_date"),
            request=request,
        )
        return Response(
            {
                "expense": ExpenseSerializer(expense, context={"request": request}).data,
                "balance_paise": balance_paise,
            },
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["get"])
    def payments(self, request, pk=None):
        supplier = self.get_object()
        qs = (
            Expense.objects.filter(
                shop=request.shop,
                supplier=supplier,
                category__code="parts_purchase",
            )
            .select_related("category", "supplier", "register_session", "created_by")
            .order_by("-expense_date", "-created_at")
        )
        page = self.paginate_queryset(qs)
        if page is not None:
            serializer = ExpenseSerializer(page, many=True, context={"request": request})
            return self.get_paginated_response(serializer.data)
        serializer = ExpenseSerializer(qs, many=True, context={"request": request})
        return Response(serializer.data)


@extend_schema(tags=["Inventory"])
class ItemViewSet(ShopScopedViewSet):
    queryset = Item.objects.select_related("category")
    serializer_class = ItemSerializer
    filterset_class = ItemFilter
    filter_backends = [DjangoFilterBackend, filters.OrderingFilter]
    ordering_fields = ["name", "qty_on_hand", "price_paise", "created_at", "updated_at"]
    ordering = ["-created_at"]
    permission_map = {
        "list": "inventory.view",
        "retrieve": "inventory.view",
        "create": "inventory.edit",
        "update": "inventory.edit",
        "partial_update": "inventory.edit",
        "destroy": "inventory.edit",
        "movements": "inventory.view",
        "adjust": "stock.adjust",
        "low_stock": "inventory.view",
    }
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        qs = super().get_queryset()
        if getattr(self, "swagger_fake_view", False) or self._in_trash_mode():
            return qs
        return annotate_item_reserved(qs, self.request.shop)

    @extend_schema(responses={200: LowStockItemSerializer(many=True)})
    @action(detail=False, methods=["get"], url_path="low-stock")
    def low_stock(self, request):
        qs = low_stock_items_queryset(request.shop)
        serializer = LowStockItemSerializer(qs, many=True, context={"request": request})
        return Response(serializer.data)

    def perform_create(self, serializer):
        try:
            serializer.instance = create_item(
                shop=self.request.shop,
                actor=self.request.user,
                data=serializer.validated_data,
                request=self.request,
            )
        except IntegrityError as err:
            raise serializers.ValidationError({"sku": ["SKU or barcode already exists for this shop."]}) from err

    def perform_update(self, serializer):
        ver = expected_version(self.request)
        try:
            serializer.instance = update_item(
                item=serializer.instance,
                actor=self.request.user,
                data=serializer.validated_data,
                expected_ver=ver,
                request=self.request,
            )
        except IntegrityError as err:
            raise serializers.ValidationError({"sku": ["SKU or barcode already exists for this shop."]}) from err

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        item, was_deleted = delete_or_deactivate_item(
            item=instance,
            actor=request.user,
            request=request,
        )
        if was_deleted:
            return Response(status=status.HTTP_204_NO_CONTENT)
        return Response(self.get_serializer(item).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["get"])
    def movements(self, request, pk=None):
        item = self.get_object()
        qs = item_movements_with_running_qty(shop=request.shop, item=item)
        page = self.paginate_queryset(qs)
        if page is not None:
            serializer = StockMovementSerializer(page, many=True, context={"request": request})
            return self.get_paginated_response(serializer.data)
        serializer = StockMovementSerializer(qs, many=True, context={"request": request})
        return Response(serializer.data)

    @extend_schema(request=StockAdjustSerializer)
    @action(detail=True, methods=["post"])
    @idempotent(required=False)
    def adjust(self, request, pk=None):
        item = self.get_object()
        serializer = StockAdjustSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        movement, updated_item = adjust_item_stock(
            shop=request.shop,
            item=item,
            actor=request.user,
            quantity=serializer.validated_data["quantity"],
            reason=serializer.validated_data["reason"],
            request=request,
        )
        return Response(
            {
                "movement": StockMovementSerializer(movement, context={"request": request}).data,
                "qty_on_hand": f"{updated_item.qty_on_hand:.3f}",
            },
            status=status.HTTP_201_CREATED,
        )


@extend_schema(tags=["Inventory"])
class StockPurchaseViewSet(
    ShopScopedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = StockPurchaseSerializer
    filterset_class = StockPurchaseFilter
    filter_backends = [DjangoFilterBackend, filters.OrderingFilter]
    ordering_fields = ["purchase_date", "created_at", "total_paise"]
    ordering = ["-purchase_date", "-created_at"]
    permission_map = {
        "list": "inventory.view",
        "retrieve": "inventory.view",
        "create": "inventory.edit",
    }
    http_method_names = ["get", "post", "head", "options"]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return StockPurchase.objects.none()
        return (
            StockPurchase.objects.filter(shop=self.request.shop)
            .select_related("supplier", "created_by", "expense")
            .prefetch_related("lines__item")
        )

    @extend_schema(request=StockPurchaseCreateSerializer, responses={201: StockPurchaseSerializer})
    @idempotent(required=False)
    def create(self, request, *args, **kwargs):
        serializer = StockPurchaseCreateSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        purchase = create_stock_purchase(
            shop=request.shop,
            actor=request.user,
            data=serializer.validated_data,
            request=request,
        )
        return Response(
            StockPurchaseSerializer(purchase, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )
