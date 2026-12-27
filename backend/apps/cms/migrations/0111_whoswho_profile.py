import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("cms", "0110_assistant_semantic_conversations"),
        ("sites", "0044_whoswho_module"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="WhoProfile",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("full_name", models.CharField(max_length=180)),
                ("slug", models.SlugField(max_length=180)),
                ("professional_title", models.CharField(blank=True, default="", max_length=180)),
                ("category", models.CharField(choices=[("academic", "Distinguished academic"), ("alumni", "Distinguished alumni"), ("leadership", "University leadership"), ("staff", "Current or former staff"), ("researcher", "Distinguished researcher"), ("partner", "Institutional partner"), ("community", "Community contributor"), ("other", "Other distinguished individual")], default="other", max_length=20)),
                ("affiliation", models.CharField(blank=True, default="", max_length=180)),
                ("headline", models.CharField(blank=True, default="", max_length=240)),
                ("short_biography", models.TextField(blank=True, default="")),
                ("biography", models.TextField(blank=True, default="")),
                ("featured", models.BooleanField(default=False)),
                ("featured_order", models.PositiveIntegerField(default=0)),
                ("status", models.CharField(choices=[("DRAFT", "Draft"), ("PUBLISHED", "Published")], default="DRAFT", max_length=16)),
                ("published_at", models.DateTimeField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("created_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
                ("site", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="whoswho_profiles", to="sites.site")),
                ("updated_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
            ],
            options={
                "ordering": ("full_name", "id"),
            },
        ),
        migrations.AddConstraint(
            model_name="whoprofile",
            constraint=models.UniqueConstraint(fields=("site", "slug"), name="cms_whoprofile_site_slug"),
        ),
        migrations.AddIndex(
            model_name="whoprofile",
            index=models.Index(fields=["site", "status", "featured"], name="cms_whoprofile_public_idx"),
        ),
    ]
