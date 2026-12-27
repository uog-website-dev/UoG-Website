import uuid

import django.db.models.deletion
from django.db import migrations, models

import apps.cms.whoswho_models


class Migration(migrations.Migration):
    dependencies = [
        ("cms", "0113_whoswho_application_workflow"),
        ("sites", "0044_whoswho_module"),
    ]

    operations = [
        migrations.AddField(model_name="whoprofile", name="first_name", field=models.CharField(blank=True, default="", max_length=80)),
        migrations.AddField(model_name="whoprofile", name="middle_name", field=models.CharField(blank=True, default="", max_length=80)),
        migrations.AddField(model_name="whoprofile", name="last_name", field=models.CharField(blank=True, default="", max_length=80)),
        migrations.AddField(model_name="whoprofile", name="gender", field=models.CharField(blank=True, default="", max_length=40)),
        migrations.AddField(model_name="whoprofile", name="nationality", field=models.CharField(blank=True, default="", max_length=80)),
        migrations.AddField(model_name="whoprofile", name="date_of_birth", field=models.DateField(blank=True, null=True)),
        migrations.AddField(model_name="whoprofile", name="organization", field=models.CharField(blank=True, default="", max_length=180)),
        migrations.AddField(model_name="whoprofile", name="college", field=models.CharField(blank=True, default="", max_length=180)),
        migrations.AddField(model_name="whoprofile", name="faculty", field=models.CharField(blank=True, default="", max_length=180)),
        migrations.AddField(model_name="whoprofile", name="department", field=models.CharField(blank=True, default="", max_length=180)),
        migrations.AddField(model_name="whoprofile", name="former_position", field=models.CharField(blank=True, default="", max_length=180)),
        migrations.AddField(model_name="whoprofile", name="current_position", field=models.CharField(blank=True, default="", max_length=180)),
        migrations.AddField(model_name="whoprofile", name="country", field=models.CharField(blank=True, default="", max_length=80)),
        migrations.AddField(model_name="whoprofile", name="city", field=models.CharField(blank=True, default="", max_length=80)),
        migrations.AddField(model_name="whoprofile", name="memberships", field=models.TextField(blank=True, default="")),
        migrations.AddField(model_name="whoprofile", name="personal_statement", field=models.TextField(blank=True, default="")),
        migrations.AddField(model_name="whoprofile", name="research_interests", field=models.TextField(blank=True, default="")),
        migrations.AddField(model_name="whoprofile", name="publications", field=models.JSONField(blank=True, default=list)),
        migrations.AddField(model_name="whoprofile", name="awards", field=models.JSONField(blank=True, default=list)),
        migrations.AddField(model_name="whoprofile", name="alternate_phone", field=models.CharField(blank=True, default="", max_length=40)),
        migrations.AddField(model_name="whoprofile", name="access_token_hash", field=models.CharField(blank=True, default="", max_length=64)),
        migrations.CreateModel(
            name="WhoDocument",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("document_type", models.CharField(choices=[("cv", "Curriculum vitae"), ("certificate", "Certificate"), ("award", "Award evidence"), ("publication", "Publication"), ("other", "Other supporting document")], default="other", max_length=20)),
                ("file", models.FileField(upload_to=apps.cms.whoswho_models.who_document_upload)),
                ("original_filename", models.CharField(max_length=180)),
                ("content_type", models.CharField(blank=True, default="", max_length=120)),
                ("file_size", models.PositiveIntegerField(default=0)),
                ("uploaded_at", models.DateTimeField(auto_now_add=True)),
                ("profile", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="documents", to="cms.whoprofile")),
                ("site", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="whoswho_documents", to="sites.site")),
            ],
            options={"ordering": ("uploaded_at", "id")},
        ),
    ]
