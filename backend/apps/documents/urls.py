from django.urls import path

from apps.documents.views import CustomerLedgerStatementPdfView, InvoicePdfView, JobReceiptPdfView

urlpatterns = [
    path("invoices/<uuid:pk>/pdf/", InvoicePdfView.as_view(), name="invoice-pdf"),
    path("jobs/<uuid:pk>/receipt.pdf", JobReceiptPdfView.as_view(), name="job-receipt-pdf"),
    path(
        "customers/<uuid:pk>/ledger/statement.pdf",
        CustomerLedgerStatementPdfView.as_view(),
        name="customer-ledger-statement-pdf",
    ),
]
