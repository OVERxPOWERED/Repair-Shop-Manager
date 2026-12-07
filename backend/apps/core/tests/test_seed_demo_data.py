"""seed_demo_data safety (audit L8): never seeds by accident into production or into a real owner's account."""

import pytest
from django.core.management import CommandError, call_command

from apps.accounts.models import User
from apps.customers.models import Customer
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
