import datetime
import uuid

from django.db import transaction
from django.db.models import (
    BigIntegerField,
    Case,
    Count,
    DateField,
    F,
    IntegerField,
    OuterRef,
    Q,
    Subquery,
    Sum,
    Value,
    When,
)
from django.db.models.functions import Coalesce, Least, TruncDate

from apps.audit.services import record_audit, snapshot
from apps.billing.models import Payment
from apps.billing.payments import job_balance_paise, record_customer_payment, record_payment, record_sale_payment
from apps.core.api.errors import DomainError
from apps.core.time import IST, today_ist
from apps.customers.models import Customer
from apps.jobs.models import Job, JobStatus
from apps.jobs.state_machine import TERMINAL
from apps.khata.models import CustomerLedgerEntry
from apps.pos.models import Sale, SaleReturn
from apps.pos.services import sale_balance_paise

LEDGER_ENTRY_AUDIT_FIELDS = ("customer_id", "kind", "amount_paise", "reason", "entry_date")


def customer_balance_paise(customer: Customer) -> int:
    """
    Authoritative customer udhaar balance in integer paise:
      Σ job dues (delivered, non-cancelled, non-deleted jobs; signed)
      + Σ sale dues ((total - Σ returned_value) - (Σ sale payments IN - OUT))
      + Σ manual CustomerLedgerEntry rows
      - Σ customer-level payments IN (job is null, sale is null)
      + Σ customer-level payments OUT (refunds, job is null, sale is null)
    """
    shop = customer.shop

    billable_agg = Job.objects.filter(
        shop=shop,
        customer=customer,
        status=JobStatus.DELIVERED,
        deleted_at__isnull=True,
    ).aggregate(
        total=Sum(
            Case(
                When(total_paise__gt=0, then=F("total_paise")),
                default=F("estimate_paise"),
                output_field=BigIntegerField(),
            ),
            output_field=BigIntegerField(),
        )
    )
    job_billable = billable_agg["total"] or 0

    job_pay_agg = Payment.objects.filter(
        shop=shop,
        job__customer=customer,
        job__status=JobStatus.DELIVERED,
        job__deleted_at__isnull=True,
        deleted_at__isnull=True,
    ).aggregate(
        inn=Sum("amount_paise", filter=Q(direction=Payment.Direction.IN), output_field=BigIntegerField()),
        out=Sum("amount_paise", filter=Q(direction=Payment.Direction.OUT), output_field=BigIntegerField()),
    )
    job_paid = (job_pay_agg["inn"] or 0) - (job_pay_agg["out"] or 0)

    sale_total_agg = Sale.objects.filter(
        shop=shop,
        customer=customer,
        deleted_at__isnull=True,
    ).aggregate(total=Sum("total_paise", output_field=BigIntegerField()))
    sale_total = sale_total_agg["total"] or 0

    sale_ret_agg = SaleReturn.objects.filter(
        shop=shop,
        sale__customer=customer,
        sale__deleted_at__isnull=True,
        deleted_at__isnull=True,
    ).aggregate(total=Sum("returned_value_paise", output_field=BigIntegerField()))
    sale_returned = sale_ret_agg["total"] or 0

    sale_pay_agg = Payment.objects.filter(
        shop=shop,
        sale__customer=customer,
        sale__deleted_at__isnull=True,
        deleted_at__isnull=True,
    ).aggregate(
        inn=Sum("amount_paise", filter=Q(direction=Payment.Direction.IN), output_field=BigIntegerField()),
        out=Sum("amount_paise", filter=Q(direction=Payment.Direction.OUT), output_field=BigIntegerField()),
    )
    sale_paid = (sale_pay_agg["inn"] or 0) - (sale_pay_agg["out"] or 0)

    manual_agg = CustomerLedgerEntry.objects.filter(
        shop=shop,
        customer=customer,
        deleted_at__isnull=True,
    ).aggregate(total=Sum("amount_paise", output_field=BigIntegerField()))
    manual_total = manual_agg["total"] or 0

    cust_pay_agg = Payment.objects.filter(
        shop=shop,
        customer=customer,
        job__isnull=True,
        sale__isnull=True,
        deleted_at__isnull=True,
    ).aggregate(
        inn=Sum("amount_paise", filter=Q(direction=Payment.Direction.IN), output_field=BigIntegerField()),
        out=Sum("amount_paise", filter=Q(direction=Payment.Direction.OUT), output_field=BigIntegerField()),
    )
    cust_paid = (cust_pay_agg["inn"] or 0) - (cust_pay_agg["out"] or 0)

    return int((job_billable - job_paid) + (sale_total - sale_returned - sale_paid) + manual_total - cust_paid)


def annotate_customer_balances(qs, shop, *, include_dues_meta: bool = False):
    """
    Annotate a Customer queryset with `balance_paise` (and optionally `oldest_due_date`
    and `open_jobs_count`) purely via SQL subqueries so there is no N+1 query loop.
    """
    zero_big = Value(0, output_field=BigIntegerField())
    zero_int = Value(0, output_field=IntegerField())

    billable_expr = Case(
        When(total_paise__gt=0, then=F("total_paise")),
        default=F("estimate_paise"),
        output_field=BigIntegerField(),
    )

    job_billable_sub = (
        Job.objects.filter(
            shop=shop,
            customer=OuterRef("pk"),
            status=JobStatus.DELIVERED,
            deleted_at__isnull=True,
        )
        .values("customer")
        .annotate(total=Sum(billable_expr, output_field=BigIntegerField()))
        .values("total")
    )

    job_net_paid_sub = (
        Payment.objects.filter(
            shop=shop,
            job__customer=OuterRef("pk"),
            job__status=JobStatus.DELIVERED,
            job__deleted_at__isnull=True,
            deleted_at__isnull=True,
        )
        .values("job__customer")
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

    sale_total_sub = (
        Sale.objects.filter(
            shop=shop,
            customer=OuterRef("pk"),
            deleted_at__isnull=True,
        )
        .values("customer")
        .annotate(total=Sum("total_paise", output_field=BigIntegerField()))
        .values("total")
    )

    sale_returned_sub = (
        SaleReturn.objects.filter(
            shop=shop,
            sale__customer=OuterRef("pk"),
            sale__deleted_at__isnull=True,
            deleted_at__isnull=True,
        )
        .values("sale__customer")
        .annotate(total=Sum("returned_value_paise", output_field=BigIntegerField()))
        .values("total")
    )

    sale_net_paid_sub = (
        Payment.objects.filter(
            shop=shop,
            sale__customer=OuterRef("pk"),
            sale__deleted_at__isnull=True,
            deleted_at__isnull=True,
        )
        .values("sale__customer")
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

    manual_entries_sub = (
        CustomerLedgerEntry.objects.filter(
            shop=shop,
            customer=OuterRef("pk"),
            deleted_at__isnull=True,
        )
        .values("customer")
        .annotate(total=Sum("amount_paise", output_field=BigIntegerField()))
        .values("total")
    )

    cust_payments_net_sub = (
        Payment.objects.filter(
            shop=shop,
            customer=OuterRef("pk"),
            job__isnull=True,
            sale__isnull=True,
            deleted_at__isnull=True,
        )
        .values("customer")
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

    qs = qs.annotate(
        balance_paise=(
            Coalesce(Subquery(job_billable_sub, output_field=BigIntegerField()), zero_big)
            - Coalesce(Subquery(job_net_paid_sub, output_field=BigIntegerField()), zero_big)
            + Coalesce(Subquery(sale_total_sub, output_field=BigIntegerField()), zero_big)
            - Coalesce(Subquery(sale_returned_sub, output_field=BigIntegerField()), zero_big)
            - Coalesce(Subquery(sale_net_paid_sub, output_field=BigIntegerField()), zero_big)
            + Coalesce(Subquery(manual_entries_sub, output_field=BigIntegerField()), zero_big)
            - Coalesce(Subquery(cust_payments_net_sub, output_field=BigIntegerField()), zero_big)
        )
    )

    if include_dues_meta:
        per_job_in_sub = (
            Payment.objects.filter(
                shop=shop,
                job=OuterRef("pk"),
                direction=Payment.Direction.IN,
                deleted_at__isnull=True,
            )
            .values("job")
            .annotate(total=Sum("amount_paise", output_field=BigIntegerField()))
            .values("total")
        )
        per_job_out_sub = (
            Payment.objects.filter(
                shop=shop,
                job=OuterRef("pk"),
                direction=Payment.Direction.OUT,
                deleted_at__isnull=True,
            )
            .values("job")
            .annotate(total=Sum("amount_paise", output_field=BigIntegerField()))
            .values("total")
        )
        oldest_due_job_sub = (
            Job.objects.filter(
                shop=shop,
                customer=OuterRef("pk"),
                status=JobStatus.DELIVERED,
                deleted_at__isnull=True,
            )
            .annotate(
                paid=Coalesce(Subquery(per_job_in_sub, output_field=BigIntegerField()), zero_big)
                - Coalesce(Subquery(per_job_out_sub, output_field=BigIntegerField()), zero_big),
                billable=billable_expr,
            )
            .filter(billable__gt=F("paid"))
            .annotate(delivery_date_ist=TruncDate(Coalesce("delivered_at", "created_at"), tzinfo=IST))
            .order_by("delivery_date_ist", "delivered_at", "created_at")
            .values("delivery_date_ist")[:1]
        )

        per_sale_ret_sub = (
            SaleReturn.objects.filter(
                shop=shop,
                sale=OuterRef("pk"),
                deleted_at__isnull=True,
            )
            .values("sale")
            .annotate(total=Sum("returned_value_paise", output_field=BigIntegerField()))
            .values("total")
        )
        per_sale_in_sub = (
            Payment.objects.filter(
                shop=shop,
                sale=OuterRef("pk"),
                direction=Payment.Direction.IN,
                deleted_at__isnull=True,
            )
            .values("sale")
            .annotate(total=Sum("amount_paise", output_field=BigIntegerField()))
            .values("total")
        )
        per_sale_out_sub = (
            Payment.objects.filter(
                shop=shop,
                sale=OuterRef("pk"),
                direction=Payment.Direction.OUT,
                deleted_at__isnull=True,
            )
            .values("sale")
            .annotate(total=Sum("amount_paise", output_field=BigIntegerField()))
            .values("total")
        )
        oldest_due_sale_sub = (
            Sale.objects.filter(
                shop=shop,
                customer=OuterRef("pk"),
                deleted_at__isnull=True,
            )
            .annotate(
                paid=Coalesce(Subquery(per_sale_in_sub, output_field=BigIntegerField()), zero_big)
                - Coalesce(Subquery(per_sale_out_sub, output_field=BigIntegerField()), zero_big),
                net_total=F("total_paise")
                - Coalesce(Subquery(per_sale_ret_sub, output_field=BigIntegerField()), zero_big),
            )
            .filter(net_total__gt=F("paid"))
            .annotate(sale_date_ist=TruncDate("sold_at", tzinfo=IST))
            .order_by("sale_date_ist", "sold_at")
            .values("sale_date_ist")[:1]
        )

        oldest_manual_entry_sub = (
            CustomerLedgerEntry.objects.filter(
                shop=shop,
                customer=OuterRef("pk"),
                deleted_at__isnull=True,
            )
            .order_by("entry_date", "created_at")
            .values("entry_date")[:1]
        )

        open_jobs_sub = (
            Job.objects.filter(
                shop=shop,
                customer=OuterRef("pk"),
                deleted_at__isnull=True,
            )
            .exclude(status__in=[s.value for s in TERMINAL])
            .values("customer")
            .annotate(cnt=Count("id"))
            .values("cnt")
        )

        qs = qs.annotate(
            oldest_due_date=Coalesce(
                Least(
                    Subquery(oldest_due_job_sub, output_field=DateField()),
                    Subquery(oldest_due_sale_sub, output_field=DateField()),
                ),
                Subquery(oldest_manual_entry_sub, output_field=DateField()),
                output_field=DateField(),
            ),
            open_jobs_count=Coalesce(Subquery(open_jobs_sub, output_field=IntegerField()), zero_int),
        )

    return qs


def collect_dues(
    *,
    shop,
    actor,
    customer: Customer,
    amount_paise: int,
    mode: str,
    reference: str = "",
    idempotency_key,
    request=None,
) -> dict:
    """
    Collect an udhaar payment from a customer:
    - Locks the customer row in a single transaction.
    - Allocates to delivered jobs with a positive balance, oldest delivery first,
      creating one Payment per job via record_payment().
    - Any remainder becomes one customer-level Payment (job=None, customer set).
    - Idempotent on idempotency_key.
    """
    if isinstance(amount_paise, bool) or not isinstance(amount_paise, int) or amount_paise <= 0:
        raise DomainError(
            "Amount must be greater than zero.",
            code="validation.failed",
            status=400,
            fields={"amount_paise": ["Amount must be greater than zero."]},
        )

    if isinstance(idempotency_key, str):
        idempotency_key = uuid.UUID(idempotency_key)

    with transaction.atomic():
        locked_customer = Customer.objects.select_for_update().get(id=customer.id, shop=shop)

        existing_first = Payment.objects.filter(shop=shop, idempotency_key=idempotency_key).first()
        if existing_first:
            if existing_first.customer_id != locked_customer.id:
                raise DomainError(
                    "This Idempotency-Key was already used for a different customer.",
                    code="idempotency.key_reused",
                    status=422,
                )
            replayed_payments = [existing_first]
            idx = 1
            while True:
                nxt = Payment.objects.filter(
                    shop=shop,
                    idempotency_key=uuid.uuid5(idempotency_key, f"collect:{idx}"),
                ).first()
                if nxt is None:
                    break
                replayed_payments.append(nxt)
                idx += 1
            return {
                "payments": replayed_payments,
                "balance_paise": customer_balance_paise(locked_customer),
                "replayed": True,
            }

        delivered_jobs = list(
            Job.objects.select_for_update()
            .filter(
                shop=shop,
                customer=locked_customer,
                status=JobStatus.DELIVERED,
                deleted_at__isnull=True,
            )
            .order_by(F("delivered_at").asc(nulls_last=True), "created_at", "job_no")
        )
        customer_sales = list(
            Sale.objects.select_for_update()
            .filter(
                shop=shop,
                customer=locked_customer,
                deleted_at__isnull=True,
            )
            .order_by("sold_at", "sale_no")
        )

        due_targets = []
        for job in delivered_jobs:
            due_targets.append((job.delivered_at or job.created_at, 0, job.job_no, "job", job))
        for sale in customer_sales:
            due_targets.append((sale.sold_at, 1, sale.sale_no, "sale", sale))
        due_targets.sort(key=lambda t: (t[0], t[1], t[2]))

        remaining = amount_paise
        slot = 0
        payments: list[Payment] = []

        for _, _, _, kind, target in due_targets:
            if remaining <= 0:
                break
            bal = job_balance_paise(target) if kind == "job" else sale_balance_paise(target)
            if bal <= 0:
                continue
            alloc = min(remaining, bal)
            sub_key = idempotency_key if slot == 0 else uuid.uuid5(idempotency_key, f"collect:{slot}")
            if kind == "job":
                p = record_payment(
                    shop=shop,
                    actor=actor,
                    job=target,
                    mode=mode,
                    amount_paise=alloc,
                    reference=reference or "",
                    idempotency_key=sub_key,
                    notes="Udhaar collection",
                    request=request,
                )
            else:
                p = record_sale_payment(
                    shop=shop,
                    actor=actor,
                    sale=target,
                    mode=mode,
                    amount_paise=alloc,
                    reference=reference or "",
                    idempotency_key=sub_key,
                    notes="Udhaar collection",
                    request=request,
                )
            payments.append(p)
            remaining -= alloc
            slot += 1

        if remaining > 0:
            sub_key = idempotency_key if slot == 0 else uuid.uuid5(idempotency_key, f"collect:{slot}")
            p = record_customer_payment(
                shop=shop,
                actor=actor,
                customer=locked_customer,
                mode=mode,
                amount_paise=remaining,
                reference=reference or "",
                idempotency_key=sub_key,
                notes="Udhaar collection",
                request=request,
            )
            payments.append(p)

        new_balance = customer_balance_paise(locked_customer)
        return {
            "payments": payments,
            "balance_paise": new_balance,
            "replayed": False,
        }


def add_ledger_entry(
    *,
    shop,
    actor,
    customer: Customer,
    kind: str,
    amount_paise: int,
    reason: str,
    entry_date: datetime.date | None = None,
    request=None,
) -> CustomerLedgerEntry:
    """Creates an append-only manual CustomerLedgerEntry and audits it."""
    if kind not in CustomerLedgerEntry.Kind.values:
        raise DomainError(
            "Invalid ledger entry kind.",
            code="validation.failed",
            status=400,
            fields={"kind": ["Invalid entry kind."]},
        )
    if isinstance(amount_paise, bool) or not isinstance(amount_paise, int) or amount_paise == 0:
        raise DomainError(
            "Amount must be non-zero.",
            code="validation.failed",
            status=400,
            fields={"amount_paise": ["Amount must be non-zero."]},
        )
    if kind == CustomerLedgerEntry.Kind.OPENING_BALANCE and amount_paise <= 0:
        raise DomainError(
            "Opening balance must be greater than zero.",
            code="validation.failed",
            status=400,
            fields={"amount_paise": ["Opening balance must be greater than zero."]},
        )
    clean_reason = (reason or "").strip()
    if not clean_reason:
        raise DomainError(
            "Reason is required.",
            code="validation.failed",
            status=400,
            fields={"reason": ["Reason is required."]},
        )

    entry = CustomerLedgerEntry.objects.create(
        shop=shop,
        customer=customer,
        kind=kind,
        amount_paise=amount_paise,
        reason=clean_reason,
        entry_date=entry_date or today_ist(),
        created_by=actor,
    )
    record_audit(
        action="customer_ledger_entry.created",
        entity=entry,
        actor=actor,
        shop=shop,
        request=request,
        after=snapshot(entry, LEDGER_ENTRY_AUDIT_FIELDS),
    )
    return entry


def build_customer_ledger(
    *,
    shop,
    customer: Customer,
    date_from: datetime.date | None = None,
    date_to: datetime.date | None = None,
) -> dict:
    """
    Build the chronological customer udhaar ledger with running balance:
    - Delivered, non-cancelled, non-deleted jobs (debit = billable amount)
    - Payments (for delivered jobs or customer-level; IN = credit/-, OUT refund = debit/+)
    - Manual CustomerLedgerEntry rows (opening_balance / adjustment)
    """
    events: list[dict] = []

    jobs = (
        Job.objects.filter(
            shop=shop,
            customer=customer,
            status=JobStatus.DELIVERED,
            deleted_at__isnull=True,
        )
        .select_related("device", "device__brand")
        .order_by("delivered_at", "created_at", "job_no")
    )
    for job in jobs:
        billable = job.total_paise if job.total_paise > 0 else job.estimate_paise
        ts = job.delivered_at or job.created_at
        d_ist = ts.astimezone(IST).date()
        device_label = ""
        if job.device:
            brand = job.device.brand.name if job.device.brand else (job.device.brand_text or "")
            device_label = f"{brand} {job.device.model}".strip()
        events.append(
            {
                "id": f"job:{job.id}",
                "kind": "job_delivered",
                "date": d_ist,
                "timestamp": ts,
                "amount_paise": int(billable),
                "description": f"Job #{job.job_no}" + (f" · {device_label}" if device_label else ""),
                "job_id": str(job.id),
                "job_no": job.job_no,
                "sale_id": None,
                "sale_no": None,
                "payment_id": None,
                "entry_id": None,
                "mode": None,
                "reference": "",
                "reason": "",
                "created_by_name": "",
                "_sort_rank": 0,
            }
        )

    sales = (
        Sale.objects.filter(
            shop=shop,
            customer=customer,
            deleted_at__isnull=True,
        )
        .select_related("sold_by")
        .order_by("sold_at", "sale_no")
    )
    for sale in sales:
        ts = sale.sold_at
        d_ist = ts.astimezone(IST).date()
        label = "Counter Sale" if sale.kind == Sale.Kind.COUNTER else "Quick Bill"
        events.append(
            {
                "id": f"sale:{sale.id}",
                "kind": "sale_completed",
                "date": d_ist,
                "timestamp": ts,
                "amount_paise": int(sale.total_paise),
                "description": f"{label} #{sale.sale_no}",
                "job_id": None,
                "job_no": None,
                "sale_id": str(sale.id),
                "sale_no": sale.sale_no,
                "payment_id": None,
                "entry_id": None,
                "mode": None,
                "reference": "",
                "reason": sale.note,
                "created_by_name": sale.sold_by.name if sale.sold_by and sale.sold_by.name else "",
                "_sort_rank": 0,
            }
        )

    sale_returns = (
        SaleReturn.objects.filter(
            shop=shop,
            sale__customer=customer,
            sale__deleted_at__isnull=True,
            deleted_at__isnull=True,
        )
        .select_related("sale", "created_by")
        .order_by("created_at")
    )
    for ret in sale_returns:
        ts = ret.created_at
        d_ist = ts.astimezone(IST).date()
        events.append(
            {
                "id": f"saleret:{ret.id}",
                "kind": "sale_return",
                "date": d_ist,
                "timestamp": ts,
                "amount_paise": -int(ret.returned_value_paise),
                "description": f"Return (Sale #{ret.sale.sale_no})",
                "job_id": None,
                "job_no": None,
                "sale_id": str(ret.sale_id),
                "sale_no": ret.sale.sale_no,
                "payment_id": None,
                "entry_id": None,
                "mode": None,
                "reference": "",
                "reason": ret.reason,
                "created_by_name": ret.created_by.name if ret.created_by and ret.created_by.name else "",
                "_sort_rank": 1,
            }
        )

    payments = (
        Payment.objects.filter(shop=shop, deleted_at__isnull=True)
        .filter(
            Q(job__isnull=True, sale__isnull=True, customer=customer)
            | Q(job__customer=customer, job__status=JobStatus.DELIVERED, job__deleted_at__isnull=True)
            | Q(sale__customer=customer, sale__deleted_at__isnull=True)
        )
        .select_related("job", "sale", "received_by")
        .order_by("received_at", "created_at")
    )
    for pay in payments:
        is_in = pay.direction == Payment.Direction.IN
        delta = -int(pay.amount_paise) if is_in else int(pay.amount_paise)
        ts = pay.received_at
        d_ist = ts.astimezone(IST).date()
        desc_prefix = "Payment" if is_in else "Refund"
        if pay.job:
            desc = f"{desc_prefix} (Job #{pay.job.job_no})"
        elif pay.sale:
            desc = f"{desc_prefix} (Sale #{pay.sale.sale_no})"
        else:
            desc = f"{desc_prefix} (Customer account)"
        events.append(
            {
                "id": f"pay:{pay.id}",
                "kind": "payment" if is_in else "refund",
                "date": d_ist,
                "timestamp": ts,
                "amount_paise": delta,
                "description": desc,
                "job_id": str(pay.job_id) if pay.job_id else None,
                "job_no": pay.job.job_no if pay.job else None,
                "sale_id": str(pay.sale_id) if pay.sale_id else None,
                "sale_no": pay.sale.sale_no if pay.sale else None,
                "payment_id": str(pay.id),
                "entry_id": None,
                "mode": pay.mode,
                "reference": pay.reference,
                "reason": pay.notes,
                "created_by_name": pay.received_by.name if pay.received_by and pay.received_by.name else "",
                "_sort_rank": 1,
            }
        )

    entries = (
        CustomerLedgerEntry.objects.filter(
            shop=shop,
            customer=customer,
            deleted_at__isnull=True,
        )
        .select_related("created_by")
        .order_by("entry_date", "created_at")
    )
    for entry in entries:
        d_ist = entry.entry_date
        if entry.created_at.astimezone(IST).date() == d_ist:
            ts = entry.created_at
        else:
            ts = datetime.datetime.combine(d_ist, datetime.time.min, tzinfo=IST).astimezone(datetime.UTC)
        events.append(
            {
                "id": f"entry:{entry.id}",
                "kind": entry.kind,
                "date": d_ist,
                "timestamp": ts,
                "amount_paise": int(entry.amount_paise),
                "description": entry.reason,
                "job_id": None,
                "job_no": None,
                "sale_id": None,
                "sale_no": None,
                "payment_id": None,
                "entry_id": str(entry.id),
                "mode": None,
                "reference": "",
                "reason": entry.reason,
                "created_by_name": entry.created_by.name if entry.created_by and entry.created_by.name else "",
                "_sort_rank": 2,
            }
        )

    events.sort(key=lambda ev: (ev["date"], ev["timestamp"], ev["_sort_rank"], ev["id"]))

    running = 0
    for ev in events:
        running += ev["amount_paise"]
        ev["running_balance_paise"] = running
        ev.pop("_sort_rank", None)

    closing_balance = running
    opening_period_balance = 0
    filtered = events
    if date_from is not None or date_to is not None:
        filtered = []
        found_in_period = False
        for ev in events:
            d = ev["date"]
            if date_from is not None and d < date_from:
                opening_period_balance = ev["running_balance_paise"]
                continue
            if date_to is not None and d > date_to:
                continue
            found_in_period = True
            filtered.append(ev)
        period_closing = filtered[-1]["running_balance_paise"] if found_in_period else opening_period_balance
    else:
        period_closing = closing_balance

    return {
        "balance_paise": closing_balance,
        "opening_balance_paise": opening_period_balance,
        "period_closing_balance_paise": period_closing,
        "items": filtered,
    }
