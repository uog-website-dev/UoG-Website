from django.db import migrations


def ship_gebeya(apps, schema_editor):
    Module = apps.get_model("sites", "Module")
    Module.objects.get_or_create(
        code="GEBEYA",
        defaults={
            "name": "UoGGebeya",
            "description": "University shop for campus products.",
            "status": "PLANNED",
            "is_enabled": False,
            "configuration_schema": {"schema_version": 1, "properties": []},
        },
    )
    with schema_editor.connection.cursor() as cursor:
        cursor.execute("INSERT INTO sites_module_implementation(code) VALUES ('GEBEYA') ON CONFLICT DO NOTHING")
    Module.objects.filter(code="GEBEYA").update(
        status="IMPLEMENTED",
        is_enabled=True,
        name="UoGGebeya",
        description="Sell university products such as apparel, publications, images and videos, with previews, stock and orders.",
    )


def unship_gebeya(apps, schema_editor):
    Module = apps.get_model("sites", "Module")
    Module.objects.filter(code="GEBEYA", status="IMPLEMENTED").update(status="DEPRECATED", is_enabled=False)
    with schema_editor.connection.cursor() as cursor:
        cursor.execute("DELETE FROM sites_module_implementation WHERE code = 'GEBEYA'")


class Migration(migrations.Migration):
    dependencies = [
        ("sites", "0045_payments_module"),
    ]

    operations = [
        migrations.RunPython(ship_gebeya, unship_gebeya),
    ]
