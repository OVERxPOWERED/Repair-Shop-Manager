import calendar
import datetime
import re

from django.db import IntegrityError, transaction
from django.db.models import BigIntegerField, F, Q, Sum, Value
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.audit.services import record_audit, snapshot
from apps.billing.serializers import PaymentSerializer
from apps.core.api.concurrency import expected_version, save_with_version
from apps.core.api.errors import DomainError
from apps.core.api.idempotency import idempotent
from apps.core.api.renderers import Enveloped
from apps.core.time import today_ist
from apps.customers.models import Customer
from apps.customers.visibility import can_see_customer_phone, present_phone
from apps.khata.dues import (
    add_ledger_entry,
    annotate_customer_balances,
    build_customer_ledger,
    collect_dues,
    customer_balance_paise,
)
from apps.khata.filters import ExpenseFilter
from apps.khata.models import CashRegisterSession, Expense, ExpenseCategory, RecurringExpense
from apps.khata.profit import period_summary
from apps.khata.serializers import (
    CashRegisterSessionSerializer,
    CollectDuesSerializer,
    CustomerLedgerEntryCreateSerializer,
    CustomerLedgerEntrySerializer,
    DuesCustomerSerializer,
    ExpenseCategorySerializer,
    ExpensePhotoUploadSerializer,
    ExpenseSerializer,
    KhataSummarySerializer,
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


@extend_schema(tags=["Khata"])
class DuesViewSet(ShopScopedMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = DuesCustomerSerializer
    permission_map = {"list": "payments.view"}
    http_method_names = ["get", "head", "options"]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Customer.objects.none()

        qs = Customer.objects.filter(shop=self.request.shop)
        q = self.request.query_params.get("q")
        if q:
            q = q.strip()
            digits = re.sub(r"\D", "", q)
            if len(digits) >= 3:
                qs = qs.filter(Q(phone__contains=digits) | Q(alt_phone__contains=digits))
            else:
                qs = qs.filter(name__icontains=q)

        qs = annotate_customer_balances(qs, self.request.shop, include_dues_meta=True).filter(balance_paise__gt=0)

        sort = self.request.query_params.get("sort", "balance")
        if sort == "age":
            return qs.order_by(F("oldest_due_date").asc(nulls_last=True), "-balance_paise", "name")
        return qs.order_by("-balance_paise", F("oldest_due_date").asc(nulls_last=True), "name")

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        total_paise = (
            queryset.aggregate(
                total=Coalesce(
                    Sum("balance_paise", output_field=BigIntegerField()),
                    Value(0, output_field=BigIntegerField()),
                )
            )["total"]
            or 0
        )

        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            response = self.get_paginated_response(serializer.data)
            response.data["meta"]["total_paise"] = int(total_paise)
            return response

        serializer = self.get_serializer(queryset, many=True)
        return Response(Enveloped(data=serializer.data, meta={"total_paise": int(total_paise)}))


def _parse_optional_date(raw: str | None, field_name: str) -> datetime.date | None:
    if not raw:
        return None
    try:
        return datetime.date.fromisoformat(raw.strip())
    except ValueError:
        raise DomainError(
            f"Invalid {field_name} format; expected YYYY-MM-DD.",
            code="validation.failed",
            status=400,
            fields={field_name: ["Expected YYYY-MM-DD."]},
        ) from None


@extend_schema(tags=["Khata"])
class CustomerLedgerView(ShopScopedAPIView):
    permission_map = {"get": "payments.view"}

    def get(self, request, pk=None):
        customer = get_object_or_404(Customer.objects.filter(shop=request.shop), pk=pk)
        date_from = _parse_optional_date(request.query_params.get("date_from"), "date_from")
        date_to = _parse_optional_date(request.query_params.get("date_to"), "date_to")

        ledger = build_customer_ledger(
            shop=request.shop,
            customer=customer,
            date_from=date_from,
            date_to=date_to,
        )
        membership = getattr(request, "membership", None)
        return Response(
            {
                "customer": {
                    "id": str(customer.id),
                    "name": customer.name,
                    "phone": present_phone(customer.phone, membership),
                    "phone_masked": not can_see_customer_phone(membership) if customer.phone else False,
                    "preferred_locale": customer.preferred_locale,
                },
                "balance_paise": ledger["balance_paise"],
                "opening_balance_paise": ledger["opening_balance_paise"],
                "period_closing_balance_paise": ledger["period_closing_balance_paise"],
                "items": ledger["items"],
            }
        )


@extend_schema(tags=["Khata"])
class CustomerLedgerCollectView(ShopScopedAPIView):
    permission_map = {"post": "payments.record"}

    @extend_schema(request=CollectDuesSerializer)
    @idempotent(required=False)
    def post(self, request, pk=None):
        customer = get_object_or_404(Customer.objects.filter(shop=request.shop), pk=pk)
        serializer = CollectDuesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        idem_key = getattr(request, "idempotency_key", None) or serializer.validated_data.get("idempotency_key")
        if idem_key is None:
            raise DomainError(
                "Idempotency-Key header or idempotency_key is required.",
                code="idempotency.key_required",
                status=400,
                fields={"idempotency_key": ["Idempotency key is required."]},
            )

        result = collect_dues(
            shop=request.shop,
            actor=request.user,
            customer=customer,
            amount_paise=serializer.validated_data["amount_paise"],
            mode=serializer.validated_data["mode"],
            reference=serializer.validated_data.get("reference", ""),
            idempotency_key=idem_key,
            request=request,
        )
        return Response(
            {
                "payments": PaymentSerializer(result["payments"], many=True, context={"request": request}).data,
                "balance_paise": result["balance_paise"],
            },
            status=status.HTTP_201_CREATED,
        )


@extend_schema(tags=["Khata"])
class CustomerLedgerEntriesView(ShopScopedAPIView):
    permission_map = {"post": "payments.refund"}

    @extend_schema(request=CustomerLedgerEntryCreateSerializer)
    def post(self, request, pk=None):
        customer = get_object_or_404(Customer.objects.filter(shop=request.shop), pk=pk)
        serializer = CustomerLedgerEntryCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        entry = add_ledger_entry(
            shop=request.shop,
            actor=request.user,
            customer=customer,
            kind=serializer.validated_data["kind"],
            amount_paise=serializer.validated_data["amount_paise"],
            reason=serializer.validated_data["reason"],
            entry_date=serializer.validated_data.get("entry_date"),
            request=request,
        )
        data = CustomerLedgerEntrySerializer(entry, context={"request": request}).data
        data["balance_paise"] = customer_balance_paise(customer)
        return Response(data, status=status.HTTP_201_CREATED)


@extend_schema(tags=["Khata"])
class KhataSummaryView(ShopScopedAPIView):
    permission_map = {"get": "reports.view_basic"}
    http_method_names = ["get", "head", "options"]

    @extend_schema(
        parameters=[
            OpenApiParameter(
                name="period",
                type=str,
                required=False,
                enum=["day", "month", "custom"],
                description="Summary period: day, month, or custom.",
            ),
            OpenApiParameter(
                name="date",
                type=str,
                required=False,
                description="IST date YYYY-MM-DD (used for day and month; defaults to today IST).",
            ),
            OpenApiParameter(
                name="from",
                type=str,
                required=False,
                description="Start IST date YYYY-MM-DD (required when period=custom).",
            ),
            OpenApiParameter(
                name="to",
                type=str,
                required=False,
                description="End IST date YYYY-MM-DD (required when period=custom, max 366 days).",
            ),
        ],
        responses={200: KhataSummarySerializer},
    )
    def get(self, request):
        period = (request.query_params.get("period") or "day").strip().lower()
        if period not in ("day", "month", "custom"):
            raise DomainError(
                "Invalid period; expected day, month, or custom.",
                code="validation.failed",
                status=400,
                fields={"period": ["Expected day, month, or custom."]},
            )

        if period in ("day", "month"):
            target_date = _parse_optional_date(request.query_params.get("date"), "date") or today_ist()
            if period == "day":
                start_date = end_date = target_date
            else:
                last_day = calendar.monthrange(target_date.year, target_date.month)[1]
                start_date = target_date.replace(day=1)
                end_date = target_date.replace(day=last_day)
        else:
            from_date = _parse_optional_date(request.query_params.get("from"), "from")
            to_date = _parse_optional_date(request.query_params.get("to"), "to")
            if from_date is None or to_date is None:
                missing = {}
                if from_date is None:
                    missing["from"] = ["'from' date is required when period=custom."]
                if to_date is None:
                    missing["to"] = ["'to' date is required when period=custom."]
                raise DomainError(
                    "Both 'from' and 'to' dates are required for custom period.",
                    code="validation.failed",
                    status=400,
                    fields=missing,
                )
            if to_date < from_date:
                raise DomainError(
                    "'to' date cannot be earlier than 'from' date.",
                    code="validation.failed",
                    status=400,
                    fields={"to": ["'to' date cannot be earlier than 'from' date."]},
                )
            if (to_date - from_date).days > 366:
                raise DomainError(
                    "Custom date range cannot exceed 366 days.",
                    code="validation.failed",
                    status=400,
                    fields={"to": ["Date range cannot exceed 366 days."]},
                )
            start_date, end_date = from_date, to_date

        include_daily = period == "month"
        summary = period_summary(request.shop, start_date, end_date, include_daily=include_daily)

        membership = getattr(request, "membership", None)
        can_see_profit = bool(
            membership and membership.has_perm("reports.view_profit") and membership.has_perm("money.see_cost_profit")
        )

        if not can_see_profit:
            summary["parts_cost_jobs"] = None
            summary["parts_cost_sales"] = None
            summary["parts_cost_total"] = None
            summary["expenses_total"] = None
            summary["expenses_by_category"] = None
            summary["parts_purchases_total"] = None
            summary["profit"] = None
            if include_daily and summary.get("daily") is not None:
                for day_row in summary["daily"]:
                    day_row["profit"] = None

        payload = {
            "period": period,
            "start_date": start_date.isoformat(),
            "end_date": end_date.isoformat(),
            "can_see_profit": can_see_profit,
            **summary,
        }
        if not include_daily:
            payload["daily"] = None

        return Response(payload)
