"""Scheduled audit monitoring. Never put snapshots or user identifiers into task results."""
import logging
from datetime import timedelta

from celery import shared_task
from django.conf import settings
from django.core.cache import cache
from django.core.validators import validate_email
from django.db.models import Count
from django.utils import timezone

from apps.authorization.models import AuthorizationAuditEvent
from apps.core.cache import bind_cache_site, reset_cache_site
from apps.core.platform_mail import send_platform_email
from .archive import verify_and_archive

logger = logging.getLogger(__name__)


def _notify(reason, message):
    logger.warning("Audit alert %s. %s", reason, message)
    recipient = settings.AUDIT_ALERT_EMAIL
    if not recipient:
        return "log"
    key = "audit:notice:" + reason.replace(" ", "-")
    try:
        if not cache.add(key, True, timeout=1800):
            return "suppressed"
    except Exception:
        logger.warning("Audit notification cooldown unavailable")
    try:
        validate_email(recipient)
        send_platform_email(subject="UoG audit alert - " + reason, to=recipient, body=message)
    except Exception:
        try:
            cache.delete(key)
        except Exception:
            logger.warning("Could not clear audit notification cooldown")
        logger.error("Audit notification failed for %s", reason)
        return "delivery failed"
    return "sent"


def _status(name, **data):
    result = {"checked_at": timezone.now().isoformat(), **data}
    try:
        cache.set("audit:monitor:" + name, result, timeout=7 * 86400)
    except Exception:
        logger.warning("Could not store audit monitor status")
    return result


def monitor_status():
    token = bind_cache_site(None)
    try:
        return {key: cache.get("audit:monitor:" + key) for key in ("access", "daily")}
    except Exception:
        return {"access": None, "daily": None}
    finally:
        reset_cache_site(token)


@shared_task(name="audit.monitor_access", ignore_result=True)
def monitor_access():
    threshold = max(1, settings.AUDIT_DENIAL_THRESHOLD)
    try:
        groups = AuthorizationAuditEvent.objects.filter(
            created_at__gte=timezone.now() - timedelta(minutes=10), outcome="DENY",
            actor_id__isnull=False,
        ).values("actor_id", "site_id").annotate(denials=Count("pk")).filter(denials__gte=threshold).order_by().count()
    except Exception:
        _status("access", ok=False)
        _notify("access check failed", "Review the audit worker and database connection.")
        raise
    outcome = None
    if groups:
        outcome = _notify("repeated denials", (
            f"{groups} actor and Site combinations reached {threshold} denials in ten minutes. "
            "Review denied decisions in the platform Audit workspace."
        ))
    return _status("access", ok=True, flagged=groups, notification=outcome)


@shared_task(name="audit.check_history", ignore_result=True)
def check_history():
    try:
        report, key = verify_and_archive()
    except Exception:
        _status("daily", ok=False, archive="check failed")
        _notify("history check failed", "Verification or archiving failed. Review the worker and archive configuration.")
        raise
    if not report["ok"]:
        _status("daily", ok=False, archive="withheld")
        _notify("integrity mismatch", "Preserve the database and review the first affected record in Audit.")
        return
    logger.info("Audit history verified. Archive %s", key or "not configured")
    return _status("daily", ok=True, archive="protected" if key else "not configured")
