"""Add application instructions, external apply URL, timezone override and CANCELLED status to Vacancy."""
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0069_vacancy_categories_and_attributes"),
    ]

    operations = [
        migrations.AddField(
            model_name="vacancy",
            name="application_mode",
            field=models.CharField(
                choices=[
                    ("INSTRUCTIONS_ONLY", "Instructions only"),
                    ("EXTERNAL_LINK_ONLY", "External link only"),
                    ("BOTH", "Instructions and external link"),
                ],
                default="INSTRUCTIONS_ONLY",
                max_length=24,
            ),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="application_instructions",
            field=models.TextField(blank=True, default=""),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="application_contact",
            field=models.CharField(blank=True, default="", max_length=400),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="external_apply_url",
            field=models.CharField(blank=True, default="", max_length=2048),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="external_apply_label",
            field=models.CharField(blank=True, default="", max_length=120),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="application_timezone",
            field=models.CharField(
                blank=True,
                default="",
                help_text="Optional IANA timezone override; blank inherits the Site Job Notice Board timezone.",
                max_length=64,
            ),
        ),
        migrations.AlterField(
            model_name="vacancy",
            name="status",
            field=models.CharField(
                choices=[
                    ("DRAFT", "Draft"),
                    ("PUBLISHED", "Published"),
                    ("CLOSED", "Closed"),
                    ("CANCELLED", "Cancelled"),
                    ("ARCHIVED", "Archived"),
                ],
                default="DRAFT",
                max_length=16,
            ),
        ),
        migrations.AlterField(
            model_name="vacancyrevision",
            name="event_type",
            field=models.CharField(
                choices=[
                    ("CREATED", "Created"),
                    ("UPDATED", "Updated"),
                    ("DUPLICATED", "Duplicated"),
                    ("PUBLISHED", "Published"),
                    ("UNPUBLISHED", "Unpublished"),
                    ("CLOSED", "Closed"),
                    ("CANCELLED", "Cancelled"),
                    ("ARCHIVED", "Archived"),
                    ("RESTORED", "Restored"),
                ],
                max_length=32,
            ),
        ),
        migrations.AlterField(
            model_name="vacancyrevision",
            name="status",
            field=models.CharField(
                choices=[
                    ("DRAFT", "Draft"),
                    ("PUBLISHED", "Published"),
                    ("CLOSED", "Closed"),
                    ("CANCELLED", "Cancelled"),
                    ("ARCHIVED", "Archived"),
                ],
                max_length=16,
            ),
        ),
    ]
