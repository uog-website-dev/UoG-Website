import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("cms", "0131_gebeya_checkout"),
        ("sites", "0045_payments_module"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="PayConnectedApp",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("name", models.CharField(max_length=120)),
                ("code", models.SlugField(max_length=64, unique=True)),
                ("api_key_prefix", models.CharField(max_length=12)),
                ("api_key_hash", models.CharField(max_length=64)),
                ("callback_url", models.CharField(blank=True, default="", max_length=500)),
                ("return_url", models.CharField(blank=True, default="", max_length=500)),
                ("callback_secret", models.TextField(blank=True, default="")),
                ("is_active", models.BooleanField(default=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("created_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
                ("site", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="pay_connected_apps", to="sites.site")),
            ],
            options={"ordering": ("name", "code")},
        ),
        migrations.AddField(
            model_name="paytransaction",
            name="connected_app",
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="transactions", to="cms.payconnectedapp"),
        ),
        migrations.AddField(model_name="paytransaction", name="return_url", field=models.CharField(blank=True, default="", max_length=500)),
        migrations.AddField(model_name="paytransaction", name="integration_access_key", field=models.TextField(blank=True, default="", editable=False)),
        migrations.AddField(model_name="paytransaction", name="callback_state", field=models.CharField(blank=True, default="", max_length=12)),
        migrations.AddField(model_name="paytransaction", name="callback_attempts", field=models.PositiveSmallIntegerField(default=0)),
        migrations.AddField(model_name="paytransaction", name="callback_error", field=models.CharField(blank=True, default="", max_length=240)),
    ]
