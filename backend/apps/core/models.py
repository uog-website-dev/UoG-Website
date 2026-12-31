"""Platform-wide operational settings. Secret values are stored encrypted."""
from django.conf import settings
from django.db import models


class PlatformConfiguration(models.Model):
    """Singleton settings for email, Microsoft 365, and sign-in security."""

    class MailTransport(models.TextChoices):
        SMTP = "SMTP", "SMTP"
        MICROSOFT365 = "MICROSOFT365", "Microsoft 365"

    id = models.PositiveSmallIntegerField(primary_key=True, default=1, editable=False)
    mail_transport = models.CharField(max_length=16, choices=MailTransport.choices, default=MailTransport.SMTP)
    mail_from_name = models.CharField(max_length=120, blank=True, default="University of Gondar")
    mail_from_address = models.EmailField(blank=True, default="")
    mail_reply_to = models.EmailField(blank=True, default="")
    smtp_host = models.CharField(max_length=255, blank=True, default="")
    smtp_port = models.PositiveIntegerField(default=587)
    smtp_username = models.CharField(max_length=255, blank=True, default="")
    smtp_password = models.TextField(blank=True, default="")
    smtp_use_tls = models.BooleanField(default=True)
    smtp_use_ssl = models.BooleanField(default=False)
    microsoft_tenant_id = models.CharField(max_length=80, blank=True, default="")
    microsoft_client_id = models.CharField(max_length=80, blank=True, default="")
    microsoft_client_secret = models.TextField(blank=True, default="")
    microsoft_sender = models.EmailField(blank=True, default="")
    microsoft_login_enabled = models.BooleanField(default=False)
    microsoft_allowed_domain = models.CharField(max_length=120, blank=True, default="uog.edu.et")
    require_tfa = models.BooleanField(default=False)
    password_reset_enabled = models.BooleanField(default=False)
    login_max_attempts = models.PositiveSmallIntegerField(default=5)
    login_lockout_minutes = models.PositiveSmallIntegerField(default=15)
    session_idle_minutes = models.PositiveSmallIntegerField(default=30)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        verbose_name = "Platform configuration"

    def save(self, *args, **kwargs):
        self.id = 1
        super().save(*args, **kwargs)
