import uuid

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("cms", "0105_staff_about_sections"),
        ("sites", "0042_plain_module_descriptions"),
    ]

    operations = [
        migrations.CreateModel(
            name="AssistantProviderSettings",
            fields=[
                ("id", models.PositiveSmallIntegerField(default=1, editable=False, primary_key=True, serialize=False)),
                ("enabled", models.BooleanField(default=True)),
                ("provider", models.CharField(choices=[("groq", "Groq"), ("openai_compatible", "OpenAI compatible")], default="groq", max_length=32)),
                ("model", models.CharField(default="llama-3.3-70b-versatile", max_length=120)),
                ("base_url", models.CharField(default="https://api.groq.com/openai/v1", max_length=300)),
                ("api_key", models.CharField(blank=True, default="", max_length=255)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={"verbose_name": "Assistant provider settings"},
        ),
        migrations.CreateModel(
            name="KnowledgeCategory",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("name", models.CharField(max_length=120)),
                ("slug", models.SlugField(max_length=140)),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("site", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="knowledge_categories", to="sites.site")),
            ],
            options={"ordering": ("sort_order", "name")},
        ),
        migrations.CreateModel(
            name="KnowledgeArticle",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("title", models.CharField(max_length=200)),
                ("body", models.TextField()),
                ("status", models.CharField(choices=[("DRAFT", "Draft"), ("PUBLISHED", "Published")], default="DRAFT", max_length=12)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("category", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="articles", to="cms.knowledgecategory")),
                ("site", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="knowledge_articles", to="sites.site")),
            ],
            options={"ordering": ("title",)},
        ),
        migrations.AddConstraint(
            model_name="knowledgecategory",
            constraint=models.UniqueConstraint(fields=("site", "slug"), name="knowledge_category_site_slug_uniq"),
        ),
        migrations.AddIndex(
            model_name="knowledgearticle",
            index=models.Index(fields=["site", "status"], name="knowledge_article_site_status"),
        ),
    ]
