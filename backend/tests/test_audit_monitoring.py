"""Scheduled checks, alerts and archive policy without mail or cloud traffic."""
from io import BytesIO
from unittest.mock import Mock

import pytest
from django.contrib.auth import get_user_model
from django.core.exceptions import ImproperlyConfigured
from django.utils import timezone

from apps.audit import archive, tasks
from apps.audit.writer import record_event
from apps.authorization.models import AuthorizationAuditEvent


@pytest.fixture(autouse=True)
def isolate(settings, monkeypatch):
    settings.AUDIT_ARCHIVE_BUCKET = ""
    settings.AUDIT_ALERT_EMAIL = ""
    settings.CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache",
                                   "LOCATION": "audit-monitor-tests"}}
    tasks.cache.clear()
    monkeypatch.setattr(tasks, "send_platform_email", Mock())
    monkeypatch.setattr(archive.boto3, "client", Mock())


@pytest.mark.django_db
def test_denials_separate_sites_and_limit_duplicate_alerts(settings):
    settings.AUDIT_ALERT_EMAIL = "ops@example.org"
    settings.AUDIT_DENIAL_THRESHOLD = 2
    actor = get_user_model().objects.create_user(username="monitor-actor")
    for site in ("1", "2"):
        AuthorizationAuditEvent.objects.create(actor=actor, site_id=site, action="CHECK", outcome="DENY")
    assert tasks.monitor_access()["flagged"] == 0
    AuthorizationAuditEvent.objects.create(actor=actor, site_id="1", action="CHECK", outcome="DENY",
                                           details={"sensitive": "private-text"})
    assert tasks.monitor_access()["notification"] == "sent"
    assert tasks.monitor_access()["notification"] == "suppressed"
    tasks.send_platform_email.assert_called_once()
    assert "private-text" not in tasks.send_platform_email.call_args.kwargs["body"]
    assert tasks.monitor_status()["access"]["flagged"] == 1


def test_notification_survives_cache_failure_and_retries_mail(settings, monkeypatch):
    settings.AUDIT_ALERT_EMAIL = "ops@example.org"
    monkeypatch.setattr(tasks.cache, "add", Mock(side_effect=OSError()))
    monkeypatch.setattr(tasks.cache, "delete", Mock(side_effect=OSError()))
    tasks.send_platform_email.side_effect = [OSError(), None]
    assert tasks._notify("history check failed", "Check history") == "delivery failed"
    assert tasks._notify("history check failed", "Check history") == "sent"


def test_failed_history_is_not_archived(settings, monkeypatch):
    settings.AUDIT_ARCHIVE_BUCKET = "test"
    monkeypatch.setattr(archive, "write_snapshot", lambda output: {"ok": False})
    tasks.check_history()
    assert tasks.monitor_status()["daily"]["archive"] == "withheld"
    archive.boto3.client.assert_not_called()
    tasks.send_platform_email.assert_not_called()


def test_storage_failure_marks_status_and_alerts(settings, monkeypatch):
    settings.AUDIT_ALERT_EMAIL = "ops@example.org"
    monkeypatch.setattr(tasks, "verify_and_archive", Mock(side_effect=OSError("private-error")))
    with pytest.raises(OSError):
        tasks.check_history()
    assert tasks.monitor_status()["daily"]["ok"] is False
    tasks.send_platform_email.assert_called_once()
    assert "private-error" not in tasks.send_platform_email.call_args.kwargs["body"]


def test_requires_retention_encryption_and_confirmed_lock(settings):
    settings.AUDIT_ARCHIVE_BUCKET = "backup"
    settings.AUDIT_ARCHIVE_REGION = "test"
    settings.AUDIT_ARCHIVE_KMS_KEY = "test-key"
    settings.AUDIT_RETENTION_DAYS = 0
    source = BytesIO()
    source.write(b"snapshot")
    with pytest.raises(ImproperlyConfigured):
        archive.upload_snapshot(source)
    archive.boto3.client.assert_not_called()
    settings.AUDIT_RETENTION_DAYS = 30
    client = archive.boto3.client.return_value
    client.head_object.return_value = {}
    with pytest.raises(RuntimeError):
        archive.upload_snapshot(source)
    source.seek(0, 2)
    client.head_object.return_value = {
        "ContentLength": 8, "ObjectLockMode": "COMPLIANCE", "ServerSideEncryption": "aws:kms",
        "VersionId": "test", "ObjectLockRetainUntilDate": timezone.now() + archive.timedelta(days=31),
    }
    assert archive.upload_snapshot(source).endswith(".jsonl.gz")
    args = client.upload_fileobj.call_args.kwargs["ExtraArgs"]
    assert args["SSEKMSKeyId"] == "test-key"
    assert args["ObjectLockMode"] == "COMPLIANCE"


@pytest.mark.django_db(transaction=True)
def test_restore_comparison_detects_mismatched_history():
    record_event(action="TEST_CHANGE", entity_type="test", entity_id="1")
    AuthorizationAuditEvent.objects.create(action="TEST", outcome="ALLOW")
    output = BytesIO()
    report = archive.write_snapshot(output)
    assert report["ok"]
    assert archive.compare_restore(BytesIO(output.getvalue())) == report
    record_event(action="TEST_CHANGE", entity_type="test", entity_id="2")
    with pytest.raises(ValueError, match="Restored changes"):
        archive.compare_restore(BytesIO(output.getvalue()))
