import re
from importlib import import_module

import pytest
from django.apps import apps as django_apps

from apps.audit.models import AuditLog
from apps.core.testing import assert_other_shop_hidden
from apps.khata.models import Expense, ExpenseCategory
from apps.khata.seeds import DEFAULT_EXPENSE_CATEGORIES, seed_expense_categories
from apps.tenancy.models import Membership, Role

pytestmark = pytest.mark.django_db


def test_new_shop_seeds_expense_categories_idempotently(world):
    cats = list(ExpenseCategory.objects.filter(shop=world.shop_a))
    expected_codes = [c["code"] for c in DEFAULT_EXPENSE_CATEGORIES]
    assert [c.code for c in cats] == expected_codes
    assert all(c.is_system and c.is_active for c in cats)

    # Re-seeding does not duplicate
    seed_expense_categories(world.shop_a)
    assert ExpenseCategory.objects.filter(shop=world.shop_a).count() == len(DEFAULT_EXPENSE_CATEGORIES)


def test_data_migration_seeds_and_reverses_cleanly(world):
    mig = import_module("apps.khata.migrations.0002_seed_expense_categories")
    shop = world.shop_a

    # Start clean
    ExpenseCategory.all_objects.filter(shop=shop).hard_delete()
    # Add a custom category that should survive reverse
    ExpenseCategory.objects.create(shop=shop, code="custom_tea", name="Special Tea", is_system=False)

    mig.seed_expense_categories_for_existing_shops(django_apps, None)
    codes = set(ExpenseCategory.objects.filter(shop=shop).values_list("code", flat=True))
    for item in DEFAULT_EXPENSE_CATEGORIES:
        assert item["code"] in codes
    assert "custom_tea" in codes

    # Reverse cleans only the seeded system categories
    mig.unseed_expense_categories_for_existing_shops(django_apps, None)
    remaining = list(ExpenseCategory.objects.filter(shop=shop).values_list("code", flat=True))
    assert remaining == ["custom_tea"]


def test_expense_category_permissions_and_profit_role_read_access(world, client_for):
    owner = client_for(world.owner_a, world.shop_a)
    manager = client_for(world.manager_a, world.shop_a)
    front_desk = client_for(world.front_desk_a, world.shop_a)
    engineer = client_for(world.engineer_a, world.shop_a)

    assert owner.get("/api/v1/expense-categories/").status_code == 200
    assert manager.get("/api/v1/expense-categories/").status_code == 200
    assert front_desk.get("/api/v1/expense-categories/").status_code == 403
    assert engineer.get("/api/v1/expense-categories/").status_code == 403
    assert engineer.post("/api/v1/expense-categories/", {"name": "Blocked"}, format="json").status_code == 403
    assert front_desk.post("/api/v1/expense-categories/", {"name": "Blocked"}, format="json").status_code == 403

    # Custom role with reports.view_profit only can list/retrieve but cannot write
    profit_role = Role.objects.create(
        organization=world.org_a,
        name="Accountant",
        is_system=False,
        permissions=["reports.view_profit"],
    )
    from apps.accounts.models import User

    acc_user = User.objects.create_user(phone="+919000000091", name="Accountant")
    Membership.objects.create(
        user=acc_user,
        shop=world.shop_a,
        role=profit_role,
        status=Membership.StatusChoices.ACTIVE,
    )
    acc_client = client_for(acc_user, world.shop_a)
    assert acc_client.get("/api/v1/expense-categories/").status_code == 200
    assert acc_client.post("/api/v1/expense-categories/", {"name": "Denied"}, format="json").status_code == 403


def test_custom_hindi_category_hide_and_delete_guards(world, client_for):
    owner = client_for(world.owner_a, world.shop_a)

    # Create custom Hindi category -> custom_<hex> code
    r_create = owner.post("/api/v1/expense-categories/", {"name": "चाय नाश्ता"}, format="json")
    assert r_create.status_code == 201
    cat_data = r_create.json()["data"]
    assert re.match(r"^custom_[0-9a-f]{8}$", cat_data["code"])
    assert cat_data["is_system"] is False

    # Hide category (requires If-Match)
    r_hide = owner.patch(
        f"/api/v1/expense-categories/{cat_data['id']}/",
        {"is_active": False},
        format="json",
        HTTP_IF_MATCH=str(cat_data["version"]),
    )
    assert r_hide.status_code == 200
    assert r_hide.json()["data"]["is_active"] is False
    assert AuditLog.objects.filter(shop=world.shop_a, action="expense_category.deactivated").exists()

    # System category cannot be deleted
    sys_cat = ExpenseCategory.objects.get(shop=world.shop_a, code="rent")
    r_del_sys = owner.delete(f"/api/v1/expense-categories/{sys_cat.id}/")
    assert r_del_sys.status_code == 400
    assert r_del_sys.json()["error"]["code"] == "expense_category.system_locked"

    # Category in use cannot be deleted
    custom_cat = ExpenseCategory.objects.get(id=cat_data["id"])
    Expense.objects.create(shop=world.shop_a, category=custom_cat, amount_paise=5000, paid_via="cash")
    r_del_used = owner.delete(f"/api/v1/expense-categories/{custom_cat.id}/")
    assert r_del_used.status_code == 400
    assert r_del_used.json()["error"]["code"] == "expense_category.in_use"

    # Unused custom category can be deleted
    r_unused = owner.post("/api/v1/expense-categories/", {"name": "Misc Tools"}, format="json")
    assert r_unused.status_code == 201
    unused_id = r_unused.json()["data"]["id"]
    assert owner.delete(f"/api/v1/expense-categories/{unused_id}/").status_code == 204

    # Other shop isolation
    other_cat = ExpenseCategory.objects.get(shop=world.shop_b, code="rent")
    assert_other_shop_hidden(owner, f"/api/v1/expense-categories/{other_cat.id}/")
