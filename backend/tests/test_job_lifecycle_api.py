"""API, boundary, concurrency, cache, RBAC and audit tests for P0-JOB-005: Publication & Vacancy Lifecycle."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.apps import apps
from django.core.cache import cache
import pytest

from apps.authorization.models import AuthorizationAuditEvent
from apps.cms.api.widget_runtime import widget_data
from apps.cms.job_vacancy_models import Vacancy, VacancyRevision
from apps.sites.jobs import (
    job_notice_public_cache_key,
    job_notice_search_cache_key,
    job_notice_widget_cache_key,
)
from apps.sites.models import Module, Site, SiteDomain, SiteJobNoticeSettings
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import enable_module_for_site
from tests.test_site_appearance_api import _site_admin_client, owner  # noqa: F401

pytestmark = pytest.mark.django_db


def _setup_site(owner, *, code: str, host: str, archive_visibility: str = "SHOW_CLOSED"):
    site = Site.objects.create(code=code, name=f"Site {code}", organization_unit=owner)
    SiteDomain.objects.create(site=site, hostname=host, is_primary=True, status="ACTIVE")
    activate_site(site.pk)
    enable_module_for_site(site.pk, Module.objects.get(code="JOB_NOTICE_BOARD").pk)
    SiteJobNoticeSettings.objects.update_or_create(
        site=site,
        defaults={
            "timezone": "Africa/Addis_Ababa",
            "archive_visibility": archive_visibility,
        },
    )
    return site


def _payload(org_id: int, **overrides):
    data = {
        "organization": org_id,
        "reference_number": "UOG-LC-001",
        "title": "Senior Network Architect",
        "summary": "Design resilient campus fiber and data center networks.",
        "description": "<p>Network engineering leadership role.</p>",
        "positions_count": 1,
        "location": "Gondar",
        "workplace_mode": "ON_SITE",
        "employment_type": "FULL_TIME",
        "application_mode": "BOTH",
        "application_instructions": "<p>Submit portfolio via the official portal.</p>",
        "application_contact": "ICT Directorate Room 305",
        "external_apply_url": "https://careers.uog.edu.et/apply/network-architect",
        "external_apply_label": "Apply on External Website",
        "opens_at": "2027-06-01T08:00:00Z",
        "closes_at": "2027-06-30T14:00:00Z",
    }
    data.update(overrides)
    return data


def test_draft_inaccessible_via_public_apis_and_scheduled_visibility_and_no_delete(
    client, oidc, owner, settings
):
    """AC01 + scheduled visibility + no destructive delete: drafts and future-scheduled notices are 404 publicly."""
    settings.DEBUG = True
    site = _setup_site(owner, code="LC1", host="lc1.uog.edu.et")
    _site_admin_client(client, oidc, site)
    base = f"/api/v1/sites/{site.pk}/vacancies/"

    created = client.post(
        base,
        _payload(site.organization_unit_id, reference_number="UOG-LC-DRAFT", slug="secret-draft-slug"),
        content_type="application/json",
    )
    assert created.status_code == 201
    vid = created.json()["id"]
    assert created.json()["editorial_status"] == "DRAFT"
    assert created.json()["application_status"] == "DRAFT"

    # Destructive DELETE is strictly unsupported
    delete_resp = client.delete(f"{base}{vid}/")
    assert delete_resp.status_code == 405

    # Public APIs and guessed URLs MUST reject DRAFT (AC01)
    client.defaults.clear()
    assert client.get("/api/v1/site-context/jobs/secret-draft-slug/", HTTP_HOST="lc1.uog.edu.et").status_code == 404
    assert client.get("/api/v1/site-context/jobs/", HTTP_HOST="lc1.uog.edu.et").json()["count"] == 0
    assert client.get("/api/v1/site-context/jobs/?view=archive", HTTP_HOST="lc1.uog.edu.et").json()["count"] == 0
    assert widget_data(site, {"source": "jobs", "limit": 10})["results"] == []

    # Scheduled publish visibility: published with future scheduled_publish_at stays hidden until that instant
    _site_admin_client(client, oidc, site)
    sched_instant = datetime(2027, 6, 5, 9, 0, 0, tzinfo=dt_timezone.utc)
    patched = client.patch(
        f"{base}{vid}/",
        {"scheduled_publish_at": sched_instant.isoformat()},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert patched.status_code == 200
    pub = client.post(
        f"{base}{vid}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=patched["ETag"],
    )
    assert pub.status_code == 200

    client.defaults.clear()
    with patch("django.utils.timezone.now", return_value=sched_instant - timedelta(seconds=1)):
        assert client.get("/api/v1/site-context/jobs/secret-draft-slug/", HTTP_HOST="lc1.uog.edu.et").status_code == 404
        assert client.get("/api/v1/site-context/jobs/", HTTP_HOST="lc1.uog.edu.et").json()["count"] == 0

    with patch("django.utils.timezone.now", return_value=sched_instant):
        detail = client.get("/api/v1/site-context/jobs/secret-draft-slug/", HTTP_HOST="lc1.uog.edu.et")
        assert detail.status_code == 200
        assert detail.json()["application_status"] == "OPEN"
        board = client.get("/api/v1/site-context/jobs/", HTTP_HOST="lc1.uog.edu.et")
        assert board.json()["count"] == 1


def test_derived_application_status_and_exact_boundary_consistency_across_list_and_detail(
    client, oidc, owner, settings
):
    """AC02 & AC08: Before opening=Upcoming; within window=Open; exact deadline=Open; +1s=Closed; list==detail."""
    settings.DEBUG = True
    site = _setup_site(owner, code="LC2", host="lc2.uog.edu.et", archive_visibility="SHOW_CLOSED")
    _site_admin_client(client, oidc, site)
    base = f"/api/v1/sites/{site.pk}/vacancies/"

    opens = datetime(2027, 6, 1, 8, 0, 0, tzinfo=dt_timezone.utc)
    closes = datetime(2027, 6, 30, 14, 0, 0, tzinfo=dt_timezone.utc)
    created = client.post(
        base,
        _payload(
            site.organization_unit_id,
            reference_number="UOG-LC-BOUND",
            slug="boundary-vacancy",
            opens_at=opens.isoformat(),
            closes_at=closes.isoformat(),
        ),
        content_type="application/json",
    )
    assert created.status_code == 201
    pub = client.post(
        f"{base}{created.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert pub.status_code == 200

    client.defaults.clear()

    checkpoints = [
        (opens - timedelta(seconds=1), "UPCOMING", False),
        (opens, "OPEN", True),
        (closes, "OPEN", True),  # Exact inclusive deadline boundary!
        (closes + timedelta(seconds=1), "CLOSED", False),
    ]

    for moment, expected_status, expected_apply in checkpoints:
        with patch("django.utils.timezone.now", return_value=moment):
            list_resp = client.get("/api/v1/site-context/jobs/", HTTP_HOST="lc2.uog.edu.et")
            detail_resp = client.get(
                "/api/v1/site-context/jobs/boundary-vacancy/", HTTP_HOST="lc2.uog.edu.et"
            )
            assert list_resp.status_code == 200
            assert detail_resp.status_code == 200
            list_item = list_resp.json()["results"][0]
            detail_item = detail_resp.json()

            # AC08: List and detail MUST agree identically at every boundary timestamp
            assert list_item["application_status"] == expected_status
            assert detail_item["application_status"] == expected_status
            assert list_item["cta"]["apply_enabled"] is expected_apply
            assert detail_item["cta"]["apply_enabled"] is expected_apply
            assert (list_item["cta"]["external_url"] is not None) is expected_apply
            assert (detail_item["cta"]["external_url"] is not None) is expected_apply


def test_explicit_cancel_and_manual_close_override_dates_with_reason_and_reopen(
    client, oidc, owner, settings
):
    """AC03 & AC04: Manual close disables Apply CTA despite future deadline; explicit cancel overrides Upcoming."""
    settings.DEBUG = True
    site = _setup_site(owner, code="LC3", host="lc3.uog.edu.et")
    _site_admin_client(client, oidc, site)
    base = f"/api/v1/sites/{site.pk}/vacancies/"

    # 1. Open vacancy with future deadline -> manual close requires reason & disables CTA (AC04)
    v_open = client.post(
        base,
        _payload(
            site.organization_unit_id,
            reference_number="UOG-LC-CLOSE",
            slug="early-closed-role",
            opens_at="2026-01-01T08:00:00Z",
            closes_at="2028-12-31T14:00:00Z",
        ),
        content_type="application/json",
    )
    pub_open = client.post(
        f"{base}{v_open.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=v_open["ETag"],
    )
    assert pub_open.status_code == 200

    # Missing reason rejected
    close_no_reason = client.post(
        f"{base}{v_open.json()['id']}/close/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=pub_open["ETag"],
    )
    assert close_no_reason.status_code == 400
    assert "reason" in close_no_reason.json()["error"]["details"]

    closed = client.post(
        f"{base}{v_open.json()['id']}/close/",
        {"reason": "Position filled early after first interview round"},
        content_type="application/json",
        HTTP_IF_MATCH=pub_open["ETag"],
    )
    assert closed.status_code == 200
    assert closed.json()["editorial_status"] == "PUBLISHED"
    assert closed.json()["application_status"] == "CLOSED"
    assert closed.json()["lifecycle_override"] == "CLOSED"
    assert closed.json()["lifecycle_reason"] == "Position filled early after first interview round"
    assert closed.json()["cta"]["apply_enabled"] is False
    assert closed.json()["cta"]["external_url"] is None

    # 2. Upcoming vacancy (future opens_at) -> explicit cancel overrides date-derived UPCOMING (AC03)
    v_upcoming = client.post(
        base,
        _payload(
            site.organization_unit_id,
            reference_number="UOG-LC-CANCEL",
            slug="cancelled-upcoming-role",
            opens_at="2028-01-01T08:00:00Z",
            closes_at="2028-03-01T14:00:00Z",
        ),
        content_type="application/json",
    )
    pub_up = client.post(
        f"{base}{v_upcoming.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=v_upcoming["ETag"],
    )
    assert pub_up.status_code == 200
    assert pub_up.json()["application_status"] == "UPCOMING"

    cancel_no_reason = client.post(
        f"{base}{v_upcoming.json()['id']}/cancel/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=pub_up["ETag"],
    )
    assert cancel_no_reason.status_code == 400
    assert "reason" in cancel_no_reason.json()["error"]["details"]

    cancelled = client.post(
        f"{base}{v_upcoming.json()['id']}/cancel/",
        {"reason": "Departmental restructuring cancelled this post"},
        content_type="application/json",
        HTTP_IF_MATCH=pub_up["ETag"],
    )
    assert cancelled.status_code == 200
    assert cancelled.json()["editorial_status"] == "PUBLISHED"
    assert cancelled.json()["application_status"] == "CANCELLED"
    assert cancelled.json()["cta"]["apply_enabled"] is False

    # Verify audit revisions carry the exact admin reasons
    close_rev = VacancyRevision.objects.get(vacancy_id=v_open.json()["id"], event_type="CLOSED")
    assert close_rev.reason == "Position filled early after first interview round"
    cancel_rev = VacancyRevision.objects.get(vacancy_id=v_upcoming.json()["id"], event_type="CANCELLED")
    assert cancel_rev.reason == "Departmental restructuring cancelled this post"

    # Public detail confirms CTA disabled & reason shown
    client.defaults.clear()
    pub_close_detail = client.get("/api/v1/site-context/jobs/early-closed-role/", HTTP_HOST="lc3.uog.edu.et")
    assert pub_close_detail.status_code == 200
    assert pub_close_detail.json()["application_status"] == "CLOSED"
    assert pub_close_detail.json()["cta"]["apply_enabled"] is False
    assert pub_close_detail.json()["cta"]["external_url"] is None

    pub_can_detail = client.get("/api/v1/site-context/jobs/cancelled-upcoming-role/", HTTP_HOST="lc3.uog.edu.et")
    assert pub_can_detail.status_code == 200
    assert pub_can_detail.json()["application_status"] == "CANCELLED"
    assert pub_can_detail.json()["cta"]["apply_enabled"] is False

    # Reopen restores date-derived OPEN status
    _site_admin_client(client, oidc, site)
    reopened = client.post(
        f"{base}{v_open.json()['id']}/reopen/",
        {"reason": "Additional position approved"},
        content_type="application/json",
        HTTP_IF_MATCH=closed["ETag"],
    )
    assert reopened.status_code == 200
    assert reopened.json()["application_status"] == "OPEN"
    assert reopened.json()["cta"]["apply_enabled"] is True


def test_archived_vacancy_absent_from_active_lists_and_follows_archive_policy(
    client, oidc, owner, settings
):
    """AC05: Archived vacancy is absent from active lists/widgets and follows configured archive_visibility."""
    settings.DEBUG = True
    site = _setup_site(owner, code="LC4", host="lc4.uog.edu.et", archive_visibility="SHOW_CLOSED")
    _site_admin_client(client, oidc, site)
    base = f"/api/v1/sites/{site.pk}/vacancies/"

    v_pub = client.post(
        base,
        _payload(
            site.organization_unit_id,
            reference_number="UOG-LC-ARCH",
            slug="archived-after-publish",
            opens_at="2026-01-01T08:00:00Z",
            closes_at="2028-12-31T14:00:00Z",
        ),
        content_type="application/json",
    )
    pub = client.post(
        f"{base}{v_pub.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=v_pub["ETag"],
    )
    arch = client.post(
        f"{base}{v_pub.json()['id']}/archive/",
        {"reason": "Recruitment cycle completed"},
        content_type="application/json",
        HTTP_IF_MATCH=pub["ETag"],
    )
    assert arch.status_code == 200
    assert arch.json()["editorial_status"] == "ARCHIVED"
    assert arch.json()["application_status"] == "CLOSED"

    # Never-published archived draft must ALWAYS be 404
    v_draft_arch = client.post(
        base,
        _payload(site.organization_unit_id, reference_number="UOG-LC-DARCH", slug="archived-never-published"),
        content_type="application/json",
    )
    client.post(
        f"{base}{v_draft_arch.json()['id']}/archive/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=v_draft_arch["ETag"],
    )

    client.defaults.clear()

    # Policy 1: SHOW_CLOSED -> editorial ARCHIVED absent from active list, widgets, and public detail (404)
    assert client.get("/api/v1/site-context/jobs/", HTTP_HOST="lc4.uog.edu.et").json()["count"] == 0
    assert widget_data(site, {"source": "jobs", "limit": 10})["results"] == []
    assert client.get("/api/v1/site-context/jobs/archived-after-publish/", HTTP_HOST="lc4.uog.edu.et").status_code == 404
    assert client.get("/api/v1/site-context/jobs/archived-never-published/", HTTP_HOST="lc4.uog.edu.et").status_code == 404

    # Policy 2: ARCHIVE_TAB -> absent from active list, visible in ?view=archive & detail (CTA disabled)
    SiteJobNoticeSettings.objects.filter(site=site).update(archive_visibility="ARCHIVE_TAB")
    assert client.get("/api/v1/site-context/jobs/", HTTP_HOST="lc4.uog.edu.et").json()["count"] == 0
    arch_tab = client.get("/api/v1/site-context/jobs/?view=archive", HTTP_HOST="lc4.uog.edu.et")
    assert arch_tab.json()["count"] == 1
    assert arch_tab.json()["results"][0]["slug"] == "archived-after-publish"
    assert arch_tab.json()["results"][0]["cta"]["apply_enabled"] is False
    assert client.get("/api/v1/site-context/jobs/archived-after-publish/", HTTP_HOST="lc4.uog.edu.et").status_code == 200
    assert client.get("/api/v1/site-context/jobs/archived-never-published/", HTTP_HOST="lc4.uog.edu.et").status_code == 404

    # Policy 3: HIDE_CLOSED -> absent from active list, archive view, AND detail returns 404
    SiteJobNoticeSettings.objects.filter(site=site).update(archive_visibility="HIDE_CLOSED")
    assert client.get("/api/v1/site-context/jobs/", HTTP_HOST="lc4.uog.edu.et").json()["count"] == 0
    assert client.get("/api/v1/site-context/jobs/?view=archive", HTTP_HOST="lc4.uog.edu.et").json()["count"] == 0
    assert client.get("/api/v1/site-context/jobs/archived-after-publish/", HTTP_HOST="lc4.uog.edu.et").status_code == 404


def test_lifecycle_permissions_concurrency_race_conditions_and_cache_invalidation(
    client, oidc, owner, settings
):
    """AC06 + QA: Only authorized Site Admin can transition lifecycle; ETag guards race conditions; caches invalidate."""
    settings.DEBUG = True
    site_a = _setup_site(owner, code="LC5A", host="lc5a.uog.edu.et")
    site_b = _setup_site(owner, code="LC5B", host="lc5b.uog.edu.et")
    _site_admin_client(client, oidc, site_a)
    base_a = f"/api/v1/sites/{site_a.pk}/vacancies/"

    created = client.post(
        base_a,
        _payload(site_a.organization_unit_id, reference_number="UOG-LC-RBAC"),
        content_type="application/json",
    )
    assert created.status_code == 201
    vid = created.json()["id"]
    etag_v1 = created["ETag"]

    # Missing If-Match -> 428
    assert client.post(f"{base_a}{vid}/publish/", {}, content_type="application/json").status_code == 428

    # Prime public/widget/search caches, publish, and confirm invalidation
    cache.set(job_notice_public_cache_key(site_a.pk), {"cached": True}, 300)
    cache.set(job_notice_widget_cache_key(site_a.pk), {"cached": True}, 300)
    cache.set(job_notice_search_cache_key(site_a.pk), {"cached": True}, 300)

    pub = client.post(
        f"{base_a}{vid}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=etag_v1,
    )
    assert pub.status_code == 200
    assert cache.get(job_notice_public_cache_key(site_a.pk)) is None
    assert cache.get(job_notice_widget_cache_key(site_a.pk)) is None
    assert cache.get(job_notice_search_cache_key(site_a.pk)) is None

    # Concurrent stale ETag -> 412 Precondition Failed
    stale = client.post(
        f"{base_a}{vid}/close/",
        {"reason": "Stale request"},
        content_type="application/json",
        HTTP_IF_MATCH=etag_v1,
    )
    assert stale.status_code == 412

    # Cross-Site Admin (Site B) cannot transition Site A vacancy (AC06)
    _site_admin_client(client, oidc, site_b)
    forbid = client.post(
        f"{base_a}{vid}/archive/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=pub["ETag"],
    )
    assert forbid.status_code == 403
    assert AuthorizationAuditEvent.objects.filter(
        site_id=str(site_a.pk), outcome="DENY"
    ).exists()

    # Unauthenticated caller rejected (401)
    client.defaults.clear()
    unauth = client.post(
        f"{base_a}{vid}/archive/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=pub["ETag"],
    )
    assert unauth.status_code == 401


def test_deadline_amendment_audit_original_preservation_widget_sync_and_no_applicant_data(
    client, oidc, owner, settings
):
    """AC07 & AC09: Deadline amendments preserve original_closes_at, audit reason, update list/widgets; no applicant data exists."""
    settings.DEBUG = True
    site = _setup_site(owner, code="LC6", host="lc6.uog.edu.et")
    _site_admin_client(client, oidc, site)
    base = f"/api/v1/sites/{site.pk}/vacancies/"

    orig_deadline = "2027-06-30T14:00:00+00:00"
    new_deadline = "2027-07-15T14:00:00+00:00"
    created = client.post(
        base,
        _payload(
            site.organization_unit_id,
            reference_number="UOG-LC-AMEND",
            slug="amended-deadline-role",
            opens_at="2026-01-01T08:00:00Z",
            closes_at=orig_deadline,
        ),
        content_type="application/json",
    )
    vid = created.json()["id"]
    pub = client.post(
        f"{base}{vid}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert pub.status_code == 200
    assert pub.json()["original_closes_at"] == orig_deadline
    assert pub.json()["deadline_amended_count"] == 0

    # Prime caches before deadline amendment
    cache.set(job_notice_public_cache_key(site.pk), {"stale": True}, 300)
    cache.set(job_notice_widget_cache_key(site.pk), {"stale": True}, 300)

    amended = client.patch(
        f"{base}{vid}/",
        {
            "closes_at": new_deadline,
            "amendment_reason": "Extended 15 days due to national exam schedule",
        },
        content_type="application/json",
        HTTP_IF_MATCH=pub["ETag"],
    )
    assert amended.status_code == 200
    body = amended.json()
    assert body["closes_at"] == new_deadline
    assert body["original_closes_at"] == orig_deadline
    assert body["deadline_amended_count"] == 1

    # Caches invalidated on deadline amendment
    assert cache.get(job_notice_public_cache_key(site.pk)) is None
    assert cache.get(job_notice_widget_cache_key(site.pk)) is None

    # Revision audit captures DEADLINE_AMENDED, reason, previous_closes_at, original_closes_at
    rev = VacancyRevision.objects.get(vacancy_id=vid, event_type="DEADLINE_AMENDED")
    assert rev.reason == "Extended 15 days due to national exam schedule"
    assert rev.snapshot["previous_closes_at"] == orig_deadline
    assert rev.snapshot["original_closes_at"] == orig_deadline
    assert rev.snapshot["closes_at"] == new_deadline

    # Public list, detail, and jobs widget all immediately reflect the amended deadline
    client.defaults.clear()
    pub_list = client.get("/api/v1/site-context/jobs/", HTTP_HOST="lc6.uog.edu.et").json()
    assert pub_list["results"][0]["closes_at"] == new_deadline
    assert pub_list["results"][0]["original_closes_at"] == orig_deadline
    assert pub_list["results"][0]["deadline_amended_count"] == 1

    pub_detail = client.get(
        "/api/v1/site-context/jobs/amended-deadline-role/", HTTP_HOST="lc6.uog.edu.et"
    ).json()
    assert pub_detail["closes_at"] == new_deadline
    assert pub_detail["original_closes_at"] == orig_deadline

    widget = widget_data(site, {"source": "jobs", "limit": 10})
    assert len(widget["results"]) == 1
    assert widget["results"][0]["closes_at"] == new_deadline
    assert widget["results"][0]["original_closes_at"] == orig_deadline

    # AC09: Verify zero applicant/application tables exist in CMS/Sites
    cms_site_models = [
        m.__name__.lower() for m in apps.get_models() if m._meta.app_label in {"cms", "sites"}
    ]
    assert not any(
        token in name
        for name in cms_site_models
        for token in ("applicant", "jobapplication", "vacancyapplication", "resume")
    )
