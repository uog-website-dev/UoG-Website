from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("cms", "0102_hero_slider_designs"),
    ]

    operations = [
        migrations.AddField(
            model_name="staffprofile",
            name="social_links",
            field=models.JSONField(
                blank=True,
                default=list,
                help_text="Social media profiles as [{platform, url}]; one link per platform.",
            ),
        ),
    ]
