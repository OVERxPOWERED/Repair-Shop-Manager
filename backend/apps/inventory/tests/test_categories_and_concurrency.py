import re
import threading
from decimal import Decimal
from importlib import import_module

import pytest
from django.apps import apps as django_apps
from django.db import connection

from apps.inventory.models import Item, ItemCategory
from apps.inventory.seeds import DEFAULT_ITEM_CATEGORIES, seed_item_categories
from apps.inventory.services import adjust_item_stock
from apps.tenancy.services import seed_shop_catalogs


@pytest.mark.django_db
def test_seed_item_categories_and_data_migration_reverse(world):
    cats = list(ItemCategory.objects.filter(shop=world.shop_a))
    expected_codes = [c["code"] for c in DEFAULT_ITEM_CATEGORIES]
    assert [c.code for c in cats] == expected_codes
    assert len(cats) == 16
    assert all(c.is_system and c.is_active for c in cats)

    # Idempotent re-seeding
    seed_item_categories(world.shop_a)
    seed_shop_catalogs(world.shop_a)
    assert ItemCategory.objects.filter(shop=world.shop_a).count() == 16

    # Data migration forward & reverse
    mig = import_module("apps.inventory.migrations.0003_seed_item_categories")
    ItemCategory.all_objects.filter(shop=world.shop_a).hard_delete()
    ItemCategory.objects.create(shop=world.shop_a, code="custom_tool", name="Custom Tool", is_system=False)

    mig.seed_item_categories_for_existing_shops(django_apps, None)
    codes = set(ItemCategory.objects.filter(shop=world.shop_a).values_list("code", flat=True))
    for code in expected_codes:
        assert code in codes
    assert "custom_tool" in codes

    mig.unseed_item_categories_for_existing_shops(django_apps, None)
    remaining = list(ItemCategory.objects.filter(shop=world.shop_a).values_list("code", flat=True))
    assert remaining == ["custom_tool"]


@pytest.mark.django_db
def test_item_category_crud_hindi_and_delete_guards(world, client_for):
    shop = world.shop_a
    owner = client_for(world.owner_a, shop)

    # Custom Hindi category gets custom_<8 hex> code
    r_hindi = owner.post("/api/v1/item-categories/", {"name": "चार्जिंग पिन"}, format="json")
    assert r_hindi.status_code == 201, r_hindi.json()
    hindi_cat = r_hindi.json()["data"]
    assert re.fullmatch(r"custom_[0-9a-f]{8}", hindi_cat["code"])
    assert hindi_cat["is_system"] is False

    # System category cannot be deleted
    sys_cat = ItemCategory.objects.get(shop=shop, code="display")
    r_sys_del = owner.delete(f"/api/v1/item-categories/{sys_cat.id}/")
    assert r_sys_del.status_code == 400
    assert r_sys_del.json()["error"]["code"] == "item_category.system_locked"

    # Category in use by an item cannot be deleted
    Item.objects.create(shop=shop, category_id=hindi_cat["id"], name="Type-C Jack")
    r_used_del = owner.delete(f"/api/v1/item-categories/{hindi_cat['id']}/")
    assert r_used_del.status_code == 400
    assert r_used_del.json()["error"]["code"] == "item_category.in_use"

    # Unused custom category can be updated (with If-Match) and soft-deleted
    r_custom = owner.post("/api/v1/item-categories/", {"name": "Soldering Flux"}, format="json")
    assert r_custom.status_code == 201
    c_data = r_custom.json()["data"]
    assert c_data["code"] == "soldering_flux"

    r_patch = owner.patch(
        f"/api/v1/item-categories/{c_data['id']}/",
        {"is_active": False},
        format="json",
        HTTP_IF_MATCH=str(c_data["version"]),
    )
    assert r_patch.status_code == 200
    assert r_patch.json()["data"]["is_active"] is False

    r_del = owner.delete(f"/api/v1/item-categories/{c_data['id']}/")
    assert r_del.status_code == 204


@pytest.mark.django_db(transaction=True)
def test_concurrent_adjustments_leave_consistent_qty(world):
    shop = world.shop_a
    item = Item.objects.create(shop=shop, name="Concurrent Test Part")
    adjust_item_stock(
        shop=shop,
        item=item,
        actor=world.owner_a,
        quantity=Decimal("20.000"),
        reason="Initial stock",
    )

    errors = []
    barrier = threading.Barrier(2)

    def worker(qty: Decimal, reason: str):
        try:
            barrier.wait(timeout=5)
            adjust_item_stock(
                shop=shop,
                item=item,
                actor=world.owner_a,
                quantity=qty,
                reason=reason,
            )
        except Exception as exc:  # pragma: no cover
            errors.append(exc)
        finally:
            connection.close()

    t1 = threading.Thread(target=worker, args=(Decimal("-3.000"), "Damaged batch"))
    t2 = threading.Thread(target=worker, args=(Decimal("5.000"), "Found in shelf"))
    t1.start()
    t2.start()
    t1.join()
    t2.join()

    assert not errors, f"Concurrency errors: {errors}"
    item.refresh_from_db()
    assert item.qty_on_hand == Decimal("22.000")
