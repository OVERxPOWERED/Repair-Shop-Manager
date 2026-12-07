from django.db import migrations

DEFAULT_CATEGORIES = [
    {
        "code": "mobile",
        "name": "Mobile",
        "icon": "smartphone",
        "sort_order": 1,
        "identifier_types": ["imei", "serial"],
        "supports_lock": True,
        "default_warranty_days": 30,
        "fault_chips": [
            "display",
            "battery",
            "charging",
            "speaker_mic",
            "camera",
            "software",
            "water_damage",
            "no_power",
        ],
        "condition_tags": [
            "screen_cracked",
            "touch_not_working",
            "display_lines",
            "back_glass_broken",
            "body_scratched",
            "body_dented",
            "liquid_damage",
            "battery_swollen",
        ],
    },
    {
        "code": "tablet",
        "name": "Tablet",
        "icon": "tablet",
        "sort_order": 2,
        "identifier_types": ["imei", "serial"],
        "supports_lock": True,
        "default_warranty_days": 30,
        "fault_chips": [
            "display",
            "battery",
            "charging",
            "speaker_mic",
            "camera",
            "software",
            "water_damage",
            "no_power",
        ],
        "condition_tags": [
            "screen_cracked",
            "touch_not_working",
            "display_lines",
            "back_glass_broken",
            "body_scratched",
            "body_dented",
            "liquid_damage",
            "battery_swollen",
        ],
    },
    {
        "code": "laptop",
        "name": "Laptop",
        "icon": "laptop",
        "sort_order": 3,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": True,
        "default_warranty_days": 30,
        "fault_chips": [
            "no_power",
            "screen_issue",
            "battery",
            "keyboard_touchpad",
            "charging_port",
            "overheating",
            "hinge_body",
            "ssd_ram_upgrade",
            "os_software",
            "liquid_spill",
        ],
        "condition_tags": [
            "screen_cracked",
            "hinge_loose",
            "missing_keys",
            "body_scratched",
            "body_dented",
            "liquid_damage",
            "battery_swollen",
            "missing_screws",
        ],
    },
    {
        "code": "desktop",
        "name": "Desktop",
        "icon": "monitor",
        "sort_order": 4,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": False,
        "default_warranty_days": 30,
        "fault_chips": [
            "no_power",
            "no_display",
            "slow_performance",
            "os_software",
            "smps_psu",
            "motherboard",
            "overheating",
            "hdd_ssd_issue",
            "usb_port_issue",
        ],
        "condition_tags": [
            "cabinet_dented",
            "body_scratched",
            "missing_side_panel",
            "dust_buildup",
            "broken_port",
            "missing_screws",
        ],
    },
    {
        "code": "tv",
        "name": "TV",
        "icon": "tv",
        "sort_order": 5,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": False,
        "default_warranty_days": 30,
        "fault_chips": [
            "no_power",
            "no_picture",
            "backlight_issue",
            "lines_on_screen",
            "no_sound",
            "hdmi_port",
            "remote_ir_issue",
            "wifi_smart_issue",
            "motherboard_tcon",
        ],
        "condition_tags": [
            "screen_cracked",
            "panel_scratched",
            "stand_missing",
            "body_scratched",
            "broken_port",
            "remote_missing",
        ],
    },
    {
        "code": "ac",
        "name": "AC",
        "icon": "air-vent",
        "sort_order": 6,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": False,
        "default_warranty_days": 30,
        "fault_chips": [
            "not_cooling",
            "gas_leak",
            "water_leak",
            "noisy",
            "not_starting",
            "remote_issue",
            "pcb_fault",
            "compressor_fault",
            "service_due",
            "bad_smell",
        ],
        "condition_tags": [
            "filter_dirty",
            "coil_damaged",
            "body_yellowed",
            "fins_bent",
            "drain_pipe_damaged",
            "remote_missing",
        ],
    },
    {
        "code": "refrigerator",
        "name": "Refrigerator",
        "icon": "refrigerator",
        "sort_order": 7,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": False,
        "default_warranty_days": 30,
        "fault_chips": [
            "not_cooling",
            "freezer_not_freezing",
            "water_leak",
            "noisy",
            "not_starting",
            "compressor_fault",
            "thermostat_pcb",
            "door_gasket",
            "gas_refill",
        ],
        "condition_tags": [
            "door_dented",
            "body_scratched",
            "rust_on_body",
            "gasket_torn",
            "shelf_cracked",
            "handle_broken",
        ],
    },
    {
        "code": "washing_machine",
        "name": "Washing Machine",
        "icon": "washing-machine",
        "sort_order": 8,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": False,
        "default_warranty_days": 30,
        "fault_chips": [
            "not_spinning",
            "not_draining",
            "water_leak",
            "noisy",
            "door_lock",
            "not_starting",
            "pcb_fault",
            "motor_fault",
            "inlet_valve",
        ],
        "condition_tags": [
            "body_dented",
            "rust_on_body",
            "lid_hinge_broken",
            "hose_damaged",
            "knob_missing",
            "drum_loose",
        ],
    },
    {
        "code": "microwave",
        "name": "Microwave",
        "icon": "microwave",
        "sort_order": 9,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": False,
        "default_warranty_days": 30,
        "fault_chips": [
            "not_heating",
            "not_starting",
            "turntable_not_rotating",
            "touchpad_panel",
            "sparking_inside",
            "door_switch",
            "magnetron_fault",
            "fuse_pcb_fault",
        ],
        "condition_tags": [
            "door_glass_cracked",
            "body_dented",
            "rust_inside",
            "turntable_plate_missing",
            "keypad_worn",
            "cord_damaged",
        ],
    },
    {
        "code": "water_purifier",
        "name": "Water Purifier",
        "icon": "droplets",
        "sort_order": 10,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": False,
        "default_warranty_days": 30,
        "fault_chips": [
            "no_water_flow",
            "slow_filtration",
            "water_leak",
            "bad_taste_smell",
            "filter_change",
            "pump_fault",
            "tds_issue",
            "not_starting",
        ],
        "condition_tags": [
            "body_cracked",
            "tank_scratched",
            "tap_leaking",
            "pipe_cut",
            "adapter_missing",
            "cover_loose",
        ],
    },
    {
        "code": "cctv",
        "name": "CCTV / DVR",
        "icon": "cctv",
        "sort_order": 11,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": False,
        "default_warranty_days": 30,
        "fault_chips": [
            "no_video",
            "dvr_nvr_not_booting",
            "hdd_not_recording",
            "night_vision_issue",
            "power_supply_fault",
            "blurry_image",
            "mobile_view_setup",
            "cable_connector",
        ],
        "condition_tags": [
            "housing_cracked",
            "lens_scratched",
            "mount_broken",
            "cable_cut",
            "adapter_missing",
            "water_ingress",
        ],
    },
    {
        "code": "printer",
        "name": "Printer",
        "icon": "printer",
        "sort_order": 12,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": False,
        "default_warranty_days": 30,
        "fault_chips": [
            "paper_jam",
            "not_printing",
            "blank_pages",
            "lines_smudges",
            "ink_toner_issue",
            "not_connecting",
            "not_starting",
            "pickup_roller",
        ],
        "condition_tags": [
            "tray_broken",
            "cover_cracked",
            "body_scratched",
            "roller_worn",
            "cable_missing",
            "ink_spilled",
        ],
    },
    {
        "code": "inverter_ups",
        "name": "Inverter / UPS",
        "icon": "battery-charging",
        "sort_order": 13,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": False,
        "default_warranty_days": 30,
        "fault_chips": [
            "no_backup",
            "not_charging",
            "overload_beep",
            "not_switching_on",
            "low_voltage_output",
            "pcb_fault",
            "fan_noisy",
            "battery_terminal",
        ],
        "condition_tags": [
            "body_dented",
            "body_scratched",
            "display_cracked",
            "cable_damaged",
            "terminal_corroded",
            "fan_grill_broken",
        ],
    },
    {
        "code": "audio",
        "name": "Audio / Speaker",
        "icon": "speaker",
        "sort_order": 14,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": False,
        "default_warranty_days": 30,
        "fault_chips": [
            "no_sound",
            "distorted_sound",
            "bluetooth_issue",
            "charging_port",
            "not_powering_on",
            "aux_mic_issue",
            "battery_drain",
            "amp_ic_fault",
        ],
        "condition_tags": [
            "grille_dented",
            "body_scratched",
            "knob_missing",
            "port_loose",
            "cable_frayed",
            "battery_swollen",
        ],
    },
    {
        "code": "camera",
        "name": "Camera",
        "icon": "camera",
        "sort_order": 15,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": False,
        "default_warranty_days": 30,
        "fault_chips": [
            "lens_stuck",
            "autofocus_issue",
            "not_powering_on",
            "sensor_dust",
            "card_slot_issue",
            "shutter_error",
            "flash_not_working",
            "battery_charging",
        ],
        "condition_tags": [
            "lens_scratched",
            "screen_cracked",
            "body_scratched",
            "grip_peeling",
            "battery_door_broken",
            "dust_inside",
        ],
    },
    {
        "code": "smartwatch",
        "name": "Smartwatch",
        "icon": "watch",
        "sort_order": 16,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": True,
        "default_warranty_days": 30,
        "fault_chips": [
            "display_issue",
            "not_charging",
            "battery_drain",
            "touch_not_working",
            "bluetooth_sync",
            "sensor_not_working",
            "strap_lug_broken",
            "water_damage",
        ],
        "condition_tags": [
            "screen_cracked",
            "body_scratched",
            "strap_torn",
            "button_stuck",
            "liquid_damage",
            "charger_missing",
        ],
    },
    {
        "code": "console",
        "name": "Gaming Console",
        "icon": "gamepad-2",
        "sort_order": 17,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": False,
        "default_warranty_days": 30,
        "fault_chips": [
            "hdmi_port_broken",
            "no_power",
            "overheating",
            "disc_drive_issue",
            "controller_drift",
            "no_display",
            "storage_os_issue",
            "usb_port_fault",
        ],
        "condition_tags": [
            "body_scratched",
            "body_cracked",
            "port_damaged",
            "vent_dusty",
            "warranty_seal_broken",
            "controller_worn",
        ],
    },
    {
        "code": "appliance",
        "name": "Other appliance",
        "icon": "wrench",
        "sort_order": 18,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": False,
        "default_warranty_days": 30,
        "fault_chips": [
            "not_starting",
            "power_cord_plug",
            "motor_fault",
            "overheating",
            "noisy",
            "switch_knob_issue",
            "pcb_fault",
            "heating_element",
        ],
        "condition_tags": [
            "body_dented",
            "body_scratched",
            "cord_damaged",
            "switch_broken",
            "jar_lid_cracked",
            "rust_on_body",
        ],
    },
    {
        "code": "other",
        "name": "Other",
        "icon": "wrench",
        "sort_order": 19,
        "identifier_types": ["serial", "model_no"],
        "supports_lock": False,
        "default_warranty_days": 30,
        "fault_chips": [
            "not_starting",
            "power_issue",
            "physical_damage",
            "noisy",
            "overheating",
            "wiring_fault",
            "pcb_fault",
            "servicing",
        ],
        "condition_tags": [
            "body_scratched",
            "body_dented",
            "body_cracked",
            "liquid_damage",
            "missing_parts",
            "cord_damaged",
        ],
    },
]

ALL_CATEGORY_CODES = tuple(cat["code"] for cat in DEFAULT_CATEGORIES)

TRADE_CATEGORIES = {
    "mobile": ("mobile", "tablet", "smartwatch", "other"),
    "computer": ("laptop", "desktop", "printer", "tablet", "other"),
    "tv_appliance": (
        "tv",
        "ac",
        "refrigerator",
        "washing_machine",
        "microwave",
        "water_purifier",
        "inverter_ups",
        "audio",
        "appliance",
        "other",
    ),
    "other": ALL_CATEGORY_CODES,
}


def seed_categories_for_existing_shops(apps, schema_editor):
    Shop = apps.get_model("tenancy", "Shop")
    DeviceCategory = apps.get_model("devices", "DeviceCategory")
    Device = apps.get_model("devices", "Device")
    ShopBrand = apps.get_model("tenancy", "ShopBrand")

    default_codes = {cat["code"] for cat in DEFAULT_CATEGORIES}

    for shop in Shop.objects.all():
        active_codes = set(TRADE_CATEGORIES.get(shop.shop_type, ALL_CATEGORY_CODES))
        used_device_codes = {
            code
            for code in Device.objects.filter(shop=shop, deleted_at__isnull=True).values_list("category", flat=True)
            if code
        }
        active_codes |= used_device_codes

        existing_by_code = {
            dc.code: dc for dc in DeviceCategory.objects.filter(shop=shop, deleted_at__isnull=True)
        }

        to_create = []
        for cat in DEFAULT_CATEGORIES:
            code = cat["code"]
            if code in existing_by_code:
                existing = existing_by_code[code]
                if code in used_device_codes and not existing.is_active:
                    existing.is_active = True
                    existing.save(update_fields=["is_active"])
            else:
                to_create.append(
                    DeviceCategory(
                        shop=shop,
                        code=code,
                        name=cat["name"],
                        is_system=True,
                        is_active=code in active_codes,
                        sort_order=cat["sort_order"],
                        icon=cat["icon"],
                        identifier_types=list(cat["identifier_types"]),
                        supports_lock=cat["supports_lock"],
                        fault_chips=list(cat["fault_chips"]),
                        condition_tags=list(cat["condition_tags"]),
                        default_warranty_days=cat["default_warranty_days"],
                    )
                )

        for code in sorted(used_device_codes - default_codes):
            if code in existing_by_code:
                existing = existing_by_code[code]
                if not existing.is_active:
                    existing.is_active = True
                    existing.save(update_fields=["is_active"])
            else:
                to_create.append(
                    DeviceCategory(
                        shop=shop,
                        code=code,
                        name=code.replace("_", " ").title()[:60],
                        is_system=False,
                        is_active=True,
                        sort_order=100,
                        icon="",
                        identifier_types=["serial", "model_no"],
                        supports_lock=False,
                        fault_chips=[],
                        condition_tags=[],
                        default_warranty_days=30,
                    )
                )

        brand_codes = {
            code
            for code in ShopBrand.objects.filter(shop=shop, deleted_at__isnull=True).values_list(
                "device_category", flat=True
            )
            if code
        }
        for code in sorted(brand_codes - default_codes - used_device_codes):
            if code not in existing_by_code:
                to_create.append(
                    DeviceCategory(
                        shop=shop,
                        code=code,
                        name=code.replace("_", " ").title()[:60],
                        is_system=False,
                        is_active=False,
                        sort_order=100,
                        icon="",
                        identifier_types=["serial", "model_no"],
                        supports_lock=False,
                        fault_chips=[],
                        condition_tags=[],
                        default_warranty_days=30,
                    )
                )

        if to_create:
            DeviceCategory.objects.bulk_create(to_create, ignore_conflicts=True)


def unseed_categories_for_existing_shops(apps, schema_editor):
    DeviceCategory = apps.get_model("devices", "DeviceCategory")
    DeviceCategory.objects.all().delete()


class Migration(migrations.Migration):
    dependencies = [
        ("devices", "0003_alter_device_category_devicecategory"),
    ]

    operations = [
        migrations.RunPython(seed_categories_for_existing_shops, unseed_categories_for_existing_shops),
    ]
