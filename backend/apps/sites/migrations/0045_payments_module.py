from django.db import migrations


def ship_payments(apps, schema_editor):
    Module = apps.get_model("sites", "Module")
    Module.objects.get_or_create(
        code="PAYMENTS",
        defaults={
            "name": "UoGPay",
            "description": "Online payments for university services.",
            "status": "PLANNED",
            "is_enabled": False,
            "configuration_schema": {"schema_version": 1, "properties": []},
        },
    )
    with schema_editor.connection.cursor() as cursor:
        cursor.execute("INSERT INTO sites_module_implementation(code) VALUES ('PAYMENTS') ON CONFLICT DO NOTHING")
    Module.objects.filter(code="PAYMENTS").update(
        status="IMPLEMENTED",
        is_enabled=True,
        name="UoGPay",
        description="Let students, staff and visitors pay for university services online and get verifiable receipts.",
    )


def unship_payments(apps, schema_editor):
    Module = apps.get_model("sites", "Module")
    Module.objects.filter(code="PAYMENTS", status="IMPLEMENTED").update(status="DEPRECATED", is_enabled=False)
    with schema_editor.connection.cursor() as cursor:
        cursor.execute("DELETE FROM sites_module_implementation WHERE code = 'PAYMENTS'")


class Migration(migrations.Migration):
    dependencies = [
        ("sites", "0044_whoswho_module"),
    ]

    operations = [
        migrations.RunPython(ship_payments, unship_payments),
    ]
