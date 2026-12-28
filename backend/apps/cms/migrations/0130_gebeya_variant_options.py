from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0129_gebeya_uogpay"),
    ]

    operations = [
        migrations.AddField(
            model_name="gebeyavariant",
            name="color",
            field=models.CharField(blank=True, default="", max_length=40),
        ),
        migrations.AddField(
            model_name="gebeyavariant",
            name="size",
            field=models.CharField(blank=True, default="", max_length=40),
        ),
        migrations.AddField(
            model_name="gebeyavariant",
            name="image_url",
            field=models.CharField(blank=True, default="", max_length=500),
        ),
    ]
