from django.db import migrations


def ship_whoswho(apps, schema_editor):
    Module = apps.get_model("sites", "Module")
    Module.objects.get_or_create(
        code="WHO_IS_WHO",
        defaults={
            "name": "Who's Who",
            "description": "Publish distinguished contributor profiles.",
            "status": "PLANNED",
            "is_enabled": False,
            "configuration_schema": {"schema_version": 1, "properties": []},
        },
    )
    with schema_editor.connection.cursor() as cursor:
        cursor.execute(
            "INSERT INTO sites_module_implementation(code) VALUES ('WHO_IS_WHO') ON CONFLICT DO NOTHING"
        )
    Module.objects.filter(code="WHO_IS_WHO").update(
        status="IMPLEMENTED",
        is_enabled=True,
        name="Who's Who",
        description="Publish distinguished contributor profiles and a public directory.",
    )


def unship_whoswho(apps, schema_editor):
    Module = apps.get_model("sites", "Module")
    # The status guard allows IMPLEMENTED -> DEPRECATED (and back on reapply), not -> PLANNED.
    Module.objects.filter(code="WHO_IS_WHO", status="IMPLEMENTED").update(status="DEPRECATED", is_enabled=False)
    with schema_editor.connection.cursor() as cursor:
        cursor.execute("DELETE FROM sites_module_implementation WHERE code = 'WHO_IS_WHO'")


class Migration(migrations.Migration):
    dependencies = [
        ("sites", "0043_assistant_module"),
    ]

    operations = [
        migrations.RunPython(ship_whoswho, unship_whoswho),
    ]
