import secrets
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.core.api.errors import ConflictError, DomainError, NotFoundError
from apps.tenancy.models import Membership, Role, Shop

JOIN_CODE_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
JOIN_CODE_PREFIX = "FX-"
JOIN_CODE_LENGTH = 8  # 32**8 ~ 1.1e12 combinations; with the per-user throttle, enumeration is impractical

# One answer for unknown, disabled and expired codes, so the endpoint does not reveal which shops exist.
INVALID_CODE_MESSAGE = "This code is not valid or has expired. Ask your shop owner for a new code."


def generate_unique_join_code() -> str:
    """Generates an unambiguous join code formatted as FX-XXXXXXXX (8 random characters)."""
    for _ in range(50):
        suffix = "".join(secrets.choice(JOIN_CODE_CHARS) for _ in range(JOIN_CODE_LENGTH))
        code = f"{JOIN_CODE_PREFIX}{suffix}"
        if not Shop.objects.filter(join_code=code).exists():
            return code
    raise RuntimeError("Could not generate a unique join code")  # 50 collisions in 1e12 space: practically impossible


def normalize_join_code(raw: str) -> str:
    """Accepts 'fx-abcd2345', 'FX ABCD 2345' or 'ABCD2345' and returns 'FX-ABCD2345'."""
    compact = "".join(ch for ch in raw.upper() if ch.isalnum())
    if compact.startswith("FX"):
        compact = compact[2:]
    return f"{JOIN_CODE_PREFIX}{compact}" if compact else ""


def calculate_expiration(duration: str, custom_days: int | None = None):
    now = timezone.now()
    d = duration.lower()
    if d == "24h":
        return now + timedelta(hours=24)
    if d == "2d":
        return now + timedelta(days=2)
    if d == "5d":
        return now + timedelta(days=5)
    if d == "7d":
        return now + timedelta(days=7)
    if d == "never":
        return None
    if d == "custom":
        days = max(1, min(custom_days or 7, 365))
        return now + timedelta(days=days)
    return now + timedelta(days=7)


@transaction.atomic
def configure_join_code(
    shop: Shop,
    duration: str = "7d",
    custom_days: int | None = None,
    regenerate: bool = False,
    enabled: bool = True,
) -> Shop:
    if not shop.join_code or regenerate:
        shop.join_code = generate_unique_join_code()

    shop.join_code_expires_at = calculate_expiration(duration, custom_days)
    shop.join_code_enabled = enabled
    shop.save(update_fields=["join_code", "join_code_expires_at", "join_code_enabled", "updated_at"])
    return shop


@transaction.atomic
def request_join_with_code(user, code: str) -> Membership:
    clean_code = normalize_join_code(code)
    shop = (
        Shop.objects.filter(join_code__iexact=clean_code, deleted_at__isnull=True).first() if clean_code else None
    )
    is_usable = (
        shop is not None
        and shop.join_code_enabled
        and not (shop.join_code_expires_at and timezone.now() >= shop.join_code_expires_at)
    )
    if not is_usable:
        raise DomainError(INVALID_CODE_MESSAGE, code="join_code.invalid", status=400)

    existing = Membership.objects.filter(user=user, shop=shop).first()
    if existing:
        if existing.status == Membership.StatusChoices.ACTIVE:
            raise ConflictError("You are already an active member of this shop.", code="join_code.already_member")
        if existing.status == Membership.StatusChoices.REQUESTED:
            return existing
        if existing.status == Membership.StatusChoices.SUSPENDED:
            raise DomainError("Your access to this shop has been suspended.", code="join_code.suspended", status=403)
        if existing.status == Membership.StatusChoices.REMOVED:
            existing.status = Membership.StatusChoices.REQUESTED
            existing.role = None
            existing.display_name = user.name or existing.display_name
            existing.save(update_fields=["status", "role", "display_name", "updated_at"])
            return existing

    return Membership.objects.create(
        user=user,
        shop=shop,
        role=None,
        status=Membership.StatusChoices.REQUESTED,
        display_name=user.name or "Staff Member",
    )


@transaction.atomic
def approve_join_request(*, actor: Membership, membership_id, role_id) -> Membership:
    membership = (
        Membership.objects.filter(
            id=membership_id,
            shop=actor.shop,
            status=Membership.StatusChoices.REQUESTED,
        )
        .select_related("user", "shop")
        .first()
    )
    if not membership:
        raise NotFoundError("Join request not found or already processed.", code="request.not_found")

    role = Role.objects.filter(id=role_id).first()
    if not role:
        raise NotFoundError("Role not found.", code="role.not_found")

    if role.name.strip().lower() == "owner":
        raise DomainError("Owner role cannot be assigned through staff approval.", code="role.cannot_assign_owner")

    if role.organization_id and role.organization_id != actor.shop.organization_id:
        raise DomainError("Role does not belong to this organization.", code="role.invalid")

    membership.role = role
    membership.status = Membership.StatusChoices.ACTIVE
    membership.save(update_fields=["role", "status", "updated_at"])
    return membership


@transaction.atomic
def reject_join_request(*, actor: Membership, membership_id) -> Membership:
    membership = Membership.objects.filter(
        id=membership_id,
        shop=actor.shop,
        status=Membership.StatusChoices.REQUESTED,
    ).first()
    if not membership:
        raise NotFoundError("Join request not found or already processed.", code="request.not_found")

    membership.status = Membership.StatusChoices.REMOVED
    membership.save(update_fields=["status", "updated_at"])
    return membership
