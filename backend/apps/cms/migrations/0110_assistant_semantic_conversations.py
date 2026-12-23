import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("cms", "0109_assistant_encrypted_keys"),
        ("sites", "0043_assistant_module"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="AssistantEmbedding",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("kind", models.CharField(max_length=20)),
                ("object_key", models.CharField(max_length=64)),
                ("title", models.CharField(max_length=255)),
                ("body", models.TextField()),
                ("public_href", models.CharField(blank=True, default="", max_length=500)),
                ("published", models.BooleanField(default=True)),
                ("permission_code", models.CharField(blank=True, default="", max_length=64)),
                ("requires_cms_grant", models.BooleanField(default=False)),
                ("content_hash", models.CharField(max_length=64)),
                ("embedding", models.JSONField(default=list)),
                ("dimensions", models.PositiveSmallIntegerField(default=384)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("site", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="assistant_embeddings", to="sites.site")),
            ],
        ),
        migrations.CreateModel(
            name="AssistantConversation",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("title", models.CharField(default="New conversation", max_length=120)),
                ("summary", models.TextField(blank=True, default="")),
                ("channel", models.CharField(default="public", max_length=16)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("site", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="assistant_conversations", to="sites.site")),
                ("user", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="assistant_conversations", to=settings.AUTH_USER_MODEL)),
            ],
            options={"ordering": ("-updated_at",)},
        ),
        migrations.CreateModel(
            name="AssistantConversationMessage",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("role", models.CharField(max_length=16)),
                ("content", models.TextField()),
                ("sources", models.JSONField(blank=True, default=list)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("conversation", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="messages", to="cms.assistantconversation")),
            ],
            options={"ordering": ("created_at",)},
        ),
        migrations.CreateModel(
            name="AssistantTurn",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("request_id", models.CharField(blank=True, default="", max_length=36)),
                ("channel", models.CharField(default="public", max_length=16)),
                ("provider", models.CharField(blank=True, default="", max_length=32)),
                ("model", models.CharField(blank=True, default="", max_length=120)),
                ("outcome", models.CharField(max_length=24)),
                ("duration_ms", models.PositiveIntegerField(default=0)),
                ("prompt_tokens", models.PositiveIntegerField(default=0)),
                ("completion_tokens", models.PositiveIntegerField(default=0)),
                ("source_count", models.PositiveSmallIntegerField(default=0)),
                ("used_model", models.BooleanField(default=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("site", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="assistant_turns", to="sites.site")),
                ("user", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="assistant_turns", to=settings.AUTH_USER_MODEL)),
            ],
        ),
        migrations.AddConstraint(
            model_name="assistantembedding",
            constraint=models.UniqueConstraint(fields=("site", "kind", "object_key"), name="assistant_embedding_site_object_uniq"),
        ),
        migrations.AddIndex(
            model_name="assistantembedding",
            index=models.Index(fields=["site", "published", "kind"], name="assistant_embed_site_pub_kind"),
        ),
        migrations.AddIndex(
            model_name="assistantconversation",
            index=models.Index(fields=["site", "user", "-updated_at"], name="assistant_conv_site_user"),
        ),
        migrations.AddIndex(
            model_name="assistantturn",
            index=models.Index(fields=["site", "-created_at"], name="assistant_turn_site_created"),
        ),
        migrations.AddIndex(
            model_name="assistantturn",
            index=models.Index(fields=["site", "outcome"], name="assistant_turn_site_outcome"),
        ),
    ]
