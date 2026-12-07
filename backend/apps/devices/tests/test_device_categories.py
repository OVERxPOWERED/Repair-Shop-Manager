import re
from importlib import import_module

import pytest
from django.apps import apps as django_apps

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.core.testing import assert_other_shop_hidden
from apps.customers.models import Customer
from apps.devices.models import Device, DeviceCategory
from apps.devices.seeds import ALL_CATEGORY_CODES, DEFAULT_CATEGORIES, TRADE_CATEGORIES, seed_device_categories
from apps.tenancy.models import Shop, ShopBrand
from apps.tenancy.services import create_organization_and_shop, seed_shop_catalogs

pytestmark = pytest.mark.django_db


def test_seeding_by_shop_type_and_idempotency(world):
    owner = User.objects.create_user(phone="+919000000101", name="Multi Trade Owner")

    expected_active = {
        Shop.ShopTypeChoices.MOBILE: set(TRADE_CATEGORIES["mobile"]),
        Shop.ShopTypeChoices.COMPUTER: set(TRADE_CATEGORIES["computer"]),
        Shop.ShopTypeChoices.TV_APPLIANCE: set(TRADE_CATEGORIES["tv_appliance"]),
        Shop.ShopTypeChoices.OTHER: set(ALL_CATEGORY_CODES),
    }

    for idx, (shop_type, active_codes) in enumerate(expected_active.items()):
        _, shop, _ = create_organization_and_shop(
            owner_user=owner,
            org_name=f"Org {idx}",
            shop_name=f"Shop {shop_type}",
            shop_type=shop_type,
        )
        cats = list(DeviceCategory.objects.filter(shop=shop))
        assert len(cats) == len(DEFAULT_CATEGORIES) == 19
        assert {c.code for c in cats if c.is_active} == active_codes
        assert all(c.is_system for c in cats)

        by_code = {c.code: c for c in cats}
        assert by_code["mobile"].identifier_types == ["imei", "serial"]
        assert by_code["tablet"].identifier_types == ["imei", "serial"]
        assert by_code["ac"].identifier_types == ["serial", "model_no"]
        assert by_code["mobile"].supports_lock is True
        assert by_code["laptop"].supports_lock is True
        assert by_code["smartwatch"].supports_lock is True
        assert by_code["ac"].supports_lock is False

        # Seeding twice creates no duplicates
        seed_shop_catalogs(shop)
        seed_device_categories(shop)
        assert DeviceCategory.objects.filter(shop=shop).count() == 19


def test_data_migration_activates_used_device_categories_only(world):
    mig = import_module("apps.devices.migrations.0004_seed_device_categories")
    shop = world.shop_a
    cust = Customer.objects.create(shop=shop, name="Migration Customer", phone="+919800000201")

    # Simulate pre-migration state where DeviceCategory rows do not exist yet
    DeviceCategory.all_objects.filter(shop=shop).hard_delete()

    # Non-deleted device using 'appliance' (normally inactive for mobile shop) -> must end up active
    Device.objects.create(shop=shop, customer=cust, category="appliance", model="LG Fridge")
    # Soft-deleted device using 'cctv' -> must NOT activate 'cctv'
    deleted_dev = Device.objects.create(shop=shop, customer=cust, category="cctv", model="CP Plus")
    deleted_dev.soft_delete()
    # Non-deleted device using a custom code not in DEFAULT_CATEGORIES -> created as active custom category
    Device.objects.create(shop=shop, customer=cust, category="ev_charger", model="Ather")
    # Brand whose code has no category row -> gets an inactive category row
    ShopBrand.objects.create(shop=shop, device_category="projector", name="Epson")

    mig.seed_categories_for_existing_shops(django_apps, None)

    by_code = {c.code: c for c in DeviceCategory.objects.filter(shop=shop)}
    assert by_code["appliance"].is_active is True
    assert by_code["cctv"].is_active is False
    assert by_code["ac"].is_active is False
    assert by_code["mobile"].is_active is True
    assert by_code["ev_charger"].is_active is True
    assert by_code["ev_charger"].is_system is False
    assert by_code["projector"].is_active is False
    assert by_code["projector"].is_system is False


def test_device_category_permissions_and_filtering(world, client_for):
    eng = client_for(world.engineer_a, world.shop_a)
    owner = client_for(world.owner_a, world.shop_a)

    # Engineer can list and retrieve
    r_list = eng.get("/api/v1/device-categories/?is_active=true")
    assert r_list.status_code == 200
    items = r_list.json()["data"]
    assert {i["code"] for i in items} == set(TRADE_CATEGORIES["mobile"])
    assert items == sorted(items, key=lambda x: (x["sort_order"], x["name"]))

    cat_id = items[0]["id"]
    assert eng.get(f"/api/v1/device-categories/{cat_id}/").status_code == 200

    # Engineer cannot create, update, or delete
    assert eng.post("/api/v1/device-categories/", {"name": "Drone"}, format="json").status_code == 403
    assert (
        eng.patch(
            f"/api/v1/device-categories/{cat_id}/",
            {"name": "Renamed"},
            format="json",
            HTTP_IF_MATCH="1",
        ).status_code
        == 403
    )
    assert eng.delete(f"/api/v1/device-categories/{cat_id}/").status_code == 403

    # Owner can create, update, deactivate, and delete custom category
    r_create = owner.post(
        "/api/v1/device-categories/",
        {
            "name": "Air Cooler",
            "icon": "wind",
            "identifier_types": ["serial", "model_no"],
            "fault_chips": ["  Motor jammed ", "गैस भरवानी है"],
            "condition_tags": ["Body rusted"],
        },
        format="json",
    )
    assert r_create.status_code == 201, r_create.json()
    created = r_create.json()["data"]
    assert created["code"] == "air_cooler"
    assert created["is_system"] is False
    assert created["fault_chips"] == ["Motor jammed", "गैस भरवानी है"]
    assert AuditLog.objects.filter(
        shop=world.shop_a, action="device_category.created", entity_id=created["id"]
    ).exists()

    # Update + deactivate
    r_patch = owner.patch(
        f"/api/v1/device-categories/{created['id']}/",
        {"is_active": False, "fault_chips": ["Pump fault"]},
        format="json",
        HTTP_IF_MATCH="1",
    )
    assert r_patch.status_code == 200, r_patch.json()
    assert r_patch.json()["data"]["is_active"] is False
    assert AuditLog.objects.filter(
        shop=world.shop_a, action="device_category.deactivated", entity_id=created["id"]
    ).exists()

    # Filter inactive
    r_inactive = owner.get("/api/v1/device-categories/?is_active=false")
    assert r_inactive.status_code == 200
    assert any(i["code"] == "air_cooler" for i in r_inactive.json()["data"])

    # Soft delete unused custom category
    r_del = owner.delete(f"/api/v1/device-categories/{created['id']}/")
    assert r_del.status_code == 204
    assert not DeviceCategory.objects.filter(id=created["id"]).exists()
    assert DeviceCategory.all_objects.filter(id=created["id"]).exists()
    assert AuditLog.objects.filter(
        shop=world.shop_a, action="device_category.deleted", entity_id=created["id"]
    ).exists()


def test_other_shop_category_hidden(world, client_for):
    cat_b = DeviceCategory.objects.filter(shop=world.shop_b, code="mobile").first()
    assert cat_b is not None
    c_a = client_for(world.owner_a, world.shop_a)
    assert_other_shop_hidden(c_a, f"/api/v1/device-categories/{cat_b.id}/")


def test_system_category_locked_and_code_immutable(world, client_for):
    owner = client_for(world.owner_a, world.shop_a)
    sys_cat = DeviceCategory.objects.get(shop=world.shop_a, code="mobile")

    # Delete system category -> 400 device_category.system_locked
    r_del = owner.delete(f"/api/v1/device-categories/{sys_cat.id}/")
    assert r_del.status_code == 400
    assert r_del.json()["error"]["code"] == "device_category.system_locked"

    # Attempt to change code -> ignored; code stays 'mobile'
    r_patch = owner.patch(
        f"/api/v1/device-categories/{sys_cat.id}/",
        {"code": "hacked_code", "default_warranty_days": 45},
        format="json",
        HTTP_IF_MATCH=str(sys_cat.version),
    )
    assert r_patch.status_code == 200
    sys_cat.refresh_from_db()
    assert sys_cat.code == "mobile"
    assert sys_cat.default_warranty_days == 45

    # Explicit duplicate code on create -> 400
    r_dup = owner.post(
        "/api/v1/device-categories/",
        {"name": "Mobile Extra", "code": "mobile"},
        format="json",
    )
    assert r_dup.status_code == 400
    assert "code" in r_dup.json()["error"]["fields"]


def test_device_category_code_derivation_hindi_and_collisions(world, client_for):
    owner = client_for(world.owner_a, world.shop_a)

    # Hindi name with no code -> custom_<8 hex>, keeps Hindi name
    r_hindi = owner.post(
        "/api/v1/device-categories/",
        {"name": "मिक्सर ग्राइंडर"},
        format="json",
    )
    assert r_hindi.status_code == 201, r_hindi.json()
    hindi_data = r_hindi.json()["data"]
    assert hindi_data["name"] == "मिक्सर ग्राइंडर"
    assert re.fullmatch(r"custom_[0-9a-f]{8}", hindi_data["code"])

    # Two categories named 'Cooler' get 'cooler' and 'cooler_2'
    r_c1 = owner.post("/api/v1/device-categories/", {"name": "Cooler"}, format="json")
    assert r_c1.status_code == 201, r_c1.json()
    assert r_c1.json()["data"]["code"] == "cooler"

    r_c2 = owner.post("/api/v1/device-categories/", {"name": "Cooler"}, format="json")
    assert r_c2.status_code == 201, r_c2.json()
    assert r_c2.json()["data"]["code"] == "cooler_2"

    # Explicit duplicate code -> 400
    r_explicit_dup = owner.post(
        "/api/v1/device-categories/",
        {"name": "Another Cooler", "code": "cooler"},
        format="json",
    )
    assert r_explicit_dup.status_code == 400
    assert "code" in r_explicit_dup.json()["error"]["fields"]


def test_in_use_custom_category_cannot_be_deleted(world, client_for):
    owner = client_for(world.owner_a, world.shop_a)
    r_cat = owner.post("/api/v1/device-categories/", {"name": "Drone"}, format="json")
    assert r_cat.status_code == 201
    cat_id = r_cat.json()["data"]["id"]

    cust = Customer.objects.create(shop=world.shop_a, name="Raju", phone="+919800000301")
    r_dev = owner.post(
        "/api/v1/devices/",
        {"customer_id": str(cust.id), "category": "drone", "model": "DJI Mini 3"},
        format="json",
    )
    assert r_dev.status_code == 201

    r_del = owner.delete(f"/api/v1/device-categories/{cat_id}/")
    assert r_del.status_code == 400
    assert r_del.json()["error"]["code"] == "device_category.in_use"


def test_device_and_brand_category_validation(world, client_for):
    owner = client_for(world.owner_a, world.shop_a)
    cust = Customer.objects.create(shop=world.shop_a, name="Amit", phone="+919800000401")

    # 1. Inactive category on shop_a (mobile shop -> 'ac' is inactive) -> 400 device.category_invalid
    r_inactive = owner.post(
        "/api/v1/devices/",
        {"customer_id": str(cust.id), "category": "ac", "model": "Split AC"},
        format="json",
    )
    assert r_inactive.status_code == 400
    assert r_inactive.json()["error"]["code"] == "device.category_invalid"
    assert "category" in r_inactive.json()["error"]["fields"]

    # 2. Unknown category -> 400 device.category_invalid
    r_unknown = owner.post(
        "/api/v1/devices/",
        {"customer_id": str(cust.id), "category": "spaceship", "model": "X1"},
        format="json",
    )
    assert r_unknown.status_code == 400
    assert r_unknown.json()["error"]["code"] == "device.category_invalid"

    # 3. Active category -> 201
    r_ok = owner.post(
        "/api/v1/devices/",
        {"customer_id": str(cust.id), "category": "smartwatch", "model": "Watch 6"},
        format="json",
    )
    assert r_ok.status_code == 201
    dev_id = r_ok.json()["data"]["id"]

    # 4. Deactivate smartwatch: existing device remains readable & editable when category unchanged
    sw_cat = DeviceCategory.objects.get(shop=world.shop_a, code="smartwatch")
    r_deact = owner.patch(
        f"/api/v1/device-categories/{sw_cat.id}/",
        {"is_active": False},
        format="json",
        HTTP_IF_MATCH=str(sw_cat.version),
    )
    assert r_deact.status_code == 200

    assert owner.get(f"/api/v1/devices/{dev_id}/").status_code == 200
    r_edit_same = owner.patch(
        f"/api/v1/devices/{dev_id}/",
        {"color": "Black", "category": "smartwatch"},
        format="json",
        HTTP_IF_MATCH="1",
    )
    assert r_edit_same.status_code == 200

    # Changing category to another inactive category fails
    r_edit_bad = owner.patch(
        f"/api/v1/devices/{dev_id}/",
        {"category": "ac"},
        format="json",
        HTTP_IF_MATCH="2",
    )
    assert r_edit_bad.status_code == 400
    assert r_edit_bad.json()["error"]["code"] == "device.category_invalid"

    # 5. Computer shop default 'mobile' is inactive -> omitted/mobile device create returns 400
    _, comp_shop, _ = create_organization_and_shop(
        owner_user=world.owner_a,
        org_name="Comp Org",
        shop_name="Comp Shop",
        shop_type=Shop.ShopTypeChoices.COMPUTER,
    )
    comp_client = client_for(world.owner_a, comp_shop)
    comp_cust = Customer.objects.create(shop=comp_shop, name="Neha", phone="+919800000402")
    r_comp_mobile = comp_client.post(
        "/api/v1/devices/",
        {"customer_id": str(comp_cust.id), "model": "Default Mobile"},
        format="json",
    )
    assert r_comp_mobile.status_code == 400
    assert r_comp_mobile.json()["error"]["code"] == "device.category_invalid"

    # 6. Brand create with unknown or inactive category -> 400 device.category_invalid
    r_brand_unknown = owner.post(
        "/api/v1/brands/",
        {"name": "Acme", "device_category": "unknown_cat"},
        format="json",
    )
    assert r_brand_unknown.status_code == 400
    assert r_brand_unknown.json()["error"]["code"] == "device.category_invalid"
    assert "device_category" in r_brand_unknown.json()["error"]["fields"]

    r_brand_inactive = owner.post(
        "/api/v1/brands/",
        {"name": "Daikin", "device_category": "ac"},
        format="json",
    )
    assert r_brand_inactive.status_code == 400
    assert r_brand_inactive.json()["error"]["code"] == "device.category_invalid"


@pytest.mark.parametrize(
    "payload,expected_field",
    [
        ({"name": "Test Cat", "fault_chips": "not_a_list"}, "fault_chips"),
        ({"name": "Test Cat", "fault_chips": [123]}, "fault_chips"),
        ({"name": "Test Cat", "fault_chips": ["   "]}, "fault_chips"),
        ({"name": "Test Cat", "fault_chips": ["a" * 41]}, "fault_chips"),
        ({"name": "Test Cat", "fault_chips": ["Gas Leak", "gas leak"]}, "fault_chips"),
        ({"name": "Test Cat", "fault_chips": [f"chip_{i}" for i in range(31)]}, "fault_chips"),
        ({"name": "Test Cat", "condition_tags": [""]}, "condition_tags"),
        ({"name": "Test Cat", "condition_tags": ["Scratched", "scratched"]}, "condition_tags"),
        ({"name": "Test Cat", "identifier_types": []}, "identifier_types"),
        ({"name": "Test Cat", "identifier_types": ["mac_address"]}, "identifier_types"),
        ({"name": "Test Cat", "identifier_types": "imei"}, "identifier_types"),
    ],
)
def test_device_category_json_field_validation(world, client_for, payload, expected_field):
    owner = client_for(world.owner_a, world.shop_a)
    r = owner.post("/api/v1/device-categories/", payload, format="json")
    assert r.status_code == 400
    assert expected_field in r.json()["error"]["fields"]
