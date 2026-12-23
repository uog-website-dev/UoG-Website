"""Application registration for site-scoped content primitives."""
from django.apps import AppConfig


class CmsConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.cms"
    label = "cms"
    verbose_name = "CMS content"

    def ready(self):
        from .assistant_signals import connect_assistant_signals

        connect_assistant_signals()
