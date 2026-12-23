"""Starter Event templates a Site Administrator can create and then publish.

Each template creates a normal draft Event with a ready-made schedule through
the same domain functions the editor uses (validation, audit, authorization).
Templates contain no invented people, links or contact details: the
administrator fills those in before publishing.
"""
from __future__ import annotations

from datetime import datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify

from apps.cms.event_domain import create_event, require_events_admin
from apps.cms.event_models import Event, EventFormat
from apps.cms.event_session_domain import create_session
from apps.cms.event_session_models import SessionType
from apps.sites.events import DEFAULT_EVENT_SETTINGS, ensure_event_settings

# (day offset, start "HH:MM", minutes, title, type, track, room, description)
Session = tuple[int, str, int, str, str, str, str, str]

STARTERS: dict[str, dict[str, Any]] = {
    "seminar": {
        "label": "Seminar or guest lecture",
        "description": "A single talk followed by questions. One session, registration with a seat limit.",
        "title": "Seminar",
        "summary": "A talk followed by an open discussion with the audience.",
        "body": (
            "<p>Describe the topic, who the talk is for, and what attendees will take away.</p>"
            "<p>Add the speaker under <strong>People</strong> and their talk to the schedule.</p>"
        ),
        "days": 1,
        "starts": "14:00",
        "ends": "16:30",
        "format": EventFormat.PHYSICAL,
        "capacity": 80,
        "waitlist": True,
        "fields": ["participant_name", "email"],
        "sessions": [
            (0, "14:00", 15, "Welcome and introductions", SessionType.OTHER, "", "", ""),
            (0, "14:15", 60, "Keynote talk", SessionType.KEYNOTE, "", "", "<p>Main presentation.</p>"),
            (0, "15:15", 45, "Questions and discussion", SessionType.PANEL, "", "", ""),
            (0, "16:00", 30, "Networking", SessionType.BREAK, "", "", ""),
        ],
    },
    "conference": {
        "label": "Conference or symposium",
        "description": "Two days with a plenary, parallel tracks, breaks and a closing session.",
        "title": "Annual Research Conference",
        "summary": "Two days of research presentations, panels and workshops.",
        "body": (
            "<p>Introduce the conference theme, the tracks, and who should attend.</p>"
            "<p>Update session titles, rooms and speakers in the schedule before publishing.</p>"
        ),
        "days": 2,
        "starts": "08:30",
        "ends": "17:00",
        "format": EventFormat.PHYSICAL,
        "capacity": 300,
        "waitlist": True,
        "fields": ["participant_name", "email", "organization"],
        "sessions": [
            (0, "08:30", 30, "Registration and badge collection", SessionType.OTHER, "", "Main foyer", ""),
            (0, "09:00", 60, "Opening plenary", SessionType.KEYNOTE, "Plenary", "Main hall", ""),
            (0, "10:00", 30, "Coffee break", SessionType.BREAK, "", "Main foyer", ""),
            (0, "10:30", 90, "Track A: Paper presentations", SessionType.OTHER, "Track A", "Room 1", ""),
            (0, "10:30", 90, "Track B: Paper presentations", SessionType.OTHER, "Track B", "Room 2", ""),
            (0, "12:00", 60, "Lunch", SessionType.BREAK, "", "", ""),
            (0, "13:00", 90, "Panel discussion", SessionType.PANEL, "Plenary", "Main hall", ""),
            (1, "09:00", 90, "Track A: Workshop", SessionType.WORKSHOP, "Track A", "Room 1", ""),
            (1, "09:00", 90, "Track B: Workshop", SessionType.WORKSHOP, "Track B", "Room 2", ""),
            (1, "10:30", 30, "Coffee break", SessionType.BREAK, "", "Main foyer", ""),
            (1, "11:00", 60, "Closing plenary and awards", SessionType.KEYNOTE, "Plenary", "Main hall", ""),
        ],
    },
    "workshop": {
        "label": "Workshop or training",
        "description": "A full-day hands-on training with morning and afternoon sessions.",
        "title": "Training Workshop",
        "summary": "A hands-on training day with practical exercises.",
        "body": (
            "<p>Explain what participants will learn, what to bring, and any prerequisites.</p>"
        ),
        "days": 1,
        "starts": "09:00",
        "ends": "16:00",
        "format": EventFormat.PHYSICAL,
        "capacity": 40,
        "waitlist": True,
        "fields": ["participant_name", "email", "organization", "phone"],
        "sessions": [
            (0, "09:00", 90, "Morning session", SessionType.WORKSHOP, "", "Training room", ""),
            (0, "10:30", 30, "Break", SessionType.BREAK, "", "", ""),
            (0, "11:00", 60, "Practical exercise", SessionType.WORKSHOP, "", "Training room", ""),
            (0, "12:00", 60, "Lunch", SessionType.BREAK, "", "", ""),
            (0, "13:00", 120, "Afternoon session", SessionType.WORKSHOP, "", "Training room", ""),
            (0, "15:00", 60, "Review and certificates", SessionType.OTHER, "", "Training room", ""),
        ],
    },
}


def starter_catalog() -> list[dict[str, Any]]:
    return [
        {
            "key": key,
            "label": spec["label"],
            "description": spec["description"],
            "days": spec["days"],
            "sessions": len(spec["sessions"]),
        }
        for key, spec in STARTERS.items()
    ]


def _unique_slug(site, base: str) -> str:
    root = slugify(base)[:200] or "event"
    taken = set(Event.objects.filter(site_id=site.pk, slug__startswith=root).values_list("slug", flat=True))
    if root not in taken:
        return root
    index = 2
    while f"{root}-{index}" in taken:
        index += 1
    return f"{root}-{index}"


def _at(day, hhmm: str, tz: ZoneInfo) -> datetime:
    hours, minutes = (int(part) for part in hhmm.split(":"))
    return datetime.combine(day, time(hours, minutes), tzinfo=tz)


def create_starter_event(site, key: str, *, actor, first_day=None) -> Event:
    """Create a draft Event and its schedule from a starter template."""
    require_events_admin(actor, site)
    spec = STARTERS.get(key)
    if spec is None:
        from django.core.exceptions import ValidationError

        raise ValidationError({"template": ["Choose one of the starter templates."]})
    settings_obj = ensure_event_settings(site)
    tz_name = settings_obj.timezone or DEFAULT_EVENT_SETTINGS["timezone"]
    tz = ZoneInfo(tz_name)
    day0 = first_day or (timezone.localtime(timezone.now(), tz).date() + timedelta(days=30))
    last_day = day0 + timedelta(days=spec["days"] - 1)
    starts_at = _at(day0, spec["starts"], tz)
    ends_at = _at(last_day, spec["ends"], tz)
    with transaction.atomic():
        event = create_event(site, {
            "title": spec["title"],
            "slug": _unique_slug(site, spec["title"]),
            "summary": spec["summary"],
            "description": spec["body"],
            "starts_at": starts_at,
            "ends_at": ends_at,
            "timezone": tz_name,
            "format": spec["format"],
            "registration_required": True,
            "registration_open": True,
            "registration_capacity": spec["capacity"],
            "waitlist_enabled": spec["waitlist"],
            "registration_required_fields": spec["fields"],
        }, actor=actor)
        for index, (offset, start, minutes, title, kind, track, room, description) in enumerate(spec["sessions"]):
            day = day0 + timedelta(days=offset)
            session_start = _at(day, start, tz)
            create_session(event, {
                "title": title,
                "description": description,
                "session_type": kind,
                "track": track,
                "venue_room": room,
                "starts_at": session_start,
                "ends_at": session_start + timedelta(minutes=minutes),
                "day_date": day,
                "sort_order": index,
            }, actor=actor)
    return event
