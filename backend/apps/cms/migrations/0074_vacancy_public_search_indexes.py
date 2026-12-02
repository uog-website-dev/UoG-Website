from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("cms", "0073_vacancy_follow_up_notices"),
    ]

    operations = [
        migrations.AddIndex(
            model_name="vacancy",
            index=models.Index(
                fields=("site", "status", "published_at"),
                name="cms_vac_site_stat_pub",
            ),
        ),
        migrations.AddIndex(
            model_name="vacancy",
            index=models.Index(
                fields=("site", "status", "employment_type"),
                name="cms_vac_site_stat_emp",
            ),
        ),
        migrations.AddIndex(
            model_name="vacancy",
            index=models.Index(
                fields=("site", "status", "opens_at", "closes_at"),
                name="cms_vac_site_stat_win",
            ),
        ),
        migrations.AddIndex(
            model_name="vacancy",
            index=models.Index(
                fields=("organization", "status", "closes_at"),
                name="cms_vac_org_stat_close",
            ),
        ),
    ]
