import uuid

import django.db.models.deletion
from django.db import migrations, models


def assign_curriculum_stable_ids_and_current(apps, schema_editor):
    Version = apps.get_model("sites", "CourseCatalogCurriculumVersion")
    db_alias = schema_editor.connection.alias
    for version in Version.objects.using(db_alias).filter(stable_id__isnull=True).iterator():
        version.stable_id = uuid.uuid4()
        version.save(update_fields=("stable_id",), using=db_alias)

    program_ids = Version.objects.using(db_alias).filter(
        status="PUBLISHED",
    ).values_list("program_id", flat=True).distinct()
    for program_id in program_ids:
        current = Version.objects.using(db_alias).filter(
            program_id=program_id,
            status="PUBLISHED",
        ).order_by("-number").first()
        if current:
            Version.objects.using(db_alias).filter(pk=current.pk).update(is_current=True)


class Migration(migrations.Migration):

    dependencies = [
        ("sites", "0034_coursecatalogelectivegroup_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="coursecatalogcurriculumversion",
            name="stable_id",
            field=models.UUIDField(editable=False, null=True),
        ),
        migrations.AddField(
            model_name="coursecatalogcurriculumversion",
            name="label",
            field=models.CharField(blank=True, default="", max_length=128),
        ),
        migrations.AddField(
            model_name="coursecatalogcurriculumversion",
            name="effective_academic_year",
            field=models.CharField(blank=True, default="", max_length=32),
        ),
        migrations.AddField(
            model_name="coursecatalogcurriculumversion",
            name="based_on",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="cloned_versions",
                to="sites.coursecatalogcurriculumversion",
            ),
        ),
        migrations.AddField(
            model_name="coursecatalogcurriculumversion",
            name="is_current",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="sitecoursecatalogsettings",
            name="allow_program_without_current_curriculum",
            field=models.BooleanField(default=False),
        ),
        migrations.RunPython(assign_curriculum_stable_ids_and_current, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="coursecatalogcurriculumversion",
            name="stable_id",
            field=models.UUIDField(default=uuid.uuid4, editable=False, unique=True),
        ),
        migrations.AddConstraint(
            model_name="coursecatalogcurriculumversion",
            constraint=models.UniqueConstraint(
                condition=models.Q(("is_current", True)),
                fields=("program",),
                name="course_catalog_curriculum_one_current",
            ),
        ),
        migrations.AddConstraint(
            model_name="coursecatalogcurriculumversion",
            constraint=models.CheckConstraint(
                condition=models.Q(("is_current", False), ("status", "PUBLISHED"), _connector="OR"),
                name="course_catalog_current_must_be_published",
            ),
        ),
    ]
