import datetime
import io
import uuid

import pytest
from django.test import Client
from pypdf import PdfReader

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.core.testing import assert_other_shop_hidden
from apps.core.time import today_ist
from apps.customers.models import Customer
from apps.devices.models import Device
from apps.documents.services import job_receipt_pdf
from apps.jobs.models import Job, JobLineItem, JobStatus
from apps.jobs.services import create_job
from apps.tenancy.models import Membership, Role

pytestmark = pytest.mark.django_db


def _create_customer_and_device(shop, *, address=""):
    suffix = uuid.uuid4().int % 100000000
    cust = Customer.objects.create(
        shop=shop,
        name=f"Cust {suffix}",
        phone=f"+9198{suffix:08d}",
        address=address,
    )
    dev = Device.objects.create(
        shop=shop,
        customer=cust,
        category="appliance",
        model="Split AC 1.5T",
    )
    return cust, dev


def test_create_onsite_and_pickup_drop_with_fee(world, client_for):
    c = client_for(world.owner_a, world.shop_a)
    cust, dev = _create_customer_and_device(world.shop_a)
    tomorrow = (today_ist() + datetime.timedelta(days=1)).isoformat()

    # 1. on_site with address, date, slot, notes, and custom visit fee
    r = c.post(
        "/api/v1/jobs/",
        {
            "customer_id": str(cust.id),
            "device_id": str(dev.id),
            "fault_description": "AC cooling issue",
            "service_mode": "on_site",
            "visit_address": "Flat 301, Green Park, Delhi",
            "visit_date": tomorrow,
            "visit_slot": "morning",
            "visit_notes": "Call before coming, gate code 1234",
            "visit_fee_paise": 35000,
            "visit_fee_label": "Home inspection",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
    )
    assert r.status_code == 201, r.json()
    data = r.json()["data"]
    assert data["service_mode"] == "on_site"
    assert data["visit_address"] == "Flat 301, Green Park, Delhi"
    assert data["visit_date"] == tomorrow
    assert data["visit_slot"] == "morning"
    assert data["visit_notes"] == "Call before coming, gate code 1234"
    assert data["total_paise"] == 35000
    assert "visit_fee_paise" not in data

    job = Job.objects.get(id=data["id"])
    items = JobLineItem.objects.filter(job=job, deleted_at__isnull=True)
    assert items.count() == 1
    item = items.first()
    assert item.kind == JobLineItem.Kind.LABOUR
    assert item.description == "Home inspection"
    assert item.quantity == 1
    assert item.unit_price_paise == 35000

    # 2. pickup_drop with default visit_fee_label
    r_pd = c.post(
        "/api/v1/jobs/",
        {
            "customer_id": str(cust.id),
            "device_id": str(dev.id),
            "fault_description": "Compressor repair",
            "service_mode": "pickup_drop",
            "visit_address": "12 Park Street",
            "visit_date": tomorrow,
            "visit_slot": "evening",
            "visit_fee_paise": 20000,
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
    )
    assert r_pd.status_code == 201, r_pd.json()
    pd_data = r_pd.json()["data"]
    assert pd_data["service_mode"] == "pickup_drop"
    assert pd_data["total_paise"] == 20000
    pd_item = JobLineItem.objects.get(job_id=pd_data["id"])
    assert pd_item.description == "Visit charge"
    assert pd_item.kind == JobLineItem.Kind.LABOUR

    # 3. Fee above max (10,00,000 paise) rejected
    r_max = c.post(
        "/api/v1/jobs/",
        {
            "customer_id": str(cust.id),
            "device_id": str(dev.id),
            "fault_description": "Fee too high",
            "service_mode": "on_site",
            "visit_address": "12 Park Street",
            "visit_date": tomorrow,
            "visit_fee_paise": 1_000_001,
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
    )
    assert r_max.status_code == 400

    # 4. walk_in with visit_fee_paise > 0 does not create a visit fee line item
    r_walkin = c.post(
        "/api/v1/jobs/",
        {
            "customer_id": str(cust.id),
            "device_id": str(dev.id),
            "fault_description": "Walk-in job",
            "service_mode": "walk_in",
            "visit_fee_paise": 15000,
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
    )
    assert r_walkin.status_code == 201
    assert r_walkin.json()["data"]["total_paise"] == 0
    assert JobLineItem.objects.filter(job_id=r_walkin.json()["data"]["id"]).count() == 0


def test_onsite_address_required_and_defaults_to_customer_address(world, client_for):
    c = client_for(world.owner_a, world.shop_a)
    tomorrow = (today_ist() + datetime.timedelta(days=1)).isoformat()

    cust_no_addr, dev_no_addr = _create_customer_and_device(world.shop_a, address="")
    r_missing = c.post(
        "/api/v1/jobs/",
        {
            "customer_id": str(cust_no_addr.id),
            "device_id": str(dev_no_addr.id),
            "fault_description": "No address",
            "service_mode": "on_site",
            "visit_date": tomorrow,
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
    )
    assert r_missing.status_code == 400
    assert r_missing.json()["error"]["code"] == "job.visit_address_required"
    assert "visit_address" in r_missing.json()["error"]["fields"]

    cust_with_addr, dev_with_addr = _create_customer_and_device(world.shop_a, address="42 MG Road, Pune")
    r_defaulted = c.post(
        "/api/v1/jobs/",
        {
            "customer_id": str(cust_with_addr.id),
            "device_id": str(dev_with_addr.id),
            "fault_description": "Default address",
            "service_mode": "on_site",
            "visit_date": tomorrow,
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
    )
    assert r_defaulted.status_code == 201, r_defaulted.json()
    assert r_defaulted.json()["data"]["visit_address"] == "42 MG Road, Pune"


def test_visit_date_validation_create_vs_update(world, client_for, monkeypatch):
    c = client_for(world.owner_a, world.shop_a)
    cust, dev = _create_customer_and_device(world.shop_a, address="21 Residency Rd")

    # 1. Missing date on create -> 400 job.visit_date_required
    r_nodate = c.post(
        "/api/v1/jobs/",
        {
            "customer_id": str(cust.id),
            "device_id": str(dev.id),
            "fault_description": "Missing visit date",
            "service_mode": "pickup_drop",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
    )
    assert r_nodate.status_code == 400
    assert r_nodate.json()["error"]["code"] == "job.visit_date_required"
    assert "visit_date" in r_nodate.json()["error"]["fields"]

    # 2. Freeze time at 2027-01-10 20:00 UTC == 2027-01-11 01:30 IST
    frozen_utc = datetime.datetime(2027, 1, 10, 20, 0, tzinfo=datetime.UTC)
    monkeypatch.setattr("django.utils.timezone.now", lambda: frozen_utc)

    # 2027-01-10 is yesterday in IST -> rejected on create
    r_past = c.post(
        "/api/v1/jobs/",
        {
            "customer_id": str(cust.id),
            "device_id": str(dev.id),
            "fault_description": "Past date IST",
            "service_mode": "on_site",
            "visit_date": "2027-01-10",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
    )
    assert r_past.status_code == 400
    assert r_past.json()["error"]["code"] == "job.visit_date_past"
    assert "visit_date" in r_past.json()["error"]["fields"]

    # 2027-01-11 is today in IST -> accepted on create
    r_today = c.post(
        "/api/v1/jobs/",
        {
            "customer_id": str(cust.id),
            "device_id": str(dev.id),
            "fault_description": "Today IST",
            "service_mode": "on_site",
            "visit_date": "2027-01-11",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
    )
    assert r_today.status_code == 201, r_today.json()
    job_id = r_today.json()["data"]["id"]

    # 3. Past date IS allowed on update
    r_patch = c.patch(
        f"/api/v1/jobs/{job_id}/",
        {"visit_date": "2027-01-05"},
        format="json",
        HTTP_IF_MATCH="1",
    )
    assert r_patch.status_code == 200, r_patch.json()
    assert r_patch.json()["data"]["visit_date"] == "2027-01-05"


def test_walk_in_clears_visit_fields_silently(world, client_for):
    c = client_for(world.owner_a, world.shop_a)
    cust, dev = _create_customer_and_device(world.shop_a)
    tomorrow = (today_ist() + datetime.timedelta(days=1)).isoformat()

    r = c.post(
        "/api/v1/jobs/",
        {
            "customer_id": str(cust.id),
            "device_id": str(dev.id),
            "fault_description": "Walk in with stray visit fields",
            "service_mode": "walk_in",
            "visit_address": "Some address",
            "visit_date": "2020-01-01",
            "visit_slot": "morning",
            "visit_notes": "Gate 2",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
    )
    assert r.status_code == 201, r.json()
    data = r.json()["data"]
    assert data["service_mode"] == "walk_in"
    assert data["visit_address"] == ""
    assert data["visit_date"] is None
    assert data["visit_slot"] == ""
    assert data["visit_notes"] == ""

    # Switching from on_site back to walk_in clears visit fields too
    r_onsite = c.post(
        "/api/v1/jobs/",
        {
            "customer_id": str(cust.id),
            "device_id": str(dev.id),
            "fault_description": "Initially on site",
            "service_mode": "on_site",
            "visit_address": "10 Main Rd",
            "visit_date": tomorrow,
            "visit_slot": "afternoon",
            "visit_notes": "Near park",
        },
        format="json",
        HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
    )
    assert r_onsite.status_code == 201
    job_id = r_onsite.json()["data"]["id"]

    r_switch = c.patch(
        f"/api/v1/jobs/{job_id}/",
        {"service_mode": "walk_in"},
        format="json",
        HTTP_IF_MATCH="1",
    )
    assert r_switch.status_code == 200
    switched = r_switch.json()["data"]
    assert switched["service_mode"] == "walk_in"
    assert switched["visit_address"] == ""
    assert switched["visit_date"] is None
    assert switched["visit_slot"] == ""
    assert switched["visit_notes"] == ""


def test_update_visit_fields_on_delivered_job_refused(world, client_for):
    c = client_for(world.owner_a, world.shop_a)
    cust, dev = _create_customer_and_device(world.shop_a)
    tomorrow = today_ist() + datetime.timedelta(days=1)

    world.shop_a.lock_order_after_delivery = True
    world.shop_a.save(update_fields=["lock_order_after_delivery"])

    job = create_job(
        shop=world.shop_a,
        actor=world.owner_a,
        membership=world.membership_owner_a,
        data={
            "customer": cust,
            "device": dev,
            "fault_description": "Fan noisy",
            "service_mode": "on_site",
            "visit_address": "House 5",
            "visit_date": tomorrow,
            "visit_slot": "morning",
        },
    )
    # Transition to ready_for_pickup -> delivered (locks job because lock_order_after_delivery=True)
    job.status = JobStatus.READY_FOR_PICKUP
    job.save(update_fields=["status"])
    r_deliver = c.post(
        f"/api/v1/jobs/{job.id}/status/",
        {"to_status": "delivered"},
        format="json",
        HTTP_IF_MATCH=str(job.version),
    )
    assert r_deliver.status_code == 200
    job.refresh_from_db()
    assert job.is_locked is True

    # Other edit is refused with 409 job.locked
    r_other = c.patch(
        f"/api/v1/jobs/{job.id}/",
        {"fault_description": "Edited fault"},
        format="json",
        HTTP_IF_MATCH=str(job.version),
    )
    assert r_other.status_code == 409
    assert r_other.json()["error"]["code"] == "job.locked"

    # Visit field edit is refused the exact same way
    r_visit = c.patch(
        f"/api/v1/jobs/{job.id}/",
        {"visit_slot": "evening"},
        format="json",
        HTTP_IF_MATCH=str(job.version),
    )
    assert r_visit.status_code == 409
    assert r_visit.json()["error"]["code"] == "job.locked"


def test_filters_service_mode_visits_today_ist_date_range_and_slot_ordering(world, client_for, monkeypatch):
    c = client_for(world.owner_a, world.shop_a)
    Job.objects.filter(shop=world.shop_a).delete()

    # Freeze time at 2027-01-10 20:00 UTC -> 2027-01-11 01:30 IST
    frozen_utc = datetime.datetime(2027, 1, 10, 20, 0, tzinfo=datetime.UTC)
    monkeypatch.setattr("django.utils.timezone.now", lambda: frozen_utc)

    cust, dev = _create_customer_and_device(world.shop_a, address="Addr 1")

    def make_visit(mode, v_date, slot=""):
        return create_job(
            shop=world.shop_a,
            actor=world.owner_a,
            membership=world.membership_owner_a,
            data={
                "customer": cust,
                "device": dev,
                "fault_description": f"{mode} {v_date} {slot}",
                "service_mode": mode,
                "visit_address": "Addr 1" if mode != "walk_in" else "",
                "visit_date": v_date,
                "visit_slot": slot,
            },
        )

    j_walkin = make_visit("walk_in", None)
    j_anytime = make_visit("on_site", datetime.date(2027, 1, 11), "anytime")
    j_evening = make_visit("pickup_drop", datetime.date(2027, 1, 11), "evening")
    j_morning = make_visit("on_site", datetime.date(2027, 1, 11), "morning")
    j_afternoon = make_visit("pickup_drop", datetime.date(2027, 1, 11), "afternoon")
    j_tomorrow = make_visit("on_site", datetime.date(2027, 1, 12), "morning")

    # 1. service_mode multiple
    r_modes = c.get("/api/v1/jobs/?service_mode=on_site&service_mode=pickup_drop")
    assert r_modes.status_code == 200
    mode_ids = {item["id"] for item in r_modes.json()["data"]}
    assert str(j_walkin.id) not in mode_ids
    assert mode_ids == {
        str(j_anytime.id),
        str(j_evening.id),
        str(j_morning.id),
        str(j_afternoon.id),
        str(j_tomorrow.id),
    }

    # 2. visits_today=true around midnight UTC (2027-01-11 in IST) + default slot ordering
    r_today = c.get("/api/v1/jobs/?visits_today=true")
    assert r_today.status_code == 200
    today_ids = [item["id"] for item in r_today.json()["data"]]
    assert today_ids == [str(j_morning.id), str(j_afternoon.id), str(j_evening.id), str(j_anytime.id)]

    # 3. explicit ordering=visit_date,visit_slot
    r_ord = c.get("/api/v1/jobs/?service_mode=on_site&service_mode=pickup_drop&ordering=visit_date,visit_slot")
    assert r_ord.status_code == 200
    ord_ids = [item["id"] for item in r_ord.json()["data"]]
    assert ord_ids == [
        str(j_morning.id),
        str(j_afternoon.id),
        str(j_evening.id),
        str(j_anytime.id),
        str(j_tomorrow.id),
    ]

    # 4. visit_date exact and range
    r_exact = c.get("/api/v1/jobs/?visit_date=2027-01-12")
    assert [item["id"] for item in r_exact.json()["data"]] == [str(j_tomorrow.id)]

    r_range = c.get("/api/v1/jobs/?visit_date_after=2027-01-11&visit_date_before=2027-01-11")
    assert len(r_range.json()["data"]) == 4


def test_engineer_assigned_only_sees_only_their_visits(world, client_for):
    world.shop_a.engineers_see_assigned_only = True
    world.shop_a.save(update_fields=["engineers_see_assigned_only"])

    cust, dev = _create_customer_and_device(world.shop_a, address="Sec 14")
    today = today_ist()

    j_mine = create_job(
        shop=world.shop_a,
        actor=world.owner_a,
        membership=world.membership_owner_a,
        data={
            "customer": cust,
            "device": dev,
            "assigned_to": world.membership_engineer_a,
            "fault_description": "Assigned visit",
            "service_mode": "on_site",
            "visit_address": "Sec 14",
            "visit_date": today,
            "visit_slot": "morning",
        },
    )
    j_other = create_job(
        shop=world.shop_a,
        actor=world.owner_a,
        membership=world.membership_owner_a,
        data={
            "customer": cust,
            "device": dev,
            "assigned_to": world.membership_owner_a,
            "fault_description": "Other visit",
            "service_mode": "on_site",
            "visit_address": "Sec 15",
            "visit_date": today,
            "visit_slot": "afternoon",
        },
    )

    c_eng = client_for(world.engineer_a, world.shop_a)
    r = c_eng.get("/api/v1/jobs/?visits_today=true")
    assert r.status_code == 200
    ids = [item["id"] for item in r.json()["data"]]
    assert ids == [str(j_mine.id)]
    assert str(j_other.id) not in ids


def test_permissions_and_other_shop_hidden(world, client_for):
    cust, dev = _create_customer_and_device(world.shop_a, address="11 Baker St")
    tomorrow = today_ist() + datetime.timedelta(days=1)

    job = create_job(
        shop=world.shop_a,
        actor=world.owner_a,
        membership=world.membership_owner_a,
        data={
            "customer": cust,
            "device": dev,
            "fault_description": "Permission test",
            "service_mode": "on_site",
            "visit_address": "11 Baker St",
            "visit_date": tomorrow,
            "visit_slot": "morning",
        },
    )

    # 1. User without jobs.edit permission -> 403
    view_only_role = Role.objects.create(
        organization=world.org_a,
        name="ViewOnlyRole",
        permissions=["jobs.view", "jobs.view_all"],
        is_system=False,
    )
    view_user = User.objects.create_user(phone="+919000000077", name="View Only")
    Membership.objects.create(
        user=view_user,
        shop=world.shop_a,
        role=view_only_role,
        status=Membership.StatusChoices.ACTIVE,
    )
    c_view = client_for(view_user, world.shop_a)
    r_403 = c_view.patch(
        f"/api/v1/jobs/{job.id}/",
        {"visit_slot": "evening"},
        format="json",
        HTTP_IF_MATCH=str(job.version),
    )
    assert r_403.status_code == 403

    # 2. Other shop -> 404
    c_b = client_for(world.owner_b, world.shop_b)
    assert_other_shop_hidden(c_b, f"/api/v1/jobs/{job.id}/")


def test_tracking_payload_has_mode_date_slot_and_no_address(world):
    world.shop_a.tracking_enabled = True
    world.shop_a.save(update_fields=["tracking_enabled"])

    cust, dev = _create_customer_and_device(world.shop_a, address="Secret House 99")
    visit_day = today_ist() + datetime.timedelta(days=2)

    job = create_job(
        shop=world.shop_a,
        actor=world.owner_a,
        membership=world.membership_owner_a,
        data={
            "customer": cust,
            "device": dev,
            "fault_description": "AC service",
            "service_mode": "on_site",
            "visit_address": "Secret House 99, Private Lane",
            "visit_date": visit_day,
            "visit_slot": "morning",
            "visit_notes": "Gate code 4321",
        },
    )

    client = Client()
    for lang in ("en", "hi", "hi-Latn"):
        res = client.get(f"/t/{job.tracking_token}/?lang={lang}")
        assert res.status_code == 200
        assert res.context["service_mode"] == "on_site"
        assert res.context["visit_date"] == visit_day.strftime("%d %b %Y")
        assert res.context["visit_slot"] == "morning"
        assert "visit_address" not in res.context
        assert "visit_notes" not in res.context

        html = res.content.decode("utf-8")
        assert "Secret House 99" not in html
        assert "Private Lane" not in html
        assert "Gate code 4321" not in html
        assert visit_day.strftime("%d %b %Y") in html


def test_audit_entry_contains_visit_fields_on_update(world, client_for):
    c = client_for(world.owner_a, world.shop_a)
    cust, dev = _create_customer_and_device(world.shop_a)
    day1 = today_ist() + datetime.timedelta(days=1)
    day2 = today_ist() + datetime.timedelta(days=3)

    job = create_job(
        shop=world.shop_a,
        actor=world.owner_a,
        membership=world.membership_owner_a,
        data={
            "customer": cust,
            "device": dev,
            "fault_description": "Audit visit test",
            "service_mode": "on_site",
            "visit_address": "Old Address 1",
            "visit_date": day1,
            "visit_slot": "morning",
            "visit_notes": "Old note",
        },
    )

    r = c.patch(
        f"/api/v1/jobs/{job.id}/",
        {
            "service_mode": "pickup_drop",
            "visit_address": "New Address 2",
            "visit_date": day2.isoformat(),
            "visit_slot": "evening",
            "visit_notes": "Ring bell twice",
        },
        format="json",
        HTTP_IF_MATCH=str(job.version),
    )
    assert r.status_code == 200, r.json()

    audit = AuditLog.objects.filter(action="job.updated", entity_id=str(job.id)).order_by("-created_at").first()
    assert audit is not None
    assert audit.before["service_mode"] == "on_site"
    assert audit.before["visit_address"] == "Old Address 1"
    assert audit.before["visit_date"] == day1.isoformat()
    assert audit.before["visit_slot"] == "morning"
    assert audit.before["visit_notes"] == "Old note"

    assert audit.after["service_mode"] == "pickup_drop"
    assert audit.after["visit_address"] == "New Address 2"
    assert audit.after["visit_date"] == day2.isoformat()
    assert audit.after["visit_slot"] == "evening"
    assert audit.after["visit_notes"] == "Ring bell twice"


def test_job_receipt_pdf_visit_block(world):
    cust, dev = _create_customer_and_device(world.shop_a)
    day1 = today_ist() + datetime.timedelta(days=2)

    onsite_job = create_job(
        shop=world.shop_a,
        actor=world.owner_a,
        membership=world.membership_owner_a,
        data={
            "customer": cust,
            "device": dev,
            "fault_description": "Outdoor unit noise",
            "service_mode": "on_site",
            "visit_address": "B-12 Sector 62 Noida",
            "visit_date": day1,
            "visit_slot": "afternoon",
            "visit_notes": "Call guard",
        },
    )
    pdf_bytes = job_receipt_pdf(onsite_job, size="a4")
    text = "".join(p.extract_text() for p in PdfReader(io.BytesIO(pdf_bytes)).pages)
    assert "On-site visit" in text
    assert day1.strftime("%d-%b-%Y") in text
    assert "Afternoon" in text
    assert "B-12 Sector 62 Noida" in text

    walkin_job = create_job(
        shop=world.shop_a,
        actor=world.owner_a,
        membership=world.membership_owner_a,
        data={
            "customer": cust,
            "device": dev,
            "fault_description": "Walk-in repair",
            "service_mode": "walk_in",
        },
    )
    walkin_pdf = job_receipt_pdf(walkin_job, size="a4")
    walkin_text = "".join(p.extract_text() for p in PdfReader(io.BytesIO(walkin_pdf)).pages)
    assert "SERVICE & VISIT DETAILS" not in walkin_text
