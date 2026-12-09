"""Default item category seeds per shop."""

DEFAULT_ITEM_CATEGORIES: list[dict] = [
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


def seed_item_categories(shop) -> None:
    """Seeds the default system item categories for a shop (idempotent)."""
    from apps.inventory.models import ItemCategory

    for item in DEFAULT_ITEM_CATEGORIES:
        ItemCategory.all_objects.get_or_create(
            shop=shop,
            code=item["code"],
            deleted_at__isnull=True,
            defaults={
                "name": item["name"],
                "is_system": True,
                "is_active": True,
                "sort_order": item["sort_order"],
            },
        )
