from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0122_uogpay_platform_settings"),
    ]

    operations = [
        migrations.AlterField(
            model_name="paymethod",
            name="provider",
            field=models.CharField(
                choices=[
                    ("TELEBIRR", "Telebirr"),
                    ("CHAPA", "Chapa"),
                    ("CBE", "CBE (Commercial Bank of Ethiopia)"),
                    ("BANK", "Bank transfer"),
                ],
                max_length=16,
            ),
        ),
        migrations.AlterField(
            model_name="paytransaction",
            name="provider",
            field=models.CharField(
                blank=True,
                choices=[
                    ("TELEBIRR", "Telebirr"),
                    ("CHAPA", "Chapa"),
                    ("CBE", "CBE (Commercial Bank of Ethiopia)"),
                    ("BANK", "Bank transfer"),
                ],
                default="",
                max_length=16,
            ),
        ),
        migrations.AddField(
            model_name="payplatformconfig",
            name="chapa_private_key",
            field=models.TextField(blank=True, default=""),
        ),
        migrations.AddField(
            model_name="payplatformconfig",
            name="chapa_webhook_secret",
            field=models.TextField(blank=True, default=""),
        ),
        migrations.AddField(
            model_name="payplatformconfig",
            name="chapa_environment",
            field=models.CharField(default="TEST", max_length=4),
        ),
        migrations.AddConstraint(
            model_name="payplatformconfig",
            constraint=models.CheckConstraint(
                condition=models.Q(chapa_environment__in=["TEST", "LIVE"]),
                name="pay_platform_config_chapa_environment",
            ),
        ),
    ]
