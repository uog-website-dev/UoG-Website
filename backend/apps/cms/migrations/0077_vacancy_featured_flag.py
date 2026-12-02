from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("cms", "0076_jobs_menu_destination")]

    operations = [
        migrations.AddField(
            model_name="vacancy",
            name="is_featured",
            field=models.BooleanField(
                default=False,
                help_text="When true, vacancy may appear in Featured Jobs Loop Grid widgets.",
            ),
        ),
        migrations.AddIndex(
            model_name="vacancy",
            index=models.Index(
                fields=("site", "status", "is_featured", "published_at"),
                name="cms_vac_site_featured",
            ),
        ),
    ]
