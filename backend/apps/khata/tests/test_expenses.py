from datetime import date, timedelta
from io import BytesIO

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from PIL import Image

from apps.audit.models import AuditLog
from apps.billing.payments import record_payment
from apps.core.testing import assert_other_shop_hidden
from apps.core.time import today_ist
from apps.customers.models import Customer
from apps.devices.models import Device
from apps.jobs.models import Job
from apps.khata.models import Expense, ExpenseCategory
from apps.khata.services import close_register_session, open_register_session

pytestmark = pytest.mark.django_db


def _make_test_image(name="bill.jpg"):
    buf = BytesIO()
    img = Image.new("RGB", (100, 100), color="red")
    img.save(buf, format="JPEG")
    buf.seek(0)
    return SimpleUploadedFile(name, buf.read(), content_type="image/jpeg")


def test_expense_crud_filtering_totals_and_audit(world, client_for):
    owner = client_for(world.owner_a, world.shop_a)
    tea_cat = ExpenseCategory.objects.get(shop=world.shop_a, code="tea_snacks")
    rent_cat = ExpenseCategory.objects.get(shop=world.shop_a, code="rent")

    today = date(2026, 12, 9)
    yesterday = today - timedelta(days=1)

    r1 = owner.post(
        "/api/v1/expenses/",
        {
            "category_id": str(tea_cat.id),
            "amount_paise": 5000,
            "expense_date": str(today),
            "paid_via": "cash",
            "note": "Morning tea",
        },
        format="json",
    )
    assert r1.status_code == 201
    exp1 = r1.json()["data"]
    assert exp1["category_code"] == "tea_snacks"
    assert exp1["amount_paise"] == 5000

    r2 = owner.post(
        "/api/v1/expenses/",
        {
            "category_id": str(rent_cat.id),
            "amount_paise": 1500000,
            "expense_date": str(yesterday),
            "paid_via": "upi",
            "note": "Shop rent",
        },
        format="json",
    )
    assert r2.status_code == 201

    # Unfiltered list total
    r_all = owner.get("/api/v1/expenses/")
    assert r_all.status_code == 200
    assert r_all.json()["meta"]["total_paise"] == 1505000
    assert r_all.json()["meta"]["count"] == 2

    # Filter by date_from / date_to / category / paid_via
    r_today = owner.get(f"/api/v1/expenses/?date_from={today}&date_to={today}")
    assert r_today.status_code == 200
    assert r_today.json()["meta"]["total_paise"] == 5000
    assert len(r_today.json()["data"]) == 1

    r_upi = owner.get("/api/v1/expenses/?paid_via=upi")
    assert r_upi.status_code == 200
    assert r_upi.json()["meta"]["total_paise"] == 1500000

    r_cat = owner.get(f"/api/v1/expenses/?category={tea_cat.id}")
    assert r_cat.status_code == 200
    assert r_cat.json()["meta"]["total_paise"] == 5000

    # Edit unlinked expense
    r_patch = owner.patch(
        f"/api/v1/expenses/{exp1['id']}/",
        {"amount_paise": 6000, "note": "Tea + biscuits"},
        format="json",
        HTTP_IF_MATCH=str(exp1["version"]),
    )
    assert r_patch.status_code == 200
    assert r_patch.json()["data"]["amount_paise"] == 6000

    # Photo upload & delete
    r_photo = owner.post(
        f"/api/v1/expenses/{exp1['id']}/photo/",
        {"file": _make_test_image()},
        format="multipart",
    )
    assert r_photo.status_code == 200
    assert r_photo.json()["data"]["photo_url"]

    r_photo_del = owner.delete(f"/api/v1/expenses/{exp1['id']}/photo/")
    assert r_photo_del.status_code == 204

    # Delete unlinked expense
    r_del = owner.delete(f"/api/v1/expenses/{exp1['id']}/")
    assert r_del.status_code == 204
    assert not Expense.objects.filter(id=exp1["id"]).exists()

    assert AuditLog.objects.filter(shop=world.shop_a, action="expense.created").count() == 2
    assert AuditLog.objects.filter(shop=world.shop_a, action="expense.updated").exists()
    assert AuditLog.objects.filter(shop=world.shop_a, action="expense.deleted").exists()


def test_expense_closed_register_blocks_edit_and_delete(world, client_for):
    owner = client_for(world.owner_a, world.shop_a)
    tea_cat = ExpenseCategory.objects.get(shop=world.shop_a, code="tea_snacks")

    open_register_session(shop=world.shop_a, actor=world.owner_a, opening_cash_paise=50000)

    r_exp = owner.post(
        "/api/v1/expenses/",
        {"category_id": str(tea_cat.id), "amount_paise": 5000, "paid_via": "cash"},
        format="json",
    )
    assert r_exp.status_code == 201
    exp = r_exp.json()["data"]
    assert exp["register_session_id"] is not None
    assert exp["is_register_closed"] is False

    # Allowed while register is still open
    r_edit_open = owner.patch(
        f"/api/v1/expenses/{exp['id']}/",
        {"amount_paise": 5500},
        format="json",
        HTTP_IF_MATCH=str(exp["version"]),
    )
    assert r_edit_open.status_code == 200
    exp_v2 = r_edit_open.json()["data"]

    # Close register
    close_register_session(shop=world.shop_a, actor=world.owner_a, counted_cash_paise=44500)

    # Now edit, photo upload, and delete are blocked with expense.register_closed
    r_edit_closed = owner.patch(
        f"/api/v1/expenses/{exp['id']}/",
        {"amount_paise": 7000},
        format="json",
        HTTP_IF_MATCH=str(exp_v2["version"]),
    )
    assert r_edit_closed.status_code == 409
    assert r_edit_closed.json()["error"]["code"] == "expense.register_closed"

    r_del_closed = owner.delete(f"/api/v1/expenses/{exp['id']}/")
    assert r_del_closed.status_code == 409
    assert r_del_closed.json()["error"]["code"] == "expense.register_closed"

    r_photo_closed = owner.post(
        f"/api/v1/expenses/{exp['id']}/photo/",
        {"file": _make_test_image()},
        format="multipart",
    )
    assert r_photo_closed.status_code == 409
    assert r_photo_closed.json()["error"]["code"] == "expense.register_closed"


def test_require_open_register_for_cash_blocks_cash_not_upi(world, client_for):
    world.shop_a.require_open_register_for_cash = True
    world.shop_a.save(update_fields=["require_open_register_for_cash"])

    owner = client_for(world.owner_a, world.shop_a)
    tea_cat = ExpenseCategory.objects.get(shop=world.shop_a, code="tea_snacks")

    # Cash expense blocked when register is closed
    r_cash_exp = owner.post(
        "/api/v1/expenses/",
        {"category_id": str(tea_cat.id), "amount_paise": 5000, "paid_via": "cash"},
        format="json",
    )
    assert r_cash_exp.status_code == 409
    assert r_cash_exp.json()["error"]["code"] == "register.not_open"

    # UPI expense succeeds without an open register
    r_upi_exp = owner.post(
        "/api/v1/expenses/",
        {"category_id": str(tea_cat.id), "amount_paise": 5000, "paid_via": "upi"},
        format="json",
    )
    assert r_upi_exp.status_code == 201
    assert r_upi_exp.json()["data"]["register_session_id"] is None

    # Cash job payment blocked, UPI job payment allowed
    cust = Customer.objects.create(shop=world.shop_a, name="Cash Guard", phone="+919800001122")
    dev = Device.objects.create(shop=world.shop_a, customer=cust, category="mobile", model="Redmi")
    job = Job.objects.create(
        shop=world.shop_a,
        customer=cust,
        device=dev,
        job_no=1,
        fault_description="Screen",
        estimate_paise=100000,
        received_at=timezone.now(),
    )
    r_cash_pay = owner.post(
        f"/api/v1/jobs/{job.id}/payments/",
        {"mode": "cash", "amount_paise": 50000},
        format="json",
    )
    assert r_cash_pay.status_code == 409
    assert r_cash_pay.json()["error"]["code"] == "register.not_open"

    r_upi_pay = owner.post(
        f"/api/v1/jobs/{job.id}/payments/",
        {"mode": "upi", "amount_paise": 50000},
        format="json",
    )
    assert r_upi_pay.status_code == 201

    # Once opened, cash payment & cash expense succeed and link to the open session
    session = open_register_session(shop=world.shop_a, actor=world.owner_a, opening_cash_paise=10000)
    pay = record_payment(
        shop=world.shop_a,
        actor=world.owner_a,
        job=job,
        mode="cash",
        amount_paise=50000,
        idempotency_key="11111111-1111-4111-8111-111111111111",
    )
    assert pay.register_session_id == session.id

    r_cash_exp_ok = owner.post(
        "/api/v1/expenses/",
        {"category_id": str(tea_cat.id), "amount_paise": 2500, "paid_via": "cash"},
        format="json",
    )
    assert r_cash_exp_ok.status_code == 201
    assert r_cash_exp_ok.json()["data"]["register_session_id"] == str(session.id)


def test_expenses_permissions_and_other_shop_isolation(world, client_for):
    tea_cat_a = ExpenseCategory.objects.get(shop=world.shop_a, code="tea_snacks")
    tea_cat_b = ExpenseCategory.objects.get(shop=world.shop_b, code="tea_snacks")
    exp_b = Expense.objects.create(shop=world.shop_b, category=tea_cat_b, amount_paise=5000, paid_via="cash")

    owner_a = client_for(world.owner_a, world.shop_a)
    manager_a = client_for(world.manager_a, world.shop_a)
    front_desk_a = client_for(world.front_desk_a, world.shop_a)
    engineer_a = client_for(world.engineer_a, world.shop_a)

    # Permissions
    assert manager_a.get("/api/v1/expenses/").status_code == 200
    assert front_desk_a.get("/api/v1/expenses/").status_code == 403
    assert engineer_a.get("/api/v1/expenses/").status_code == 403
    assert (
        engineer_a.post(
            "/api/v1/expenses/",
            {"category_id": str(tea_cat_a.id), "amount_paise": 5000, "paid_via": "cash"},
            format="json",
        ).status_code
        == 403
    )

    # Cross-shop category rejected
    r_cross_cat = owner_a.post(
        "/api/v1/expenses/",
        {"category_id": str(tea_cat_b.id), "amount_paise": 5000, "paid_via": "cash"},
        format="json",
    )
    assert r_cross_cat.status_code == 400

    # Other shop expense hidden
    assert_other_shop_hidden(owner_a, f"/api/v1/expenses/{exp_b.id}/")


def test_backdated_cash_expense_unlinked_and_edit_date_recomputes_link(world, client_for):
    owner = client_for(world.owner_a, world.shop_a)
    rent_cat = ExpenseCategory.objects.get(shop=world.shop_a, code="rent")
    today = today_ist()
    yesterday = today - timedelta(days=1)

    session = open_register_session(shop=world.shop_a, actor=world.owner_a, opening_cash_paise=50_000)

    # Backdated cash expense while session is open -> must NOT link to today's drawer
    r_back = owner.post(
        "/api/v1/expenses/",
        {
            "category_id": str(rent_cat.id),
            "amount_paise": 20_000,
            "expense_date": str(yesterday),
            "paid_via": "cash",
            "note": "Yesterday rent",
        },
        format="json",
    )
    assert r_back.status_code == 201
    back_exp = r_back.json()["data"]
    assert back_exp["register_session_id"] is None

    r_curr = owner.get("/api/v1/register/current/")
    assert r_curr.json()["data"]["totals"]["expected_cash_paise"] == 50_000

    # Today's cash expense links to open session
    r_today = owner.post(
        "/api/v1/expenses/",
        {
            "category_id": str(rent_cat.id),
            "amount_paise": 5_000,
            "expense_date": str(today),
            "paid_via": "cash",
            "note": "Today petty",
        },
        format="json",
    )
    assert r_today.status_code == 201
    today_exp = r_today.json()["data"]
    assert today_exp["register_session_id"] == str(session.id)
    assert owner.get("/api/v1/register/current/").json()["data"]["totals"]["expected_cash_paise"] == 45_000

    # Editing linked expense's date to yesterday unlinks it
    r_unlink = owner.patch(
        f"/api/v1/expenses/{today_exp['id']}/",
        {"expense_date": str(yesterday)},
        format="json",
        HTTP_IF_MATCH=str(today_exp["version"]),
    )
    assert r_unlink.status_code == 200
    assert r_unlink.json()["data"]["register_session_id"] is None
    assert owner.get("/api/v1/register/current/").json()["data"]["totals"]["expected_cash_paise"] == 50_000

    # Editing backdated expense's date to today while session is open links it
    r_relink = owner.patch(
        f"/api/v1/expenses/{back_exp['id']}/",
        {"expense_date": str(today)},
        format="json",
        HTTP_IF_MATCH=str(back_exp["version"]),
    )
    assert r_relink.status_code == 200
    assert r_relink.json()["data"]["register_session_id"] == str(session.id)
    assert owner.get("/api/v1/register/current/").json()["data"]["totals"]["expected_cash_paise"] == 30_000
