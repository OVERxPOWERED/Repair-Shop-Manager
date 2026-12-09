"""Idempotent job-to-stock synchronisation service (Phase 3D)."""

from decimal import Decimal

from django.db import transaction

from apps.inventory.models import StockMovement
from apps.inventory.stock import move_stock
from apps.jobs.models import Job, JobLineItem, JobStatus


@transaction.atomic
def sync_job_stock(job: Job, actor=None) -> list[dict]:
    """
    Reconcile stock movements for all stock-linked part lines on ``job``.

    Rules:
    - Open job (not delivered, no issued invoice): wanted deduction = 0 unless already deducted
      (e.g. reopened after delivery), in which case edits stay in step until cancelled/returned.
    - Delivered job or job with an issued non-credit-note invoice: wanted deduction = line.quantity.
    - Cancelled / returned_unrepaired job or soft-deleted / non-part line: wanted deduction = 0.
    - Difference vs ``line.stock_deducted_qty`` is moved via ``move_stock`` using the line's
      captured ``unit_cost_paise``.

    Returns a list of negative-stock warning dicts for any touched items whose balance is < 0.
    """
    from apps.billing.models import Invoice

    locked_job = Job.objects.select_for_update().get(pk=job.pk, shop=job.shop)

    has_issued_invoice = (
        Invoice.all_objects.filter(
            shop=locked_job.shop,
            job=locked_job,
            status=Invoice.Status.ISSUED,
            deleted_at__isnull=True,
        )
        .exclude(kind=Invoice.Kind.CREDIT_NOTE)
        .exists()
    )
    is_closed_unrepaired = locked_job.status in (JobStatus.CANCELLED, JobStatus.RETURNED_UNREPAIRED)
    is_committed = locked_job.status == JobStatus.DELIVERED or has_issued_invoice

    lines = (
        JobLineItem.all_objects.select_for_update()
        .filter(shop=locked_job.shop, job=locked_job, item__isnull=False)
        .select_related("item")
        .order_by("position", "created_at")
    )

    negative_by_item: dict[str, dict] = {}
    for line in lines:
        if line.deleted_at is not None or line.kind != JobLineItem.Kind.PART or is_closed_unrepaired:
            wanted = Decimal("0.000")
        elif is_committed or line.stock_deducted_qty > 0:
            wanted = line.quantity
        else:
            wanted = Decimal("0.000")

        diff = wanted - line.stock_deducted_qty
        if diff == 0:
            continue

        if diff > 0:
            movement = move_stock(
                shop=locked_job.shop,
                item=line.item,
                kind=StockMovement.Kind.REPAIR_USE,
                quantity=-diff,
                actor=actor,
                unit_cost_paise=line.unit_cost_paise,
                ref_type="job",
                ref_id=locked_job.id,
                note=f"Job #{locked_job.job_no}",
            )
            if movement.item.qty_on_hand < 0:
                negative_by_item[str(movement.item_id)] = {
                    "item_id": str(movement.item_id),
                    "item_name": movement.item.name,
                    "qty_on_hand": f"{movement.item.qty_on_hand:.3f}",
                }
        else:
            move_stock(
                shop=locked_job.shop,
                item=line.item,
                kind=StockMovement.Kind.RETURN_IN,
                quantity=-diff,
                actor=actor,
                unit_cost_paise=line.unit_cost_paise,
                ref_type="job",
                ref_id=locked_job.id,
                note=f"Returned from Job #{locked_job.job_no}",
            )
            negative_by_item.pop(str(line.item_id), None)

        line.stock_deducted_qty = wanted
        line.save(update_fields=["stock_deducted_qty", "updated_at"])

    return list(negative_by_item.values())


def job_negative_stock_items(job: Job) -> list[dict]:
    """Return unique stock-deducted items on ``job`` whose current qty_on_hand is negative."""
    cached = getattr(job, "_neg_stock_items_cache", None)
    if cached is not None:
        return cached

    items_by_id: dict[str, dict] = {}
    prefetched = getattr(job, "_prefetched_objects_cache", None) or {}
    if "line_items" in prefetched:
        lines = [
            li
            for li in job.line_items.all()
            if li.deleted_at is None and li.item_id is not None and li.stock_deducted_qty > 0
        ]
    else:
        lines = job.line_items.filter(
            deleted_at__isnull=True,
            item__isnull=False,
            stock_deducted_qty__gt=0,
        ).select_related("item")

    for line in lines:
        if line.item and line.item.qty_on_hand < 0:
            items_by_id[str(line.item_id)] = {
                "item_id": str(line.item_id),
                "item_name": line.item.name,
                "qty_on_hand": f"{line.item.qty_on_hand:.3f}",
            }
    result = list(items_by_id.values())
    job._neg_stock_items_cache = result
    return result
