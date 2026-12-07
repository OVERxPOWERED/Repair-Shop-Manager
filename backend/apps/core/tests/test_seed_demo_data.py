"""seed_demo_data safety (audit L8): never seeds by accident into production or into a real owner's account."""

import datetime

import pytest
from django.core.management import CommandError, call_command
from django.db.models import Sum

from apps.accounts.models import User
from apps.billing.models import Invoice, Payment
from apps.core.time import IST, today_ist
from apps.customers.models import Customer
from apps.devices.models import Device, DeviceIdentifier
from apps.jobs.models import Job, JobStatus
from apps.tenancy.models import Membership, Shop

pytestmark = pytest.mark.django_db


def test_refuses_outside_debug_without_flag(settings):
    settings.IS_TESTING = False
    settings.DEBUG = False
    with pytest.raises(CommandError, match="--allow-production"):
        call_command("seed_demo_data", "--reviewer", "--jobs", "2")


def test_allow_production_flag_permits_reviewer_seed(settings):
    settings.IS_TESTING = False
    settings.DEBUG = False
    call_command("seed_demo_data", "--reviewer", "--jobs", "2", "--allow-production")
    assert Shop.objects.filter(name="FixPro Reviewer Demo").exists()


def test_refuses_to_mix_demo_into_a_real_owner_account(world):
    real_owner = world.owner_a
    real_owner.phone = "+919812345678"
    real_owner.save()
    with pytest.raises(CommandError, match="already belongs to other shops"):
        call_command("seed_demo_data", "--phone", "+919812345678", "--jobs", "2")


def test_seed_into_google_account_by_email():
    user = User.objects.create_user(email="owner@example.com", name="Owner")
    call_command("seed_demo_data", "--email", "owner@example.com", "--jobs", "3", "--shop-name", "Sales Demo")
    assert Membership.objects.filter(user=user, shop__name="Sales Demo").exists()


def test_email_must_exist():
    with pytest.raises(CommandError, match="Sign in once with Google"):
        call_command("seed_demo_data", "--email", "nobody@example.com", "--jobs", "2")


def test_demo_customer_numbers_are_not_real_mobile_numbers():
    call_command("seed_demo_data", "--jobs", "4", "--shop-name", "Phones Demo")
    phones = list(Customer.objects.filter(shop__name="Phones Demo").values_list("phone", flat=True))
    assert phones
    assert all(p.startswith("+915555") for p in phones)


def test_reseeding_the_same_demo_shop_is_allowed():
    call_command("seed_demo_data", "--jobs", "2", "--shop-name", "Again Demo", "--phone", "+919800000001")
    call_command("seed_demo_data", "--jobs", "2", "--shop-name", "Again Demo", "--phone", "+919800000001")
    assert Shop.objects.filter(name="Again Demo").count() == 1


def test_demo_mode_mobile_consistency():
    call_command(
        "seed_demo_data",
        "--trade",
        "mobile",
        "--jobs",
        "30",
        "--shop-name",
        "Mobile Demo Shop",
        "--phone",
        "+919800000011",
    )
    shop = Shop.objects.get(name="Mobile Demo Shop")
    assert shop.shop_type == Shop.ShopTypeChoices.MOBILE

    phones = list(Customer.objects.filter(shop=shop).values_list("phone", flat=True))
    assert phones
    assert all(p.startswith("+915555") for p in phones)

    jobs = list(
        Job.objects.filter(shop=shop)
        .select_related("device")
        .prefetch_related("line_items", "status_history", "invoices")
    )
    assert len(jobs) == 30

    for job in jobs:
        # Device belongs to job's customer
        assert job.device.customer_id == job.customer_id

        # Job total equals sum of active line items
        items_sum = sum(li.line_total_paise for li in job.line_items.filter(deleted_at__isnull=True))
        assert job.total_paise == items_sum

        # Status history exists and ends on current status; non-received jobs have >= 2 transitions
        history = list(job.status_history.order_by("changed_at"))
        assert history
        assert history[-1].to_status == job.status
        assert [h.changed_at for h in history] == sorted(h.changed_at for h in history)
        if job.status != JobStatus.RECEIVED:
            assert len(history) >= 2

        # Every delivered job with an invoice has payments summing to <= invoice total
        if job.status == JobStatus.DELIVERED:
            inv = job.invoices.filter(status=Invoice.Status.ISSUED, deleted_at__isnull=True).first()
            if inv is not None:
                paid_sum = (
                    Payment.objects.filter(
                        invoice=inv,
                        direction=Payment.Direction.IN,
                        deleted_at__isnull=True,
                    ).aggregate(total=Sum("amount_paise"))["total"]
                    or 0
                )
                assert paid_sum <= inv.total_paise

    # At least 2 payments dated today (IST)
    today = today_ist()
    start_utc = datetime.datetime.combine(today, datetime.time.min, tzinfo=IST).astimezone(datetime.UTC)
    end_utc = datetime.datetime.combine(today, datetime.time.max, tzinfo=IST).astimezone(datetime.UTC)
    today_payments = Payment.objects.filter(
        shop=shop,
        direction=Payment.Direction.IN,
        received_at__range=(start_utc, end_utc),
        deleted_at__isnull=True,
    ).count()
    assert today_payments >= 2


def test_demo_mode_tv_appliance_visits_and_identifiers():
    call_command(
        "seed_demo_data",
        "--trade",
        "tv_appliance",
        "--jobs",
        "25",
        "--shop-name",
        "Appliance Demo Shop",
        "--phone",
        "+919800000012",
    )
    shop = Shop.objects.get(name="Appliance Demo Shop")
    assert shop.shop_type == Shop.ShopTypeChoices.TV_APPLIANCE

    devices = list(Device.objects.filter(shop=shop).prefetch_related("identifiers"))
    assert devices
    assert all(d.category != "mobile" for d in devices)

    for dev in devices:
        if dev.category not in ("mobile", "tablet"):
            ident_types = [i.type for i in dev.identifiers.all()]
            assert DeviceIdentifier.Type.SERIAL in ident_types
            assert DeviceIdentifier.Type.IMEI1 not in ident_types
            assert DeviceIdentifier.Type.IMEI2 not in ident_types

    today = today_ist()
    onsite_today = list(
        Job.objects.filter(
            shop=shop,
            service_mode=Job.ServiceMode.ON_SITE,
            visit_date=today,
        )
    )
    assert len(onsite_today) == 3
    assert {j.visit_slot for j in onsite_today} == {
        Job.VisitSlot.MORNING,
        Job.VisitSlot.AFTERNOON,
        Job.VisitSlot.EVENING,
    }
    assert all(bool(j.visit_address) for j in onsite_today)
    assert any(j.line_items.filter(deleted_at__isnull=True).exists() for j in onsite_today)

    upcoming_pickups = list(
        Job.objects.filter(
            shop=shop,
            service_mode=Job.ServiceMode.PICKUP_DROP,
            visit_date__gt=today,
        )
    )
    assert len(upcoming_pickups) == 2
    assert all(bool(j.visit_address) for j in upcoming_pickups)


def test_bulk_mode_device_belongs_to_customer():
    call_command(
        "seed_demo_data",
        "--trade",
        "computer",
        "--jobs",
        "300",
        "--shop-name",
        "Bulk Demo Shop",
        "--phone",
        "+919800000013",
    )
    shop = Shop.objects.get(name="Bulk Demo Shop")
    assert shop.shop_type == Shop.ShopTypeChoices.COMPUTER

    jobs = list(Job.objects.filter(shop=shop).select_related("device"))
    assert len(jobs) == 300
    assert all(j.device.customer_id == j.customer_id for j in jobs)
    assert all(j.device.category in ("laptop", "desktop", "printer", "tablet", "other") for j in jobs)
