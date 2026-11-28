import django.db.models.deletion
import django.utils.timezone
import uuid
from django.conf import settings
from django.db import migrations, models


def backfill_program_fields(apps, schema_editor):
    Program = apps.get_model("sites", "CourseCatalogProgram")
    for program in Program.objects.all().iterator():
        slug = (program.code.lower().replace("_", "-").replace(" ", "-"))
        Program.objects.filter(pk=program.pk).update(
            slug=slug,
            stable_id=uuid.uuid4(),
            study_modes=[],
            contacts=[],
            summary=program.description,
        )


class Migration(migrations.Migration):
    dependencies = [
        ("sites", "0026_alter_sitecoursecatalogsettings_permitted_academic_levels"),
        ("media", "0015_document_revision_references"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(model_name="coursecatalogprogram", name="stable_id", field=models.UUIDField(default=uuid.uuid4, editable=False, null=True)),
        migrations.AddField(model_name="coursecatalogprogram", name="slug", field=models.SlugField(default="program", max_length=255)),
        migrations.AddField(model_name="coursecatalogprogram", name="summary", field=models.TextField(blank=True, default="",)),
        migrations.AddField(model_name="coursecatalogprogram", name="degree_award", field=models.CharField(blank=True, default="", max_length=255)),
        migrations.AddField(model_name="coursecatalogprogram", name="duration_unit", field=models.CharField(blank=True, choices=[("MONTHS", "Months"), ("SEMESTERS", "Semesters"), ("YEARS", "Years")], default="", max_length=16)),
        migrations.AddField(model_name="coursecatalogprogram", name="duration_value", field=models.PositiveSmallIntegerField(blank=True, null=True)),
        migrations.AddField(model_name="coursecatalogprogram", name="study_modes", field=models.JSONField(blank=True, default=list)),
        migrations.AddField(model_name="coursecatalogprogram", name="contacts", field=models.JSONField(blank=True, default=list)),
        migrations.AddField(model_name="coursecatalogprogram", name="stewardship", field=models.CharField(choices=[("LOCAL", "Local"), ("CANONICAL", "Canonical")], default="LOCAL", max_length=16)),
        migrations.AddField(model_name="coursecatalogprogram", name="canonical_url", field=models.CharField(blank=True, default="", max_length=2048)),
        migrations.AddField(model_name="coursecatalogprogram", name="image_asset", field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name="course_catalog_program_images", to="media.mediaasset")),
        migrations.RunPython(backfill_program_fields, migrations.RunPython.noop),
        migrations.AlterField(model_name="coursecatalogprogram", name="stable_id", field=models.UUIDField(default=uuid.uuid4, editable=False, unique=True)),
        migrations.AlterField(model_name="coursecatalogprogram", name="slug", field=models.SlugField(max_length=255)),
        migrations.AddConstraint(model_name="coursecatalogprogram", constraint=models.UniqueConstraint(fields=("organization_unit", "code", "locale"), name="course_catalog_program_org_code_locale_uniq")),
        migrations.AddConstraint(model_name="coursecatalogprogram", constraint=models.UniqueConstraint(fields=("site", "slug", "locale"), name="course_catalog_program_site_slug_locale_uniq")),
        migrations.AddConstraint(model_name="coursecatalogprogram", constraint=models.CheckConstraint(condition=models.Q(("code__regex", "\\A[A-Z][A-Z0-9_-]{0,63}\\Z")), name="course_catalog_program_code")),
        migrations.AddConstraint(model_name="coursecatalogprogram", constraint=models.CheckConstraint(condition=~models.Q(("title__regex", "^\\s*$")), name="course_catalog_program_title")),
        migrations.CreateModel(
            name="CourseCatalogProgramRedirect",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("old_slug", models.SlugField(max_length=255)),
                ("new_slug", models.SlugField(max_length=255)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("created_by", models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
                ("program", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="slug_redirects", to="sites.coursecatalogprogram")),
                ("site", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="course_catalog_redirects", to="sites.site")),
            ],
            options={"ordering": ("-created_at",)},
        ),
        migrations.AddConstraint(model_name="coursecatalogprogramredirect", constraint=models.UniqueConstraint(fields=("site", "old_slug"), name="course_catalog_redirect_old_slug_uniq")),
    ]
