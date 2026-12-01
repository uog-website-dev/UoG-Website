"""Separate editorial vs application lifecycle overrides, reasons, scheduled publish and original deadline audit."""
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0070_vacancy_application_and_deadlines"),
    ]

    operations = [
        migrations.AddField(
            model_name="vacancy",
            name="original_closes_at",
            field=models.DateTimeField(
                blank=True,
                editable=False,
                help_text="Original closing deadline captured on first publication and preserved across amendments.",
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="deadline_amended_count",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="scheduled_publish_at",
            field=models.DateTimeField(
                blank=True,
                help_text="Optional scheduled public visibility instant for published notices.",
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="lifecycle_override",
            field=models.CharField(
                blank=True,
                choices=[
                    ("", "Date-derived"),
                    ("CLOSED", "Manually closed"),
                    ("CANCELLED", "Explicitly cancelled"),
                ],
                default="",
                help_text="Manual CLOSED or CANCELLED override independent of editorial status.",
                max_length=16,
            ),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="lifecycle_reason",
            field=models.CharField(blank=True, default="", max_length=500),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="closed_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="cancelled_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="vacancyrevision",
            name="reason",
            field=models.CharField(blank=True, default="", max_length=500),
        ),
        migrations.AlterField(
            model_name="vacancyrevision",
            name="event_type",
            field=models.CharField(
                choices=[
                    ("CREATED", "Created"),
                    ("UPDATED", "Updated"),
                    ("DEADLINE_AMENDED", "Deadline amended"),
                    ("DUPLICATED", "Duplicated"),
                    ("PUBLISHED", "Published"),
                    ("UNPUBLISHED", "Unpublished"),
                    ("CLOSED", "Closed"),
                    ("CANCELLED", "Cancelled"),
                    ("REOPENED", "Reopened"),
                    ("ARCHIVED", "Archived"),
                    ("RESTORED", "Restored"),
                ],
                max_length=32,
            ),
        ),
    ]
