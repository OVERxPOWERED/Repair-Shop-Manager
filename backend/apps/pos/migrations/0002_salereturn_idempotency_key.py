# Generated manually for unique non-null idempotency_key backfill

import uuid

from django.db import migrations, models


def backfill_sale_return_idempotency_keys(apps, schema_editor):
    SaleReturn = apps.get_model("pos", "SaleReturn")
    for row in SaleReturn.objects.filter(idempotency_key__isnull=True).iterator():
        row.idempotency_key = uuid.uuid4()
        row.save(update_fields=["idempotency_key"])


class Migration(migrations.Migration):

    dependencies = [
        ("pos", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="salereturn",
            name="idempotency_key",
            field=models.UUIDField(null=True),
        ),
        migrations.RunPython(backfill_sale_return_idempotency_keys, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="salereturn",
            name="idempotency_key",
            field=models.UUIDField(),
        ),
        migrations.AddConstraint(
            model_name="salereturn",
            constraint=models.UniqueConstraint(
                fields=("shop", "idempotency_key"),
                name="saleret_uniq_idem_per_shop",
            ),
        ),
    ]
