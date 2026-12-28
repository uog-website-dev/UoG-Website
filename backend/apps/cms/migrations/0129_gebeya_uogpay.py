from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0128_gebeya_menu_destination"),
    ]

    operations = [
        migrations.AddField(
            model_name="gebeyaorder",
            name="pay_transaction",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="gebeya_orders",
                to="cms.paytransaction",
            ),
        ),
        migrations.AlterField(
            model_name="gebeyaorder",
            name="fulfillment",
            field=models.CharField(
                choices=[
                    ("PICKUP", "Campus pickup"),
                    ("TRANSFER", "Bank transfer"),
                    ("DIGITAL", "Digital delivery"),
                ],
                max_length=16,
            ),
        ),
    ]
