"""Versioned evidence for independent retention and offline restoration checks."""
import gzip
import json
from datetime import UTC, datetime, timedelta
from tempfile import TemporaryFile
from uuid import uuid4

import boto3
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.serializers.json import DjangoJSONEncoder
from django.db import connection, transaction
from django.utils import timezone

from apps.authorization.models import AuthorizationAuditEvent
from .models import AuditEvent
from .query import integrity_report


STREAMS = {"changes": AuditEvent, "access": AuthorizationAuditEvent}


def _line(item):
    # DjangoJSONEncoder truncates timestamps to milliseconds. Preserve the full DB value.
    def encode(value):
        if isinstance(value, datetime):
            return value.astimezone(UTC).isoformat(timespec="microseconds")
        return DjangoJSONEncoder().default(value)

    return (json.dumps(item, default=encode, sort_keys=True, separators=(",", ":")) + "\n").encode()


def write_snapshot(output):
    """Use one consistent database snapshot. Release it before network I/O."""
    with transaction.atomic():
        with connection.cursor() as cursor:
            cursor.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        result = integrity_report()
        if output is None or not result["ok"]:
            return result
        with gzip.GzipFile(fileobj=output, mode="wb") as archive:
            archive.write(_line({"version": 1, "created": timezone.now(), "report": result}))
            for name, model in STREAMS.items():
                for row in model.objects.order_by("id").values().iterator(chunk_size=250):
                    archive.write(_line({"stream": name, "row": row}))
    return result


def compare_restore(source):
    """Compare a restored database against an independently retrieved, trusted snapshot."""
    with gzip.GzipFile(fileobj=source, mode="rb") as archive:
        header = json.loads(archive.readline())
        if header["version"] != 1 or not header["report"]["ok"]:
            raise ValueError("Unsupported or unverified archive")
        for name, model in STREAMS.items():
            count = 0
            for row in model.objects.order_by("id").values().iterator(chunk_size=250):
                if archive.readline() != _line({"stream": name, "row": row}):
                    raise ValueError(f"Restored {name} differ at record {row['id']}")
                count += 1
            if count != header["report"][name]["checked"]:
                raise ValueError(f"Unexpected {name} record count")
        if archive.read(1) or not integrity_report()["ok"]:
            raise ValueError("Restored history failed verification")
        return header["report"]


def upload_snapshot(source):
    days = settings.AUDIT_RETENTION_DAYS
    if not (settings.AUDIT_ARCHIVE_REGION and settings.AUDIT_ARCHIVE_KMS_KEY and 1 <= days <= 36500):
        raise ImproperlyConfigured("Set the audit region, KMS key and approved retention period.")
    now = timezone.now()
    until = now + timedelta(days=days)
    key = f"audit/{now:%Y/%m/%d}/{uuid4()}.jsonl.gz"
    bucket = settings.AUDIT_ARCHIVE_BUCKET
    client = boto3.client("s3", region_name=settings.AUDIT_ARCHIVE_REGION)
    size = source.tell()
    source.seek(0)
    client.upload_fileobj(source, bucket, key, ExtraArgs={
        "ContentType": "application/gzip", "ChecksumAlgorithm": "SHA256",
        "ServerSideEncryption": "aws:kms", "SSEKMSKeyId": settings.AUDIT_ARCHIVE_KMS_KEY,
        "ObjectLockMode": "COMPLIANCE", "ObjectLockRetainUntilDate": until,
    })
    meta = client.head_object(Bucket=bucket, Key=key)
    if (meta.get("ContentLength") != size or meta.get("ObjectLockMode") != "COMPLIANCE"
            or meta.get("ServerSideEncryption") != "aws:kms" or not meta.get("VersionId")
            or meta["VersionId"] == "null"
            or not meta.get("ObjectLockRetainUntilDate") or meta["ObjectLockRetainUntilDate"] < until.replace(microsecond=0)):
        raise RuntimeError("Archive protection was not confirmed")
    return key


def verify_and_archive():
    if not settings.AUDIT_ARCHIVE_BUCKET:
        return write_snapshot(None), None
    with TemporaryFile() as output:
        report = write_snapshot(output)
        key = upload_snapshot(output) if report["ok"] else None
        return report, key
