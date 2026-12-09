from django.db import migrations

DEFAULT_EXPENSE_CATEGORIES = [
    {"code": "rent", "name": "Rent", "sort_order": 1},
    {"code": "electricity", "name": "Electricity", "sort_order": 2},
    {"code": "internet", "name": "Internet", "sort_order": 3},
    {"code": "salary", "name": "Salary", "sort_order": 4},
    {"code": "tea_snacks", "name": "Tea & Snacks", "sort_order": 5},
    {"code": "transport", "name": "Transport", "sort_order": 6},
    {"code": "parts_purchase", "name": "Parts Purchase", "sort_order": 7},
    {"code": "old_phone_purchase", "name": "Old Phone Purchase", "sort_order": 8},
    {"code": "other", "name": "Other", "sort_order": 9},
]


def seed_expense_categories_for_existing_shops(apps, schema_editor):
    Shop = apps.get_model("tenancy", "Shop")
    ExpenseCategory = apps.get_model("khata", "ExpenseCategory")

    for shop in Shop.objects.all().iterator():
        existing_codes = set(
            ExpenseCategory.objects.filter(shop=shop, deleted_at__isnull=True).values_list("code", flat=True)
        )
        to_create = [
            ExpenseCategory(
                shop=shop,
                code=item["code"],
                name=item["name"],
                is_system=True,
                is_active=True,
                sort_order=item["sort_order"],
            )
            for item in DEFAULT_EXPENSE_CATEGORIES
            if item["code"] not in existing_codes
        ]
        if to_create:
            ExpenseCategory.objects.bulk_create(to_create, ignore_conflicts=True)


def unseed_expense_categories_for_existing_shops(apps, schema_editor):
    ExpenseCategory = apps.get_model("khata", "ExpenseCategory")
    seeded_codes = [item["code"] for item in DEFAULT_EXPENSE_CATEGORIES]
    ExpenseCategory.objects.filter(is_system=True, code__in=seeded_codes).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("khata", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(
            seed_expense_categories_for_existing_shops,
            unseed_expense_categories_for_existing_shops,
        ),
    ]
