"""Event Managers (assigned-event access), participant badges, badge lookup,
session-level attendance, starter Events and the featured flag."""
import uuid
from datetime import timedelta
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import Client
from django.utils import timezone

from apps.authorization.models import Role, UserRoleAssignment
from apps.cms.event_attendance_domain import badge_qr_payload
from apps.cms.event_attendance_models import EventAttendance, EventSessionAttendance
from apps.cms.event_manager_models import EventManagerAssignment
from apps.cms.event_models import Event, EventStatus
from apps.cms.event_registration_domain import badge_lookup_code
from apps.cms.event_registration_models import EventRegistration, RegistrationStatus
from apps.cms.event_session_models import EventSession, SessionStatus
from apps.sites.models import Module, Site, SiteDomain
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import enable_module_for_site
from tests.test_site_appearance_api import owner  # noqa: F401

pytestmark = pytest.mark.django_db
JSON = "application/json"


def _site(owner, code, host):
    site = Site.objects.create(code=code, name=code, organization_unit=owner)
    activate_site(site.pk)
    SiteDomain.objects.create(site=site, hostname=host, is_primary=True, status="ACTIVE")
    enable_module_for_site(site.pk, Module.objects.get(code="EVENTS").pk)
    return site


def _login(client, oidc, *, role=None, site=None):
    """Sign the test client in as a fresh user, optionally holding a Site role."""
    call_command("seed_rbac", verbosity=0)
    subject = f"evt-mgr-{uuid.uuid4()}"
    client.defaults.update(oidc.header(
        sub=subject, preferred_username=subject, email=f"{subject}@uog.et",
        realm_access={"roles": ["platform-viewer"]},
    ))
    assert client.get("/api/me/").status_code == 200
    user = get_user_model().objects.get(username=subject)
    if role:
        UserRoleAssignment.objects.create(
            user=user, role=Role.objects.get(code=role), scope=UserRoleAssignment.Scope.SITE,
            site=site, organization=site.organization_unit,
        )
    return user


def _event(site, **overrides):
    start = timezone.now() + timedelta(days=3)
    payload = {
        "site": site, "title": "Managed Event", "slug": f"mgd-{uuid4().hex[:8]}",
        "summary": "Summary", "description": "<p>Body</p>", "status": EventStatus.PUBLISHED,
        "published_at": timezone.now(), "starts_at": start, "ends_at": start + timedelta(hours=6),
        "timezone": "Africa/Addis_Ababa", "venue": "Hall", "registration_required": True,
        "registration_capacity": 2, "registration_open": True, "waitlist_enabled": True,
    }
    payload.update(overrides)
    return Event.objects.create(**payload)


def _session(event, title="Morning", **overrides):
    start = event.starts_at + timedelta(minutes=30)
    payload = {
        "event": event, "day_date": start.date(), "starts_at": start,
        "ends_at": start + timedelta(hours=1), "title": title,
    }
    payload.update(overrides)
    return EventSession.objects.create(**payload)


def _participant(event, *, email="p@example.com", status=RegistrationStatus.CONFIRMED, name="Ada"):
    return EventRegistration.objects.create(
        event=event, site=event.site, request_id=uuid4(), email=email,
        email_normalized=email.lower(), participant_name=name, status=status,
        consent_at=timezone.now(),
        confirmed_at=timezone.now() if status == RegistrationStatus.CONFIRMED else None,
    )


@pytest.fixture
def dev_writes(settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True


def test_event_manager_only_reaches_assigned_events(client, oidc, owner, dev_writes):
    site = _site(owner, "EVT-MGR-A", "evt-mgr-a.uog.edu.et")
    other_site = _site(owner, "EVT-MGR-B", "evt-mgr-b.uog.edu.et")
    assigned = _event(site, title="Assigned")
    unassigned = _event(site, title="Not assigned")
    foreign = _event(other_site, title="Other site")

    admin = _login(client, oidc, role="site-administrator", site=site)
    mclient = Client()
    manager = _login(mclient, oidc)
    base = f"/api/v1/sites/{site.pk}"

    # Assignment requires the Event Manager role first.
    refused = client.post(f"{base}/events/{assigned.pk}/managers/", {"user_id": manager.pk}, content_type=JSON)
    assert refused.status_code == 400
    UserRoleAssignment.objects.create(
        user=manager, role=Role.objects.get(code="event-manager"), scope=UserRoleAssignment.Scope.SITE,
        site=site, organization=site.organization_unit, assigned_by=admin,
    )
    ok = client.post(f"{base}/events/{assigned.pk}/managers/", {"user_id": manager.pk}, content_type=JSON)
    assert ok.status_code == 201, ok.content
    again = client.post(f"{base}/events/{assigned.pk}/managers/", {"user_id": manager.pk}, content_type=JSON)
    assert again.status_code == 200
    assert EventManagerAssignment.objects.filter(event=assigned, user=manager).count() == 1
    directory = client.get(f"{base}/event-managers/").json()["results"]
    assert [row["user_id"] for row in directory] == [manager.pk]
    assert [str(item["id"]) for item in directory[0]["events"]] == [str(assigned.pk)]

    client = mclient
    me = manager
    listing = client.get(f"{base}/events/")
    assert listing.status_code == 200
    assert [row["title"] for row in listing.json()["results"]] == ["Assigned"]

    assert client.get(f"{base}/events/{assigned.pk}/").status_code == 200
    assert client.get(f"{base}/events/{unassigned.pk}/").status_code == 403
    assert client.get(f"{base}/events/{uuid4()}/").status_code == 403
    assert client.get(f"/api/v1/sites/{other_site.pk}/events/{foreign.pk}/").status_code == 403

    etag = client.get(f"{base}/events/{assigned.pk}/")["ETag"]
    patched = client.patch(
        f"{base}/events/{assigned.pk}/", {"summary": "Updated by manager"},
        content_type=JSON, HTTP_IF_MATCH=etag,
    )
    assert patched.status_code == 200, patched.content
    assert client.get(f"{base}/events/{assigned.pk}/registrations/").status_code == 200

    # Site-level and destructive operations stay with Site Administrators.
    assert client.post(f"{base}/events/", {"title": "New"}, content_type=JSON).status_code == 403
    assert client.post(f"{base}/events/{assigned.pk}/duplicate/", {}, content_type=JSON).status_code == 403
    assert client.get(f"{base}/events/{assigned.pk}/managers/").status_code == 403
    assert client.get(f"{base}/event-managers/").status_code == 403
    assert client.post(f"{base}/events/starters/", {"template": "seminar"}, content_type=JSON).status_code == 403

    # Removing the role revokes access even while the assignment remains.
    UserRoleAssignment.objects.filter(user=me).update(revoked_at=timezone.now())
    assert client.get(f"{base}/events/{assigned.pk}/").status_code == 403
    assert client.get(f"{base}/events/").status_code == 403


def test_admin_can_remove_manager_assignment(client, oidc, owner, dev_writes):
    site = _site(owner, "EVT-MGR-C", "evt-mgr-c.uog.edu.et")
    event = _event(site)
    admin = _login(client, oidc, role="site-administrator", site=site)
    manager = get_user_model().objects.create(username=f"mgr-{uuid4().hex[:6]}")
    UserRoleAssignment.objects.create(
        user=manager, role=Role.objects.get(code="event-manager"), scope=UserRoleAssignment.Scope.SITE,
        site=site, organization=site.organization_unit, assigned_by=admin,
    )
    base = f"/api/v1/sites/{site.pk}/events/{event.pk}/managers/"
    assert client.post(base, {"user_id": manager.pk}, content_type=JSON).status_code == 201
    assert client.get(base).json()["results"][0]["user_id"] == manager.pk
    assert client.delete(f"{base}{manager.pk}/").status_code == 204
    assert client.delete(f"{base}{manager.pk}/").status_code == 404
    assert client.get(base).json()["results"] == []


def test_registration_returns_printable_badge_and_lookup(client, owner, dev_writes):
    site = _site(owner, "EVT-BDG", "evt-bdg.uog.edu.et")
    event = _event(site, registration_capacity=1)
    other = _event(site, slug="other-badge-event")
    host = {"HTTP_HOST": "evt-bdg.uog.edu.et"}
    url = f"/api/v1/site-context/events/{event.slug}/registrations/"

    first = client.post(url, {
        "request_id": str(uuid4()), "participant_name": "Selam", "email": "Selam@Example.com",
        "consent": True,
    }, content_type=JSON, **host)
    assert first.status_code == 201, first.content
    body = first.json()
    badge = body["badge"]
    assert badge["participant_name"] == "Selam"
    assert badge["qr_svg"].startswith("<svg") and "<script" not in badge["qr_svg"]
    assert badge["qr_payload"] and "email" not in badge
    assert len(body["badge_code"]) == 11

    waitlisted = client.post(url, {
        "request_id": str(uuid4()), "participant_name": "Abel", "email": "abel@example.com",
        "consent": True,
    }, content_type=JSON, **host)
    assert waitlisted.status_code == 202
    assert waitlisted.json()["badge"] is None

    lookup = f"/api/v1/site-context/events/{event.slug}/badge/"
    found = client.post(lookup, {"email": "selam@example.com", "code": body["badge_code"].lower().replace("-", " ")},
                        content_type=JSON, **host)
    assert found.status_code == 200, found.content
    assert found.json()["qr_payload"] == badge["qr_payload"]

    assert client.post(lookup, {"email": "selam@example.com", "code": "AAAAA-AAAAA"},
                       content_type=JSON, **host).status_code == 404
    assert client.post(lookup, {"email": "nobody@example.com", "code": body["badge_code"]},
                       content_type=JSON, **host).status_code == 404
    assert client.post(f"/api/v1/site-context/events/{other.slug}/badge/",
                       {"email": "selam@example.com", "code": body["badge_code"]},
                       content_type=JSON, **host).status_code == 404
    abel = EventRegistration.objects.get(event=event, email_normalized="abel@example.com")
    pending = client.post(lookup, {"email": "abel@example.com", "code": badge_lookup_code(abel)},
                          content_type=JSON, **host)
    assert pending.status_code == 400
    assert "waitlist" in str(pending.json()).lower()


def test_session_check_in_by_badge_is_idempotent_and_event_bound(client, oidc, owner, dev_writes):
    site = _site(owner, "EVT-SES", "evt-ses.uog.edu.et")
    event = _event(site)
    other_event = _event(site, slug="other-session-event")
    morning = _session(event, "Morning")
    cancelled_session = _session(event, "Cancelled", status=SessionStatus.CANCELLED)
    foreign_session = _session(other_event, "Foreign")
    ada = _participant(event)
    waitlisted = _participant(event, email="w@example.com", status=RegistrationStatus.WAITLISTED, name="Wen")
    outsider = _participant(other_event, email="o@example.com", name="Out")
    _login(client, oidc, role="site-administrator", site=site)
    base = f"/api/v1/sites/{site.pk}/events/{event.pk}/sessions/{morning.pk}/attendance/"

    scan = client.post(base, {"token": badge_qr_payload(event, ada)}, content_type=JSON)
    assert scan.status_code == 201, scan.content
    assert scan.json()["method"] == "QR"
    replay = client.post(base, {"token": badge_qr_payload(event, ada)}, content_type=JSON)
    assert replay.status_code == 200 and replay.json()["replayed"] is True
    assert EventSessionAttendance.objects.filter(session=morning).count() == 1
    # Session check-in also records Event attendance exactly once.
    assert EventAttendance.objects.filter(event=event, registration=ada).count() == 1

    assert client.post(base, {"token": badge_qr_payload(other_event, outsider)}, content_type=JSON).status_code == 400
    assert client.post(base, {"registration_id": str(outsider.pk)}, content_type=JSON).status_code == 404
    assert client.post(base, {"registration_id": str(waitlisted.pk)}, content_type=JSON).status_code == 403
    assert client.post(base, {}, content_type=JSON).status_code == 400
    closed = f"/api/v1/sites/{site.pk}/events/{event.pk}/sessions/{cancelled_session.pk}/attendance/"
    assert client.post(closed, {"registration_id": str(ada.pk)}, content_type=JSON).status_code == 403
    foreign = f"/api/v1/sites/{site.pk}/events/{event.pk}/sessions/{foreign_session.pk}/attendance/"
    assert client.post(foreign, {"registration_id": str(ada.pk)}, content_type=JSON).status_code == 404

    roster = client.get(base).json()
    assert roster["metrics"] == {"eligible": 1, "checked_in": 1}
    assert roster["results"][0]["checked_in"] is True
    report = client.get(f"/api/v1/sites/{site.pk}/events/{event.pk}/report/").json()
    assert {row["title"]: row["checked_in"] for row in report["sessions"]}["Morning"] == 1

    assert client.delete(f"{base}{ada.pk}/").status_code == 204
    assert client.delete(f"{base}{ada.pk}/").status_code == 404
    assert EventSessionAttendance.objects.filter(session=morning).count() == 0
    assert EventAttendance.objects.filter(registration=ada).exists()


def test_starter_event_creates_draft_schedule_and_featured_filter(client, oidc, owner, dev_writes):
    site = _site(owner, "EVT-STR", "evt-str.uog.edu.et")
    _login(client, oidc, role="site-administrator", site=site)
    base = f"/api/v1/sites/{site.pk}/events/starters/"
    catalog = client.get(base).json()["results"]
    assert {row["key"] for row in catalog} == {"seminar", "conference", "workshop"}

    created = client.post(base, {"template": "conference"}, content_type=JSON)
    assert created.status_code == 201, created.content
    event = Event.objects.get(pk=created.json()["id"])
    assert event.status == EventStatus.DRAFT
    assert EventSession.objects.filter(event=event).count() == 11
    second = client.post(base, {"template": "conference"}, content_type=JSON)
    assert second.status_code == 201
    assert second.json()["slug"] != created.json()["slug"]
    assert client.post(base, {"template": "nope"}, content_type=JSON).status_code == 400

    featured = _event(site, title="Featured", is_featured=True)
    _event(site, title="Plain")
    rows = client.get(
        "/api/v1/site-context/events/?featured=1", HTTP_HOST="evt-str.uog.edu.et",
    ).json()["results"]
    assert [row["id"] for row in rows] == [str(featured.pk)]
    assert rows[0]["is_featured"] is True
