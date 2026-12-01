"""Add Site-scoped categories M2M and structured employment attributes to Vacancy."""
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("api", "0011_job_category_kind"),
        ("cms", "0068_job_vacancies"),
    ]

    operations = [
        migrations.AddField(
            model_name="vacancy",
            name="categories",
            field=models.ManyToManyField(
                blank=True,
                help_text="Site-scoped Job categories (api.Category with kind=JOBS).",
                related_name="vacancies",
                to="api.category",
            ),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="workplace_mode",
            field=models.CharField(
                choices=[("ON_SITE", "On-site"), ("HYBRID", "Hybrid"), ("REMOTE", "Remote")],
                default="ON_SITE",
                max_length=16,
            ),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="experience_level",
            field=models.CharField(
                blank=True,
                choices=[
                    ("", "Not specified"),
                    ("ENTRY", "Entry level"),
                    ("MID", "Mid level"),
                    ("SENIOR", "Senior level"),
                    ("LEAD", "Lead / Principal"),
                    ("EXECUTIVE", "Executive"),
                    ("ACADEMIC_RANK", "Academic rank"),
                ],
                default="",
                max_length=32,
            ),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="experience_years_min",
            field=models.PositiveIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="experience_years_max",
            field=models.PositiveIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="salary_disclosure",
            field=models.CharField(
                choices=[
                    ("NOT_DISCLOSED", "Not disclosed"),
                    ("RANGE", "Salary range"),
                    ("FIXED", "Fixed amount"),
                    ("NEGOTIABLE", "Negotiable"),
                    ("INSTITUTIONAL_SCALE", "Institutional scale"),
                ],
                default="NOT_DISCLOSED",
                max_length=20,
            ),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="salary_min",
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=12, null=True),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="salary_max",
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=12, null=True),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="salary_currency",
            field=models.CharField(blank=True, default="ETB", max_length=8),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="salary_period",
            field=models.CharField(
                blank=True,
                choices=[
                    ("MONTHLY", "Monthly"),
                    ("ANNUAL", "Annual"),
                    ("HOURLY", "Hourly"),
                    ("CONTRACT", "Per contract"),
                ],
                default="MONTHLY",
                max_length=16,
            ),
        ),
        migrations.AddField(
            model_name="vacancy",
            name="salary_note",
            field=models.CharField(blank=True, default="", max_length=160),
        ),
    ]
