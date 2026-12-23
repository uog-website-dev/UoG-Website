import uuid

from django.db import migrations, models


def copy_provider_settings(apps, schema_editor):
    Settings = apps.get_model("cms", "AssistantProviderSettings")
    Agent = apps.get_model("cms", "AssistantAgent")
    if Agent.objects.exists():
        return
    row = Settings.objects.filter(pk=1).first()
    provider = row.provider if row and row.provider else "groq"
    Agent.objects.create(
        name="ChatGPT" if provider == "openai" else "Groq" if provider == "groq" else "Site model",
        provider=provider if provider in {"groq", "openai", "deepseek", "gemini", "openai_compatible"} else "openai_compatible",
        model=(row.model if row and row.model else "openai/gpt-oss-120b"),
        base_url=(row.base_url if row and row.base_url else "https://api.groq.com/openai/v1"),
        api_key=(row.api_key if row else ""),
        enabled=row.enabled if row else True,
        is_active=True,
    )


class Migration(migrations.Migration):
    dependencies = [
        ("cms", "0106_assistant_knowledge"),
    ]

    operations = [
        migrations.AlterField(
            model_name="assistantprovidersettings",
            name="api_key",
            field=models.CharField(blank=True, default="", max_length=512),
        ),
        migrations.CreateModel(
            name="AssistantAgent",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("name", models.CharField(max_length=80)),
                ("provider", models.CharField(choices=[("groq", "Groq"), ("openai", "ChatGPT"), ("deepseek", "DeepSeek"), ("gemini", "Gemini"), ("openai_compatible", "OpenAI compatible")], default="groq", max_length=32)),
                ("model", models.CharField(max_length=120)),
                ("base_url", models.CharField(max_length=300)),
                ("api_key", models.CharField(blank=True, default="", max_length=512)),
                ("enabled", models.BooleanField(default=True)),
                ("is_active", models.BooleanField(default=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={
                "ordering": ("name",),
            },
        ),
        migrations.AddConstraint(
            model_name="assistantagent",
            constraint=models.UniqueConstraint(condition=models.Q(("is_active", True)), fields=("is_active",), name="assistant_agent_one_active"),
        ),
        migrations.RunPython(copy_provider_settings, migrations.RunPython.noop),
    ]
