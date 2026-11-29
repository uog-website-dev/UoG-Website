import django.db.models.deletion
import uuid
from django.conf import settings
from django.db import migrations, models


def convert_courses(apps, schema_editor):
    Course = apps.get_model("sites", "CourseCatalogCourse")
    Assignment = apps.get_model("sites", "CourseCatalogCurriculumAssignment")
    for course in Course.objects.all().iterator():
        slug = (course.code.lower().replace("_", "-"))
        Course.objects.filter(pk=course.pk).update(
            stable_id=uuid.uuid4(),
            slug=slug,
            stewardship="CANONICAL",
            canonical_url=f"/academics/courses/{slug}",
        )
        program_id = getattr(course, "program_id", None)
        if program_id:
            Assignment.objects.get_or_create(
                program_id=program_id,
                course_id=course.pk,
                defaults={
                    "site_id": course.site_id,
                    "ects": getattr(course, "credits", None),
                    "classification": "CORE",
                    "status": getattr(course, "status", "DRAFT"),
                },
            )


class Migration(migrations.Migration):
    dependencies = [
        ("sites", "0028_course_catalog_program_academic_info"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(model_name="coursecatalogcourse", name="stable_id", field=models.UUIDField(default=uuid.uuid4, editable=False, null=True)),
        migrations.AddField(model_name="coursecatalogcourse", name="slug", field=models.SlugField(default="course", max_length=255)),
        migrations.AddField(model_name="coursecatalogcourse", name="stewardship", field=models.CharField(choices=[("LOCAL", "Local"), ("CANONICAL", "Canonical")], default="CANONICAL", max_length=16)),
        migrations.AddField(model_name="coursecatalogcourse", name="canonical_url", field=models.CharField(blank=True, default="", max_length=2048)),
        migrations.CreateModel(
            name="CourseCatalogCurriculumAssignment",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("ects", models.PositiveSmallIntegerField(blank=True, null=True)),
                ("classification", models.CharField(choices=[("CORE", "Core"), ("ELECTIVE", "Elective")], default="CORE", max_length=16)),
                ("semester", models.PositiveSmallIntegerField(blank=True, null=True)),
                ("status", models.CharField(choices=[("DRAFT", "Draft"), ("PUBLISHED", "Published"), ("ARCHIVED", "Archived")], default="DRAFT", max_length=16)),
                ("version", models.PositiveIntegerField(default=1, editable=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("course", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="program_assignments", to="sites.coursecatalogcourse")),
                ("created_by", models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
                ("program", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="curriculum_assignments", to="sites.coursecatalogprogram")),
                ("site", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="course_catalog_assignments", to="sites.site")),
                ("updated_by", models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
            ],
            options={"ordering": ("semester", "course__code")},
        ),
        migrations.RunPython(convert_courses, migrations.RunPython.noop),
        migrations.AlterField(model_name="coursecatalogcourse", name="stable_id", field=models.UUIDField(default=uuid.uuid4, editable=False, unique=True)),
        migrations.AlterField(model_name="coursecatalogcourse", name="slug", field=models.SlugField(max_length=255)),
        migrations.RemoveField(model_name="coursecatalogcourse", name="program"),
        migrations.RemoveField(model_name="coursecatalogcourse", name="academic_level"),
        migrations.RemoveField(model_name="coursecatalogcourse", name="credits"),
        migrations.AddConstraint(model_name="coursecatalogcourse", constraint=models.UniqueConstraint(fields=("organization_unit", "code", "locale"), name="course_catalog_course_org_code_locale_uniq")),
        migrations.AddConstraint(model_name="coursecatalogcourse", constraint=models.UniqueConstraint(fields=("site", "slug", "locale"), name="course_catalog_course_site_slug_locale_uniq")),
        migrations.AddConstraint(model_name="coursecatalogcourse", constraint=models.CheckConstraint(condition=models.Q(("code__regex", "\\A[A-Z][A-Z0-9_-]{0,63}\\Z")), name="course_catalog_course_code")),
        migrations.AddConstraint(model_name="coursecatalogcourse", constraint=models.CheckConstraint(condition=~models.Q(("title__regex", "^\\s*$")), name="course_catalog_course_title")),
        migrations.AddConstraint(model_name="coursecatalogcurriculumassignment", constraint=models.UniqueConstraint(fields=("program", "course"), name="course_catalog_program_course_uniq")),
    ]
