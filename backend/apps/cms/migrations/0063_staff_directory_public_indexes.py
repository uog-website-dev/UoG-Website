"""Public Staff Directory filter/search indexes for affiliation rank lookups."""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0062_staff_research_publications"),
    ]

    operations = [
        migrations.AddIndex(
            model_name="staffaffiliation",
            index=models.Index(
                fields=["organization", "visibility", "rank"],
                name="staff_aff_org_vis_rank",
            ),
        ),
        migrations.AddIndex(
            model_name="staffaffiliation",
            index=models.Index(fields=["rank"], name="staff_aff_rank"),
        ),
    ]
