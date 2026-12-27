import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("cms", "0112_whoswho_menu_destination"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(model_name="whoprofile", name="achievements", field=models.TextField(blank=True, default="")),
        migrations.AddField(model_name="whoprofile", name="contributions", field=models.TextField(blank=True, default="")),
        migrations.AddField(model_name="whoprofile", name="education", field=models.JSONField(blank=True, default=list)),
        migrations.AddField(model_name="whoprofile", name="career", field=models.JSONField(blank=True, default=list)),
        migrations.AddField(model_name="whoprofile", name="applicant_email", field=models.EmailField(blank=True, default="", max_length=254)),
        migrations.AddField(model_name="whoprofile", name="applicant_phone", field=models.CharField(blank=True, default="", max_length=40)),
        migrations.AddField(model_name="whoprofile", name="reference_number", field=models.CharField(blank=True, default="", max_length=32)),
        migrations.AddField(model_name="whoprofile", name="consent_to_publish", field=models.BooleanField(default=False)),
        migrations.AddField(model_name="whoprofile", name="review_notes", field=models.TextField(blank=True, default="")),
        migrations.AddField(model_name="whoprofile", name="submitted_at", field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name="whoprofile", name="reviewed_at", field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name="whoprofile", name="approved_at", field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(
            model_name="whoprofile",
            name="reviewed_by",
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name="whoprofile",
            name="approved_by",
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL),
        ),
        migrations.AlterField(
            model_name="whoprofile",
            name="status",
            field=models.CharField(
                choices=[
                    ("DRAFT", "Draft"),
                    ("IN_REVIEW", "In review"),
                    ("APPROVED", "Approved"),
                    ("PUBLISHED", "Published"),
                    ("RETURNED", "Returned for revision"),
                    ("REJECTED", "Rejected"),
                ],
                default="DRAFT",
                max_length=16,
            ),
        ),
        migrations.AddConstraint(
            model_name="whoprofile",
            constraint=models.UniqueConstraint(
                condition=~models.Q(reference_number=""),
                fields=("site", "reference_number"),
                name="cms_whoprofile_site_reference",
            ),
        ),
    ]
