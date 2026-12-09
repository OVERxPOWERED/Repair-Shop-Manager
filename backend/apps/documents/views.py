"""
Views for serving PDF documents (invoices, receipts, statements).
"""

import datetime

from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema

from apps.billing.models import Invoice
from apps.core.api.errors import DomainError
from apps.customers.models import Customer
from apps.documents.services import customer_statement_pdf, invoice_pdf, job_receipt_pdf
from apps.jobs.models import Job
from apps.tenancy.viewsets import ShopScopedAPIView


@extend_schema(tags=["Documents"])
class InvoicePdfView(ShopScopedAPIView):
    permission_map = {
        "get": "invoices.print",
    }

    def get(self, request, pk=None):
        invoice = get_object_or_404(
            Invoice.objects.filter(shop=request.shop, deleted_at__isnull=True),
            pk=pk,
        )
        size = request.query_params.get("size", "a4")
        pdf_bytes = invoice_pdf(invoice, size=size)

        raw_name = invoice.number_display or f"INV-{invoice.id}"
        safe_name = raw_name.replace("/", "-")
        filename = f"{safe_name}.pdf"

        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        response["Content-Disposition"] = f'inline; filename="{filename}"'
        return response


@extend_schema(tags=["Documents"])
class JobReceiptPdfView(ShopScopedAPIView):
    permission_map = {
        "get": "jobs.view",
    }

    def get(self, request, pk=None):
        job = get_object_or_404(
            Job.objects.filter(shop=request.shop, deleted_at__isnull=True),
            pk=pk,
        )
        size = request.query_params.get("size", "a4")
        pdf_bytes = job_receipt_pdf(job, size=size)

        filename = f"JOB-{job.job_no}-receipt.pdf"

        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        response["Content-Disposition"] = f'inline; filename="{filename}"'
        return response


def _parse_pdf_date(raw: str | None, field_name: str) -> datetime.date | None:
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


@extend_schema(tags=["Documents"])
class CustomerLedgerStatementPdfView(ShopScopedAPIView):
    permission_map = {
        "get": "payments.view",
    }

    def get(self, request, pk=None):
        customer = get_object_or_404(
            Customer.objects.filter(shop=request.shop, deleted_at__isnull=True),
            pk=pk,
        )
        date_from = _parse_pdf_date(request.query_params.get("date_from"), "date_from")
        date_to = _parse_pdf_date(request.query_params.get("date_to"), "date_to")

        pdf_bytes = customer_statement_pdf(
            request.shop,
            customer,
            membership=getattr(request, "membership", None),
            date_from=date_from,
            date_to=date_to,
        )

        safe_name = (
            "".join(ch if ch.isalnum() or ch in ("-", "_") else "-" for ch in customer.name).strip("-") or "customer"
        )
        filename = f"statement-{safe_name}.pdf"

        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        response["Content-Disposition"] = f'inline; filename="{filename}"'
        return response
