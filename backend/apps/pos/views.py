from django.db.models import BigIntegerField, Count, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.billing.models import Payment
from apps.billing.upi import build_upi_uri
from apps.core.api.errors import DomainError
from apps.core.api.idempotency import idempotent
from apps.core.api.renderers import Enveloped
from apps.core.time import IST
from apps.customers.visibility import can_see_customer_phone, present_phone
from apps.pos.filters import SaleFilter
from apps.pos.models import Sale, SaleReturn
from apps.pos.serializers import (
    SaleCheckoutSerializer,
    SaleDetailSerializer,
    SaleListSerializer,
    SaleReturnCreateSerializer,
    SaleReturnSerializer,
)
from apps.pos.services import (
    checkout,
    return_sale_items,
    sale_balance_paise,
    sale_paid_paise,
    sale_returned_value_paise,
)
from apps.tenancy.viewsets import ShopScopedMixin


@extend_schema(tags=["POS"])
class SaleViewSet(
    ShopScopedMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    filterset_class = SaleFilter
    permission_map = {
        "list": "pos.sell",
        "retrieve": "pos.sell",
        "checkout": "pos.sell",
        "receipt": "pos.sell",
        "return_items": "pos.refund",
    }
    http_method_names = ["get", "post", "head", "options"]

    def get_serializer_class(self):
        if self.action == "list":
            return SaleListSerializer
        if self.action == "checkout":
            return SaleCheckoutSerializer
        if self.action == "return_items":
            return SaleReturnCreateSerializer
        return SaleDetailSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Sale.objects.none()

        shop = self.request.shop
        zero_big = Value(0, output_field=BigIntegerField())

        paid_sub = (
            Payment.objects.filter(shop=shop, sale=OuterRef("pk"), deleted_at__isnull=True)
            .values("sale")
            .annotate(
                total=Coalesce(
                    Sum("amount_paise", filter=Q(direction=Payment.Direction.IN), output_field=BigIntegerField()),
                    zero_big,
                )
                - Coalesce(
                    Sum("amount_paise", filter=Q(direction=Payment.Direction.OUT), output_field=BigIntegerField()),
                    zero_big,
                )
            )
            .values("total")
        )
        ret_sub = (
            SaleReturn.objects.filter(shop=shop, sale=OuterRef("pk"), deleted_at__isnull=True)
            .values("sale")
            .annotate(total=Sum("returned_value_paise", output_field=BigIntegerField()))
            .values("total")
        )

        qs = (
            Sale.objects.filter(shop=shop)
            .select_related("customer", "sold_by", "invoice")
            .prefetch_related("lines", "lines__item")
            .annotate(
                annotated_paid_paise=Coalesce(Subquery(paid_sub, output_field=BigIntegerField()), zero_big),
                annotated_returned_value_paise=Coalesce(Subquery(ret_sub, output_field=BigIntegerField()), zero_big),
                annotated_items_count=Count("lines", filter=Q(lines__deleted_at__isnull=True), distinct=True),
            )
        )
        if self.action in ("retrieve", "receipt"):
            qs = qs.prefetch_related(
                "payments",
                "payments__received_by",
                "payments__customer",
                "returns",
                "returns__credit_note",
                "returns__created_by",
                "returns__lines",
                "returns__lines__sale_line",
            )
        return qs.order_by("-sold_at", "-sale_no")

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        total_paise = queryset.aggregate(total=Sum("total_paise"))["total"] or 0

        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            response = self.get_paginated_response(serializer.data)
            response.data["meta"]["total_paise"] = int(total_paise)
            return response

        serializer = self.get_serializer(queryset, many=True)
        return Response(Enveloped(data=serializer.data, meta={"total_paise": int(total_paise)}))

    @extend_schema(request=SaleCheckoutSerializer, responses={201: SaleDetailSerializer})
    @action(detail=False, methods=["post"], url_path="checkout")
    @idempotent(required=False)
    def checkout(self, request):
        serializer = SaleCheckoutSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        v = serializer.validated_data

        idem_key = getattr(request, "idempotency_key", None) or v.get("idempotency_key")
        if idem_key is None:
            raise DomainError(
                "Idempotency-Key header or idempotency_key is required.",
                code="idempotency.key_required",
                status=400,
                fields={"idempotency_key": ["Idempotency key is required."]},
            )

        sale, replayed, _ = checkout(
            shop=request.shop,
            actor=request.user,
            kind=v["kind"],
            lines=v["lines"],
            customer=v.get("customer"),
            payments=v.get("payments", []),
            issue_invoice_flag=v.get("issue_invoice", False),
            customer_gstin=v.get("customer_gstin", ""),
            place_of_supply_state=v.get("place_of_supply_state", ""),
            idempotency_key=idem_key,
            note=v.get("note", ""),
            request=request,
        )
        fresh = self.get_queryset().get(id=sale.id)
        resp = Response(
            SaleDetailSerializer(fresh, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )
        if replayed:
            resp["Idempotent-Replayed"] = "true"
        return resp

    @extend_schema(request=SaleReturnCreateSerializer)
    @action(detail=True, methods=["post"], url_path="return")
    @idempotent(required=False)
    def return_items(self, request, pk=None):
        sale = self.get_object()
        serializer = SaleReturnCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        v = serializer.validated_data

        idem_key = getattr(request, "idempotency_key", None) or v.get("idempotency_key")
        if idem_key is None:
            raise DomainError(
                "Idempotency-Key header or idempotency_key is required.",
                code="idempotency.key_required",
                status=400,
                fields={"idempotency_key": ["Idempotency key is required."]},
            )

        sale_return, updated_sale, replayed = return_sale_items(
            shop=request.shop,
            actor=request.user,
            sale=sale,
            lines=v["lines"],
            refund_mode=v["refund_mode"],
            reason=v["reason"],
            idempotency_key=idem_key,
            request=request,
        )
        fresh = self.get_queryset().get(id=updated_sale.id)
        resp = Response(
            {
                "sale_return": SaleReturnSerializer(sale_return, context={"request": request}).data,
                "sale": SaleDetailSerializer(fresh, context={"request": request}).data,
            },
            status=status.HTTP_201_CREATED,
        )
        if replayed:
            resp["Idempotent-Replayed"] = "true"
        return resp

    @action(detail=True, methods=["get"], url_path="receipt")
    def receipt(self, request, pk=None):
        sale = self.get_object()
        shop = request.shop
        membership = getattr(request, "membership", None)

        shop_address = ", ".join(
            p.strip() for p in [shop.address_line1, shop.address_line2, shop.city, shop.pincode] if p and p.strip()
        )
        date_str = sale.sold_at.astimezone(IST).strftime("%d %b %Y")
        doc_no = sale.invoice.number_display if sale.invoice else f"SALE #{sale.sale_no}"
        title = "QUICK BILL" if sale.kind == Sale.Kind.QUICK else "COUNTER SALE RECEIPT"

        cust_name = sale.customer.name if sale.customer else None
        cust_phone = (
            present_phone(sale.customer.phone, membership)
            if sale.customer and sale.customer.phone and can_see_customer_phone(membership)
            else None
        )

        paid = sale_paid_paise(sale)
        returned = sale_returned_value_paise(sale)
        balance = sale_balance_paise(sale)

        upi_uri = None
        if balance > 0 and shop.upi_id:
            upi_uri = build_upi_uri(
                vpa=shop.upi_id,
                payee_name=shop.name,
                amount_paise=balance,
                note=doc_no,
            )

        lines_payload = [
            {
                "id": str(ln.id),
                "description": ln.description,
                "quantity": f"{ln.quantity:.3f}",
                "unit_price_paise": ln.unit_price_paise,
                "discount_paise": ln.discount_paise,
                "tax_rate_bp": ln.tax_rate_bp,
                "line_total_paise": ln.line_total_paise,
                "returned_qty": f"{ln.returned_qty:.3f}",
            }
            for ln in sale.lines.filter(deleted_at__isnull=True).order_by("position", "created_at")
        ]
        payments_payload = [
            {
                "id": str(p.id),
                "direction": p.direction,
                "mode": p.mode,
                "amount_paise": p.amount_paise,
                "reference": p.reference,
                "received_at": p.received_at.isoformat(),
            }
            for p in sale.payments.filter(deleted_at__isnull=True).order_by("received_at")
        ]

        return Response(
            {
                "title": title,
                "header": {
                    "shop_name": shop.name,
                    "shop_phone": shop.phone or None,
                    "shop_address": shop_address or None,
                    "shop_gstin": shop.gstin or None,
                    "date": date_str,
                    "document_number": doc_no,
                    "customer_name": cust_name,
                    "customer_phone": cust_phone,
                },
                "sale_id": str(sale.id),
                "sale_no": sale.sale_no,
                "kind": sale.kind,
                "status": sale.status,
                "sold_at": sale.sold_at.isoformat(),
                "invoice_id": str(sale.invoice_id) if sale.invoice_id else None,
                "invoice_number_display": sale.invoice.number_display if sale.invoice else None,
                "lines": lines_payload,
                "payments": payments_payload,
                "subtotal_paise": sale.subtotal_paise,
                "discount_paise": sale.discount_paise,
                "taxable_paise": sale.taxable_paise,
                "cgst_paise": sale.cgst_paise,
                "sgst_paise": sale.sgst_paise,
                "igst_paise": sale.igst_paise,
                "round_off_paise": sale.round_off_paise,
                "total_paise": sale.total_paise,
                "paid_paise": paid,
                "returned_value_paise": returned,
                "balance_paise": balance,
                "upi_uri": upi_uri,
            }
        )
