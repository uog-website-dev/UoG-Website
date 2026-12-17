"""Optional short description for mega-menu / column headings."""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0079_jobs_menu_category_trigger"),
    ]

    operations = [
        migrations.AddField(
            model_name="menuitem",
            name="description",
            field=models.CharField(blank=True, default="", max_length=280),
        ),
    ]
