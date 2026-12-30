"""Read the tamper-evident activity history within the caller's scope."""
from __future__ import annotations

import csv
import io
import re
from datetime import UTC, timedelta
from uuid import UUID

from django.db import connection
from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.audit.models import AuditEvent
from apps.audit.redaction import redact
from apps.audit.writer import record_event
from apps.authorization.access import authorized_site_ids, is_platform_administrator
from apps.authorization.models import AuthorizationAuditEvent
from apps.authorization.services import permission_granted, record_decision
from apps.sites.models import Site


def require_audit(user, permission: str, *, site_id=None) -> None:
    if is_platform_administrator(user) or permission_granted(user, permission, audit=False):
        return
    if site_id is not None and permission_granted(user, permission, site_id=site_id, audit=False):
        return
    record_decision(user=user, action="AUDIT_ACCESS", permission_code=permission, outcome="DENY", site_id=site_id)
    raise PermissionDenied("You do not have permission to access this activity history.")


def visible_site_ids(user):
    if is_platform_administrator(user) or permission_granted(user, "audit.logs.view", audit=False):
        return None
    return authorized_site_ids(user, "audit.logs.view") or []


def _when(value, field):
    if not value:
        return None
    try:
        parsed = parse_datetime(value)
        if parsed is not None:
            if timezone.is_naive(parsed):
                parsed = parsed.replace(tzinfo=UTC)
            if field == "to" and len(value) == 10:
                parsed += timedelta(days=1)
            return parsed.astimezone(UTC)
    except (ValueError, OverflowError):
        pass
    raise ValidationError({field: ["Enter a valid ISO date or timestamp."]})


def _filter(rows, params, *, access):
    for key in ("action", "actor", "entity_type", "q", "module", "outcome", "request_id", "from", "to"):
        if len(params.get(key) or "") > 200:
            raise ValidationError({key: ["Use at most 200 characters."]})
    start = _when(params.get("from"), "from")
    end = _when(params.get("to"), "to")
    date_end = len(params.get("to") or "") == 10
    if start and end and (start > end or (date_end and start == end)):
        raise ValidationError({"to": ["End date must be on or after start date."]})
    stamp = "created_at" if access else "timestamp"
    if start:
        rows = rows.filter(**{stamp + "__gte": start})
    if end:
        rows = rows.filter(**{stamp + ("__lt" if date_end else "__lte"): end})
    if params.get("request_id"):
        try:
            rows = rows.filter(request_id=UUID(params["request_id"]))
        except ValueError:
            raise ValidationError({"request_id": ["Enter a valid request UUID."]})
    if params.get("actor"):
        actor = params["actor"].strip()
        if access and (not re.fullmatch(r"[0-9]{1,19}", actor) or int(actor) > 2**63 - 1):
            raise ValidationError({"actor": ["Enter a numeric actor ID."]})
        rows = rows.filter(actor_id=actor)
    if params.get("action"):
        rows = rows.filter(action=params["action"].strip().upper())
    query = (params.get("q") or "").strip()
    if access:
        outcome = (params.get("outcome") or "").strip().upper()
        if outcome:
            if outcome not in {"ALLOW", "DENY", "CHANGE"}:
                raise ValidationError({"outcome": ["Select ALLOW, DENY or CHANGE."]})
            rows = rows.filter(outcome=outcome)
        if query:
            rows = rows.filter(Q(action__icontains=query) | Q(permission_code__icontains=query)
                               | Q(subject_user_id__icontains=query) | Q(actor_id__icontains=query)
                               | Q(resource_id__icontains=query) | Q(role_code__icontains=query))
    else:
        if params.get("entity_type"):
            rows = rows.filter(entity_type=params["entity_type"].strip().lower())
        if params.get("module"):
            module = params["module"].strip().lower()
            rows = rows.filter(Q(entity_type__startswith=module) | Q(action__icontains=module))
        if query:
            rows = rows.filter(Q(action__icontains=query) | Q(entity_type__icontains=query)
                               | Q(entity_id__icontains=query) | Q(actor_id__icontains=query))
    return rows.order_by("-" + stamp, "-id")


def event_queryset(user, params, *, site_id=None):
    require_audit(user, "audit.logs.view", site_id=site_id)
    rows = AuditEvent.objects.all()
    if site_id is not None:
        rows = rows.filter(site_id=site_id)
    return _filter(rows, params, access=False)


def access_queryset(user, params, *, site_id=None):
    require_audit(user, "audit.logs.view", site_id=site_id)
    rows = AuthorizationAuditEvent.objects.all()
    if site_id is not None:
        rows = rows.filter(site_id=str(site_id))
    return _filter(rows, params, access=True)


def site_titles(site_ids) -> dict[int, str]:
    numeric = set()
    for value in site_ids:
        if value in (None, ""):
            continue
        try:
            numeric.add(int(value))
        except (TypeError, ValueError):
            continue
    if not numeric:
        return {}
    return dict(Site.objects.filter(pk__in=numeric).values_list("id", "name"))


def _site_name(site_id, titles: dict[int, str] | None):
    if site_id in (None, ""):
        return None
    try:
        key = int(site_id)
    except (TypeError, ValueError):
        return None
    lookup = titles if titles is not None else site_titles([key])
    return lookup.get(key)


def serialize_event(row: AuditEvent, titles: dict[int, str] | None = None) -> dict:
    return {
        "id": row.id,
        "timestamp": row.timestamp.isoformat(),
        "actor_kind": row.actor_kind,
        "actor_id": row.actor_id,
        "action": row.action,
        "entity_type": row.entity_type,
        "entity_id": row.entity_id,
        "site_id": row.site_id,
        "site_name": _site_name(row.site_id, titles),
        "request_id": str(row.request_id) if row.request_id else None,
        "ip": row.ip,
        "before": redact(row.before),
        "after": redact(row.after),
        "changed_fields": row.changed_fields,
        "prev_hash": row.prev_hash,
        "entry_hash": row.entry_hash,
    }


def serialize_access(row: AuthorizationAuditEvent, titles: dict[int, str] | None = None) -> dict:
    return {
        "id": row.id,
        "timestamp": row.created_at.isoformat(),
        "actor_id": str(row.actor_id) if row.actor_id else "",
        "action": row.action,
        "outcome": row.outcome,
        "permission_code": row.permission_code,
        "subject_user_id": row.subject_user_id,
        "role_code": row.role_code,
        "scope": row.scope,
        "site_id": row.site_id,
        "site_name": _site_name(row.site_id, titles),
        "resource_type": row.resource_type,
        "resource_id": row.resource_id,
        "request_id": str(row.request_id) if row.request_id else None,
        "details": redact(row.details),
        "prev_hash": row.prev_hash,
        "entry_hash": row.entry_hash,
    }


def integrity_report() -> dict:
    with connection.cursor() as cursor:
        cursor.execute("SELECT ok, checked, broken_id, detail FROM audit_verify_chain()")
        changes = cursor.fetchone()
        cursor.execute("SELECT ok, checked, broken_id, detail FROM authorization_audit_verify_chain()")
        access = cursor.fetchone()
    return {
        "ok": bool(changes[0] and access[0]),
        "changes": {"ok": changes[0], "checked": changes[1], "broken_id": changes[2], "detail": changes[3]},
        "access": {"ok": access[0], "checked": access[1], "broken_id": access[2], "detail": access[3]},
    }


def _cell(value):
    text = "" if value is None else str(value)
    if text.startswith(("\t", "\r", "\n")) or text.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + text
    return text


def export_csv(user, params, *, site_id=None) -> str:
    require_audit(user, "audit.logs.export", site_id=site_id)
    kind = params.get("kind", "changes")
    if kind not in {"changes", "access"}:
        raise ValidationError({"kind": ["Select changes or access."]})
    if kind == "access":
        rows = list(access_queryset(user, params, site_id=site_id)[:5001])
        fields = ["id", "created_at", "actor_id", "action", "outcome", "permission_code", "role_code",
                  "subject_user_id", "resource_type", "resource_id", "site_id", "site_name", "request_id", "entry_hash"]
        stamp = "created_at"
    else:
        rows = list(event_queryset(user, params, site_id=site_id)[:5001])
        fields = ["id", "timestamp", "actor_kind", "actor_id", "action", "entity_type", "entity_id",
                  "site_id", "site_name", "request_id", "changed_fields", "entry_hash"]
        stamp = "timestamp"
    if len(rows) > 5000:
        raise ValidationError({"detail": "More than 5,000 rows match. Narrow your filters before exporting."})
    titles = site_titles(row.site_id for row in rows)
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(fields)
    count = 0
    for row in rows:
        values = []
        for field in fields:
            if field == "site_name":
                value = _site_name(row.site_id, titles)
            elif field == stamp:
                value = getattr(row, stamp)
            else:
                value = getattr(row, field)
            values.append(_cell(" ".join(value) if isinstance(value, list) else value.isoformat()
                                if hasattr(value, "isoformat") else value))
        writer.writerow(values)
        count += 1
    record_event(
        action="AUDIT_EXPORTED", entity_type="audit.export", entity_id=str(site_id or "platform"),
        after={"site_id": site_id, "rows": count, "kind": kind,
               "filters": sorted(set(params) & {"q", "actor", "from", "to", "request_id", "action", "outcome", "entity_type", "module"})},
        changed_fields=["rows"],
    )
    return buffer.getvalue()
