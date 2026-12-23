from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("sites", "0038_custom_theme"),
    ]

    operations = [
        migrations.AddField(
            model_name="siteheader",
            name="background_color",
            field=models.CharField(blank=True, default="", max_length=7),
        ),
        migrations.AddField(
            model_name="siteheader",
            name="accent_color",
            field=models.CharField(blank=True, default="", max_length=7),
        ),
        migrations.AddField(
            model_name="sitefooter",
            name="background_color",
            field=models.CharField(blank=True, default="", max_length=7),
        ),
    ]
