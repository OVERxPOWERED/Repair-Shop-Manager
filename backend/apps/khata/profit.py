"""Live profit, earned revenue, parts cost, expenses, money in, and udhaar summaries for Khata."""

import datetime

from django.db.models import (
    BigIntegerField,
    Case,
    Count,
    DecimalField,
    F,
    OuterRef,
    Q,
    Subquery,
    Sum,
    Value,
    When,
)
from django.db.models.functions import Cast, Coalesce, Greatest, Round, TruncDate

from apps.billing.models import Invoice, Payment
from apps.core.time import IST
from apps.jobs.models import Job, JobStatus
from apps.khata.models import Expense
from apps.pos.models import Sale, SaleLine, SaleReturn, SaleReturnLine

ZERO_BIG = Value(0, output_field=BigIntegerField())


def _ist_bounds_utc(start_date: datetime.date, end_date: datetime.date) -> tuple[datetime.datetime, datetime.datetime]:
    """Return [start_utc, end_exclusive_utc) covering IST dates [start_date, end_date] inclusive."""
    start_dt = datetime.datetime.combine(start_date, datetime.time.min, tzinfo=IST).astimezone(datetime.UTC)
    end_exclusive_dt = datetime.datetime.combine(
        end_date + datetime.timedelta(days=1), datetime.time.min, tzinfo=IST
    ).astimezone(datetime.UTC)
    return start_dt, end_exclusive_dt


def _job_billable_expr():
    return Case(
        When(total_paise__gt=0, then=F("total_paise")),
        default=F("estimate_paise"),
        output_field=BigIntegerField(),
    )


def _job_earned_expr(shop):
    issued_inv_taxable_sub = (
        Invoice.objects.filter(
            shop=shop,
            job=OuterRef("pk"),
            status=Invoice.Status.ISSUED,
            deleted_at__isnull=True,
        )
        .exclude(kind=Invoice.Kind.CREDIT_NOTE)
        .order_by("-issued_at", "-created_at")
        .values("taxable_paise")[:1]
    )
    return Coalesce(
        Subquery(issued_inv_taxable_sub, output_field=BigIntegerField()),
        _job_billable_expr(),
        output_field=BigIntegerField(),
    )


def _sale_return_value_expr():
    return Case(
        When(
            credit_note__isnull=False,
            credit_note__deleted_at__isnull=True,
            then=F("credit_note__taxable_paise"),
        ),
        When(
            Q(sale__cgst_paise=0) & Q(sale__sgst_paise=0) & Q(sale__igst_paise=0),
            then=F("returned_value_paise"),
        ),
        default=ZERO_BIG,
        output_field=BigIntegerField(),
    )


def _sale_line_cost_expr(cost_field: str, qty_field: str):
    return Cast(
        Round(Cast(F(cost_field), DecimalField(max_digits=20, decimal_places=3)) * F(qty_field)),
        output_field=BigIntegerField(),
    )


def _uninvoiced_gst_return_line_expr():
    return Case(
        When(
            Q(sale_return__credit_note__isnull=True)
            & (
                Q(sale_return__sale__cgst_paise__gt=0)
                | Q(sale_return__sale__sgst_paise__gt=0)
                | Q(sale_return__sale__igst_paise__gt=0)
            ),
            then=Cast(
                Round(
                    Cast(F("sale_line__taxable_paise"), DecimalField(max_digits=20, decimal_places=3))
                    * F("quantity")
                    / F("sale_line__quantity")
                ),
                output_field=BigIntegerField(),
            ),
        ),
        default=ZERO_BIG,
        output_field=BigIntegerField(),
    )


def _daily_breakdown(
    shop,
    start_date: datetime.date,
    end_date: datetime.date,
    start_dt: datetime.datetime,
    end_exclusive_dt: datetime.datetime,
) -> list[dict]:
    """Return [{date, earned, profit, money_in}] for every day in [start_date, end_date] using IST GROUP BY."""
    by_day: dict[datetime.date, dict[str, int]] = {}
    cur = start_date
    while cur <= end_date:
        by_day[cur] = {
            "earned_jobs": 0,
            "earned_sales": 0,
            "returns": 0,
            "parts_cost_jobs": 0,
            "parts_cost_sales": 0,
            "expenses": 0,
            "money_in": 0,
        }
        cur += datetime.timedelta(days=1)

    job_earned = _job_earned_expr(shop)
    job_rows = (
        Job.objects.filter(
            shop=shop,
            status=JobStatus.DELIVERED,
            delivered_at__gte=start_dt,
            delivered_at__lt=end_exclusive_dt,
            deleted_at__isnull=True,
        )
        .annotate(d=TruncDate("delivered_at", tzinfo=IST))
        .values("d")
        .annotate(
            earned=Coalesce(Sum(job_earned, output_field=BigIntegerField()), ZERO_BIG),
            cost=Coalesce(Sum("cost_paise", output_field=BigIntegerField()), ZERO_BIG),
        )
    )
    for row in job_rows:
        slot = by_day.get(row["d"])
        if slot is not None:
            slot["earned_jobs"] += int(row["earned"] or 0)
            slot["parts_cost_jobs"] += int(row["cost"] or 0)

    sale_rows = (
        Sale.objects.filter(
            shop=shop,
            sold_at__gte=start_dt,
            sold_at__lt=end_exclusive_dt,
            deleted_at__isnull=True,
        )
        .annotate(d=TruncDate("sold_at", tzinfo=IST))
        .values("d")
        .annotate(earned=Coalesce(Sum("taxable_paise", output_field=BigIntegerField()), ZERO_BIG))
    )
    for row in sale_rows:
        slot = by_day.get(row["d"])
        if slot is not None:
            slot["earned_sales"] += int(row["earned"] or 0)

    sale_line_rows = (
        SaleLine.objects.filter(
            shop=shop,
            sale__sold_at__gte=start_dt,
            sale__sold_at__lt=end_exclusive_dt,
            sale__deleted_at__isnull=True,
            deleted_at__isnull=True,
        )
        .annotate(d=TruncDate("sale__sold_at", tzinfo=IST))
        .values("d")
        .annotate(cost=Coalesce(Sum(_sale_line_cost_expr("unit_cost_paise", "quantity")), ZERO_BIG))
    )
    for row in sale_line_rows:
        slot = by_day.get(row["d"])
        if slot is not None:
            slot["parts_cost_sales"] += int(row["cost"] or 0)

    ret_rows = (
        SaleReturn.objects.filter(
            shop=shop,
            created_at__gte=start_dt,
            created_at__lt=end_exclusive_dt,
            sale__deleted_at__isnull=True,
            deleted_at__isnull=True,
        )
        .annotate(d=TruncDate("created_at", tzinfo=IST))
        .values("d")
        .annotate(ret=Coalesce(Sum(_sale_return_value_expr(), output_field=BigIntegerField()), ZERO_BIG))
    )
    for row in ret_rows:
        slot = by_day.get(row["d"])
        if slot is not None:
            slot["returns"] += int(row["ret"] or 0)

    ret_line_rows = (
        SaleReturnLine.objects.filter(
            shop=shop,
            sale_return__created_at__gte=start_dt,
            sale_return__created_at__lt=end_exclusive_dt,
            sale_return__deleted_at__isnull=True,
            sale_return__sale__deleted_at__isnull=True,
            deleted_at__isnull=True,
        )
        .annotate(d=TruncDate("sale_return__created_at", tzinfo=IST))
        .values("d")
        .annotate(
            cost=Coalesce(Sum(_sale_line_cost_expr("sale_line__unit_cost_paise", "quantity")), ZERO_BIG),
            uninv_ret=Coalesce(Sum(_uninvoiced_gst_return_line_expr(), output_field=BigIntegerField()), ZERO_BIG),
        )
    )
    for row in ret_line_rows:
        slot = by_day.get(row["d"])
        if slot is not None:
            slot["parts_cost_sales"] -= int(row["cost"] or 0)
            slot["returns"] += int(row["uninv_ret"] or 0)

    exp_rows = (
        Expense.objects.filter(
            shop=shop,
            expense_date__gte=start_date,
            expense_date__lte=end_date,
            deleted_at__isnull=True,
        )
        .exclude(category__code="parts_purchase")
        .values("expense_date")
        .annotate(total=Coalesce(Sum("amount_paise", output_field=BigIntegerField()), ZERO_BIG))
    )
    for row in exp_rows:
        slot = by_day.get(row["expense_date"])
        if slot is not None:
            slot["expenses"] += int(row["total"] or 0)

    pay_rows = (
        Payment.objects.filter(
            shop=shop,
            received_at__gte=start_dt,
            received_at__lt=end_exclusive_dt,
            deleted_at__isnull=True,
        )
        .annotate(d=TruncDate("received_at", tzinfo=IST))
        .values("d", "direction")
        .annotate(total=Coalesce(Sum("amount_paise", output_field=BigIntegerField()), ZERO_BIG))
    )
    for row in pay_rows:
        slot = by_day.get(row["d"])
        if slot is not None:
            amt = int(row["total"] or 0)
            slot["money_in"] += amt if row["direction"] == Payment.Direction.IN else -amt

    daily = []
    for day_date, s in by_day.items():
        earned = s["earned_jobs"] + s["earned_sales"] - s["returns"]
        parts_cost = s["parts_cost_jobs"] + s["parts_cost_sales"]
        profit = earned - parts_cost - s["expenses"]
        daily.append(
            {
                "date": day_date.isoformat(),
                "earned": earned,
                "profit": profit,
                "money_in": s["money_in"],
            }
        )
    return daily


def period_summary(
    shop,
    start_date: datetime.date,
    end_date: datetime.date,
    *,
    include_daily: bool = False,
) -> dict:
    """
    Compute live Khata summary in integer paise for inclusive IST dates [start_date, end_date].
    Uses a fixed number of SQL aggregate queries (no per-job or per-sale loops).
    """
    start_dt, end_exclusive_dt = _ist_bounds_utc(start_date, end_date)

    # 1. Delivered jobs: earned (ex-GST when invoiced), parts cost, count, and today's udhaar balance.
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
    billable_expr = _job_billable_expr()
    job_paid_today_expr = Coalesce(Subquery(per_job_in_sub, output_field=BigIntegerField()), ZERO_BIG) - Coalesce(
        Subquery(per_job_out_sub, output_field=BigIntegerField()), ZERO_BIG
    )
    job_udhaar_expr = Greatest(billable_expr - job_paid_today_expr, ZERO_BIG, output_field=BigIntegerField())

    jobs_agg = Job.objects.filter(
        shop=shop,
        status=JobStatus.DELIVERED,
        delivered_at__gte=start_dt,
        delivered_at__lt=end_exclusive_dt,
        deleted_at__isnull=True,
    ).aggregate(
        earned_jobs=Coalesce(Sum(_job_earned_expr(shop), output_field=BigIntegerField()), ZERO_BIG),
        parts_cost_jobs=Coalesce(Sum("cost_paise", output_field=BigIntegerField()), ZERO_BIG),
        jobs_delivered=Count("id"),
        job_udhaar=Coalesce(Sum(job_udhaar_expr, output_field=BigIntegerField()), ZERO_BIG),
    )

    # 2. Jobs received count in period.
    jobs_received = Job.objects.filter(
        shop=shop,
        received_at__gte=start_dt,
        received_at__lt=end_exclusive_dt,
        deleted_at__isnull=True,
    ).count()

    # 3. Completed sales (including ones later returned) in period: taxable earned, count, today's udhaar balance.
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
    sale_udhaar_expr = Greatest(
        F("total_paise")
        - Coalesce(Subquery(per_sale_ret_sub, output_field=BigIntegerField()), ZERO_BIG)
        - (
            Coalesce(Subquery(per_sale_in_sub, output_field=BigIntegerField()), ZERO_BIG)
            - Coalesce(Subquery(per_sale_out_sub, output_field=BigIntegerField()), ZERO_BIG)
        ),
        ZERO_BIG,
        output_field=BigIntegerField(),
    )
    sales_agg = Sale.objects.filter(
        shop=shop,
        sold_at__gte=start_dt,
        sold_at__lt=end_exclusive_dt,
        deleted_at__isnull=True,
    ).aggregate(
        earned_sales=Coalesce(Sum("taxable_paise", output_field=BigIntegerField()), ZERO_BIG),
        sales_count=Count("id"),
        sale_udhaar=Coalesce(Sum(sale_udhaar_expr, output_field=BigIntegerField()), ZERO_BIG),
    )

    # 4. Cost of sold items for sales in period.
    sale_lines_agg = SaleLine.objects.filter(
        shop=shop,
        sale__sold_at__gte=start_dt,
        sale__sold_at__lt=end_exclusive_dt,
        sale__deleted_at__isnull=True,
        deleted_at__isnull=True,
    ).aggregate(cost=Coalesce(Sum(_sale_line_cost_expr("unit_cost_paise", "quantity")), ZERO_BIG))

    # 5. Sale returns by return date (ex-GST where invoiced / credit note issued).
    returns_agg = SaleReturn.objects.filter(
        shop=shop,
        created_at__gte=start_dt,
        created_at__lt=end_exclusive_dt,
        sale__deleted_at__isnull=True,
        deleted_at__isnull=True,
    ).aggregate(returns=Coalesce(Sum(_sale_return_value_expr(), output_field=BigIntegerField()), ZERO_BIG))

    # 6. Returned line costs (and uninvoiced-GST return ex-GST value if any).
    ret_lines_agg = SaleReturnLine.objects.filter(
        shop=shop,
        sale_return__created_at__gte=start_dt,
        sale_return__created_at__lt=end_exclusive_dt,
        sale_return__deleted_at__isnull=True,
        sale_return__sale__deleted_at__isnull=True,
        deleted_at__isnull=True,
    ).aggregate(
        cost=Coalesce(Sum(_sale_line_cost_expr("sale_line__unit_cost_paise", "quantity")), ZERO_BIG),
        uninv_ret=Coalesce(Sum(_uninvoiced_gst_return_line_expr(), output_field=BigIntegerField()), ZERO_BIG),
    )

    # 7. Expenses by category (parts_purchase excluded from expenses_total and reported separately).
    exp_rows = (
        Expense.objects.filter(
            shop=shop,
            expense_date__gte=start_date,
            expense_date__lte=end_date,
            deleted_at__isnull=True,
        )
        .values("category_id", "category__name", "category__code")
        .annotate(total=Coalesce(Sum("amount_paise", output_field=BigIntegerField()), ZERO_BIG))
        .order_by("-total", "category__name")
    )
    expenses_total = 0
    parts_purchases_total = 0
    expenses_by_category: list[dict] = []
    for row in exp_rows:
        amt = int(row["total"] or 0)
        if row["category__code"] == "parts_purchase":
            parts_purchases_total += amt
        else:
            expenses_total += amt
            expenses_by_category.append(
                {
                    "category_id": str(row["category_id"]),
                    "name": row["category__name"],
                    "code": row["category__code"],
                    "amount": amt,
                }
            )

    # 8. Money in (payments IN minus OUT by received_at IST, all sources).
    pay_rows = (
        Payment.objects.filter(
            shop=shop,
            received_at__gte=start_dt,
            received_at__lt=end_exclusive_dt,
            deleted_at__isnull=True,
        )
        .values("mode", "direction")
        .annotate(total=Coalesce(Sum("amount_paise", output_field=BigIntegerField()), ZERO_BIG))
    )
    money_in = {"cash": 0, "upi": 0, "card": 0, "bank": 0, "total": 0}
    for row in pay_rows:
        amt = int(row["total"] or 0)
        signed = amt if row["direction"] == Payment.Direction.IN else -amt
        mode = row["mode"]
        if mode in money_in:
            money_in[mode] += signed
        money_in["total"] += signed

    earned_jobs = int(jobs_agg["earned_jobs"] or 0)
    earned_sales = int(sales_agg["earned_sales"] or 0)
    returns = int(returns_agg["returns"] or 0) + int(ret_lines_agg["uninv_ret"] or 0)
    earned_total = earned_jobs + earned_sales - returns

    parts_cost_jobs = int(jobs_agg["parts_cost_jobs"] or 0)
    parts_cost_sales = int(sale_lines_agg["cost"] or 0) - int(ret_lines_agg["cost"] or 0)
    parts_cost_total = parts_cost_jobs + parts_cost_sales

    profit = earned_total - parts_cost_total - expenses_total
    udhaar_given = int(jobs_agg["job_udhaar"] or 0) + int(sales_agg["sale_udhaar"] or 0)

    result = {
        "earned_jobs": earned_jobs,
        "earned_sales": earned_sales,
        "returns": returns,
        "earned_total": earned_total,
        "parts_cost_jobs": parts_cost_jobs,
        "parts_cost_sales": parts_cost_sales,
        "parts_cost_total": parts_cost_total,
        "expenses_total": expenses_total,
        "expenses_by_category": expenses_by_category,
        "parts_purchases_total": parts_purchases_total,
        "profit": profit,
        "money_in": money_in,
        "udhaar_given": udhaar_given,
        "jobs_received": int(jobs_received),
        "jobs_delivered": int(jobs_agg["jobs_delivered"] or 0),
        "sales_count": int(sales_agg["sales_count"] or 0),
    }

    if include_daily:
        result["daily"] = _daily_breakdown(shop, start_date, end_date, start_dt, end_exclusive_dt)

    return result
