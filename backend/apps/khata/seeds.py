"""Default expense category seeds per shop."""

DEFAULT_EXPENSE_CATEGORIES: list[dict] = [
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


def seed_expense_categories(shop) -> None:
    """Seeds the default system expense categories for a shop."""
    from apps.khata.models import ExpenseCategory

    for item in DEFAULT_EXPENSE_CATEGORIES:
        ExpenseCategory.all_objects.get_or_create(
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
