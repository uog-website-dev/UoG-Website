from django.db import migrations


def ship_assistant(apps, schema_editor):
    Module = apps.get_model("sites", "Module")
    Site = apps.get_model("sites", "Site")
    SiteModule = apps.get_model("sites", "SiteModule")
    Module.objects.get_or_create(
        code="ASSISTANT",
        defaults={
            "name": "Site assistant",
            "description": "Answer questions from this Site and keep a knowledge base.",
            "status": "PLANNED",
            "is_enabled": False,
            "configuration_schema": {"schema_version": 1, "properties": []},
        },
    )
    with schema_editor.connection.cursor() as cursor:
        cursor.execute(
            "INSERT INTO sites_module_implementation(code) VALUES ('ASSISTANT') ON CONFLICT DO NOTHING"
        )
    Module.objects.filter(code="ASSISTANT").update(
        status="IMPLEMENTED",
        is_enabled=True,
        name="Site assistant",
        description="Answer questions from published Site content and a knowledge base.",
    )
    module = Module.objects.get(code="ASSISTANT")
    for site in Site.objects.exclude(status="ARCHIVED"):
        SiteModule.objects.get_or_create(
            site=site,
            module=module,
            defaults={"is_enabled": True, "configuration": {}},
        )


def unship_assistant(apps, schema_editor):
    Module = apps.get_model("sites", "Module")
    # The status guard allows IMPLEMENTED -> DEPRECATED (and back on reapply), not -> PLANNED.
    Module.objects.filter(code="ASSISTANT", status="IMPLEMENTED").update(status="DEPRECATED", is_enabled=False)
    with schema_editor.connection.cursor() as cursor:
        cursor.execute("DELETE FROM sites_module_implementation WHERE code = 'ASSISTANT'")


class Migration(migrations.Migration):
    dependencies = [
        ("sites", "0042_plain_module_descriptions"),
    ]

    operations = [
        migrations.RunPython(ship_assistant, unship_assistant),
    ]
