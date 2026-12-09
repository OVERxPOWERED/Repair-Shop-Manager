import datetime
import uuid

from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.utils import timezone

from apps.audit.services import record_audit, snapshot
from apps.billing.models import Payment, PaymentMode
from apps.core.api.errors import ConflictError, DomainError
from apps.core.images import normalise_photo
from apps.core.time import IST, today_ist
from apps.khata.models import CashRegisterSession, Expense, RecurringExpense
from apps.tenancy.models import Shop

EXPENSE_AUDIT_FIELDS = (
    "category_id",
    "amount_paise",
    "expense_date",
    "paid_via",
    "supplier_id",
    "note",
    "photo_key",
    "register_session_id",
    "recurring_id",
)


def compute_session_totals(session: CashRegisterSession) -> dict:
    """
    Compute expected totals for a CashRegisterSession from records linked to that session,
    plus count and net total of payments recorded outside any session on the session's IST days.
    """
    pay_agg = Payment.objects.filter(
        shop=session.shop,
        register_session=session,
        deleted_at__isnull=True,
    ).aggregate(
        cash_in=Sum("amount_paise", filter=Q(mode=PaymentMode.CASH, direction=Payment.Direction.IN)),
        cash_out=Sum("amount_paise", filter=Q(mode=PaymentMode.CASH, direction=Payment.Direction.OUT)),
        upi_in=Sum("amount_paise", filter=Q(mode=PaymentMode.UPI, direction=Payment.Direction.IN)),
        upi_out=Sum("amount_paise", filter=Q(mode=PaymentMode.UPI, direction=Payment.Direction.OUT)),
        card_in=Sum("amount_paise", filter=Q(mode=PaymentMode.CARD, direction=Payment.Direction.IN)),
        card_out=Sum("amount_paise", filter=Q(mode=PaymentMode.CARD, direction=Payment.Direction.OUT)),
        bank_in=Sum("amount_paise", filter=Q(mode=PaymentMode.BANK, direction=Payment.Direction.IN)),
        bank_out=Sum("amount_paise", filter=Q(mode=PaymentMode.BANK, direction=Payment.Direction.OUT)),
    )

    exp_agg = Expense.objects.filter(
        shop=session.shop,
        register_session=session,
        deleted_at__isnull=True,
    ).aggregate(
        cash_exp=Sum("amount_paise", filter=Q(paid_via=PaymentMode.CASH)),
        upi_exp=Sum("amount_paise", filter=Q(paid_via=PaymentMode.UPI)),
        card_exp=Sum("amount_paise", filter=Q(paid_via=PaymentMode.CARD)),
        bank_exp=Sum("amount_paise", filter=Q(paid_via=PaymentMode.BANK)),
    )

    cash_in = pay_agg["cash_in"] or 0
    cash_out = pay_agg["cash_out"] or 0
    upi_in = pay_agg["upi_in"] or 0
    upi_out = pay_agg["upi_out"] or 0
    card_in = pay_agg["card_in"] or 0
    card_out = pay_agg["card_out"] or 0
    bank_in = pay_agg["bank_in"] or 0
    bank_out = pay_agg["bank_out"] or 0

    cash_expenses = exp_agg["cash_exp"] or 0
    upi_expenses = exp_agg["upi_exp"] or 0
    card_expenses = exp_agg["card_exp"] or 0
    bank_expenses = exp_agg["bank_exp"] or 0

    expected_cash = session.opening_cash_paise + cash_in - cash_out - cash_expenses
    expected_upi = upi_in - upi_out
    expected_card = card_in - card_out
    expected_bank = bank_in - bank_out

    start_date = session.opened_at.astimezone(IST).date()
    end_date = (session.closed_at or timezone.now()).astimezone(IST).date()
    start_utc = datetime.datetime.combine(start_date, datetime.time.min, tzinfo=IST).astimezone(datetime.UTC)
    end_utc = datetime.datetime.combine(end_date, datetime.time.max, tzinfo=IST).astimezone(datetime.UTC)

    outside_agg = Payment.objects.filter(
        shop=session.shop,
        register_session__isnull=True,
        deleted_at__isnull=True,
        received_at__range=(start_utc, end_utc),
    ).aggregate(
        cnt=Count("id"),
        inn=Sum("amount_paise", filter=Q(direction=Payment.Direction.IN)),
        out=Sum("amount_paise", filter=Q(direction=Payment.Direction.OUT)),
    )
    outside_count = outside_agg["cnt"] or 0
    outside_total = (outside_agg["inn"] or 0) - (outside_agg["out"] or 0)

    return {
        "opening_cash_paise": session.opening_cash_paise,
        "cash_in_paise": cash_in,
        "cash_out_paise": cash_out,
        "cash_expenses_paise": cash_expenses,
        "upi_expenses_paise": upi_expenses,
        "card_expenses_paise": card_expenses,
        "bank_expenses_paise": bank_expenses,
        "expected_cash_paise": expected_cash,
        "expected_upi_paise": expected_upi,
        "expected_card_paise": expected_card,
        "expected_bank_paise": expected_bank,
        "outside_session_count": outside_count,
        "outside_session_paise": outside_total,
    }


def open_register_session(
    *,
    shop: Shop,
    actor,
    opening_cash_paise: int,
    request=None,
) -> CashRegisterSession:
    with transaction.atomic():
        Shop.objects.select_for_update().get(id=shop.id)
        if CashRegisterSession.objects.filter(
            shop=shop,
            closed_at__isnull=True,
            deleted_at__isnull=True,
        ).exists():
            raise DomainError(
                "A cash register session is already open.",
                code="register.already_open",
                status=409,
            )

        session = CashRegisterSession.objects.create(
            shop=shop,
            opened_by=actor,
            opened_at=timezone.now(),
            opening_cash_paise=opening_cash_paise,
            created_by=actor,
        )
        record_audit(
            action="register.opened",
            entity=session,
            actor=actor,
            shop=shop,
            request=request,
            after=snapshot(session, ("opening_cash_paise", "opened_at", "opened_by_id")),
        )
        return session


def close_register_session(
    *,
    shop: Shop,
    actor,
    counted_cash_paise: int,
    denominations: dict | None = None,
    notes: str = "",
    request=None,
) -> CashRegisterSession:
    with transaction.atomic():
        session = (
            CashRegisterSession.objects.select_for_update()
            .filter(shop=shop, closed_at__isnull=True, deleted_at__isnull=True)
            .first()
        )
        if session is None:
            raise DomainError(
                "No open cash register session.",
                code="register.not_open",
                status=409,
            )

        totals = compute_session_totals(session)
        session.closed_by = actor
        session.closed_at = timezone.now()
        session.expected_cash_paise = totals["expected_cash_paise"]
        session.expected_upi_paise = totals["expected_upi_paise"]
        session.expected_card_paise = totals["expected_card_paise"]
        session.expected_bank_paise = totals["expected_bank_paise"]
        session.counted_cash_paise = counted_cash_paise
        session.difference_paise = counted_cash_paise - totals["expected_cash_paise"]
        session.denominations = denominations or {}
        session.notes = notes or ""
        session.version += 1
        session.save(
            update_fields=[
                "closed_by",
                "closed_at",
                "expected_cash_paise",
                "expected_upi_paise",
                "expected_card_paise",
                "expected_bank_paise",
                "counted_cash_paise",
                "difference_paise",
                "denominations",
                "notes",
                "version",
                "updated_at",
            ]
        )
        record_audit(
            action="register.closed",
            entity=session,
            actor=actor,
            shop=shop,
            request=request,
            after=snapshot(
                session,
                (
                    "expected_cash_paise",
                    "expected_upi_paise",
                    "expected_card_paise",
                    "expected_bank_paise",
                    "counted_cash_paise",
                    "difference_paise",
                    "closed_at",
                ),
            ),
        )
        return session


def reopen_register_session(
    *,
    session: CashRegisterSession,
    actor,
    reason: str,
    request=None,
) -> CashRegisterSession:
    with transaction.atomic():
        Shop.objects.select_for_update().get(id=session.shop_id)
        locked = CashRegisterSession.objects.select_for_update().get(id=session.id, shop=session.shop)
        if locked.closed_at is None:
            raise DomainError(
                "Register session is already open.",
                code="register.already_open",
                status=409,
            )
        if (
            CashRegisterSession.objects.filter(
                shop=locked.shop,
                closed_at__isnull=True,
                deleted_at__isnull=True,
            )
            .exclude(id=locked.id)
            .exists()
        ):
            raise DomainError(
                "Another cash register session is already open.",
                code="register.already_open",
                status=409,
            )

        before = snapshot(
            locked,
            ("closed_at", "closed_by_id", "counted_cash_paise", "difference_paise"),
        )
        locked.closed_at = None
        locked.closed_by = None
        locked.counted_cash_paise = None
        locked.difference_paise = None
        locked.reopened_by = actor
        locked.reopened_at = timezone.now()
        locked.reopen_reason = reason.strip()
        locked.version += 1
        locked.save(
            update_fields=[
                "closed_at",
                "closed_by",
                "counted_cash_paise",
                "difference_paise",
                "reopened_by",
                "reopened_at",
                "reopen_reason",
                "version",
                "updated_at",
            ]
        )
        record_audit(
            action="register.reopened",
            entity=locked,
            actor=actor,
            shop=locked.shop,
            request=request,
            before=before,
            after=snapshot(locked, ("closed_at", "reopened_by_id", "reopened_at", "reopen_reason")),
        )
        return locked


def _ensure_expense_mutable(expense: Expense) -> None:
    if expense.register_session_id and expense.register_session and expense.register_session.closed_at is not None:
        raise DomainError(
            "Expenses linked to a closed register session cannot be modified or deleted.",
            code="expense.register_closed",
            status=409,
        )


def create_expense(
    *,
    shop: Shop,
    actor,
    data: dict,
    request=None,
    skip_register_check: bool = False,
    link_to_register: bool = True,
) -> Expense:
    with transaction.atomic():
        paid_via = data.get("paid_via", PaymentMode.CASH)
        expense_date = data.get("expense_date") or today_ist()
        open_session = None
        if link_to_register or not skip_register_check:
            open_session = (
                CashRegisterSession.objects.select_for_update()
                .filter(shop=shop, closed_at__isnull=True, deleted_at__isnull=True)
                .first()
            )
        if (
            not skip_register_check
            and paid_via == PaymentMode.CASH
            and open_session is None
            and getattr(shop, "require_open_register_for_cash", False)
        ):
            raise DomainError(
                "Cash register is not open. Open the drawer before recording cash expenses.",
                code="register.not_open",
                status=409,
            )

        linked_session = open_session if (link_to_register and expense_date == today_ist()) else None

        expense = Expense.objects.create(
            shop=shop,
            category=data["category"],
            amount_paise=data["amount_paise"],
            expense_date=expense_date,
            paid_via=paid_via,
            supplier=data.get("supplier"),
            note=data.get("note", "") or "",
            register_session=linked_session,
            recurring=data.get("recurring"),
            created_by=actor,
        )
        record_audit(
            action="expense.created",
            entity=expense,
            actor=actor,
            shop=shop,
            request=request,
            after=snapshot(expense, EXPENSE_AUDIT_FIELDS),
        )
        return expense


def update_expense(
    *,
    expense: Expense,
    actor,
    data: dict,
    expected_ver: int,
    request=None,
) -> Expense:
    with transaction.atomic():
        locked = (
            Expense.objects.select_for_update(of=("self",))
            .select_related("register_session")
            .get(id=expense.id, shop=expense.shop)
        )
        _ensure_expense_mutable(locked)
        if locked.version != expected_ver:
            raise ConflictError(
                "Someone else changed this record. Reload and try again.",
                code="concurrency.version_mismatch",
            )
        before = snapshot(locked, EXPENSE_AUDIT_FIELDS)
        for field in ("category", "amount_paise", "expense_date", "paid_via", "supplier", "note"):
            if field in data:
                setattr(locked, field, data[field])
        open_session = (
            CashRegisterSession.objects.select_for_update()
            .filter(shop=locked.shop, closed_at__isnull=True, deleted_at__isnull=True)
            .first()
        )
        locked.register_session = open_session if locked.expense_date == today_ist() else None
        locked.version += 1
        locked.save()
        record_audit(
            action="expense.updated",
            entity=locked,
            actor=actor,
            shop=locked.shop,
            request=request,
            before=before,
            after=snapshot(locked, EXPENSE_AUDIT_FIELDS),
        )
        return locked


def delete_expense(*, expense: Expense, actor, request=None) -> None:
    with transaction.atomic():
        locked = (
            Expense.objects.select_for_update(of=("self",))
            .select_related("register_session")
            .get(id=expense.id, shop=expense.shop)
        )
        _ensure_expense_mutable(locked)
        before = snapshot(locked, EXPENSE_AUDIT_FIELDS)
        locked.soft_delete()
        record_audit(
            action="expense.deleted",
            entity=locked,
            actor=actor,
            shop=locked.shop,
            request=request,
            before=before,
        )


def set_expense_photo(*, expense: Expense, actor, upload, request=None) -> Expense:
    with transaction.atomic():
        locked = (
            Expense.objects.select_for_update(of=("self",))
            .select_related("register_session")
            .get(id=expense.id, shop=expense.shop)
        )
        _ensure_expense_mutable(locked)
        content_bytes, _, _ = normalise_photo(upload)
        key = f"shops/{locked.shop_id}/expenses/{locked.id}/{uuid.uuid4()}.jpg"
        default_storage.save(key, ContentFile(content_bytes))
        before = snapshot(locked, ("photo_key",))
        locked.photo_key = key
        locked.version += 1
        locked.save(update_fields=["photo_key", "version", "updated_at"])
        record_audit(
            action="expense.photo_updated",
            entity=locked,
            actor=actor,
            shop=locked.shop,
            request=request,
            before=before,
            after=snapshot(locked, ("photo_key",)),
        )
        return locked


def delete_expense_photo(*, expense: Expense, actor, request=None) -> Expense:
    with transaction.atomic():
        locked = (
            Expense.objects.select_for_update(of=("self",))
            .select_related("register_session")
            .get(id=expense.id, shop=expense.shop)
        )
        _ensure_expense_mutable(locked)
        before = snapshot(locked, ("photo_key",))
        locked.photo_key = ""
        locked.version += 1
        locked.save(update_fields=["photo_key", "version", "updated_at"])
        record_audit(
            action="expense.photo_deleted",
            entity=locked,
            actor=actor,
            shop=locked.shop,
            request=request,
            before=before,
            after=snapshot(locked, ("photo_key",)),
        )
        return locked


def generate_due_recurring_expenses(*, target_date: datetime.date | None = None) -> int:
    """
    Generate expenses for all active recurring expense rules due on or before target_date.day
    that have not yet been generated for target_date's month. Idempotent via last_generated_for.
    """
    target_date = target_date or today_ist()
    month_start = target_date.replace(day=1)

    due_ids = list(
        RecurringExpense.objects.filter(
            is_active=True,
            deleted_at__isnull=True,
            shop__deleted_at__isnull=True,
            day_of_month__lte=target_date.day,
        )
        .filter(Q(last_generated_for__isnull=True) | Q(last_generated_for__lt=month_start))
        .values_list("id", flat=True)
    )

    created_count = 0
    for rec_id in due_ids:
        with transaction.atomic():
            rec = (
                RecurringExpense.objects.select_for_update()
                .select_related("shop", "category")
                .filter(id=rec_id, is_active=True, deleted_at__isnull=True)
                .first()
            )
            if rec is None:
                continue
            if rec.last_generated_for is not None and rec.last_generated_for >= month_start:
                continue

            create_expense(
                shop=rec.shop,
                actor=rec.created_by,
                data={
                    "category": rec.category,
                    "amount_paise": rec.amount_paise,
                    "expense_date": target_date.replace(day=rec.day_of_month),
                    "paid_via": rec.paid_via,
                    "note": rec.note or rec.name,
                    "recurring": rec,
                },
                skip_register_check=True,
                link_to_register=False,
            )
            rec.last_generated_for = month_start
            rec.save(update_fields=["last_generated_for", "updated_at"])
            created_count += 1

    return created_count
