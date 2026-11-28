from django.db import migrations, models
import django.utils.timezone


class Migration(migrations.Migration):
    dependencies = [
        ("sites", "0030_course_outcomes_hours_relationships"),
    ]

    operations = [
        migrations.RemoveConstraint(
            model_name="coursecatalogcurriculumassignment",
            name="course_catalog_program_course_uniq",
        ),
        migrations.AddField(
            model_name="coursecatalogcurriculumassignment",
            name="elective_group",
            field=models.CharField(blank=True, default="", max_length=64),
        ),
        migrations.AddField(
            model_name="coursecatalogcurriculumassignment",
            name="curriculum_version",
            field=models.PositiveIntegerField(default=1),
        ),
        migrations.AddField(
            model_name="coursecatalogcurriculumassignment",
            name="repeat_allowed",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="coursecatalogcurriculumassignment",
            name="local_notes",
            field=models.TextField(blank=True, default=""),
        ),
        migrations.AddField(
            model_name="coursecatalogcurriculumassignment",
            name="published_at",
            field=models.DateTimeField(blank=True, editable=False, null=True),
        ),
        migrations.AlterField(
            model_name="coursecatalogcurriculumassignment",
            name="ects",
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=5, null=True),
        ),
        migrations.AddConstraint(
            model_name="coursecatalogcurriculumassignment",
            constraint=models.UniqueConstraint(
                fields=("program", "curriculum_version", "course", "semester", "elective_group"),
                condition=models.Q(("repeat_allowed", False)),
                name="course_catalog_assignment_placement_uniq",
            ),
        ),
        migrations.AddConstraint(
            model_name="coursecatalogcurriculumassignment",
            constraint=models.CheckConstraint(
                condition=models.Q(("curriculum_version__gte", 1)),
                name="course_catalog_assignment_version",
            ),
        ),
    ]
