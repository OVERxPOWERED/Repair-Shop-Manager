import contextlib
import datetime
import uuid
from decimal import Decimal

from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import transaction
from django.utils import timezone

from apps.audit.services import record_audit
from apps.core.api.errors import ConflictError, DomainError
from apps.core.crypto import decrypt_str, encrypt_str
from apps.core.images import normalise_photo
from apps.core.money import mul_qty
from apps.core.phone import normalize_phone
from apps.core.time import today_ist
from apps.customers.models import Customer
from apps.devices.services import create_device
from apps.jobs.models import (
    Job,
    JobAccessory,
    JobCounter,
    JobLineItem,
    JobNote,
    JobPhoto,
    JobStatus,
    JobStatusHistory,
)
from apps.jobs.state_machine import TERMINAL, TRANSITIONS, required_permission
from apps.tenancy.models import Membership


def allocate_job_no(shop) -> int:
    """Must run inside the same transaction as the Job insert (docs/02 §5)."""
    counter, _ = JobCounter.objects.select_for_update().get_or_create(shop=shop)
    counter.last_job_no += 1
    counter.save(update_fields=["last_job_no"])
    return counter.last_job_no


def recalculate_job_totals(job: Job) -> Job:
    """
    Recalculates cached total_paise and cost_paise on Job from non-deleted line items.
    total_paise = Σ line_total_paise
    cost_paise = Σ mul_qty(unit_cost_paise, quantity)
    """
    items = job.line_items.filter(deleted_at__isnull=True)
    total_paise = sum(item.line_total_paise for item in items)
    cost_paise = sum(mul_qty(item.unit_cost_paise, item.quantity) for item in items)
    job.total_paise = total_paise
    job.cost_paise = cost_paise
    job.save(update_fields=["total_paise", "cost_paise", "updated_at", "version"])
    return job


def on_job_created(job: Job) -> None:
    """Hook: called after a job is created. Triggers automated SMS if enabled."""
    events = getattr(job.shop, "auto_sms_events", None) or []
    if "job_received" in events:
        from apps.messaging.services import send_job_message

        with contextlib.suppress(Exception):
            send_job_message(job=job, key="job_received")


def on_job_status_changed(job: Job, from_status: str) -> None:
    """Hook: called on job workflow status transitions. Triggers automated SMS if enabled."""
    events = getattr(job.shop, "auto_sms_events", None) or []
    from apps.messaging.services import send_job_message

    target_key = None
    if job.status == JobStatus.READY_FOR_PICKUP and "ready_for_pickup" in events:
        target_key = "ready_for_pickup"
    elif job.status == JobStatus.DELIVERED and "delivered" in events:
        target_key = "delivered"

    if target_key:
        with contextlib.suppress(Exception):
            send_job_message(job=job, key=target_key)


def notify_assignment(job: Job) -> None:
    """Hook: logs assignment; push notification arrives in Phase 3."""
    pass


def can_edit_job(membership, job: Job) -> bool:
    if not membership:
        return False
    return membership.has_perm("jobs.edit") and (
        membership.has_perm("jobs.view_all") or job.assigned_to_id == membership.id
    )


def _resolve_visit_fields(
    *,
    service_mode: str,
    visit_address: str,
    visit_date: datetime.date | None,
    visit_slot: str,
    visit_notes: str,
    customer_address: str = "",
    is_create: bool = False,
) -> tuple[str, str, datetime.date | None, str, str]:
    """Validate and normalise service_mode and visit fields."""
    mode = service_mode or Job.ServiceMode.WALK_IN
    if mode not in Job.ServiceMode.values:
        raise DomainError(
            "Invalid service mode.",
            code="validation.failed",
            status=400,
            fields={"service_mode": ["Invalid service mode."]},
        )

    if mode == Job.ServiceMode.WALK_IN:
        return Job.ServiceMode.WALK_IN, "", None, "", ""

    addr = (visit_address or "").strip()
    if is_create and not addr:
        addr = (customer_address or "").strip()
    if not addr:
        raise DomainError(
            "Visit address is required for on-site and pickup/drop jobs.",
            code="job.visit_address_required",
            status=400,
            fields={"visit_address": ["Visit address is required."]},
        )

    if not visit_date:
        raise DomainError(
            "Visit date is required for on-site and pickup/drop jobs.",
            code="job.visit_date_required",
            status=400,
            fields={"visit_date": ["Visit date is required."]},
        )

    if is_create and visit_date < today_ist():
        raise DomainError(
            "Visit date cannot be in the past.",
            code="job.visit_date_past",
            status=400,
            fields={"visit_date": ["Visit date cannot be in the past."]},
        )

    slot = (visit_slot or "").strip()
    if slot and slot not in Job.VisitSlot.values:
        raise DomainError(
            "Invalid visit slot.",
            code="validation.failed",
            status=400,
            fields={"visit_slot": ["Invalid visit slot."]},
        )

    notes = (visit_notes or "").strip()[:300]
    return mode, addr, visit_date, slot, notes


@transaction.atomic
def create_job(*, shop, actor, membership, data: dict, request=None) -> Job:
    """
    Creates a new repair job and related models in a single atomic transaction.
    data comes from JobCreateSerializer.validated_data.
    """
    # 1. Customer resolution
    customer = data.get("customer")
    if not customer:
        new_customer_data = data.get("new_customer")
        if not new_customer_data:
            raise DomainError(
                "Either customer_id or new_customer must be provided.",
                code="validation.failed",
                status=400,
            )
        phone = new_customer_data.get("phone")
        if phone:
            clean_phone = normalize_phone(phone)
            existing = Customer.objects.filter(shop=shop, phone=clean_phone).first()
            if existing:
                customer = existing
            else:
                customer = Customer.objects.create(
                    shop=shop,
                    created_by=actor,
                    name=new_customer_data["name"],
                    phone=clean_phone,
                    alt_phone=new_customer_data.get("alt_phone", ""),
                    email=new_customer_data.get("email", ""),
                    address=new_customer_data.get("address", ""),
                    notes=new_customer_data.get("notes", ""),
                    preferred_locale=new_customer_data.get("preferred_locale", "en"),
                    whatsapp_opt_in=new_customer_data.get("whatsapp_opt_in", True),
                    sms_opt_in=new_customer_data.get("sms_opt_in", True),
                )
        else:
            customer = Customer.objects.create(
                shop=shop,
                created_by=actor,
                name=new_customer_data["name"],
                phone=None,
                alt_phone=new_customer_data.get("alt_phone", ""),
                email=new_customer_data.get("email", ""),
                address=new_customer_data.get("address", ""),
                notes=new_customer_data.get("notes", ""),
                preferred_locale=new_customer_data.get("preferred_locale", "en"),
                whatsapp_opt_in=new_customer_data.get("whatsapp_opt_in", True),
                sms_opt_in=new_customer_data.get("sms_opt_in", True),
            )

    # 2. Device resolution
    device = data.get("device")
    if device:
        if str(device.customer_id) != str(customer.id):
            raise DomainError(
                "This device belongs to a different customer.",
                code="job.device_customer_mismatch",
                status=400,
            )
    else:
        new_device_data = data.get("new_device")
        if not new_device_data:
            raise DomainError(
                "Either device_id or new_device must be provided.",
                code="validation.failed",
                status=400,
            )
        device = create_device(
            shop=shop,
            actor=actor,
            customer=customer,
            data=new_device_data,
        )

    # 3. Validate service mode / visit fields & visit fee
    service_mode, visit_address, visit_date, visit_slot, visit_notes = _resolve_visit_fields(
        service_mode=data.get("service_mode", Job.ServiceMode.WALK_IN),
        visit_address=data.get("visit_address", ""),
        visit_date=data.get("visit_date"),
        visit_slot=data.get("visit_slot", ""),
        visit_notes=data.get("visit_notes", ""),
        customer_address=customer.address,
        is_create=True,
    )
    visit_fee_paise = data.get("visit_fee_paise") or 0
    if visit_fee_paise < 0 or visit_fee_paise > 1_000_000:
        raise DomainError(
            "Visit fee must be between 0 and 10,00,000 paise.",
            code="validation.failed",
            status=400,
            fields={"visit_fee_paise": ["Visit fee must be between 0 and 10,00,000 paise."]},
        )
    visit_fee_label = (data.get("visit_fee_label") or "").strip()[:60] or "Visit charge"

    # 4. Allocate sequential job number
    job_no = allocate_job_no(shop)

    # 5. Lock encryption
    lock_type = data.get("lock_type", Job.LockType.NONE)
    lock_value = data.get("lock_value")
    lock_value_enc = None
    if lock_type != Job.LockType.NONE and lock_value:
        lock_value_enc = encrypt_str(lock_value)

    # 6. Create Job
    now = timezone.now()
    default_warranty = getattr(shop, "default_warranty_days", 0)
    job = Job.objects.create(
        shop=shop,
        job_no=job_no,
        kind=data.get("kind", Job.Kind.FULL),
        customer=customer,
        device=device,
        assigned_to=data.get("assigned_to"),
        status=JobStatus.RECEIVED,
        priority=data.get("priority", Job.Priority.NORMAL),
        source=data.get("source", Job.Source.WALK_IN),
        service_mode=service_mode,
        visit_address=visit_address,
        visit_date=visit_date,
        visit_slot=visit_slot,
        visit_notes=visit_notes,
        fault_description=data["fault_description"],
        device_condition=data.get("device_condition", ""),
        condition_tags=data.get("condition_tags", []),
        lock_type=lock_type,
        lock_value_enc=lock_value_enc,
        estimate_paise=data.get("estimate_paise", 0),
        expected_date=data.get("expected_date"),
        received_at=now,
        warranty_days=default_warranty,
        created_by=actor,
    )

    # 6b. Optional visit fee line item
    if visit_fee_paise > 0 and service_mode != Job.ServiceMode.WALK_IN:
        JobLineItem.objects.create(
            shop=shop,
            job=job,
            kind=JobLineItem.Kind.LABOUR,
            description=visit_fee_label,
            quantity=Decimal("1"),
            unit_price_paise=visit_fee_paise,
            created_by=actor,
        )
        recalculate_job_totals(job)

    # 6. Accessories
    accessories = data.get("accessories", [])
    if accessories:
        JobAccessory.objects.bulk_create([JobAccessory(shop=shop, job=job, name=acc[:60]) for acc in accessories])

    # 7. First status history row
    JobStatusHistory.objects.create(
        shop=shop,
        job=job,
        from_status="",
        to_status=JobStatus.RECEIVED,
        changed_by=actor,
        changed_at=now,
    )

    # 8. Optional initial note
    internal_note = data.get("internal_note")
    if internal_note:
        JobNote.objects.create(
            shop=shop,
            job=job,
            author=actor,
            body=internal_note,
            visibility=JobNote.Visibility.INTERNAL,
            created_by=actor,
        )

    # 9. Customer touch
    customer.last_job_at = now
    customer.save(update_fields=["last_job_at"])

    # 10. Audit log
    record_audit(
        actor=actor,
        shop=shop,
        request=request,
        action="job.created",
        entity=job,
        after={
            "job_no": job.job_no,
            "customer_id": str(customer.id),
            "device_id": str(device.id),
            "status": job.status,
            "priority": job.priority,
            "estimate_paise": job.estimate_paise,
            "service_mode": job.service_mode,
            "visit_date": str(job.visit_date) if job.visit_date else None,
            "visit_slot": job.visit_slot,
        },
    )

    # 11. Optional advance payment
    advance_paise = data.get("advance_paise", 0)
    if advance_paise and advance_paise > 0:
        from apps.billing.payments import record_advance

        advance_mode = data.get("advance_mode") or "cash"
        advance_ref = data.get("advance_reference") or ""
        record_advance(
            shop=shop,
            actor=actor,
            job=job,
            amount_paise=advance_paise,
            mode=advance_mode,
            reference=advance_ref,
            request=request,
        )

    # 12. Hook
    on_job_created(job)

    return job


@transaction.atomic
def update_job(*, job: Job, actor, membership, data: dict, expected_version: int | None = None, request=None) -> Job:
    """
    Updates editable fields of an existing repair job with optimistic locking and audit logging.
    """
    if expected_version is not None and job.version != expected_version:
        raise ConflictError(
            "Record version changed concurrently; reload and try again.",
            code="concurrency.version_mismatch",
        )

    if job.is_locked:
        raise ConflictError("This repair job is locked and cannot be edited.", code="job.locked")

    if not can_edit_job(membership, job):
        raise DomainError(
            "You do not have permission to edit this job.",
            code="job.not_assigned_to_you",
            status=403,
        )

    before_audit = {
        "fault_description": job.fault_description,
        "device_condition": job.device_condition,
        "condition_tags": list(job.condition_tags),
        "priority": job.priority,
        "estimate_paise": job.estimate_paise,
        "expected_date": str(job.expected_date) if job.expected_date else None,
        "lock_type": job.lock_type,
        "lock_value": "***" if job.lock_value_enc else None,
        "service_mode": job.service_mode,
        "visit_address": job.visit_address,
        "visit_date": str(job.visit_date) if job.visit_date else None,
        "visit_slot": job.visit_slot,
        "visit_notes": job.visit_notes,
    }

    update_fields = ["updated_at", "version"]
    if "fault_description" in data:
        job.fault_description = data["fault_description"]
        update_fields.append("fault_description")

    if "device_condition" in data:
        job.device_condition = data["device_condition"]
        update_fields.append("device_condition")

    if "condition_tags" in data:
        job.condition_tags = data["condition_tags"]
        update_fields.append("condition_tags")

    if "priority" in data:
        job.priority = data["priority"]
        update_fields.append("priority")

    if "estimate_paise" in data:
        job.estimate_paise = data["estimate_paise"]
        update_fields.append("estimate_paise")

    if "expected_date" in data:
        job.expected_date = data["expected_date"]
        update_fields.append("expected_date")

    if "assigned_to" in data:
        job.assigned_to = data["assigned_to"]
        update_fields.append("assigned_to")

    # Lock changes
    lock_type = data.get("lock_type")
    lock_value = data.get("lock_value")
    if lock_type is not None:
        job.lock_type = lock_type
        update_fields.append("lock_type")
        if lock_type == Job.LockType.NONE:
            job.lock_value_enc = None
            update_fields.append("lock_value_enc")
        elif lock_value:
            job.lock_value_enc = encrypt_str(lock_value)
            update_fields.append("lock_value_enc")
    elif lock_value and job.lock_type != Job.LockType.NONE:
        job.lock_value_enc = encrypt_str(lock_value)
        update_fields.append("lock_value_enc")

    # Service mode & visit fields
    if any(k in data for k in ("service_mode", "visit_address", "visit_date", "visit_slot", "visit_notes")):
        mode, addr, v_date, v_slot, v_notes = _resolve_visit_fields(
            service_mode=data.get("service_mode", job.service_mode),
            visit_address=data.get("visit_address", job.visit_address),
            visit_date=data.get("visit_date", job.visit_date),
            visit_slot=data.get("visit_slot", job.visit_slot),
            visit_notes=data.get("visit_notes", job.visit_notes),
            is_create=False,
        )
        job.service_mode = mode
        job.visit_address = addr
        job.visit_date = v_date
        job.visit_slot = v_slot
        job.visit_notes = v_notes
        update_fields.extend(["service_mode", "visit_address", "visit_date", "visit_slot", "visit_notes"])

    # Accessories update
    if "accessories" in data:
        job.accessories.all().delete()
        JobAccessory.objects.bulk_create(
            [JobAccessory(shop=job.shop, job=job, name=acc[:60]) for acc in data["accessories"]]
        )

    job.version += 1
    job.save(update_fields=list(set(update_fields)))

    after_audit = {
        "fault_description": job.fault_description,
        "device_condition": job.device_condition,
        "condition_tags": list(job.condition_tags),
        "priority": job.priority,
        "estimate_paise": job.estimate_paise,
        "expected_date": str(job.expected_date) if job.expected_date else None,
        "lock_type": job.lock_type,
        "lock_value": "***" if job.lock_value_enc else None,
        "service_mode": job.service_mode,
        "visit_address": job.visit_address,
        "visit_date": str(job.visit_date) if job.visit_date else None,
        "visit_slot": job.visit_slot,
        "visit_notes": job.visit_notes,
    }

    record_audit(
        actor=actor,
        shop=job.shop,
        request=request,
        action="job.updated",
        entity=job,
        before=before_audit,
        after=after_audit,
    )

    return job


def reveal_lock(*, job: Job, actor, request=None) -> dict:
    """Decrypts and returns device lock credentials with an immutable audit entry."""
    raw_value = ""
    if job.lock_value_enc:
        raw_value = decrypt_str(job.lock_value_enc)

    record_audit(
        actor=actor,
        shop=job.shop,
        request=request,
        action="job.lock_viewed",
        entity=job,
        after={"lock_type": job.lock_type},
    )

    return {
        "lock_type": job.lock_type,
        "lock_value": raw_value,
    }


def add_job_photo(
    *,
    job: Job,
    actor,
    upload,
    kind: str = JobPhoto.Kind.BEFORE,
    caption: str = "",
    request=None,
) -> JobPhoto:
    """Validates photo count limit, normalises image (stripping EXIF), saves file, and creates record."""
    active_count = job.photos.filter(deleted_at__isnull=True).count()
    if active_count >= 20:
        raise DomainError("Maximum 20 photos per job reached.", code="job.photo_limit", status=422)

    content_bytes, width, height = normalise_photo(upload)
    key = f"shops/{job.shop_id}/jobs/{job.id}/photos/{uuid.uuid4()}.jpg"
    default_storage.save(key, ContentFile(content_bytes))

    photo = JobPhoto.objects.create(
        shop=job.shop,
        job=job,
        file_key=key,
        kind=kind,
        caption=caption or "",
        size_bytes=len(content_bytes),
        width=width,
        height=height,
        taken_by=actor,
        created_by=actor,
    )

    record_audit(
        actor=actor,
        shop=job.shop,
        request=request,
        action="job.photo_added",
        entity=photo,
        after={
            "job_id": str(job.id),
            "photo_id": str(photo.id),
            "kind": photo.kind,
            "file_key": photo.file_key,
            "size_bytes": photo.size_bytes,
        },
    )

    return photo


def delete_job_photo(*, photo: JobPhoto, actor, request=None) -> None:
    """Soft deletes a job photo and logs audit trail."""
    job = photo.job
    record_audit(
        actor=actor,
        shop=photo.shop,
        request=request,
        action="job.photo_deleted",
        entity=photo,
        before={
            "job_id": str(job.id),
            "photo_id": str(photo.id),
            "kind": photo.kind,
            "file_key": photo.file_key,
        },
    )
    photo.delete()


@transaction.atomic
def change_status(
    *,
    job: Job,
    to_status: str,
    actor,
    membership,
    note: str = "",
    cancel_reason: str = "",
    expected_version: int | None = None,
    request=None,
) -> Job:
    """Transitions job to a new status with validation, side effects, history and audit."""
    job = Job.objects.select_for_update().get(id=job.id)

    if expected_version is not None and job.version != expected_version:
        raise ConflictError(
            "Record version changed concurrently; reload and try again.",
            code="concurrency.version_mismatch",
        )

    if job.is_locked:
        raise ConflictError("This repair job is locked and cannot be edited.", code="job.locked")

    if to_status not in TRANSITIONS.get(job.status, set()):
        raise ConflictError(
            f"Cannot transition repair job from '{job.status}' to '{to_status}'.",
            code="job.invalid_transition",
        )

    req_perm = required_permission(to_status)
    if not membership.has_perm(req_perm):
        raise DomainError(
            f"You do not have permission ({req_perm}) to transition to '{to_status}'.",
            code="permission.denied",
            status=403,
        )

    if not membership.has_perm("jobs.view_all") and job.assigned_to_id != membership.id:
        raise DomainError(
            "You can only change the status of jobs assigned to you.",
            code="job.not_assigned_to_you",
            status=403,
        )

    if to_status == JobStatus.CANCELLED:
        clean_reason = (cancel_reason or "").strip()
        if not clean_reason:
            raise DomainError(
                "A cancellation reason is required to cancel a job.",
                code="job.cancel_reason_required",
                status=400,
            )
        job.cancel_reason = clean_reason

    if to_status == JobStatus.READY_FOR_PICKUP:
        job.ready_at = timezone.now()
    elif to_status == JobStatus.DELIVERED:
        job.delivered_at = timezone.now()
        job.delivered_by = actor
        days = job.warranty_days or job.shop.default_warranty_days
        job.warranty_until = today_ist() + datetime.timedelta(days=days)
        if job.shop.lock_order_after_delivery:
            job.is_locked = True

    from_status = job.status
    JobStatusHistory.objects.create(
        shop=job.shop,
        job=job,
        from_status=from_status,
        to_status=to_status,
        changed_by=actor,
        changed_at=timezone.now(),
        note=note or "",
    )

    job.status = to_status
    job.version += 1
    job.save()

    if to_status in (JobStatus.DELIVERED, JobStatus.CANCELLED, JobStatus.RETURNED_UNREPAIRED):
        from apps.inventory.job_stock import sync_job_stock

        sync_job_stock(job, actor=actor)

    record_audit(
        actor=actor,
        shop=job.shop,
        request=request,
        action="job.status_changed",
        entity=job,
        before={"status": from_status},
        after={"status": to_status},
    )

    on_job_status_changed(job, from_status)
    return job


@transaction.atomic
def reopen_job(*, job: Job, actor, membership, reason: str, request=None) -> Job:
    """Reopens a delivered, cancelled or returned unrepaired job back to in_repair."""
    job = Job.objects.select_for_update().get(id=job.id)

    if job.status not in TERMINAL:
        raise ConflictError(
            "Only delivered, cancelled, or returned unrepaired jobs can be reopened.",
            code="job.cannot_reopen",
        )

    if not membership.has_perm("jobs.reopen"):
        raise DomainError(
            "You do not have permission to reopen this repair job.",
            code="permission.denied",
            status=403,
        )

    if job.is_locked:
        raise ConflictError("This repair job is locked and cannot be reopened.", code="job.locked")

    clean_reason = (reason or "").strip()
    if not clean_reason:
        raise DomainError(
            "A reason is required to reopen this job.",
            code="job.reopen_reason_required",
            status=400,
        )

    from_status = job.status
    job.status = JobStatus.IN_REPAIR
    job.warranty_until = None
    job.version += 1
    job.save()

    from apps.inventory.job_stock import sync_job_stock

    sync_job_stock(job, actor=actor)

    JobStatusHistory.objects.create(
        shop=job.shop,
        job=job,
        from_status=from_status,
        to_status=JobStatus.IN_REPAIR,
        changed_by=actor,
        changed_at=timezone.now(),
        note=clean_reason,
    )

    record_audit(
        actor=actor,
        shop=job.shop,
        request=request,
        action="job.reopened",
        entity=job,
        before={"status": from_status},
        after={"status": JobStatus.IN_REPAIR, "reason": clean_reason},
    )

    on_job_status_changed(job, from_status)
    return job


reopen = reopen_job


@transaction.atomic
def assign_job(*, job: Job, membership_id: uuid.UUID | str | None, actor, membership, request=None) -> Job:
    """Assigns or unassigns a technician to a job."""
    job = Job.objects.select_for_update().get(id=job.id)

    if not membership.has_perm("jobs.assign"):
        raise DomainError(
            "You do not have permission to assign technicians.",
            code="permission.denied",
            status=403,
        )

    if job.is_locked:
        raise ConflictError("This repair job is locked and cannot be edited.", code="job.locked")

    target = None
    if membership_id:
        target = Membership.objects.filter(
            shop=job.shop, id=membership_id, status=Membership.StatusChoices.ACTIVE
        ).first()
        if not target:
            raise DomainError(
                "Assigned staff member not found in this shop.",
                code="job.invalid_assignee",
                status=400,
            )

    before_assignee = str(job.assigned_to_id) if job.assigned_to_id else None
    job.assigned_to = target
    job.version += 1
    job.save(update_fields=["assigned_to", "version", "updated_at"])

    record_audit(
        actor=actor,
        shop=job.shop,
        request=request,
        action="job.assigned",
        entity=job,
        before={"assigned_to_id": before_assignee},
        after={"assigned_to_id": str(target.id) if target else None},
    )

    notify_assignment(job)
    return job


assign = assign_job


def _assert_can_modify_line_items(job: Job, membership) -> None:
    if not can_edit_job(membership, job):
        raise DomainError("You do not have permission to edit this job.", code="permission.denied", status=403)
    if job.is_locked:
        raise ConflictError("Cannot modify line items on a locked job.", code="job.locked")
    if (
        hasattr(job, "invoices")
        and job.invoices.filter(status="issued", deleted_at__isnull=True).exclude(kind="credit_note").exists()
    ):
        raise ConflictError("Cannot modify line items on an invoiced job.", code="job.invoiced")


@transaction.atomic
def add_job_line_item(*, job: Job, actor, membership, data: dict, request=None) -> JobLineItem:
    """Adds a line item to a job, autofilling stock item defaults and syncing stock if committed."""
    from apps.inventory.job_stock import sync_job_stock

    locked_job = Job.objects.select_for_update().get(pk=job.pk, shop=job.shop)
    _assert_can_modify_line_items(locked_job, membership)

    inv_item = data.get("item")
    if inv_item is not None:
        if inv_item.shop_id != locked_job.shop_id:
            raise DomainError(
                "Inventory item does not belong to this shop.",
                code="validation.failed",
                status=400,
                fields={"item_id": ["Invalid item for this shop."]},
            )
        kind = data.get("kind") or JobLineItem.Kind.PART
        if kind != JobLineItem.Kind.PART:
            raise DomainError(
                "Only part lines can be linked to a stock item.",
                code="validation.failed",
                status=400,
                fields={"kind": ["Only part lines can be linked to a stock item."]},
            )
        description = (data.get("description") or "").strip() or inv_item.name[:200]
        unit_price_paise = (
            data["unit_price_paise"] if data.get("unit_price_paise") is not None else inv_item.price_paise
        )
        unit_cost_paise = data["unit_cost_paise"] if data.get("unit_cost_paise") is not None else inv_item.cost_paise
        tax_rate_bp = data["tax_rate_bp"] if data.get("tax_rate_bp") is not None else inv_item.tax_rate_bp
        hsn_sac = (data["hsn_sac"] if data.get("hsn_sac") is not None else (inv_item.hsn_sac or ""))[:8]
    else:
        kind = data.get("kind")
        if not kind:
            raise DomainError(
                "Item type is required.",
                code="validation.failed",
                status=400,
                fields={"kind": ["This field is required."]},
            )
        description = (data.get("description") or "").strip()
        if not description:
            raise DomainError(
                "Description is required.",
                code="validation.failed",
                status=400,
                fields={"description": ["This field is required."]},
            )
        unit_price_paise = data["unit_price_paise"] if data.get("unit_price_paise") is not None else 0
        unit_cost_paise = data["unit_cost_paise"] if data.get("unit_cost_paise") is not None else 0
        tax_rate_bp = data["tax_rate_bp"] if data.get("tax_rate_bp") is not None else 0
        hsn_sac = (data.get("hsn_sac") or "")[:8]

    quantity = data.get("quantity", Decimal("1"))
    discount_paise = data.get("discount_paise") if data.get("discount_paise") is not None else 0
    if discount_paise > mul_qty(unit_price_paise, quantity):
        raise DomainError(
            "Discount cannot exceed line gross amount.",
            code="validation.failed",
            status=400,
            fields={"discount_paise": ["Discount cannot exceed line gross amount."]},
        )

    line_item = JobLineItem.objects.create(
        shop=locked_job.shop,
        job=locked_job,
        kind=kind,
        description=description,
        item=inv_item,
        quantity=quantity,
        unit_cost_paise=unit_cost_paise,
        unit_price_paise=unit_price_paise,
        discount_paise=discount_paise,
        tax_rate_bp=tax_rate_bp,
        hsn_sac=hsn_sac,
        position=data.get("position", 0),
        created_by=actor,
    )

    recalculate_job_totals(locked_job)
    sync_job_stock(locked_job, actor=actor)
    line_item.refresh_from_db()

    record_audit(
        action="job.line_items_changed",
        entity=locked_job,
        actor=actor,
        shop=locked_job.shop,
        request=request,
        after={
            "added_item_id": str(line_item.id),
            "total_paise": locked_job.total_paise,
            "cost_paise": locked_job.cost_paise,
        },
    )
    return line_item


@transaction.atomic
def update_job_line_item(
    *,
    job: Job,
    item: JobLineItem,
    actor,
    membership,
    data: dict,
    expected_version: int | None = None,
    request=None,
) -> JobLineItem:
    """Updates a job line item and keeps stock movements in step if committed."""
    from apps.inventory.job_stock import sync_job_stock
    from apps.inventory.models import StockMovement
    from apps.inventory.stock import move_stock

    locked_job = Job.objects.select_for_update().get(pk=job.pk, shop=job.shop)
    _assert_can_modify_line_items(locked_job, membership)

    locked_item = JobLineItem.objects.select_for_update().get(pk=item.pk, job=locked_job, deleted_at__isnull=True)
    if expected_version is not None and locked_item.version != expected_version:
        raise ConflictError(
            "Record version changed concurrently; reload and try again.",
            code="concurrency.version_mismatch",
        )

    if "item" in data:
        new_inv_item = data["item"]
        if new_inv_item is not None and new_inv_item.shop_id != locked_job.shop_id:
            raise DomainError(
                "Inventory item does not belong to this shop.",
                code="validation.failed",
                status=400,
                fields={"item_id": ["Invalid item for this shop."]},
            )
        old_inv_item = locked_item.item
        if new_inv_item != old_inv_item and locked_item.stock_deducted_qty > 0 and old_inv_item is not None:
            move_stock(
                shop=locked_job.shop,
                item=old_inv_item,
                kind=StockMovement.Kind.RETURN_IN,
                quantity=locked_item.stock_deducted_qty,
                actor=actor,
                unit_cost_paise=locked_item.unit_cost_paise,
                ref_type="job",
                ref_id=locked_job.id,
                note=f"Returned from Job #{locked_job.job_no}",
            )
            locked_item.stock_deducted_qty = Decimal("0.000")
        locked_item.item = new_inv_item
        if new_inv_item is not None and new_inv_item != old_inv_item:
            if not data.get("description"):
                locked_item.description = new_inv_item.name[:200]
            if "unit_price_paise" not in data:
                locked_item.unit_price_paise = new_inv_item.price_paise
            if "unit_cost_paise" not in data:
                locked_item.unit_cost_paise = new_inv_item.cost_paise
            if "tax_rate_bp" not in data:
                locked_item.tax_rate_bp = new_inv_item.tax_rate_bp
            if "hsn_sac" not in data:
                locked_item.hsn_sac = (new_inv_item.hsn_sac or "")[:8]

    for field in (
        "kind",
        "description",
        "quantity",
        "unit_cost_paise",
        "unit_price_paise",
        "discount_paise",
        "tax_rate_bp",
        "hsn_sac",
        "position",
    ):
        if field in data:
            val = data[field]
            if field == "description" and val is not None:
                val = val.strip()[:200]
            elif field == "hsn_sac" and val is not None:
                val = val[:8]
            setattr(locked_item, field, val)

    if locked_item.item_id is not None and locked_item.kind != JobLineItem.Kind.PART:
        raise DomainError(
            "Only part lines can be linked to a stock item.",
            code="validation.failed",
            status=400,
            fields={"kind": ["Only part lines can be linked to a stock item."]},
        )

    if not locked_item.description:
        raise DomainError(
            "Description is required.",
            code="validation.failed",
            status=400,
            fields={"description": ["This field is required."]},
        )

    if locked_item.discount_paise > mul_qty(locked_item.unit_price_paise, locked_item.quantity):
        raise DomainError(
            "Discount cannot exceed line gross amount.",
            code="validation.failed",
            status=400,
            fields={"discount_paise": ["Discount cannot exceed line gross amount."]},
        )

    locked_item.version += 1
    locked_item.save()

    recalculate_job_totals(locked_job)
    sync_job_stock(locked_job, actor=actor)
    locked_item.refresh_from_db()

    record_audit(
        action="job.line_items_changed",
        entity=locked_job,
        actor=actor,
        shop=locked_job.shop,
        request=request,
        after={
            "updated_item_id": str(locked_item.id),
            "total_paise": locked_job.total_paise,
            "cost_paise": locked_job.cost_paise,
        },
    )
    return locked_item


@transaction.atomic
def delete_job_line_item(*, job: Job, item: JobLineItem, actor, membership, request=None) -> None:
    """Soft deletes a job line item and returns any deducted stock."""
    from apps.inventory.job_stock import sync_job_stock

    locked_job = Job.objects.select_for_update().get(pk=job.pk, shop=job.shop)
    _assert_can_modify_line_items(locked_job, membership)

    locked_item = JobLineItem.objects.select_for_update().get(pk=item.pk, job=locked_job, deleted_at__isnull=True)
    locked_item_id = str(locked_item.id)
    locked_item.soft_delete()

    recalculate_job_totals(locked_job)
    sync_job_stock(locked_job, actor=actor)

    record_audit(
        action="job.line_items_changed",
        entity=locked_job,
        actor=actor,
        shop=locked_job.shop,
        request=request,
        after={
            "deleted_item_id": locked_item_id,
            "total_paise": locked_job.total_paise,
            "cost_paise": locked_job.cost_paise,
        },
    )
