from datetime import timedelta

from django.db import migrations, models
from django.utils import timezone


def initialize_policy(apps, schema_editor):
    alias = schema_editor.connection.alias
    mock = apps.get_model("cms", "PayPlatformConfig").objects.using(alias).filter(mode="MOCK").exists()
    apps.get_model("cms", "PayConnectedApp").objects.using(alias).update(
        sandbox=mock, key_expires_at=timezone.now() + timedelta(days=180),
    )


class Migration(migrations.Migration):
    dependencies = [("cms", "0132_uogpay_connected_apps")]
    operations = [
        migrations.AddField("payconnectedapp", "sandbox", models.BooleanField(default=False)),
        migrations.AddField("payconnectedapp", "service_ids", models.JSONField(null=True, blank=True)),
        migrations.AddField("payconnectedapp", "key_expires_at", models.DateTimeField(null=True)),
        migrations.RunPython(initialize_policy, migrations.RunPython.noop),
        migrations.AlterField("payconnectedapp", "key_expires_at", models.DateTimeField()),
    ]
