from django.db import IntegrityError, transaction
from django.db.models import Sum
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.audit.services import record_audit, snapshot
from apps.core.api.concurrency import expected_version, save_with_version
from apps.core.api.errors import DomainError
from apps.core.api.renderers import Enveloped
from apps.khata.filters import ExpenseFilter
from apps.khata.models import CashRegisterSession, Expense, ExpenseCategory, RecurringExpense
from apps.khata.serializers import (
    CashRegisterSessionSerializer,
    ExpenseCategorySerializer,
    ExpensePhotoUploadSerializer,
    ExpenseSerializer,
    RecurringExpenseSerializer,
    RegisterCloseSerializer,
    RegisterOpenSerializer,
    RegisterReopenSerializer,
)
from apps.khata.services import (
    close_register_session,
    create_expense,
    delete_expense,
    delete_expense_photo,
    open_register_session,
    reopen_register_session,
    set_expense_photo,
    update_expense,
)
from apps.tenancy.viewsets import ShopScopedAPIView, ShopScopedMixin, ShopScopedViewSet

CATEGORY_AUDIT_FIELDS = ("code", "name", "is_system", "is_active", "sort_order")
RECURRING_AUDIT_FIELDS = ("name", "category_id", "amount_paise", "paid_via", "day_of_month", "is_active", "note")


@extend_schema(tags=["Khata"])
class ExpenseCategoryViewSet(ShopScopedViewSet):
    queryset = ExpenseCategory.objects.all()
    serializer_class = ExpenseCategorySerializer
    permission_map = {
        "list": ("expenses.manage", "reports.view_profit"),
        "retrieve": ("expenses.manage", "reports.view_profit"),
        "create": "expenses.manage",
        "update": "expenses.manage",
        "partial_update": "expenses.manage",
        "destroy": "expenses.manage",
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
            action="expense_category.created",
            entity=category,
            request=self.request,
            after=snapshot(category, CATEGORY_AUDIT_FIELDS),
        )

    def perform_update(self, serializer):
        before = snapshot(serializer.instance, CATEGORY_AUDIT_FIELDS)
        category = save_with_version(self.request, serializer)
        after = snapshot(category, CATEGORY_AUDIT_FIELDS)
        action_name = (
            "expense_category.deactivated"
            if before.get("is_active") and not after.get("is_active")
            else "expense_category.updated"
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
                code="expense_category.system_locked",
                status=400,
            )
        if (
            Expense.objects.filter(shop=self.request.shop, category=instance).exists()
            or RecurringExpense.objects.filter(shop=self.request.shop, category=instance).exists()
        ):
            raise DomainError(
                "This category is used by existing expenses. Deactivate it instead.",
                code="expense_category.in_use",
                status=400,
            )
        before = snapshot(instance, CATEGORY_AUDIT_FIELDS)
        instance.soft_delete()
        record_audit(
            action="expense_category.deleted",
            entity=instance,
            request=self.request,
            before=before,
        )


@extend_schema(tags=["Khata"])
class ExpenseViewSet(ShopScopedViewSet):
    queryset = Expense.objects.select_related("category", "supplier", "register_session", "created_by")
    serializer_class = ExpenseSerializer
    filterset_class = ExpenseFilter
    permission_map = {
        "list": "expenses.manage",
        "retrieve": "expenses.manage",
        "create": "expenses.manage",
        "update": "expenses.manage",
        "partial_update": "expenses.manage",
        "destroy": "expenses.manage",
        "photo": "expenses.manage",
    }
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        total_paise = queryset.aggregate(total=Sum("amount_paise"))["total"] or 0

        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            response = self.get_paginated_response(serializer.data)
            response.data["meta"]["total_paise"] = total_paise
            return response

        serializer = self.get_serializer(queryset, many=True)
        return Response(Enveloped(data=serializer.data, meta={"total_paise": total_paise}))

    def perform_create(self, serializer):
        serializer.instance = create_expense(
            shop=self.request.shop,
            actor=self.request.user,
            data=serializer.validated_data,
            request=self.request,
        )

    def perform_update(self, serializer):
        instance = serializer.instance
        if (
            instance.register_session_id
            and instance.register_session
            and instance.register_session.closed_at is not None
        ):
            raise DomainError(
                "Expenses linked to a closed register session cannot be modified or deleted.",
                code="expense.register_closed",
                status=409,
            )
        ver = expected_version(self.request)
        serializer.instance = update_expense(
            expense=instance,
            actor=self.request.user,
            data=serializer.validated_data,
            expected_ver=ver,
            request=self.request,
        )

    def perform_destroy(self, instance):
        delete_expense(expense=instance, actor=self.request.user, request=self.request)

    @action(
        detail=True,
        methods=["post", "delete"],
        url_path="photo",
        parser_classes=[MultiPartParser, FormParser, JSONParser],
    )
    def photo(self, request, pk=None):
        expense = self.get_object()
        if request.method.lower() == "delete":
            delete_expense_photo(expense=expense, actor=request.user, request=request)
            return Response(status=status.HTTP_204_NO_CONTENT)

        upload_serializer = ExpensePhotoUploadSerializer(data=request.data)
        upload_serializer.is_valid(raise_exception=True)
        updated = set_expense_photo(
            expense=expense,
            actor=request.user,
            upload=upload_serializer.validated_data["file"],
            request=request,
        )
        return Response(ExpenseSerializer(updated, context={"request": request}).data)


@extend_schema(tags=["Khata"])
class RecurringExpenseViewSet(ShopScopedViewSet):
    queryset = RecurringExpense.objects.select_related("category")
    serializer_class = RecurringExpenseSerializer
    permission_map = {
        "list": "expenses.manage",
        "retrieve": "expenses.manage",
        "create": "expenses.manage",
        "update": "expenses.manage",
        "partial_update": "expenses.manage",
        "destroy": "expenses.manage",
    }
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def perform_create(self, serializer):
        rec = serializer.save(shop=self.request.shop, created_by=self.request.user)
        record_audit(
            action="recurring_expense.created",
            entity=rec,
            request=self.request,
            after=snapshot(rec, RECURRING_AUDIT_FIELDS),
        )

    def perform_update(self, serializer):
        before = snapshot(serializer.instance, RECURRING_AUDIT_FIELDS)
        rec = save_with_version(self.request, serializer)
        record_audit(
            action="recurring_expense.updated",
            entity=rec,
            request=self.request,
            before=before,
            after=snapshot(rec, RECURRING_AUDIT_FIELDS),
        )

    def perform_destroy(self, instance):
        before = snapshot(instance, RECURRING_AUDIT_FIELDS)
        instance.soft_delete()
        record_audit(
            action="recurring_expense.deleted",
            entity=instance,
            request=self.request,
            before=before,
        )


@extend_schema(tags=["Khata"])
class RegisterCurrentView(ShopScopedAPIView):
    permission_map = {"get": "register.close"}

    @extend_schema(responses={200: CashRegisterSessionSerializer})
    def get(self, request):
        session = (
            CashRegisterSession.objects.filter(shop=request.shop, closed_at__isnull=True)
            .select_related("opened_by", "closed_by", "reopened_by")
            .first()
        )
        if session is None:
            return Response(Enveloped({"data": None}))
        return Response(CashRegisterSessionSerializer(session, context={"request": request}).data)


@extend_schema(tags=["Khata"])
class RegisterOpenView(ShopScopedAPIView):
    permission_map = {"post": "register.close"}

    @extend_schema(request=RegisterOpenSerializer, responses={201: CashRegisterSessionSerializer})
    def post(self, request):
        serializer = RegisterOpenSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        session = open_register_session(
            shop=request.shop,
            actor=request.user,
            opening_cash_paise=serializer.validated_data["opening_cash_paise"],
            request=request,
        )
        return Response(
            CashRegisterSessionSerializer(session, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


@extend_schema(tags=["Khata"])
class RegisterCloseView(ShopScopedAPIView):
    permission_map = {"post": "register.close"}

    @extend_schema(request=RegisterCloseSerializer, responses={200: CashRegisterSessionSerializer})
    def post(self, request):
        serializer = RegisterCloseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        session = close_register_session(
            shop=request.shop,
            actor=request.user,
            counted_cash_paise=serializer.validated_data["counted_cash_paise"],
            denominations=serializer.validated_data.get("denominations", {}),
            notes=serializer.validated_data.get("notes", ""),
            request=request,
        )
        return Response(CashRegisterSessionSerializer(session, context={"request": request}).data)


@extend_schema(tags=["Khata"])
class RegisterSessionViewSet(
    ShopScopedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = CashRegisterSessionSerializer
    permission_map = {
        "list": "register.close",
        "retrieve": "register.close",
        "reopen": "register.reopen",
    }
    http_method_names = ["get", "post", "head", "options"]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return CashRegisterSession.objects.none()
        return (
            CashRegisterSession.objects.filter(shop=self.request.shop)
            .select_related("opened_by", "closed_by", "reopened_by")
            .order_by("-opened_at")
        )

    @extend_schema(request=RegisterReopenSerializer, responses={200: CashRegisterSessionSerializer})
    @action(detail=True, methods=["post"])
    def reopen(self, request, pk=None):
        session = self.get_object()
        serializer = RegisterReopenSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reopened = reopen_register_session(
            session=session,
            actor=request.user,
            reason=serializer.validated_data["reason"],
            request=request,
        )
        return Response(CashRegisterSessionSerializer(reopened, context={"request": request}).data)
