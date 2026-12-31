import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="PlatformConfiguration",
            fields=[
                ("id", models.PositiveSmallIntegerField(default=1, editable=False, primary_key=True, serialize=False)),
                ("mail_transport", models.CharField(choices=[("SMTP", "SMTP"), ("MICROSOFT365", "Microsoft 365")], default="SMTP", max_length=16)),
                ("mail_from_name", models.CharField(blank=True, default="University of Gondar", max_length=120)),
                ("mail_from_address", models.EmailField(blank=True, default="", max_length=254)),
                ("mail_reply_to", models.EmailField(blank=True, default="", max_length=254)),
                ("smtp_host", models.CharField(blank=True, default="", max_length=255)),
                ("smtp_port", models.PositiveIntegerField(default=587)),
                ("smtp_username", models.CharField(blank=True, default="", max_length=255)),
                ("smtp_password", models.TextField(blank=True, default="")),
                ("smtp_use_tls", models.BooleanField(default=True)),
                ("smtp_use_ssl", models.BooleanField(default=False)),
                ("microsoft_tenant_id", models.CharField(blank=True, default="", max_length=80)),
                ("microsoft_client_id", models.CharField(blank=True, default="", max_length=80)),
                ("microsoft_client_secret", models.TextField(blank=True, default="")),
                ("microsoft_sender", models.EmailField(blank=True, default="", max_length=254)),
                ("microsoft_login_enabled", models.BooleanField(default=False)),
                ("microsoft_allowed_domain", models.CharField(blank=True, default="uog.edu.et", max_length=120)),
                ("require_tfa", models.BooleanField(default=False)),
                ("password_reset_enabled", models.BooleanField(default=False)),
                ("login_max_attempts", models.PositiveSmallIntegerField(default=5)),
                ("login_lockout_minutes", models.PositiveSmallIntegerField(default=15)),
                ("session_idle_minutes", models.PositiveSmallIntegerField(default=30)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("updated_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
            ],
            options={"verbose_name": "Platform configuration"},
        ),
    ]
