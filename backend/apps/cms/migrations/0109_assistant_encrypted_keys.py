from django.db import migrations, models


def encrypt_existing_keys(apps, schema_editor):
    from apps.cms.assistant_keys import encrypt_key

    Agent = apps.get_model("cms", "AssistantAgent")
    Settings = apps.get_model("cms", "AssistantProviderSettings")
    for agent in Agent.objects.exclude(api_key=""):
        agent.api_key = encrypt_key(agent.api_key)
        agent.save(update_fields=["api_key"])
    for row in Settings.objects.exclude(api_key=""):
        row.api_key = encrypt_key(row.api_key)
        row.save(update_fields=["api_key"])


class Migration(migrations.Migration):
    dependencies = [
        ("cms", "0108_assistant_appearance_feedback"),
    ]

    operations = [
        migrations.AlterField(
            model_name="assistantagent",
            name="api_key",
            field=models.TextField(blank=True, default=""),
        ),
        migrations.AlterField(
            model_name="assistantprovidersettings",
            name="api_key",
            field=models.TextField(blank=True, default=""),
        ),
        migrations.RunPython(encrypt_existing_keys, migrations.RunPython.noop),
    ]
