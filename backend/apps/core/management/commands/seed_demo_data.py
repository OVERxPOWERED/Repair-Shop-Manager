"""
seed_demo_data management command.
Populates realistic demo repair shop data for sales demos, local testing, performance profiling, and app reviews.
"""

import datetime
import random
import string
import uuid
from decimal import Decimal

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Count, Max, Sum
from django.utils import timezone

from apps.billing.models import Invoice, InvoiceLine, Payment, PaymentMode
from apps.billing.payments import job_balance_paise, record_payment
from apps.billing.services import create_draft_from_job, issue_invoice
from apps.core.time import IST, financial_year_start, today_ist
from apps.customers.models import Customer
from apps.devices.models import Device, DeviceCategory, DeviceIdentifier
from apps.devices.services import create_device
from apps.jobs.models import Job, JobCounter, JobLineItem, JobStatus, JobStatusHistory
from apps.jobs.services import change_status, create_job, recalculate_job_totals
from apps.tenancy.models import AccessoryOption, Membership, Organization, Role, Shop, ShopBrand
from apps.tenancy.services import on_shop_created, seed_shop_catalogs, seed_system_roles

User = get_user_model()

DEMO_MODE_MAX_JOBS = 200
PHONE_CATEGORIES = {"mobile", "tablet"}

# Regional Indian name pools so first + last names pair naturally.
CUSTOMER_NAME_POOLS: list[tuple[list[str], list[str]]] = [
    # Hindi-belt
    (
        ["Aarav", "Rajesh", "Priya", "Amit", "Neha", "Suresh", "Pooja", "Manish", "Swati", "Deepak", "Kavita"],
        ["Sharma", "Verma", "Gupta", "Mishra", "Tiwari", "Agarwal", "Chauhan", "Dubey", "Saxena"],
    ),
    # Marathi
    (
        ["Rohan", "Snehal", "Mahesh", "Pranali", "Siddharth", "Ashwini", "Omkar", "Pallavi"],
        ["Kulkarni", "Deshmukh", "Joshi", "Pawar", "Patil", "Bhosale", "Gokhale"],
    ),
    # Gujarati
    (
        ["Hardik", "Foram", "Bhavesh", "Kinjal", "Jignesh", "Hetal", "Nilesh", "Khyati"],
        ["Patel", "Shah", "Mehta", "Desai", "Parekh", "Parikh", "Thakkar"],
    ),
    # South Indian
    (
        ["Karthik", "Lakshmi", "Venkat", "Deepa", "Arjun", "Divya", "Praveen", "Ananya"],
        ["Nair", "Iyer", "Reddy", "Krishnan", "Menon", "Rao", "Subramanian"],
    ),
    # Muslim
    (
        ["Imran", "Ayesha", "Tariq", "Farhan", "Zoya", "Salman", "Sana", "Faizan"],
        ["Khan", "Siddiqui", "Ansari", "Shaikh", "Qureshi", "Pathan", "Mirza"],
    ),
    # Sikh
    (
        ["Harpreet", "Gurpreet", "Manpreet", "Jaswinder", "Simran", "Navdeep", "Rajveer"],
        ["Singh", "Kaur", "Gill", "Sandhu", "Bhatia", "Saini", "Dhillon"],
    ),
]

CITY_ADDRESSES: list[str] = [
    "14, Vijay Nagar Square, Indore",
    "Flat 202, Palasia Tower, AB Road, Indore",
    "48, Rajwada Chowk, Indore",
    "B-12, Scheme No. 54, Vijay Nagar, Indore",
    "22, Sapna Sangeeta Road, Indore",
    "7, Sudama Nagar Sector B, Indore",
    "105, Geeta Bhawan Road, Indore",
    "31, Bhawarkua Main Road, Indore",
    "89, Bengali Square, Ring Road, Indore",
    "19, Tilak Nagar Main Road, Indore",
    "62, Annapurna Road, Indore",
    "3, MG Road, Near Regal Square, Indore",
    "C-404, Mahalaxmi Nagar, Indore",
    "11, Saket Nagar, Indore",
    "28, LIG Colony, AB Road, Indore",
    "54, Rau Pitampur Bypass, Indore",
]

DEVICE_CATALOG: dict[str, list[tuple[str, str]]] = {
    "mobile": [
        ("Samsung", "Galaxy A14 5G"),
        ("Samsung", "Galaxy M34 5G"),
        ("Samsung", "Galaxy A54 5G"),
        ("Samsung", "Galaxy S23"),
        ("Xiaomi", "Redmi Note 12"),
        ("Xiaomi", "Redmi Note 13 Pro"),
        ("Xiaomi", "Redmi 12 5G"),
        ("Poco", "Poco X5 Pro"),
        ("Vivo", "Vivo Y21"),
        ("Vivo", "Vivo V29 Pro"),
        ("Vivo", "Vivo Y200"),
        ("Oppo", "Oppo A57"),
        ("Oppo", "Oppo Reno 10"),
        ("Oppo", "Oppo A78 5G"),
        ("Apple", "iPhone 11"),
        ("Apple", "iPhone 13"),
        ("Apple", "iPhone 14"),
        ("Realme", "Realme Narzo 60"),
        ("Realme", "Realme 11 Pro+"),
        ("OnePlus", "OnePlus Nord CE 3 Lite"),
        ("OnePlus", "OnePlus 11R"),
    ],
    "tablet": [
        ("Apple", "iPad 9th Gen"),
        ("Apple", "iPad Air 5"),
        ("Samsung", "Galaxy Tab A8"),
        ("Samsung", "Galaxy Tab S9 FE"),
        ("Lenovo", "Tab M10 Plus"),
        ("Xiaomi", "Xiaomi Pad 6"),
    ],
    "smartwatch": [
        ("Apple", "Watch SE 2nd Gen"),
        ("Samsung", "Galaxy Watch 6"),
        ("Noise", "ColorFit Pro 4"),
        ("boAt", "Wave Call 2"),
        ("Amazfit", "GTR 4"),
    ],
    "laptop": [
        ("HP", "HP 15s"),
        ("HP", "HP Pavilion 14"),
        ("HP", "HP Victus 16"),
        ("Dell", "Dell Inspiron 3511"),
        ("Dell", "Dell Latitude 5420"),
        ("Dell", "Dell Vostro 3420"),
        ("Lenovo", "Lenovo IdeaPad 3"),
        ("Lenovo", "Lenovo ThinkPad E14"),
        ("Asus", "Asus VivoBook 15"),
        ("Acer", "Acer Aspire 5"),
        ("Apple", "MacBook Air M1"),
    ],
    "desktop": [
        ("HP", "HP ProDesk 400 G7"),
        ("Dell", "Dell OptiPlex 3090"),
        ("Lenovo", "Lenovo IdeaCentre 3"),
        ("Custom", "Custom i5 Office PC"),
        ("Custom", "Custom Ryzen 5 Desktop"),
    ],
    "printer": [
        ("HP", "HP LaserJet M1005"),
        ("HP", "HP Smart Tank 580"),
        ("Canon", "Canon PIXMA G3000"),
        ("Epson", "Epson EcoTank L3250"),
        ("Brother", "Brother DCP-T520W"),
    ],
    "ac": [
        ("LG", "LG 1.5 Ton Split AC"),
        ("Voltas", "Voltas 1.5 Ton Window AC"),
        ("Voltas", "Voltas 1.5 Ton Split AC"),
        ("Daikin", "Daikin 1.5 Ton Inverter Split AC"),
        ("Blue Star", "Blue Star 1.5 Ton 5-Star AC"),
        ("Lloyd", "Lloyd 1.5 Ton Inverter AC"),
    ],
    "tv": [
        ("Sony", 'Sony Bravia 43" 4K LED'),
        ("Sony", 'Sony Bravia 55" Google TV'),
        ("Samsung", 'Samsung Crystal 4K 43"'),
        ("LG", 'LG 43" 4K UHD WebOS'),
        ("Mi", 'Xiaomi Smart TV X 43"'),
        ("OnePlus", 'OnePlus TV Y1S Pro 43"'),
    ],
    "refrigerator": [
        ("Whirlpool", "Whirlpool 265 L Fridge"),
        ("Whirlpool", "Whirlpool 192 L Single Door"),
        ("LG", "LG 260 L Smart Inverter Fridge"),
        ("Samsung", "Samsung 253 L Digital Inverter"),
        ("Godrej", "Godrej 244 L Double Door"),
        ("Haier", "Haier 240 L Bottom Mounted"),
    ],
    "washing_machine": [
        ("Samsung", "Samsung 7 kg Front Load"),
        ("Samsung", "Samsung 6.5 kg Top Load"),
        ("LG", "LG 7 kg Direct Drive Front Load"),
        ("IFB", "IFB Senator 8 kg Front Load"),
        ("Whirlpool", "Whirlpool 7.5 kg StainWash Pro"),
        ("Bosch", "Bosch 7 kg Serie 4 Front Load"),
    ],
    "microwave": [
        ("LG", "LG 28 L Convection Microwave"),
        ("Samsung", "Samsung 28 L SlimFry Convection"),
        ("IFB", "IFB 30 L Rotisserie Convection"),
        ("Whirlpool", "Whirlpool 25 L Magicook Pro"),
    ],
    "water_purifier": [
        ("Kent", "Kent Grand+ RO+UV+UF"),
        ("Aquaguard", "Aquaguard Aura RO+UV"),
        ("Pureit", "Pureit Eco Water Saver"),
        ("Livpure", "Livpure Glo Pro++"),
    ],
    "inverter_ups": [
        ("Luminous", "Luminous Zelio+ 1100 Inverter"),
        ("Luminous", "Luminous Eco Volt Neo 1050"),
        ("Microtek", "Microtek UPS EB 900VA"),
        ("Exide", "Exide 850VA Pure Sine Wave"),
        ("V-Guard", "V-Guard Prime 1150"),
    ],
    "audio": [
        ("Sony", "Sony HT-S20R 5.1 Soundbar"),
        ("JBL", "JBL PartyBox 110"),
        ("boAt", "boAt Aavante Bar 2050"),
    ],
    "cctv": [
        ("Hikvision", "Hikvision 8CH Turbo HD DVR"),
        ("CP Plus", "CP Plus 4CH Cosmic DVR"),
    ],
    "camera": [
        ("Canon", "Canon EOS 1500D"),
        ("Nikon", "Nikon D5600"),
    ],
    "console": [
        ("Sony PlayStation", "PlayStation 5 Slim"),
        ("Microsoft Xbox", "Xbox Series S"),
    ],
    "appliance": [
        ("Bajaj", "Bajaj Rex 500W Mixer Grinder"),
        ("Philips", "Philips Viva Induction Cooktop"),
        ("Havells", "Havells OTG 28L"),
    ],
    "other": [
        ("Philips", "Stabilizer / Small Appliance"),
        ("Bajaj", "Bajaj Electric Iron / Kettle"),
    ],
}

TRADE_CATEGORY_WEIGHTS: dict[str, list[tuple[str, int]]] = {
    "mobile": [("mobile", 75), ("tablet", 15), ("smartwatch", 10)],
    "computer": [("laptop", 65), ("desktop", 20), ("printer", 10), ("tablet", 5)],
    "tv_appliance": [
        ("ac", 24),
        ("tv", 20),
        ("refrigerator", 15),
        ("washing_machine", 15),
        ("microwave", 9),
        ("water_purifier", 6),
        ("inverter_ups", 6),
        ("audio", 5),
    ],
    "other": [
        ("mobile", 15),
        ("laptop", 15),
        ("tv", 15),
        ("ac", 15),
        ("refrigerator", 10),
        ("washing_machine", 10),
        ("inverter_ups", 8),
        ("audio", 6),
        ("appliance", 6),
    ],
}

FAULT_CHIP_TO_ENGLISH: dict[str, str] = {
    # Mobile / Tablet / Smartwatch
    "display": "Screen cracked and touch not responding properly",
    "display_issue": "Display flickering with dead touch zones",
    "battery": "Battery drains rapidly and shuts down under 20%",
    "battery_drain": "Battery drains within a couple of hours",
    "charging": "Charging port loose; cable disconnects frequently",
    "charging_port": "Type-C charging port not detecting charger",
    "speaker_mic": "Earpiece low volume and mic muffled during calls",
    "camera": "Rear camera blurry and failing to focus",
    "software": "Stuck on boot logo after software update",
    "water_damage": "Exposed to rain; device not powering on",
    "no_power": "Device completely dead, not turning on",
    "touch_not_working": "Touch screen unresponsive after drop",
    "bluetooth_sync": "Bluetooth pairing keeps dropping",
    "sensor_not_working": "Heart rate sensor not reading",
    "strap_lug_broken": "Strap lug pin broken",
    # Laptop / Desktop / Printer
    "screen_issue": "Display showing vertical lines and dim backlight",
    "keyboard_touchpad": "Multiple keyboard keys stuck and touchpad erratic",
    "overheating": "Laptop overheating and fan making loud noise",
    "hinge_body": "Left display hinge broken, bezel separating",
    "ssd_ram_upgrade": "Slow boot; customer requested SSD and RAM upgrade",
    "os_software": "Windows failing to boot with blue screen error",
    "liquid_spill": "Water spilled on keyboard; refuses to power on",
    "no_display": "System powers on with fans spinning but no display",
    "slow_performance": "System hanging frequently; needs thermal paste and SSD check",
    "smps_psu": "SMPS power supply tripping on power on",
    "motherboard": "No POST beep; suspected motherboard power rail issue",
    "hdd_ssd_issue": "Boot drive not detected in BIOS",
    "usb_port_issue": "Front USB ports not detecting drives",
    "paper_jam": "Paper jamming repeatedly at pickup roller",
    "not_printing": "Printer accepts jobs but outputs blank pages",
    "blank_pages": "Printing blank pages even with full ink",
    "lines_smudges": "Horizontal streaks and ink smudges on prints",
    "ink_toner_issue": "Ink carriage error and low print quality",
    "not_connecting": "Wi-Fi / USB printer not detected on PC",
    "pickup_roller": "Paper tray failing to feed sheets",
    # TV / Appliances
    "no_picture": "Sound works but screen stays completely black",
    "backlight_issue": "Faint picture visible with torch; LED backlight out",
    "lines_on_screen": "Vertical colour bars across half the display",
    "no_sound": "Picture normal but no audio from internal speakers",
    "hdmi_port": "HDMI ports showing no signal",
    "remote_ir_issue": "TV not responding to remote sensor",
    "wifi_smart_issue": "Smart TV Wi-Fi disconnecting repeatedly",
    "motherboard_tcon": "TV stuck on brand logo; T-Con / main board fault",
    "not_cooling": "Unit running but room / compartment not cooling",
    "gas_leak": "Low cooling due to refrigerant gas leak",
    "water_leak": "Water dripping from indoor unit / drain pipe",
    "noisy": "Loud vibration and rattling noise during operation",
    "not_starting": "Unit not starting; indicator LED not glowing",
    "remote_issue": "Remote sensor not responding to commands",
    "pcb_fault": "Error code flashing on display; PCB fault suspected",
    "compressor_fault": "Compressor tripping after 2 minutes of start",
    "service_due": "Annual jet service and coil cleaning requested",
    "bad_smell": "Musty smell from vents when fan runs",
    "freezer_not_freezing": "Freezer compartment cool but ice not forming",
    "thermostat_pcb": "Cooling runs continuously without auto cut-off",
    "door_gasket": "Door rubber gasket loose; condensation forming",
    "gas_refill": "Compressor running warm; needs refrigerant gas refill",
    "not_spinning": "Drum fills with water but refuses to spin",
    "not_draining": "Water remains inside drum after wash cycle",
    "door_lock": "Front door lock error; cycle does not start",
    "motor_fault": "Wash motor humming without turning drum",
    "inlet_valve": "Water inlet flow very slow; valve clogged",
    "not_heating": "Turntable runs and light turns on, food stays cold",
    "turntable_not_rotating": "Glass plate not rotating during heating",
    "touchpad_panel": "Start and numeric buttons on keypad unresponsive",
    "sparking_inside": "Sparking near waveguide cover inside cavity",
    "door_switch": "Micro-switch error when closing door",
    "magnetron_fault": "Loud hum when heating starts; magnetron issue",
    "fuse_pcb_fault": "High-voltage fuse blown on power board",
    "no_water_flow": "Purifier powers on but no purified water output",
    "slow_filtration": "Storage tank taking over 3 hours to fill",
    "bad_taste_smell": "Purified water has odd taste; sediment filter clogged",
    "filter_change": "Annual RO membrane and sediment filter replacement",
    "pump_fault": "Booster pump vibrating loudly with low pressure",
    "tds_issue": "TDS reading high; membrane check needed",
    "no_backup": "Inverter trips immediately during power cut",
    "not_charging": "Inverter not charging battery when mains is ON",
    "overload_beep": "Continuous overload beep even on light load",
    "not_switching_on": "Mains ON but inverter output dead",
    "low_voltage_output": "Output voltage fluctuating; appliances flickering",
    "fan_noisy": "Cooling fan jammed and making grinding noise",
    "battery_terminal": "Heavy sulphation on battery terminals",
    "distorted_sound": "Audio crackling at medium to high volume",
    "bluetooth_issue": "Speaker Bluetooth not discoverable",
    "aux_mic_issue": "Aux input loose; one channel missing",
    "amp_ic_fault": "Powers on with thump noise, no audio output",
    "power_cord_plug": "Power cord burnt near 16A plug",
    "switch_knob_issue": "Speed selector knob jammed",
    "heating_element": "Coil / heating element not warming up",
    "power_issue": "Intermittent power loss during use",
    "physical_damage": "Outer casing cracked from impact",
    "wiring_fault": "Internal wiring burnt near switch",
    "servicing": "General inspection and preventive servicing",
}

COLORS = ["Black", "Silver", "White", "Blue", "Grey", "Green"]

VISIT_NOTES_POOL = [
    "Call 15 mins before arriving",
    "2nd floor, lift available",
    "Near main gate, ask security",
    "Ring bell twice, elderly at home",
    "",
]


def generate_luhn_imei(prefix_14: str) -> str:
    """Computes Luhn check digit for a 14-digit prefix."""
    digits = [int(c) for c in prefix_14]
    total = 0
    for i, d in enumerate(digits):
        if i % 2 == 1:
            doubled = d * 2
            total += doubled if doubled < 10 else (doubled - 9)
        else:
            total += d
    check = (10 - (total % 10)) % 10
    return f"{prefix_14}{check}"


def generate_serial(category: str) -> str:
    """Generate a realistic uppercase alphanumeric serial number (non-phone devices)."""
    prefix_map = {
        "laptop": "5CD",
        "desktop": "CND",
        "printer": "VNB",
        "ac": "LGAC",
        "tv": "SNTV",
        "refrigerator": "WHRF",
        "washing_machine": "SMWM",
        "microwave": "IFBM",
        "water_purifier": "KTRO",
        "inverter_ups": "LMIV",
        "audio": "JBLA",
    }
    prefix = prefix_map.get(category, "SN")
    body = "".join(random.choices(string.ascii_uppercase + string.digits, k=7))
    return f"{prefix}{body}"


def _pick_customer_name(rng: random.Random) -> str:
    firsts, lasts = rng.choice(CUSTOMER_NAME_POOLS)
    return f"{rng.choice(firsts)} {rng.choice(lasts)}"


def _pick_active_categories(shop: Shop, trade: str) -> tuple[list[DeviceCategory], list[int]]:
    """Return active DeviceCategory objects on the shop and matching weights for the trade."""
    active_by_code = {c.code: c for c in DeviceCategory.objects.filter(shop=shop, is_active=True)}
    if not active_by_code:
        # Defensive fallback if an existing shop predates category seeding.
        seed_shop_catalogs(shop)
        active_by_code = {c.code: c for c in DeviceCategory.objects.filter(shop=shop, is_active=True)}

    preferred = TRADE_CATEGORY_WEIGHTS.get(trade, TRADE_CATEGORY_WEIGHTS["other"])
    cats: list[DeviceCategory] = []
    weights: list[int] = []
    for code, w in preferred:
        if code in active_by_code:
            cats.append(active_by_code[code])
            weights.append(w)

    if not cats:
        cats = list(active_by_code.values())
        weights = [1] * len(cats)

    return cats, weights


def _resolve_brand(shop: Shop, category_code: str, brand_name: str, brand_cache: dict) -> tuple[ShopBrand | None, str]:
    key = (category_code, brand_name.lower())
    if key in brand_cache:
        return brand_cache[key], ""

    brand_obj = ShopBrand.objects.filter(shop=shop, device_category=category_code, name__iexact=brand_name).first()
    if brand_obj is None:
        brand_obj, _ = ShopBrand.objects.get_or_create(
            shop=shop,
            device_category=category_code,
            name=brand_name,
            defaults={"is_active": True},
        )
    brand_cache[key] = brand_obj
    return brand_obj, ""


def _build_fault_text(category: DeviceCategory, rng: random.Random) -> tuple[str, list[str], list[str]]:
    chips = list(category.fault_chips or [])
    if chips:
        chosen = rng.sample(chips, k=min(len(chips), rng.choice([1, 1, 2])))
        parts = [FAULT_CHIP_TO_ENGLISH.get(c, f"{c.replace('_', ' ').capitalize()} issue") for c in chosen]
        fault_text = ". ".join(parts) + "."
    else:
        chosen = []
        fault_text = "General inspection and repair requested."

    tags_pool = list(category.condition_tags or [])
    cond_tags = rng.sample(tags_pool, k=min(len(tags_pool), rng.randint(0, 2))) if tags_pool else []
    return fault_text, cond_tags, chosen


def _build_accessories(category_code: str, available_accessories: list[str], rng: random.Random) -> list[str]:
    if category_code in PHONE_CATEGORIES:
        pool = [a for a in available_accessories if a in ("SIM tray", "SIM card", "Back cover / case", "Charger")]
        if not pool:
            pool = ["SIM tray", "Back cover / case"]
        return rng.sample(pool, k=min(len(pool), rng.randint(1, 2)))
    if category_code == "laptop":
        return ["Charger"] if rng.random() < 0.7 else []
    return []


def _choose_line_items(category_code: str, chips: list[str], rng: random.Random) -> list[dict]:
    """Build realistic Indian part + labour line items (integer paise)."""
    chip_set = set(chips)

    if category_code in ("mobile", "tablet"):
        if chip_set & {"display", "touch_not_working"}:
            part_desc = "OEM Display & Touch Assembly"
            part_price = rng.choice([180000, 240000, 320000, 450000, 580000, 650000])
            labour_desc = "Display replacement & adhesive sealing"
        elif chip_set & {"battery", "battery_drain"}:
            part_desc = "OEM Replacement Battery"
            part_price = rng.choice([90000, 120000, 150000, 180000, 220000])
            labour_desc = "Battery replacement & testing"
        elif chip_set & {"charging", "charging_port"}:
            part_desc = "Type-C Charging Sub-board"
            part_price = rng.choice([70000, 95000, 120000, 140000])
            labour_desc = "Charging port replacement & soldering"
        else:
            part_desc = "Speaker / Flex / IC Spare"
            part_price = rng.choice([90000, 140000, 220000, 300000])
            labour_desc = "Board diagnosis & component repair"
    elif category_code in ("laptop", "desktop", "printer"):
        if chip_set & {"screen_issue", "no_display"}:
            part_desc = '15.6" FHD IPS Display Panel'
            part_price = rng.choice([350000, 420000, 520000, 650000])
            labour_desc = "Panel installation & display test"
        elif chip_set & {"battery"}:
            part_desc = "Laptop Li-Ion Replacement Battery"
            part_price = rng.choice([180000, 220000, 280000])
            labour_desc = "Battery replacement & power check"
        elif chip_set & {
            "paper_jam",
            "pickup_roller",
            "ink_toner_issue",
            "not_printing",
            "blank_pages",
            "lines_smudges",
        }:
            part_desc = "Pickup Roller & Printhead Kit"
            part_price = rng.choice([90000, 130000, 180000])
            labour_desc = "Printer servicing & alignment"
        else:
            part_desc = "Keyboard / SSD / Motherboard IC"
            part_price = rng.choice([150000, 220000, 320000, 400000])
            labour_desc = "Hardware repair & thermal servicing"
    elif category_code == "ac":
        if chip_set & {"gas_leak", "not_cooling"}:
            part_desc = "R32 Refrigerant Gas Refill & Flare Nut"
            part_price = rng.choice([250000, 280000, 320000, 350000])
            labour_desc = "AC nitrogen leak check & vacuuming"
        elif chip_set & {"pcb_fault", "not_starting"}:
            part_desc = "Inverter Outdoor PCB Repair Kit"
            part_price = rng.choice([180000, 240000, 320000, 400000])
            labour_desc = "PCB troubleshooting & installation"
        else:
            part_desc = "Drain Pipe & Coil Chemical Foam"
            part_price = rng.choice([90000, 120000, 160000])
            labour_desc = "AC jet wash & preventive service"
    elif category_code == "tv":
        if chip_set & {"backlight_issue", "no_picture"}:
            part_desc = "LED Backlight Strip Set"
            part_price = rng.choice([160000, 220000, 280000, 340000])
            labour_desc = "Panel open & backlight replacement"
        else:
            part_desc = "Main Logic / T-Con PCB Repair"
            part_price = rng.choice([180000, 250000, 350000, 400000])
            labour_desc = "TV board repair & soak test"
    else:
        part_desc = "Control PCB / Motor / Filter Spare"
        part_price = rng.choice([120000, 180000, 240000, 320000, 380000])
        labour_desc = "Appliance servicing & repair labour"

    labour_price = rng.choice([50000, 60000, 70000, 80000])
    # Realistic wholesale part cost (~55% of sell price, rounded to nearest 50 rupees = 5000 paise)
    part_cost = ((int(part_price * rng.uniform(0.48, 0.62)) + 2500) // 5000) * 5000

    return [
        {
            "kind": JobLineItem.Kind.PART,
            "description": part_desc,
            "unit_cost_paise": part_cost,
            "unit_price_paise": part_price,
            "position": 1,
        },
        {
            "kind": JobLineItem.Kind.LABOUR,
            "description": labour_desc,
            "unit_cost_paise": 0,
            "unit_price_paise": labour_price,
            "position": 2,
        },
    ]


def _status_plan(job_count: int, rng: random.Random) -> list[str]:
    """
    Build target status distribution:
      ~25% received/diagnosing, ~20% in_repair/awaiting_parts,
      ~15% ready_for_pickup, ~40% delivered.
    """
    if job_count <= 0:
        return []

    n_deliv = max(1, round(job_count * 0.40)) if job_count >= 2 else 0
    n_ready = round(job_count * 0.15)
    n_repair = round(job_count * 0.20)
    n_early = max(0, job_count - n_deliv - n_ready - n_repair)

    if n_early == 0 and job_count >= 4:
        n_early = 1
        n_deliv = max(1, n_deliv - 1)

    statuses: list[str] = []
    for i in range(n_early):
        statuses.append(JobStatus.RECEIVED if i % 2 == 0 else JobStatus.DIAGNOSING)
    for i in range(n_repair):
        statuses.append(JobStatus.AWAITING_PARTS if i % 3 == 2 else JobStatus.IN_REPAIR)
    statuses.extend([JobStatus.READY_FOR_PICKUP] * n_ready)
    statuses.extend([JobStatus.DELIVERED] * n_deliv)

    while len(statuses) < job_count:
        statuses.append(JobStatus.DELIVERED)
    statuses = statuses[:job_count]
    rng.shuffle(statuses)
    return statuses


def _transition_path(target_status: str) -> list[str]:
    paths: dict[str, list[str]] = {
        JobStatus.RECEIVED: [],
        JobStatus.DIAGNOSING: [JobStatus.DIAGNOSING],
        JobStatus.AWAITING_PARTS: [JobStatus.DIAGNOSING, JobStatus.AWAITING_PARTS],
        JobStatus.IN_REPAIR: [JobStatus.DIAGNOSING, JobStatus.IN_REPAIR],
        JobStatus.REPAIRED: [JobStatus.DIAGNOSING, JobStatus.IN_REPAIR, JobStatus.REPAIRED],
        JobStatus.READY_FOR_PICKUP: [
            JobStatus.DIAGNOSING,
            JobStatus.IN_REPAIR,
            JobStatus.REPAIRED,
            JobStatus.READY_FOR_PICKUP,
        ],
        JobStatus.DELIVERED: [
            JobStatus.DIAGNOSING,
            JobStatus.IN_REPAIR,
            JobStatus.REPAIRED,
            JobStatus.READY_FOR_PICKUP,
            JobStatus.DELIVERED,
        ],
    }
    return paths[target_status]


def _build_timestamps(
    *,
    target_status: str,
    delivered_today: bool,
    visit_today: bool,
    now: datetime.datetime,
    rng: random.Random,
) -> list[datetime.datetime]:
    """
    Build strictly increasing timestamps [t_received, t_step1, ...] all <= now.
    If delivered_today is True, final timestamp is guaranteed to be today (IST).
    """
    step_count = 1 + len(_transition_path(target_status))
    current_ist = now.astimezone(IST)
    start_of_today_ist = datetime.datetime.combine(current_ist.date(), datetime.time.min, tzinfo=IST)

    if delivered_today:
        elapsed_secs = max(60, int((current_ist - start_of_today_ist).total_seconds()))
        end_offset = rng.randint(60, min(elapsed_secs - 1, 4 * 3600)) if elapsed_secs > 120 else 0
        final_dt = (current_ist - datetime.timedelta(seconds=end_offset)).astimezone(datetime.UTC)
        received_dt = final_dt - datetime.timedelta(days=rng.randint(1, 4), hours=rng.randint(1, 6))
    elif visit_today:
        elapsed_secs = max(60, int((current_ist - start_of_today_ist).total_seconds()))
        offset = rng.randint(60, min(elapsed_secs - 1, 2 * 3600)) if elapsed_secs > 120 else 0
        received_dt = (current_ist - datetime.timedelta(seconds=offset)).astimezone(datetime.UTC)
        if step_count == 1:
            return [received_dt]
        final_dt = now - datetime.timedelta(minutes=5)
        if final_dt <= received_dt:
            received_dt = final_dt - datetime.timedelta(minutes=10 * step_count)
    elif target_status == JobStatus.DELIVERED:
        received_dt = now - datetime.timedelta(days=rng.randint(3, 28), hours=rng.randint(1, 8))
        span_hours = rng.randint(12, 48)
        final_dt = min(received_dt + datetime.timedelta(hours=span_hours), now - datetime.timedelta(minutes=15))
    elif target_status in (JobStatus.READY_FOR_PICKUP, JobStatus.REPAIRED):
        received_dt = now - datetime.timedelta(days=rng.randint(1, 10), hours=rng.randint(1, 6))
        span_hours = rng.randint(6, 24)
        final_dt = min(received_dt + datetime.timedelta(hours=span_hours), now - datetime.timedelta(minutes=15))
    else:
        days_ago = rng.randint(0, 5)
        if days_ago == 0:
            received_dt = now - datetime.timedelta(hours=rng.randint(1, 6))
        else:
            received_dt = now - datetime.timedelta(days=days_ago, hours=rng.randint(0, 6))
        final_dt = min(
            received_dt + datetime.timedelta(hours=rng.randint(1, 6)),
            now - datetime.timedelta(minutes=10),
        )

    if step_count == 1:
        return [received_dt]

    if final_dt <= received_dt:
        final_dt = received_dt + datetime.timedelta(minutes=15 * (step_count - 1))
        if final_dt > now:
            final_dt = now
            received_dt = final_dt - datetime.timedelta(minutes=15 * (step_count - 1))

    total_secs = (final_dt - received_dt).total_seconds()
    timestamps = [received_dt]
    for i in range(1, step_count - 1):
        frac = i / (step_count - 1)
        jitter = rng.uniform(-0.08, 0.08) / (step_count - 1)
        pos = max(0.05, min(0.95, frac + jitter))
        t = received_dt + datetime.timedelta(seconds=total_secs * pos)
        if t <= timestamps[-1]:
            t = timestamps[-1] + datetime.timedelta(seconds=max(30, total_secs * 0.05))
        timestamps.append(t)
    if final_dt <= timestamps[-1]:
        final_dt = timestamps[-1] + datetime.timedelta(seconds=30)
    timestamps.append(final_dt)
    return timestamps


class Command(BaseCommand):
    help = "Seed realistic demo data for sales demos, performance profiling, and reviewer accounts."

    def add_arguments(self, parser):
        parser.add_argument("--jobs", type=int, default=100, help="Number of jobs to seed (default: 100)")
        parser.add_argument("--shop-name", type=str, default="FixPro Demo", help="Shop name (default: FixPro Demo)")
        parser.add_argument(
            "--phone", type=str, default="+919876543210", help="Owner phone number (default: +919876543210)"
        )
        parser.add_argument(
            "--trade",
            type=str,
            choices=["mobile", "computer", "tv_appliance", "other"],
            default="mobile",
            help="Workshop trade: mobile, computer, tv_appliance, or other (default: mobile)",
        )
        parser.add_argument(
            "--reviewer",
            action="store_true",
            help="Seed the store reviewer demo shop (+919999999999; OTP comes from OTP_TEST_NUMBERS)",
        )
        parser.add_argument(
            "--email",
            type=str,
            default="",
            help="Seed the demo shop into an existing Google-login account (sign in once first). For sales demos.",
        )
        parser.add_argument(
            "--allow-production",
            action="store_true",
            help="Required outside DEBUG. Only for the reviewer or sales demo shop on a production database.",
        )

    def handle(self, *args, **options):
        # Audit L8: never seed by accident into a production database.
        if not settings.DEBUG and not getattr(settings, "IS_TESTING", False) and not options["allow_production"]:
            raise CommandError(
                "Refusing to seed demo data outside DEBUG. If this is the reviewer or sales demo shop on a "
                "production database, re-run with --allow-production."
            )

        if options["reviewer"]:
            job_count = options["jobs"] if options["jobs"] != 100 else 25
            shop_name = "FixPro Reviewer Demo"
            owner_phone = "+919999999999"
        else:
            job_count = options["jobs"]
            shop_name = options["shop_name"]
            owner_phone = options["phone"]

        trade = options["trade"]
        email = options["email"].strip().lower()
        if email and options["reviewer"]:
            raise CommandError("Use either --reviewer or --email, not both.")

        if email:
            owner_user = User.objects.filter(email__iexact=email).first()
            if owner_user is None:
                raise CommandError(f"No account with email {email}. Sign in once with Google, then re-run.")
        else:
            owner_user = User.objects.filter(phone=owner_phone).first()

        # Demo data must never be mixed into a real shop owner's account.
        if owner_user and Membership.objects.filter(user=owner_user).exclude(shop__name=shop_name).exists():
            raise CommandError(
                "This account already belongs to other shops. Use a dedicated demo account or --shop-name of its "
                "existing demo shop."
            )

        who = email or owner_phone
        mode_label = "demo" if job_count <= DEMO_MODE_MAX_JOBS else "bulk"
        self.stdout.write(f"Seeding {mode_label} data ({trade}) with {job_count} jobs for '{shop_name}' ({who})...")

        seed_system_roles()
        rng = random.Random()

        with transaction.atomic():
            if owner_user is None:
                owner_user = User.objects.create_user(phone=owner_phone, name="Demo Owner", preferred_locale="en")

            org = Organization.objects.filter(owner_user=owner_user).first()
            if not org:
                org = Organization.objects.create(
                    owner_user=owner_user,
                    name=f"{shop_name} Org",
                )

            shop = Shop.objects.filter(organization=org, name=shop_name).first()
            if not shop:
                shop = Shop.objects.create(
                    organization=org,
                    name=shop_name,
                    shop_type=trade,
                    phone=owner_user.phone or owner_phone,
                    city="Indore",
                    state_code="23",
                    pincode="452001",
                    address_line1="Shop 4, MG Road Market",
                    upi_id="fixpro.demo@upi",
                )
                on_shop_created(shop)
            else:
                if not DeviceCategory.objects.filter(shop=shop).exists():
                    seed_shop_catalogs(shop)
                JobCounter.objects.get_or_create(shop=shop, defaults={"last_job_no": 0})

            owner_role = Role.objects.get(organization=None, name="Owner")
            membership = Membership.objects.filter(shop=shop, user=owner_user).first()
            if not membership:
                membership = Membership.objects.create(
                    shop=shop,
                    user=owner_user,
                    role=owner_role,
                    status=Membership.StatusChoices.ACTIVE,
                    display_name=owner_user.name or "Demo Owner",
                )

            active_cats, cat_weights = _pick_active_categories(shop, trade)
            active_cat_map = {c.code: c for c in active_cats}
            brand_cache: dict[tuple[str, str], ShopBrand] = {}

            # Seed Customers (+915555... range so demo notifications never reach a real person)
            num_customers = max(20, min(job_count // 2, 500))
            existing_customers = list(Customer.objects.filter(shop=shop))
            needed_customers = num_customers - len(existing_customers)
            if needed_customers > 0:
                used_phones = set(
                    Customer.all_objects.filter(shop=shop, phone__isnull=False).values_list("phone", flat=True)
                )
                new_custs = []
                for _i in range(needed_customers):
                    phone = f"+915555{rng.randint(100000, 999999)}"
                    while phone in used_phones:
                        phone = f"+915555{rng.randint(100000, 999999)}"
                    used_phones.add(phone)

                    has_address = rng.random() < 0.70 or trade in ("tv_appliance", "other")
                    new_custs.append(
                        Customer(
                            shop=shop,
                            created_by=owner_user,
                            name=_pick_customer_name(rng),
                            phone=phone,
                            address=rng.choice(CITY_ADDRESSES) if has_address else "",
                            preferred_locale=rng.choice(["en", "en", "hi", "hi-Latn"]),
                        )
                    )
                Customer.objects.bulk_create(new_custs)
                existing_customers = list(Customer.objects.filter(shop=shop))

            # Ensure every customer has 1-2 devices matching the trade's active categories
            devices_by_cust: dict[uuid.UUID, list[Device]] = {c.id: [] for c in existing_customers}
            for dev in Device.objects.filter(shop=shop).select_related("brand"):
                if dev.customer_id in devices_by_cust:
                    devices_by_cust[dev.customer_id].append(dev)

            customers_needing_devices = [c for c in existing_customers if not devices_by_cust[c.id]]
            if job_count <= DEMO_MODE_MAX_JOBS:
                for cust in customers_needing_devices:
                    n_devs = 1 if rng.random() < 0.65 else 2
                    for _ in range(n_devs):
                        cat_obj = rng.choices(active_cats, weights=cat_weights, k=1)[0]
                        catalog_entries = DEVICE_CATALOG.get(cat_obj.code) or DEVICE_CATALOG["other"]
                        brand_name, model_name = rng.choice(catalog_entries)
                        brand_obj, brand_text = _resolve_brand(shop, cat_obj.code, brand_name, brand_cache)

                        if cat_obj.code in PHONE_CATEGORIES:
                            ident = {
                                "type": DeviceIdentifier.Type.IMEI1,
                                "value": generate_luhn_imei(f"86{rng.randint(100000000000, 999999999999)}"),
                                "captured_via": DeviceIdentifier.CapturedVia.BARCODE,
                            }
                        else:
                            ident = {
                                "type": DeviceIdentifier.Type.SERIAL,
                                "value": generate_serial(cat_obj.code),
                                "captured_via": DeviceIdentifier.CapturedVia.MANUAL,
                            }

                        dev = create_device(
                            shop=shop,
                            actor=owner_user,
                            customer=cust,
                            data={
                                "category": cat_obj.code,
                                "brand": brand_obj,
                                "brand_text": brand_text,
                                "model": model_name,
                                "color": rng.choice(COLORS),
                                "identifiers": [ident],
                            },
                        )
                        devices_by_cust[cust.id].append(dev)

                self._seed_demo_jobs(
                    shop=shop,
                    owner_user=owner_user,
                    membership=membership,
                    trade=trade,
                    job_count=job_count,
                    customers=existing_customers,
                    devices_by_cust=devices_by_cust,
                    active_cat_map=active_cat_map,
                    rng=rng,
                )
            else:
                self._seed_bulk_devices_and_jobs(
                    shop=shop,
                    owner_user=owner_user,
                    job_count=job_count,
                    customers_needing_devices=customers_needing_devices,
                    existing_customers=existing_customers,
                    devices_by_cust=devices_by_cust,
                    active_cats=active_cats,
                    cat_weights=cat_weights,
                    active_cat_map=active_cat_map,
                    brand_cache=brand_cache,
                    rng=rng,
                )

            # Update Customer.last_job_at from actual jobs
            cust_last_jobs = (
                Job.objects.filter(shop=shop, deleted_at__isnull=True)
                .values("customer_id")
                .annotate(last_at=Max("received_at"))
            )
            for row in cust_last_jobs:
                Customer.objects.filter(pk=row["customer_id"]).update(last_job_at=row["last_at"])

        self._print_summary(shop=shop, shop_name=shop_name)

    def _seed_demo_jobs(
        self,
        *,
        shop: Shop,
        owner_user,
        membership: Membership,
        trade: str,
        job_count: int,
        customers: list[Customer],
        devices_by_cust: dict[uuid.UUID, list[Device]],
        active_cat_map: dict[str, DeviceCategory],
        rng: random.Random,
    ) -> None:
        now = timezone.now()
        today_date = today_ist()
        fy_start = datetime.date(financial_year_start(today_date), 4, 1)

        available_accessories = list(AccessoryOption.objects.filter(shop=shop).values_list("name", flat=True))
        target_statuses = _status_plan(job_count, rng)

        # Reserve visit specs for tv_appliance / other trades (3 today on_site + 2 upcoming pickup_drop)
        visit_specs: dict[int, dict] = {}
        if trade in ("tv_appliance", "other") and job_count > 0:
            non_delivered_indices = [idx for idx, st in enumerate(target_statuses) if st != JobStatus.DELIVERED]
            # Ensure enough non-delivered slots exist for visits
            needed_slots = min(5, job_count)
            for idx in range(job_count):
                if len(non_delivered_indices) >= needed_slots:
                    break
                if target_statuses[idx] == JobStatus.DELIVERED:
                    target_statuses[idx] = JobStatus.DIAGNOSING
                    non_delivered_indices.append(idx)

            today_slots = [
                (Job.VisitSlot.MORNING, JobStatus.DIAGNOSING, 30000, "Home visit & inspection"),
                (Job.VisitSlot.AFTERNOON, JobStatus.RECEIVED, 0, ""),
                (Job.VisitSlot.EVENING, JobStatus.RECEIVED, 0, ""),
            ]
            upcoming_slots = [
                (today_date + datetime.timedelta(days=1), Job.VisitSlot.MORNING),
                (today_date + datetime.timedelta(days=2), Job.VisitSlot.AFTERNOON),
            ]
            for pos, idx in enumerate(non_delivered_indices[:needed_slots]):
                if pos < 3:
                    slot, st, fee, fee_label = today_slots[pos]
                    target_statuses[idx] = st
                    visit_specs[idx] = {
                        "service_mode": Job.ServiceMode.ON_SITE,
                        "visit_date": today_date,
                        "visit_slot": slot,
                        "visit_fee_paise": fee,
                        "visit_fee_label": fee_label,
                        "visit_notes": rng.choice(VISIT_NOTES_POOL),
                    }
                else:
                    v_date, slot = upcoming_slots[pos - 3]
                    target_statuses[idx] = JobStatus.RECEIVED
                    visit_specs[idx] = {
                        "service_mode": Job.ServiceMode.PICKUP_DROP,
                        "visit_date": v_date,
                        "visit_slot": slot,
                        "visit_fee_paise": 0,
                        "visit_fee_label": "",
                        "visit_notes": rng.choice(VISIT_NOTES_POOL),
                    }

        delivered_indices = [idx for idx, st in enumerate(target_statuses) if st == JobStatus.DELIVERED]
        today_delivered_set = set(delivered_indices[: min(2, len(delivered_indices))])

        # Build job plans and sort chronologically so job_no matches received_at order
        plans: list[dict] = []
        fallback_cat = next(iter(active_cat_map.values()))
        for idx, target_status in enumerate(target_statuses):
            visit = visit_specs.get(idx)
            cust = rng.choice(customers)
            if visit and not cust.address:
                cust_with_addr = [c for c in customers if c.address]
                if cust_with_addr:
                    cust = rng.choice(cust_with_addr)
                else:
                    cust.address = rng.choice(CITY_ADDRESSES)
                    cust.save(update_fields=["address"])

            cust_devs = devices_by_cust[cust.id]
            active_devs = [d for d in cust_devs if d.category in active_cat_map]
            dev = rng.choice(active_devs or cust_devs)
            cat_obj = active_cat_map.get(dev.category, fallback_cat)

            fault_text, cond_tags, chosen_chips = _build_fault_text(cat_obj, rng)
            accessories = _build_accessories(cat_obj.code, available_accessories, rng)
            line_items = _choose_line_items(cat_obj.code, chosen_chips, rng)
            estimate_paise = sum(li["unit_price_paise"] for li in line_items)

            timestamps = _build_timestamps(
                target_status=target_status,
                delivered_today=idx in today_delivered_set,
                visit_today=bool(visit and visit["visit_date"] == today_date),
                now=now,
                rng=rng,
            )

            plans.append(
                {
                    "idx": idx,
                    "customer": cust,
                    "device": dev,
                    "target_status": target_status,
                    "delivered_today": idx in today_delivered_set,
                    "visit": visit,
                    "fault_text": fault_text,
                    "cond_tags": cond_tags,
                    "accessories": accessories,
                    "line_items": line_items,
                    "estimate_paise": estimate_paise,
                    "timestamps": timestamps,
                }
            )

        plans.sort(key=lambda p: p["timestamps"][0])

        # Create jobs & status transitions through real services
        created_delivered: list[dict] = []
        for plan in plans:
            cust = plan["customer"]
            dev = plan["device"]
            visit = plan["visit"]
            ts = plan["timestamps"]
            target_status = plan["target_status"]

            job_data = {
                "customer": cust,
                "device": dev,
                "fault_description": plan["fault_text"],
                "condition_tags": plan["cond_tags"],
                "accessories": plan["accessories"],
                "estimate_paise": plan["estimate_paise"],
                "expected_date": today_date + datetime.timedelta(days=rng.randint(1, 4)),
                "priority": rng.choice(
                    [Job.Priority.NORMAL, Job.Priority.NORMAL, Job.Priority.NORMAL, Job.Priority.URGENT]
                ),
                "source": (
                    Job.Source.PHONE
                    if visit
                    else rng.choice([Job.Source.WALK_IN, Job.Source.WALK_IN, Job.Source.PHONE])
                ),
            }
            if visit:
                job_data.update(
                    {
                        "service_mode": visit["service_mode"],
                        "visit_address": cust.address or rng.choice(CITY_ADDRESSES),
                        "visit_date": visit["visit_date"],
                        "visit_slot": visit["visit_slot"],
                        "visit_notes": visit["visit_notes"],
                        "visit_fee_paise": visit["visit_fee_paise"],
                        "visit_fee_label": visit["visit_fee_label"],
                    }
                )

            job = create_job(shop=shop, actor=owner_user, membership=membership, data=job_data)

            path = _transition_path(target_status)
            added_items = False
            for next_status in path:
                if (
                    not added_items
                    and target_status in (JobStatus.REPAIRED, JobStatus.READY_FOR_PICKUP, JobStatus.DELIVERED)
                    and next_status == JobStatus.REPAIRED
                ):
                    for li in plan["line_items"]:
                        JobLineItem.objects.create(
                            shop=shop,
                            job=job,
                            created_by=owner_user,
                            kind=li["kind"],
                            description=li["description"],
                            quantity=Decimal("1"),
                            unit_cost_paise=li["unit_cost_paise"],
                            unit_price_paise=li["unit_price_paise"],
                            discount_paise=0,
                            tax_rate_bp=0,
                            position=li["position"],
                        )
                    recalculate_job_totals(job)
                    added_items = True

                job = change_status(
                    job=job,
                    to_status=next_status,
                    actor=owner_user,
                    membership=membership,
                )

            # Backdate Job, JobStatusHistory, and JobLineItem timestamps consistently
            history_rows = list(JobStatusHistory.objects.filter(job=job).order_by("created_at", "id"))
            for h_row, h_ts in zip(history_rows, ts, strict=False):
                JobStatusHistory.objects.filter(pk=h_row.pk).update(
                    changed_at=h_ts,
                    created_at=h_ts,
                    updated_at=h_ts,
                )

            received_ts = ts[0]
            final_ts = ts[-1]
            ready_ts = None
            delivered_ts = None
            warranty_until = None

            for h_row, h_ts in zip(history_rows, ts, strict=False):
                if h_row.to_status == JobStatus.READY_FOR_PICKUP:
                    ready_ts = h_ts
                elif h_row.to_status == JobStatus.DELIVERED:
                    delivered_ts = h_ts
                    days = job.warranty_days or shop.default_warranty_days
                    warranty_until = delivered_ts.astimezone(IST).date() + datetime.timedelta(days=days)

            expected_dt = (received_ts.astimezone(IST) + datetime.timedelta(days=rng.randint(1, 4))).date()
            Job.objects.filter(pk=job.pk).update(
                received_at=received_ts,
                created_at=received_ts,
                updated_at=final_ts,
                expected_date=expected_dt,
                ready_at=ready_ts,
                delivered_at=delivered_ts,
                warranty_until=warranty_until,
            )

            if added_items or job.line_items.exists():
                item_ts = ts[min(2, len(ts) - 1)]
                JobLineItem.objects.filter(job=job).update(created_at=item_ts, updated_at=item_ts)

            if target_status == JobStatus.DELIVERED:
                job.refresh_from_db()
                created_delivered.append(
                    {
                        "job": job,
                        "delivered_ts": delivered_ts,
                        "delivered_today": plan["delivered_today"],
                    }
                )

        # Billing for delivered jobs (~80% full payment, ~10% partial udhaar, ~10% unpaid/unbilled)
        if created_delivered:
            self._seed_billing_for_delivered(
                shop=shop,
                owner_user=owner_user,
                delivered_entries=created_delivered,
                fy_start=fy_start,
                rng=rng,
            )

    def _seed_billing_for_delivered(
        self,
        *,
        shop: Shop,
        owner_user,
        delivered_entries: list[dict],
        fy_start: datetime.date,
        rng: random.Random,
    ) -> None:
        # Sort chronologically by delivered_ts so sequential invoice numbers match dates
        delivered_entries.sort(key=lambda e: e["delivered_ts"])
        total_d = len(delivered_entries)

        today_entries = [e for e in delivered_entries if e["delivered_today"]]
        other_entries = [e for e in delivered_entries if not e["delivered_today"]]
        rng.shuffle(other_entries)

        if total_d <= 2:
            n_full = total_d
            n_partial = 0
        else:
            n_partial = max(1, round(total_d * 0.10))
            n_unpaid = max(1, round(total_d * 0.10)) if total_d >= 8 else 0
            n_full = total_d - n_partial - n_unpaid

        # Today's delivered jobs always get issued invoice + full payment so Home collection is real
        full_set = {id(e["job"]) for e in today_entries}
        remaining_for_full = max(0, n_full - len(full_set))
        for e in other_entries[:remaining_for_full]:
            full_set.add(id(e["job"]))
        partial_set = {id(e["job"]) for e in other_entries[remaining_for_full : remaining_for_full + n_partial]}

        for entry in delivered_entries:
            job = entry["job"]
            delivered_ts = entry["delivered_ts"]
            jid = id(job)

            if jid not in full_set and jid not in partial_set:
                continue

            invoice = create_draft_from_job(job=job, actor=owner_user)
            invoice = issue_invoice(invoice=invoice, actor=owner_user)

            # Demo data only: backdate the invoice this command has just issued so the
            # demo history looks real. Real issued invoices are never edited (AGENTS.md rule 4);
            # this command refuses to run on production data without --allow-production.
            inv_date = max(delivered_ts.astimezone(IST).date(), fy_start)
            Invoice.objects.filter(pk=invoice.pk).update(
                issue_date=inv_date,
                issued_at=delivered_ts,
                created_at=delivered_ts,
                updated_at=delivered_ts,
            )
            InvoiceLine.objects.filter(invoice=invoice).update(
                created_at=delivered_ts,
                updated_at=delivered_ts,
            )

            max_payable = min(invoice.total_paise, job_balance_paise(job))
            if max_payable <= 0:
                continue

            if jid in full_set:
                amount_paise = max_payable
            else:
                half = ((int(max_payable * rng.uniform(0.4, 0.6))) // 10000) * 10000
                amount_paise = max(10000, min(max_payable - 10000, half)) if max_payable >= 20000 else max_payable // 2
                if amount_paise <= 0:
                    continue

            mode = PaymentMode.CASH if rng.random() < 0.60 else PaymentMode.UPI
            ref = f"UPI/{rng.randint(410000000000, 499999999999)}" if mode == PaymentMode.UPI else ""
            payment = record_payment(
                shop=shop,
                actor=owner_user,
                job=job,
                mode=mode,
                amount_paise=amount_paise,
                reference=ref,
                idempotency_key=uuid.uuid4(),
            )
            Payment.objects.filter(pk=payment.pk).update(
                received_at=delivered_ts,
                created_at=delivered_ts,
                updated_at=delivered_ts,
            )

    def _seed_bulk_devices_and_jobs(
        self,
        *,
        shop: Shop,
        owner_user,
        job_count: int,
        customers_needing_devices: list[Customer],
        existing_customers: list[Customer],
        devices_by_cust: dict[uuid.UUID, list[Device]],
        active_cats: list[DeviceCategory],
        cat_weights: list[int],
        active_cat_map: dict[str, DeviceCategory],
        brand_cache: dict[tuple[str, str], ShopBrand],
        rng: random.Random,
    ) -> None:
        if customers_needing_devices:
            new_devices = []
            for cust in customers_needing_devices:
                cat_obj = rng.choices(active_cats, weights=cat_weights, k=1)[0]
                catalog_entries = DEVICE_CATALOG.get(cat_obj.code) or DEVICE_CATALOG["other"]
                brand_name, model_name = rng.choice(catalog_entries)
                brand_obj, brand_text = _resolve_brand(shop, cat_obj.code, brand_name, brand_cache)
                new_devices.append(
                    Device(
                        shop=shop,
                        created_by=owner_user,
                        customer=cust,
                        brand=brand_obj,
                        brand_text=brand_text,
                        model=model_name,
                        category=cat_obj.code,
                        color=rng.choice(COLORS),
                    )
                )
            Device.objects.bulk_create(new_devices)
            for dev in new_devices:
                devices_by_cust[dev.customer_id].append(dev)

            dev_ids = []
            for dev in new_devices:
                if dev.category in PHONE_CATEGORIES:
                    dev_ids.append(
                        DeviceIdentifier(
                            shop=shop,
                            created_by=owner_user,
                            device=dev,
                            type=DeviceIdentifier.Type.IMEI1,
                            value=generate_luhn_imei(f"86{rng.randint(100000000000, 999999999999)}"),
                            luhn_valid=True,
                            captured_via=DeviceIdentifier.CapturedVia.BARCODE,
                        )
                    )
                else:
                    dev_ids.append(
                        DeviceIdentifier(
                            shop=shop,
                            created_by=owner_user,
                            device=dev,
                            type=DeviceIdentifier.Type.SERIAL,
                            value=generate_serial(dev.category),
                            luhn_valid=None,
                            captured_via=DeviceIdentifier.CapturedVia.MANUAL,
                        )
                    )
            if dev_ids:
                DeviceIdentifier.objects.bulk_create(dev_ids, ignore_conflicts=True)

        counter, _ = JobCounter.objects.get_or_create(shop=shop, defaults={"last_job_no": 0})
        current_job_no = counter.last_job_no
        now = timezone.now()

        statuses = [
            JobStatus.RECEIVED,
            JobStatus.DIAGNOSING,
            JobStatus.IN_REPAIR,
            JobStatus.AWAITING_PARTS,
            JobStatus.REPAIRED,
            JobStatus.READY_FOR_PICKUP,
            JobStatus.DELIVERED,
        ]
        fallback_cat = active_cats[0]
        jobs_to_create = []
        for _i in range(job_count):
            current_job_no += 1
            cust = rng.choice(existing_customers)
            dev = rng.choice(devices_by_cust[cust.id])
            cat_obj = active_cat_map.get(dev.category, fallback_cat)
            fault_text, cond_tags, _ = _build_fault_text(cat_obj, rng)

            stat = rng.choice(statuses)
            days_ago = rng.randint(0, 45)
            created_at = now - datetime.timedelta(days=days_ago, hours=rng.randint(0, 12))
            exp_date = (created_at + datetime.timedelta(days=rng.randint(1, 4))).date()
            delivered_at = (
                (created_at + datetime.timedelta(days=rng.randint(1, 3))) if stat == JobStatus.DELIVERED else None
            )
            estimate = rng.choice([80000, 120000, 180000, 250000, 350000, 450000])
            is_completed = stat in (JobStatus.REPAIRED, JobStatus.READY_FOR_PICKUP, JobStatus.DELIVERED)
            total = estimate if is_completed else 0

            jobs_to_create.append(
                Job(
                    shop=shop,
                    created_by=owner_user,
                    customer=cust,
                    device=dev,
                    job_no=current_job_no,
                    status=stat,
                    fault_description=fault_text,
                    condition_tags=cond_tags,
                    estimate_paise=estimate,
                    total_paise=total,
                    cost_paise=int(estimate * 0.4) if is_completed else 0,
                    expected_date=exp_date,
                    delivered_at=delivered_at,
                    received_at=created_at,
                    created_at=created_at,
                    updated_at=created_at,
                )
            )
            if len(jobs_to_create) >= 2000:
                Job.objects.bulk_create(jobs_to_create)
                self.stdout.write(f"  Inserted batch of {len(jobs_to_create)} jobs...")
                jobs_to_create = []

        if jobs_to_create:
            Job.objects.bulk_create(jobs_to_create)
            self.stdout.write(f"  Inserted final batch of {len(jobs_to_create)} jobs...")

        counter.last_job_no = current_job_no
        counter.save(update_fields=["last_job_no"])

    def _print_summary(self, *, shop: Shop, shop_name: str) -> None:
        cust_count = Customer.objects.filter(shop=shop).count()
        dev_count = Device.objects.filter(shop=shop).count()
        status_rows = (
            Job.objects.filter(shop=shop, deleted_at__isnull=True)
            .values("status")
            .annotate(count=Count("id"))
            .order_by("status")
        )
        by_status = {row["status"]: row["count"] for row in status_rows}
        total_jobs = sum(by_status.values())
        inv_issued = Invoice.objects.filter(shop=shop, status=Invoice.Status.ISSUED, deleted_at__isnull=True).count()

        today = today_ist()
        start_utc = datetime.datetime.combine(today, datetime.time.min, tzinfo=IST).astimezone(datetime.UTC)
        end_utc = datetime.datetime.combine(today, datetime.time.max, tzinfo=IST).astimezone(datetime.UTC)
        pay_today_agg = Payment.objects.filter(
            shop=shop,
            direction=Payment.Direction.IN,
            received_at__range=(start_utc, end_utc),
            deleted_at__isnull=True,
        ).aggregate(cnt=Count("id"), total=Sum("amount_paise"))
        pay_today_cnt = pay_today_agg["cnt"] or 0
        pay_today_paise = pay_today_agg["total"] or 0

        self.stdout.write(
            self.style.SUCCESS(
                f"Demo shop '{shop_name}' ({shop.shop_type}) ready: "
                f"customers={cust_count}, devices={dev_count}, jobs={total_jobs}, "
                f"invoices_issued={inv_issued}, payments_today={pay_today_cnt} (₹{pay_today_paise / 100:.2f})"
            )
        )
        self.stdout.write(f"Jobs by status: {by_status}")
