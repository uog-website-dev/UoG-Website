"""Check-in, reports, and privacy-controlled attendance CSV exports."""
from __future__ import annotations

import csv
import io
from datetime import datetime
from typing import Any
from uuid import UUID

from django.core.exceptions import ValidationError
from django.core.signing import BadSignature, SignatureExpired, TimestampSigner
from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone

from apps.audit.writer import record_event
from apps.cms.event_attendance_models import (
    AttendanceMethod,
    EventAttendance,
    EventSessionAttendance,
)
from apps.cms.event_models import Event
from apps.cms.event_registration_domain import (
    neutralize_csv_cell,
    registration_summary,
)
from apps.cms.event_registration_models import (
    EventRegistration,
    RegistrationStatus,
)
from apps.organizations.hierarchy_lock import hierarchy_write

CHECKIN_SIGN_SALT = "cms.event-checkin"
CHECKIN_MAX_AGE = None  # Badge tokens do not expire with Event duration by default.
ELIGIBLE_WITHOUT_OVERRIDE = frozenset({
    RegistrationStatus.CONFIRMED,
    RegistrationStatus.INVITED,
})
REPORT_CSV_FIELDS = (
    "registration_id",
    "participant_name",
    "email",
    "organization",
    "status",
    "display_category",
    "attended",
    "checked_in_at",
    "checked_out_at",
    "method",
)


class AttendanceConflict(Exception):
    pass


class AttendanceNotFound(Exception):
    pass


class AttendanceForbidden(Exception):
    pass


def _signer() -> TimestampSigner:
    return TimestampSigner(salt=CHECKIN_SIGN_SALT)


def badge_qr_payload(event: Event, row: EventRegistration) -> str:
    """Opaque signed QR body binding Event identity to the check-in token."""
    return _signer().sign_object({
        "e": str(event.pk),
        "t": row.check_in_token,
    })


def badge_qr_svg(payload: str) -> str:
    """Self-contained SVG QR code for a badge payload (no external service)."""
    import io

    import segno

    qr = segno.make(payload, error="m", micro=False)
    out = io.BytesIO()
    qr.save(
        out, kind="svg", scale=4, border=2, xmldecl=False, svgns=True,
        omitsize=True, dark="#000", light="#fff", nl=False,
    )
    return out.getvalue().decode("ascii")


def parse_check_in_credential(raw: str, *, event: Event) -> str:
    """Return the registration check_in_token after Event binding checks."""
    value = (raw or "").strip()
    if not value:
        raise ValidationError({"token": ["Provide a check-in token or QR payload."]})
    # Prefer signed QR payloads; fall back to opaque badge token for manual scanners.
    try:
        payload = _signer().unsign_object(value, max_age=CHECKIN_MAX_AGE)
    except (BadSignature, SignatureExpired, ValueError, TypeError):
        return value
    if not isinstance(payload, dict):
        raise ValidationError({"token": ["QR payload is invalid."]})
    if str(payload.get("e") or "") != str(event.pk):
        raise ValidationError({"token": ["This badge belongs to a different Event."]})
    token = str(payload.get("t") or "").strip()
    if not token:
        raise ValidationError({"token": ["QR payload is missing a check-in token."]})
    return token


def serialize_attendance(row: EventAttendance) -> dict[str, Any]:
    return {
        "id": row.pk,
        "event": row.event_id,
        "registration": row.registration_id,
        "checked_in_at": row.checked_in_at,
        "checked_out_at": row.checked_out_at,
        "method": row.method,
        "operator": row.operator_id,
        "notes": row.notes,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
        "replayed": False,
    }


def _alive_registrations(event: Event):
    return EventRegistration.objects.filter(event_id=event.pk, deleted_at__isnull=True)


def _assert_check_in_allowed(registration: EventRegistration, *, override: bool) -> str:
    if registration.deleted_at is not None:
        raise AttendanceNotFound("Participant was not found.")
    if registration.status in ELIGIBLE_WITHOUT_OVERRIDE:
        return AttendanceMethod.MANUAL if not override else AttendanceMethod.OVERRIDE
    if registration.status == RegistrationStatus.CANCELLED:
        if not override:
            raise AttendanceForbidden(
                "Cancelled participants cannot be checked in without an authorized override."
            )
        return AttendanceMethod.OVERRIDE
    raise AttendanceForbidden(
        f"Participants with status {registration.status} cannot be checked in."
    )


def check_in_registration(
    event: Event,
    registration_id,
    *,
    actor,
    method: str = AttendanceMethod.MANUAL,
    override: bool = False,
    notes: str = "",
) -> tuple[EventAttendance, bool]:
    """Idempotent check-in. Returns (attendance, created)."""
    with hierarchy_write(), transaction.atomic():
        registration = (
            _alive_registrations(event)
            .select_for_update()
            .filter(pk=registration_id, site_id=event.site_id)
            .first()
        )
        if registration is None:
            raise AttendanceNotFound("Participant was not found.")
        resolved_method = _assert_check_in_allowed(registration, override=override)
        if method == AttendanceMethod.QR and resolved_method != AttendanceMethod.OVERRIDE:
            resolved_method = AttendanceMethod.QR
        elif override:
            resolved_method = AttendanceMethod.OVERRIDE
        existing = (
            EventAttendance.objects.select_for_update()
            .filter(registration_id=registration.pk, event_id=event.pk)
            .first()
        )
        if existing is not None:
            record_event(
                action="EVENT_ATTENDANCE_REPLAYED",
                entity_type="cms.event_attendance",
                entity_id=existing.pk,
                after={"registration": str(registration.pk), "method": existing.method},
                changed_fields=[],
            )
            return existing, False
        now = timezone.now()
        row = EventAttendance.objects.create(
            event=event,
            site_id=event.site_id,
            registration=registration,
            checked_in_at=now,
            method=resolved_method,
            operator=actor if getattr(actor, "is_authenticated", False) else None,
            notes=(notes or "").strip()[:255],
        )
        record_event(
            action="EVENT_ATTENDANCE_CHECKED_IN",
            entity_type="cms.event_attendance",
            entity_id=row.pk,
            after={
                "registration": str(registration.pk),
                "method": row.method,
                "override": bool(override),
            },
            changed_fields=["checked_in_at", "method"],
        )
        return row, True


def check_in_by_token(
    event: Event,
    credential: str,
    *,
    actor,
    override: bool = False,
    notes: str = "",
) -> tuple[EventAttendance, bool]:
    token = parse_check_in_credential(credential, event=event)
    registration = _alive_registrations(event).filter(check_in_token=token).first()
    if registration is None:
        raise AttendanceNotFound("Check-in token was not recognized for this Event.")
    return check_in_registration(
        event,
        registration.pk,
        actor=actor,
        method=AttendanceMethod.QR,
        override=override,
        notes=notes,
    )


def check_out_registration(event: Event, registration_id, *, actor) -> EventAttendance:
    with hierarchy_write(), transaction.atomic():
        row = (
            EventAttendance.objects.select_for_update()
            .filter(event_id=event.pk, registration_id=registration_id)
            .first()
        )
        if row is None:
            raise AttendanceNotFound("Attendance was not found.")
        if row.checked_out_at is None:
            row.checked_out_at = timezone.now()
            row.save(update_fields=["checked_out_at", "updated_at"])
            record_event(
                action="EVENT_ATTENDANCE_CHECKED_OUT",
                entity_type="cms.event_attendance",
                entity_id=row.pk,
                after={"registration": str(registration_id)},
                changed_fields=["checked_out_at"],
            )
        return row


def event_report(
    event: Event,
    *,
    status: str = "",
    category: str = "",
    attended: str = "",
    date_from: str = "",
    date_to: str = "",
) -> dict[str, Any]:
    regs = _alive_registrations(event)
    attendance_ids = set(
        EventAttendance.objects.filter(event_id=event.pk).values_list("registration_id", flat=True)
    )
    if status:
        regs = regs.filter(status=status.upper())
    if category:
        regs = regs.filter(display_category=category.upper())
    if attended.lower() in {"1", "true", "yes"}:
        regs = regs.filter(pk__in=attendance_ids)
    elif attended.lower() in {"0", "false", "no"}:
        regs = regs.exclude(pk__in=attendance_ids)

    if date_from or date_to:
        attendance_qs = EventAttendance.objects.filter(event_id=event.pk)
        if date_from:
            start = _parse_day_start(date_from)
            attendance_qs = attendance_qs.filter(checked_in_at__gte=start)
        if date_to:
            end = _parse_day_end(date_to)
            attendance_qs = attendance_qs.filter(checked_in_at__lte=end)
        filtered_ids = list(attendance_qs.values_list("registration_id", flat=True))
        regs = regs.filter(pk__in=filtered_ids)

    summary = registration_summary(event)
    attended_count = EventAttendance.objects.filter(event_id=event.pk).count()
    capacity = event.registration_capacity
    utilization = None
    if capacity and capacity > 0:
        utilization = round(min(1.0, attended_count / capacity), 4)

    category_rows = list(
        _alive_registrations(event)
        .values("display_category")
        .annotate(
            registrations=Count("id"),
            confirmed=Count("id", filter=Q(status=RegistrationStatus.CONFIRMED)),
            waitlisted=Count("id", filter=Q(status=RegistrationStatus.WAITLISTED)),
            cancelled=Count("id", filter=Q(status=RegistrationStatus.CANCELLED)),
        )
        .order_by("display_category")
    )
    attended_by_category = {
        row["registration__display_category"]: row["c"]
        for row in (
            EventAttendance.objects.filter(event_id=event.pk)
            .values("registration__display_category")
            .annotate(c=Count("id"))
        )
    }
    for row in category_rows:
        row["attended"] = attended_by_category.get(row["display_category"], 0)
        row["category"] = row.pop("display_category")

    return {
        "event": str(event.pk),
        "sessions": session_attendance_summary(event),
        "metrics": {
            "registrations": _alive_registrations(event).count(),
            "confirmed": summary["confirmed"],
            "waitlisted": summary["waitlisted"],
            "cancelled": summary["cancelled"],
            "invited": summary["invited"],
            "attended": attended_count,
            "capacity": capacity,
            "seats_remaining": summary["seats_remaining"],
            "capacity_utilization": utilization,
        },
        "categories": category_rows,
        "filters": {
            "status": status or None,
            "category": category or None,
            "attended": attended or None,
            "date_from": date_from or None,
            "date_to": date_to or None,
        },
        "filtered_count": regs.count(),
        "results": [
            {
                "id": str(row.pk),
                "participant_name": row.participant_name,
                "email": row.email,
                "organization": row.organization,
                "status": row.status,
                "display_category": row.display_category,
                "attended": row.pk in attendance_ids,
                "created_at": row.created_at,
            }
            for row in regs.order_by("created_at", "id")[:500]
        ],
    }


def build_report_csv(
    event: Event,
    *,
    status: str = "",
    category: str = "",
    attended: str = "",
    date_from: str = "",
    date_to: str = "",
) -> tuple[str, bytes]:
    report = event_report(
        event,
        status=status,
        category=category,
        attended=attended,
        date_from=date_from,
        date_to=date_to,
    )
    attendance_map = {
        row.registration_id: row
        for row in EventAttendance.objects.filter(event_id=event.pk).select_related()
    }
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(REPORT_CSV_FIELDS)
    for item in report["results"]:
        attendance = attendance_map.get(UUID(item["id"]))
        writer.writerow([
            neutralize_csv_cell(item["id"]),
            neutralize_csv_cell(item["participant_name"]),
            neutralize_csv_cell(item["email"]),
            neutralize_csv_cell(item["organization"]),
            neutralize_csv_cell(item["status"]),
            neutralize_csv_cell(item["display_category"]),
            neutralize_csv_cell("yes" if item["attended"] else "no"),
            neutralize_csv_cell(attendance.checked_in_at if attendance else ""),
            neutralize_csv_cell(attendance.checked_out_at if attendance else ""),
            neutralize_csv_cell(attendance.method if attendance else ""),
        ])
    content = buffer.getvalue().encode("utf-8-sig")
    return f"event-{event.slug}-attendance-report.csv", content


def _parse_day_start(value: str):
    try:
        day = datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError as error:
        raise ValidationError({"date_from": ["Use YYYY-MM-DD."]}) from error
    return timezone.make_aware(datetime.combine(day, datetime.min.time()))


def _parse_day_end(value: str):
    try:
        day = datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError as error:
        raise ValidationError({"date_to": ["Use YYYY-MM-DD."]}) from error
    return timezone.make_aware(datetime.combine(day, datetime.max.time()))


# --- Session-level attendance ----------------------------------------------

def _resolve_session(event: Event, session_id):
    from apps.cms.event_session_models import EventSession, SessionStatus

    session = EventSession.objects.filter(
        pk=session_id, event_id=event.pk, removed_at__isnull=True,
    ).first()
    if session is None:
        raise AttendanceNotFound("Session was not found.")
    if session.status == SessionStatus.CANCELLED:
        raise AttendanceForbidden("This session is cancelled. Check-in is closed.")
    return session


def serialize_session_attendance(row: EventSessionAttendance) -> dict[str, Any]:
    registration = row.registration
    return {
        "id": row.pk,
        "session": row.session_id,
        "registration": row.registration_id,
        "participant_name": registration.participant_name,
        "display_category": registration.display_category,
        "organization": registration.organization,
        "checked_in_at": row.checked_in_at,
        "method": row.method,
        "replayed": False,
    }


def check_in_session(
    event: Event,
    session_id,
    *,
    actor,
    registration_id=None,
    credential: str = "",
    override: bool = False,
) -> tuple[EventSessionAttendance, bool]:
    """Idempotent Session check-in by participant id or badge QR/token.

    A Session check-in also records the participant's Event attendance when it
    is missing, so Event totals always include everyone seen at a Session.
    """
    method = AttendanceMethod.MANUAL
    token = ""
    if credential:
        token = parse_check_in_credential(credential, event=event)
        method = AttendanceMethod.QR
    elif registration_id is None:
        raise ValidationError({"token": ["Scan a badge or choose a participant."]})
    with hierarchy_write(), transaction.atomic():
        session = _resolve_session(event, session_id)
        registrations = _alive_registrations(event).select_for_update().filter(site_id=event.site_id)
        registration = (
            registrations.filter(check_in_token=token).first() if token
            else registrations.filter(pk=registration_id).first()
        )
        if registration is None:
            raise AttendanceNotFound(
                "This badge was not recognized for this Event." if token else "Participant was not found."
            )
        resolved = _assert_check_in_allowed(registration, override=override)
        if resolved == AttendanceMethod.OVERRIDE:
            method = AttendanceMethod.OVERRIDE
        existing = (
            EventSessionAttendance.objects.select_for_update()
            .select_related("registration")
            .filter(session_id=session.pk, registration_id=registration.pk)
            .first()
        )
        if existing is not None:
            return existing, False
        now = timezone.now()
        operator = actor if getattr(actor, "is_authenticated", False) else None
        row = EventSessionAttendance.objects.create(
            event=event,
            site_id=event.site_id,
            session=session,
            registration=registration,
            checked_in_at=now,
            method=method,
            operator=operator,
        )
        if not EventAttendance.objects.filter(registration_id=registration.pk).exists():
            EventAttendance.objects.create(
                event=event,
                site_id=event.site_id,
                registration=registration,
                checked_in_at=now,
                method=method,
                operator=operator,
                notes="Recorded from a session check-in.",
            )
        record_event(
            action="EVENT_SESSION_ATTENDANCE_CHECKED_IN",
            entity_type="cms.event_session_attendance",
            entity_id=row.pk,
            after={
                "session": str(session.pk),
                "registration": str(registration.pk),
                "method": method,
                "override": bool(override),
            },
            changed_fields=["checked_in_at", "method"],
        )
        return row, True


def undo_session_check_in(event: Event, session_id, registration_id, *, actor) -> None:
    with hierarchy_write(), transaction.atomic():
        row = (
            EventSessionAttendance.objects.select_for_update()
            .filter(event_id=event.pk, session_id=session_id, registration_id=registration_id)
            .first()
        )
        if row is None:
            raise AttendanceNotFound("This participant isn't checked in to the session.")
        row_id = row.pk
        row.delete()
        record_event(
            action="EVENT_SESSION_ATTENDANCE_UNDONE",
            entity_type="cms.event_session_attendance",
            entity_id=row_id,
            before={"session": str(session_id), "registration": str(registration_id)},
            changed_fields=["checked_in_at"],
        )


def session_attendance(event: Event, session_id, *, search: str = "") -> dict[str, Any]:
    """Session roster: who is checked in, plus eligible participants not yet seen."""
    from apps.cms.event_session_models import EventSession

    session = EventSession.objects.filter(
        pk=session_id, event_id=event.pk, removed_at__isnull=True,
    ).first()
    if session is None:
        raise AttendanceNotFound("Session was not found.")
    attended = {
        row.registration_id: row
        for row in EventSessionAttendance.objects.filter(session_id=session.pk)
    }
    regs = _alive_registrations(event).filter(status__in=list(ELIGIBLE_WITHOUT_OVERRIDE))
    term = (search or "").strip()
    if term:
        regs = regs.filter(
            Q(participant_name__icontains=term) | Q(organization__icontains=term)
            | Q(email__icontains=term)
        )
    eligible_count = _alive_registrations(event).filter(
        status__in=list(ELIGIBLE_WITHOUT_OVERRIDE),
    ).count()
    results = []
    for reg in regs.order_by("participant_name", "id")[:500]:
        row = attended.get(reg.pk)
        results.append({
            "registration": reg.pk,
            "participant_name": reg.participant_name,
            "organization": reg.organization,
            "display_category": reg.display_category,
            "checked_in": row is not None,
            "checked_in_at": row.checked_in_at if row else None,
            "method": row.method if row else None,
        })
    return {
        "session": {
            "id": session.pk,
            "title": session.title,
            "starts_at": session.starts_at,
            "ends_at": session.ends_at,
            "venue_room": session.venue_room,
            "status": session.status,
        },
        "metrics": {"eligible": eligible_count, "checked_in": len(attended)},
        "results": results,
    }


def session_attendance_summary(event: Event) -> list[dict[str, Any]]:
    from apps.cms.event_session_models import EventSession

    counts = dict(
        EventSessionAttendance.objects.filter(event_id=event.pk)
        .values("session_id")
        .annotate(c=Count("id"))
        .values_list("session_id", "c")
    )
    sessions = EventSession.objects.filter(event_id=event.pk, removed_at__isnull=True).order_by(
        "starts_at", "sort_order", "id",
    )
    return [
        {
            "id": session.pk,
            "title": session.title,
            "starts_at": session.starts_at,
            "ends_at": session.ends_at,
            "venue_room": session.venue_room,
            "status": session.status,
            "checked_in": counts.get(session.pk, 0),
        }
        for session in sessions
    ]
