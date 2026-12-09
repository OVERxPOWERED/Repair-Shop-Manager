# Generated manually for Task 3D: convert JobLineItem.item_id to FK and add stock_deducted_qty

import django.db.models.deletion
from decimal import Decimal
from django.db import migrations, models


def verify_existing_item_ids(apps, schema_editor):
    JobLineItem = apps.get_model("jobs", "JobLineItem")
    Item = apps.get_model("inventory", "Item")

    existing_ids = set(
        JobLineItem.objects.filter(item_id__isnull=False).values_list("item_id", flat=True).distinct()
    )
    if not existing_ids:
        return

    valid_ids = set(Item.objects.filter(id__in=existing_ids).values_list("id", flat=True))
    invalid_ids = existing_ids - valid_ids
    if invalid_ids:
        raise RuntimeError(
            f"Cannot convert JobLineItem.item_id to FK; invalid item_id(s): {sorted(str(x) for x in invalid_ids)}"
        )


class Migration(migrations.Migration):

    dependencies = [
        ("inventory", "0003_seed_item_categories"),
        ("jobs", "0005_job_service_mode_job_visit_address_job_visit_date_and_more"),
    ]

    operations = [
        migrations.RunPython(verify_existing_item_ids, migrations.RunPython.noop),
        migrations.SeparateDatabaseAndState(
            state_operations=[
                migrations.RemoveField(
                    model_name="joblineitem",
                    name="item_id",
                ),
                migrations.AddField(
                    model_name="joblineitem",
                    name="item",
                    field=models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="job_line_items",
                        to="inventory.item",
                    ),
                ),
            ],
            database_operations=[
                migrations.RunSQL(
                    sql=[
                        'ALTER TABLE "jobs_joblineitem" '
                        'ADD CONSTRAINT "jobs_joblineitem_item_id_fk_inventory_item_id" '
                        'FOREIGN KEY ("item_id") REFERENCES "inventory_item" ("id") '
                        "DEFERRABLE INITIALLY DEFERRED;",
                        'CREATE INDEX IF NOT EXISTS "jobs_joblineitem_item_id_idx" '
                        'ON "jobs_joblineitem" ("item_id");',
                    ],
                    reverse_sql=[
                        'DROP INDEX IF EXISTS "jobs_joblineitem_item_id_idx";',
                        'ALTER TABLE "jobs_joblineitem" '
                        'DROP CONSTRAINT IF EXISTS "jobs_joblineitem_item_id_fk_inventory_item_id";',
                    ],
                ),
            ],
        ),
        migrations.AddField(
            model_name="joblineitem",
            name="stock_deducted_qty",
            field=models.DecimalField(decimal_places=3, default=Decimal("0.000"), max_digits=10),
        ),
        migrations.AddConstraint(
            model_name="joblineitem",
            constraint=models.CheckConstraint(
                condition=models.Q(("stock_deducted_qty__gte", 0)),
                name="jli_deducted_nonneg",
            ),
        ),
    ]
