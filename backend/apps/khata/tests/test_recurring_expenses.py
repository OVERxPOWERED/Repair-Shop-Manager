from datetime import date

import pytest
from django.core.management import call_command

from apps.core.testing import assert_other_shop_hidden
from apps.core.time import today_ist
from apps.khata.models import Expense, ExpenseCategory, RecurringExpense
from apps.khata.services import compute_session_totals, open_register_session

pytestmark = pytest.mark.django_db


def test_recurring_expense_crud_permissions_and_isolation(world, client_for):
    rent_a = ExpenseCategory.objects.get(shop=world.shop_a, code="rent")
    rent_b = ExpenseCategory.objects.get(shop=world.shop_b, code="rent")

    owner_a = client_for(world.owner_a, world.shop_a)
    manager_a = client_for(world.manager_a, world.shop_a)
    engineer_a = client_for(world.engineer_a, world.shop_a)
    front_desk_a = client_for(world.front_desk_a, world.shop_a)

    assert engineer_a.get("/api/v1/recurring-expenses/").status_code == 403
    assert front_desk_a.get("/api/v1/recurring-expenses/").status_code == 403
    assert (
        engineer_a.post(
            "/api/v1/recurring-expenses/",
            {"name": "Rent", "category_id": str(rent_a.id), "amount_paise": 100000, "day_of_month": 5},
            format="json",
        ).status_code
        == 403
    )

    # Day > 28 rejected
    r_bad_day = owner_a.post(
        "/api/v1/recurring-expenses/",
        {"name": "Rent", "category_id": str(rent_a.id), "amount_paise": 100000, "day_of_month": 30},
        format="json",
    )
    assert r_bad_day.status_code == 400

    # Happy path create & update & delete
    r_create = manager_a.post(
        "/api/v1/recurring-expenses/",
        {
            "name": "Shop Rent",
            "category_id": str(rent_a.id),
            "amount_paise": 1200000,
            "paid_via": "bank",
            "day_of_month": 5,
            "note": "Monthly rent",
        },
        format="json",
    )
    assert r_create.status_code == 201
    rec = r_create.json()["data"]

    r_patch = owner_a.patch(
        f"/api/v1/recurring-expenses/{rec['id']}/",
        {"amount_paise": 1300000},
        format="json",
        HTTP_IF_MATCH=str(rec["version"]),
    )
    assert r_patch.status_code == 200
    assert r_patch.json()["data"]["amount_paise"] == 1300000

    # Other shop isolation
    rec_b = RecurringExpense.objects.create(
        shop=world.shop_b,
        name="Shop B Rent",
        category=rent_b,
        amount_paise=500000,
        paid_via="cash",
        day_of_month=1,
    )
    assert_other_shop_hidden(owner_a, f"/api/v1/recurring-expenses/{rec_b.id}/")

    assert owner_a.delete(f"/api/v1/recurring-expenses/{rec['id']}/").status_code == 204


def test_generate_recurring_expenses_idempotent_and_respects_day(world):
    rent_a = ExpenseCategory.objects.get(shop=world.shop_a, code="rent")
    net_a = ExpenseCategory.objects.get(shop=world.shop_a, code="internet")

    rec_due = RecurringExpense.objects.create(
        shop=world.shop_a,
        name="Shop Rent",
        category=rent_a,
        amount_paise=1000000,
        paid_via="bank",
        day_of_month=5,
        is_active=True,
        created_by=world.owner_a,
    )
    rec_future = RecurringExpense.objects.create(
        shop=world.shop_a,
        name="Fiber Internet",
        category=net_a,
        amount_paise=99900,
        paid_via="upi",
        day_of_month=15,
        is_active=True,
        created_by=world.owner_a,
    )
    rec_inactive = RecurringExpense.objects.create(
        shop=world.shop_a,
        name="Old Plan",
        category=net_a,
        amount_paise=50000,
        paid_via="cash",
        day_of_month=1,
        is_active=False,
        created_by=world.owner_a,
    )

    # On 2026-12-04: nothing due yet
    call_command("generate_recurring_expenses", date="2026-12-04")
    assert Expense.objects.filter(shop=world.shop_a).count() == 0

    # On 2026-12-05: rec_due generated once
    call_command("generate_recurring_expenses", date="2026-12-05")
    assert Expense.objects.filter(shop=world.shop_a, recurring=rec_due).count() == 1
    assert Expense.objects.filter(shop=world.shop_a, recurring=rec_future).count() == 0
    assert Expense.objects.filter(shop=world.shop_a, recurring=rec_inactive).count() == 0

    rec_due.refresh_from_db()
    assert rec_due.last_generated_for == date(2026, 12, 1)

    # Running again in same month is idempotent
    call_command("generate_recurring_expenses", date="2026-12-10")
    assert Expense.objects.filter(shop=world.shop_a, recurring=rec_due).count() == 1

    # On 2026-12-15: rec_future becomes due
    call_command("generate_recurring_expenses", date="2026-12-15")
    assert Expense.objects.filter(shop=world.shop_a, recurring=rec_future).count() == 1
    assert Expense.objects.filter(shop=world.shop_a, recurring=rec_due).count() == 1

    # Next month (2027-01-05): rec_due generates again for Jan
    call_command("generate_recurring_expenses", date="2027-01-05")
    assert Expense.objects.filter(shop=world.shop_a, recurring=rec_due).count() == 2


def test_recurring_generation_never_links_register_and_uses_day_of_month_date(world):
    rent_a = ExpenseCategory.objects.get(shop=world.shop_a, code="rent")
    net_a = ExpenseCategory.objects.get(shop=world.shop_a, code="internet")

    # 1. Late run on the 7th for day_of_month=5 -> expense_date must be the 5th
    rec_late = RecurringExpense.objects.create(
        shop=world.shop_a,
        name="Shop Rent",
        category=rent_a,
        amount_paise=100_000,
        paid_via="cash",
        day_of_month=5,
        is_active=True,
        created_by=world.owner_a,
    )
    call_command("generate_recurring_expenses", date="2026-12-07")
    gen_late = Expense.objects.get(shop=world.shop_a, recurring=rec_late)
    assert gen_late.expense_date == date(2026, 12, 5)
    assert gen_late.register_session is None

    # 2. Even if an open register session exists on today_ist(), generated expense is NOT linked
    today = today_ist()
    session = open_register_session(shop=world.shop_a, actor=world.owner_a, opening_cash_paise=50_000)
    due_day = min(today.day, 28)
    rec_today = RecurringExpense.objects.create(
        shop=world.shop_a,
        name="Fiber Net",
        category=net_a,
        amount_paise=25_000,
        paid_via="cash",
        day_of_month=due_day,
        is_active=True,
        created_by=world.owner_a,
    )
    call_command("generate_recurring_expenses", date=str(today))
    gen_today = Expense.objects.get(shop=world.shop_a, recurring=rec_today)
    assert gen_today.expense_date == today.replace(day=due_day)
    assert gen_today.register_session is None
    assert compute_session_totals(session)["expected_cash_paise"] == 50_000
