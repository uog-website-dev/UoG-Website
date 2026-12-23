from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("sites", "0039_header_footer_chrome_colors"),
    ]

    operations = [
        migrations.AddField(
            model_name="siteheader",
            name="accent_underline",
            field=models.CharField(
                choices=[
                    ("none", "None"),
                    ("thin", "Thin"),
                    ("medium", "Medium"),
                    ("thick", "Thick"),
                    ("bar", "Bar"),
                ],
                default="medium",
                max_length=16,
            ),
        ),
        migrations.AddField(
            model_name="siteheader",
            name="accent_underline_style",
            field=models.CharField(
                choices=[
                    ("solid", "Solid"),
                    ("double", "Double"),
                    ("gradient", "Gradient fade"),
                ],
                default="solid",
                max_length=16,
            ),
        ),
    ]
