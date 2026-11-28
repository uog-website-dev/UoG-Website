import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("sites", "0029_canonical_courses"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(model_name="coursecatalogcourse", name="syllabus", field=models.TextField(blank=True, default="")),
        migrations.AddField(model_name="coursecatalogcourse", name="learning_outcomes", field=models.JSONField(blank=True, default=list)),
        migrations.AddField(model_name="coursecatalogcourse", name="contact_hours", field=models.JSONField(blank=True, default=dict)),
        migrations.CreateModel(
            name="CourseCatalogCourseRelationship",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("kind", models.CharField(choices=[("PREREQUISITE", "Prerequisite"), ("COREQUISITE", "Corequisite")], max_length=16)),
                ("notes", models.CharField(blank=True, default="", max_length=1000)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("course", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="course_relationships", to="sites.coursecatalogcourse")),
                ("related_course", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="reverse_course_relationships", to="sites.coursecatalogcourse")),
                ("created_by", models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
                ("updated_by", models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
            ],
            options={"ordering": ("kind", "related_course__code")},
        ),
        migrations.AddConstraint(
            model_name="coursecatalogcourserelationship",
            constraint=models.UniqueConstraint(
                fields=("course", "related_course", "kind"),
                name="course_catalog_course_relationship_uniq",
            ),
        ),
        migrations.AddConstraint(
            model_name="coursecatalogcourserelationship",
            constraint=models.CheckConstraint(
                condition=~models.Q(course=models.F("related_course")),
                name="course_catalog_relationship_not_self",
            ),
        ),
        migrations.AddConstraint(
            model_name="coursecatalogcourserelationship",
            constraint=models.CheckConstraint(
                condition=models.Q(("kind__in", ["PREREQUISITE", "COREQUISITE"])),
                name="course_catalog_relationship_kind",
            ),
        ),
    ]
