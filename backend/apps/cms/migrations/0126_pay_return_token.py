from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0125_payment_checkout_integrity"),
    ]

    operations = [
        migrations.AddField(
            model_name="paytransaction",
            name="return_token",
            field=models.CharField(blank=True, default="", editable=False, max_length=64),
        ),
    ]
