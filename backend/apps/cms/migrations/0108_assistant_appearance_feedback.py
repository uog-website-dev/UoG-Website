import uuid

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("cms", "0107_assistant_agents"),
        ("sites", "0043_assistant_module"),
    ]

    operations = [
        migrations.CreateModel(
            name="SiteAssistantAppearance",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("display_name", models.CharField(blank=True, default="", max_length=80)),
                ("color", models.CharField(blank=True, default="", max_length=7)),
                ("panel_width", models.PositiveSmallIntegerField(default=360)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("site", models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, related_name="assistant_appearance", to="sites.site")),
            ],
        ),
        migrations.CreateModel(
            name="AssistantFeedback",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("conversation_id", models.CharField(max_length=64)),
                ("message_id", models.CharField(max_length=64)),
                ("rating", models.CharField(choices=[("like", "Like"), ("dislike", "Dislike")], max_length=8)),
                ("question", models.CharField(blank=True, default="", max_length=500)),
                ("answer", models.TextField(blank=True, default="")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("site", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="assistant_feedback", to="sites.site")),
            ],
        ),
        migrations.AddConstraint(
            model_name="assistantfeedback",
            constraint=models.UniqueConstraint(fields=("site", "conversation_id", "message_id"), name="assistant_feedback_site_message_uniq"),
        ),
        migrations.AddIndex(
            model_name="assistantfeedback",
            index=models.Index(fields=["site", "rating"], name="assistant_feedback_site_rating"),
        ),
    ]
