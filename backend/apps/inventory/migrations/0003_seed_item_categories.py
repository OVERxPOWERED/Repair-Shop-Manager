from django.db import migrations

DEFAULT_ITEM_CATEGORIES = [
    {"code": "display", "name": "Display", "sort_order": 1},
    {"code": "battery", "name": "Battery", "sort_order": 2},
    {"code": "charging_port", "name": "Charging Port", "sort_order": 3},
    {"code": "back_panel", "name": "Back Panel", "sort_order": 4},
    {"code": "camera", "name": "Camera", "sort_order": 5},
    {"code": "speaker_mic", "name": "Speaker & Mic", "sort_order": 6},
    {"code": "ic_chip", "name": "IC & Chip", "sort_order": 7},
    {"code": "keyboard", "name": "Keyboard", "sort_order": 8},
    {"code": "ram_storage", "name": "RAM & Storage", "sort_order": 9},
    {"code": "cable_charger", "name": "Cable & Charger", "sort_order": 10},
    {"code": "cover_glass", "name": "Cover & Tempered Glass", "sort_order": 11},
    {"code": "gas_refrigerant", "name": "Gas & Refrigerant", "sort_order": 12},
    {"code": "compressor_motor", "name": "Compressor & Motor", "sort_order": 13},
    {"code": "pcb_board", "name": "PCB Board", "sort_order": 14},
    {"code": "remote", "name": "Remote", "sort_order": 15},
    {"code": "other", "name": "Other", "sort_order": 16},
]


def seed_item_categories_for_existing_shops(apps, schema_editor):
    Shop = apps.get_model("tenancy", "Shop")
    ItemCategory = apps.get_model("inventory", "ItemCategory")

    for shop in Shop.objects.all().iterator():
        existing_codes = set(
            ItemCategory.objects.filter(shop=shop, deleted_at__isnull=True).values_list("code", flat=True)
        )
        to_create = [
            ItemCategory(
                shop=shop,
                code=item["code"],
                name=item["name"],
                is_system=True,
                is_active=True,
                sort_order=item["sort_order"],
            )
            for item in DEFAULT_ITEM_CATEGORIES
            if item["code"] not in existing_codes
        ]
        if to_create:
            ItemCategory.objects.bulk_create(to_create, ignore_conflicts=True)


def unseed_item_categories_for_existing_shops(apps, schema_editor):
    ItemCategory = apps.get_model("inventory", "ItemCategory")
    seeded_codes = [item["code"] for item in DEFAULT_ITEM_CATEGORIES]
    ItemCategory.objects.filter(is_system=True, code__in=seeded_codes).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("inventory", "0002_stockpurchase_stockpurchaseline_and_more"),
    ]

    operations = [
        migrations.RunPython(
            seed_item_categories_for_existing_shops,
            unseed_item_categories_for_existing_shops,
        ),
    ]
