import uuid

from django.db import transaction
from django.db.models import Q, Sum
from django.utils import timezone

from apps.audit.services import record_audit, snapshot
from apps.billing.models import Payment, PaymentMode
from apps.core.api.errors import DomainError
from apps.jobs.models import Job


def _resolve_register_session(*, shop, mode: str):
    """Return the shop's open register session (locked), enforcing require_open_register_for_cash for cash."""
    from apps.khata.models import CashRegisterSession

    open_session = (
        CashRegisterSession.objects.select_for_update()
        .filter(shop=shop, closed_at__isnull=True, deleted_at__isnull=True)
        .first()
    )
    if mode == PaymentMode.CASH and open_session is None and getattr(shop, "require_open_register_for_cash", False):
        raise DomainError(
            "Cash register is not open. Open the drawer before recording cash payments.",
            code="register.not_open",
            status=409,
        )
    return open_session


def job_paid_paise(job: Job) -> int:
    """Calculates net paid paise for a job: IN minus OUT (refunds)."""
    agg = Payment.objects.filter(job=job, deleted_at__isnull=True).aggregate(
        inn=Sum("amount_paise", filter=Q(direction=Payment.Direction.IN)),
        out=Sum("amount_paise", filter=Q(direction=Payment.Direction.OUT)),
    )
    return (agg["inn"] or 0) - (agg["out"] or 0)


def job_balance_paise(job: Job) -> int:
    """What the customer still owes. Before any line items exist, the estimate is the reference."""
    billable = job.total_paise if job.total_paise > 0 else job.estimate_paise
    return billable - job_paid_paise(job)


def record_payment(
    *,
    shop,
    actor,
    job: Job,
    mode: str,
    amount_paise: int,
    reference: str = "",
    idempotency_key,
    notes: str = "",
    request=None,
    allow_exceed_balance: bool = False,
) -> Payment:
    """
    Records an incoming payment against a job.
    Runs inside a transaction with select_for_update on the job.
    """
    if isinstance(idempotency_key, str):
        idempotency_key = uuid.UUID(idempotency_key)

    with transaction.atomic():
        locked_job = Job.objects.select_for_update().get(id=job.id, shop=shop)

        # Idempotency safety check
        existing = Payment.objects.filter(shop=shop, idempotency_key=idempotency_key).first()
        if existing:
            return existing

        if not allow_exceed_balance:
            balance = job_balance_paise(locked_job)
            if amount_paise > balance:
                raise DomainError(
                    "Payment amount exceeds outstanding balance.",
                    code="payment.exceeds_balance",
                    fields={"amount_paise": ["Payment amount exceeds outstanding balance."]},
                )

        issued_invoice = (
            locked_job.invoices.filter(status="issued", deleted_at__isnull=True).exclude(kind="credit_note").first()
        )
        open_session = _resolve_register_session(shop=shop, mode=mode)

        payment = Payment.objects.create(
            shop=shop,
            job=locked_job,
            invoice=issued_invoice,
            customer=locked_job.customer,
            direction=Payment.Direction.IN,
            mode=mode,
            amount_paise=amount_paise,
            reference=reference or "",
            received_by=actor,
            received_at=timezone.now(),
            register_session=open_session,
            idempotency_key=idempotency_key,
            notes=notes or "",
        )

        if issued_invoice:
            inn = (
                issued_invoice.payments.filter(direction=Payment.Direction.IN).aggregate(Sum("amount_paise"))[
                    "amount_paise__sum"
                ]
                or 0
            )
            out = (
                issued_invoice.payments.filter(direction=Payment.Direction.OUT).aggregate(Sum("amount_paise"))[
                    "amount_paise__sum"
                ]
                or 0
            )
            issued_invoice.amount_paid_paise = max(0, inn - out)
            issued_invoice.save(update_fields=["amount_paid_paise", "updated_at", "version"])

        record_audit(
            action="payment.recorded",
            entity=payment,
            actor=actor,
            shop=shop,
            request=request,
            after=snapshot(payment, ("amount_paise", "mode", "direction", "reference")),
        )
        return payment


def record_sale_payment(
    *,
    shop,
    actor,
    sale,
    mode: str,
    amount_paise: int,
    reference: str = "",
    idempotency_key,
    notes: str = "",
    request=None,
) -> Payment:
    """
    Records an incoming payment against a POS Sale (e.g. udhaar collection).
    Runs inside a transaction with select_for_update on the sale.
    """
    from apps.pos.models import Sale
    from apps.pos.services import sale_balance_paise

    if isinstance(idempotency_key, str):
        idempotency_key = uuid.UUID(idempotency_key)

    with transaction.atomic():
        locked_sale = Sale.objects.select_for_update().get(id=sale.id, shop=shop)

        existing = Payment.objects.filter(shop=shop, idempotency_key=idempotency_key).first()
        if existing:
            return existing

        balance = sale_balance_paise(locked_sale)
        if amount_paise > balance:
            raise DomainError(
                "Payment amount exceeds outstanding balance.",
                code="payment.exceeds_balance",
                fields={"amount_paise": ["Payment amount exceeds outstanding balance."]},
            )

        issued_invoice = (
            locked_sale.invoices.filter(status="issued", deleted_at__isnull=True).exclude(kind="credit_note").first()
        )
        open_session = _resolve_register_session(shop=shop, mode=mode)

        payment = Payment.objects.create(
            shop=shop,
            sale=locked_sale,
            invoice=issued_invoice,
            customer=locked_sale.customer,
            direction=Payment.Direction.IN,
            mode=mode,
            amount_paise=amount_paise,
            reference=reference or "",
            received_by=actor,
            received_at=timezone.now(),
            register_session=open_session,
            idempotency_key=idempotency_key,
            notes=notes or "",
        )

        if issued_invoice:
            inn = (
                issued_invoice.payments.filter(direction=Payment.Direction.IN).aggregate(Sum("amount_paise"))[
                    "amount_paise__sum"
                ]
                or 0
            )
            out = (
                issued_invoice.payments.filter(direction=Payment.Direction.OUT).aggregate(Sum("amount_paise"))[
                    "amount_paise__sum"
                ]
                or 0
            )
            issued_invoice.amount_paid_paise = max(0, inn - out)
            issued_invoice.save(update_fields=["amount_paid_paise", "updated_at", "version"])

        record_audit(
            action="payment.recorded",
            entity=payment,
            actor=actor,
            shop=shop,
            request=request,
            after=snapshot(payment, ("amount_paise", "mode", "direction", "reference", "sale_id")),
        )
        return payment


def record_customer_payment(
    *,
    shop,
    actor,
    customer,
    mode: str,
    amount_paise: int,
    reference: str = "",
    idempotency_key,
    notes: str = "",
    request=None,
) -> Payment:
    """
    Records an incoming customer-level payment (job=None, customer set).
    Runs inside a transaction, linking to the open register session and enforcing
    require_open_register_for_cash.
    """
    if isinstance(idempotency_key, str):
        idempotency_key = uuid.UUID(idempotency_key)

    with transaction.atomic():
        existing = Payment.objects.filter(shop=shop, idempotency_key=idempotency_key).first()
        if existing:
            return existing

        open_session = _resolve_register_session(shop=shop, mode=mode)

        payment = Payment.objects.create(
            shop=shop,
            job=None,
            invoice=None,
            customer=customer,
            direction=Payment.Direction.IN,
            mode=mode,
            amount_paise=amount_paise,
            reference=reference or "",
            received_by=actor,
            received_at=timezone.now(),
            register_session=open_session,
            idempotency_key=idempotency_key,
            notes=notes or "",
        )

        record_audit(
            action="payment.recorded",
            entity=payment,
            actor=actor,
            shop=shop,
            request=request,
            after=snapshot(payment, ("amount_paise", "mode", "direction", "reference", "customer_id")),
        )
        return payment


def refund_payment(
    *,
    payment: Payment,
    actor,
    amount_paise: int,
    reason: str,
    idempotency_key,
    request=None,
) -> Payment:
    """
    Issues a partial or full refund for a previous payment.
    """
    if isinstance(idempotency_key, str):
        idempotency_key = uuid.UUID(idempotency_key)

    with transaction.atomic():
        existing = Payment.objects.filter(shop=payment.shop, idempotency_key=idempotency_key).first()
        if existing:
            return existing

        if payment.direction != Payment.Direction.IN:
            raise DomainError(
                "Cannot refund a refund payment.",
                code="payment.cannot_refund_refund",
            )

        locked_payment = Payment.objects.select_for_update().get(id=payment.id)
        open_session = _resolve_register_session(shop=locked_payment.shop, mode=locked_payment.mode)

        already_refunded = (
            Payment.objects.filter(
                refunds_payment=locked_payment,
                direction=Payment.Direction.OUT,
                deleted_at__isnull=True,
            ).aggregate(s=Sum("amount_paise"))["s"]
            or 0
        )

        refundable = locked_payment.amount_paise - already_refunded
        if amount_paise > refundable:
            raise DomainError(
                "Refund amount exceeds remaining refundable amount.",
                code="payment.refund_exceeds_paid",
                fields={"amount_paise": ["Refund amount exceeds remaining refundable amount."]},
            )

        refund = Payment.objects.create(
            shop=locked_payment.shop,
            job=locked_payment.job,
            invoice=locked_payment.invoice,
            customer=locked_payment.customer,
            direction=Payment.Direction.OUT,
            mode=locked_payment.mode,
            amount_paise=amount_paise,
            reference=locked_payment.reference,
            received_by=actor,
            received_at=timezone.now(),
            refunds_payment=locked_payment,
            register_session=open_session,
            idempotency_key=idempotency_key,
            notes=reason or "",
        )

        if locked_payment.invoice:
            inv = locked_payment.invoice
            inn = (
                inv.payments.filter(direction=Payment.Direction.IN).aggregate(Sum("amount_paise"))["amount_paise__sum"]
                or 0
            )
            out = (
                inv.payments.filter(direction=Payment.Direction.OUT).aggregate(Sum("amount_paise"))["amount_paise__sum"]
                or 0
            )
            inv.amount_paid_paise = max(0, inn - out)
            inv.save(update_fields=["amount_paid_paise", "updated_at", "version"])

        record_audit(
            action="payment.refunded",
            entity=refund,
            actor=actor,
            shop=locked_payment.shop,
            request=request,
            after=snapshot(refund, ("amount_paise", "mode", "direction", "notes")),
        )
        return refund


def record_advance(
    *,
    shop,
    actor,
    job: Job,
    amount_paise: int,
    mode: str,
    idempotency_key=None,
    reference: str = "",
    request=None,
) -> Payment | None:
    """Helper used during job creation when advance_paise > 0."""
    if amount_paise <= 0:
        return None
    if idempotency_key is None:
        idempotency_key = uuid.uuid4()
    return record_payment(
        shop=shop,
        actor=actor,
        job=job,
        mode=mode,
        amount_paise=amount_paise,
        reference=reference,
        idempotency_key=idempotency_key,
        notes="Advance payment at intake",
        request=request,
        allow_exceed_balance=True,
    )
