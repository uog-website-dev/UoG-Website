from django.db import migrations


def ship_audit(apps, schema_editor):
    Module = apps.get_model("sites", "Module")
    Site = apps.get_model("sites", "Site")
    SiteModule = apps.get_model("sites", "SiteModule")
    Module.objects.get_or_create(
        code="AUDIT",
        defaults={
            "name": "Audit",
            "description": "Tamper-evident activity history.",
            "status": "PLANNED",
            "is_enabled": False,
            "configuration_schema": {"schema_version": 1, "properties": []},
        },
    )
    with schema_editor.connection.cursor() as cursor:
        cursor.execute("INSERT INTO sites_module_implementation(code) VALUES ('AUDIT') ON CONFLICT DO NOTHING")
    Module.objects.filter(code="AUDIT").update(
        status="IMPLEMENTED",
        is_enabled=True,
        name="Audit",
        description="Review who changed what across every module, and check that the history has not been altered.",
    )
    module = Module.objects.get(code="AUDIT")
    for site_id in Site.objects.values_list("id", flat=True):
        SiteModule.objects.update_or_create(site_id=site_id, module_id=module.id, defaults={"is_enabled": True})


def unship_audit(apps, schema_editor):
    Module = apps.get_model("sites", "Module")
    Module.objects.filter(code="AUDIT", status="IMPLEMENTED").update(status="DEPRECATED", is_enabled=False)
    with schema_editor.connection.cursor() as cursor:
        cursor.execute("DELETE FROM sites_module_implementation WHERE code = 'AUDIT'")


class Migration(migrations.Migration):
    dependencies = [
        ("sites", "0046_gebeya_module"),
        ("audit", "0003_tamper_evident_chain"),
    ]
    operations = [migrations.RunPython(ship_audit, unship_audit)]
