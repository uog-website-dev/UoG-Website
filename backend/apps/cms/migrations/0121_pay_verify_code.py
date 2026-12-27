import secrets

from django.db import migrations, models
from django.db.models import Q

ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def backfill_codes(apps, schema_editor):
    PayTransaction = apps.get_model("cms", "PayTransaction")
    used = set(PayTransaction.objects.exclude(verify_code="").values_list("verify_code", flat=True))
    for row in PayTransaction.objects.filter(status="PAID", verify_code="").only("pk").iterator():
        code = ""
        while not code or code in used:
            code = "".join(secrets.choice(ALPHABET) for _ in range(12))
        used.add(code)
        PayTransaction.objects.filter(pk=row.pk).update(verify_code=code)


class Migration(migrations.Migration):
    dependencies = [("cms", "0120_pay_menu_destination")]

    operations = [
        migrations.AddField(
            model_name="paytransaction", name="verify_code",
            field=models.CharField(blank=True, default="", max_length=12),
        ),
        migrations.AddConstraint(
            model_name="paytransaction",
            constraint=models.UniqueConstraint(condition=~Q(verify_code=""), fields=("verify_code",), name="pay_txn_verify_code_unique"),
        ),
        migrations.RunPython(backfill_codes, migrations.RunPython.noop),
    ]
