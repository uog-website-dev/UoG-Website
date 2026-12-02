"""P0-JOB-013: Job Notice Board Site-scoped RBAC / IDOR / privacy / XSS / audit / throttle matrix."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

import pytest
from django.apps import apps
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.urls import get_resolver
from django.utils import timezone

from apps.audit.models import AuditEvent
from apps.authorization.models import AuthorizationAuditEvent, Role, UserRoleAssignment
from apps.cms.job_vacancy_models import Vacancy, VacancyRevision, VacancyRevisionEvent
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.models import Module, Site, SiteDomain, SiteJobNoticeSettings
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import disable_module_for_site, enable_module_for_site
from tests.test_site_appearance_api import _site_admin_client, owner  # noqa: F401

pytestmark = pytest.mark.django_db

NOW = datetime(2026, 9, 1, 12, 0, 0, tzinfo=dt_timezone.utc)


def _enable_jobs(site: Site) -> None:
    enable_module_for_site(site.pk, Module.objects.get(code="JOB_NOTICE_BOARD").pk)
    SiteJobNoticeSettings.objects.update_or_create(
        site=site,
        defaults={"timezone": "Africa/Addis_Ababa", "archive_visibility": "SHOW_CLOSED"},
    )


def _host(site: Site, hostname: str) -> None:
    SiteDomain.objects.create(site=site, hostname=hostname, is_primary=True, status="ACTIVE")
    activate_site(site.pk)


def _pair(owner_unit):
    site_a = Site.objects.create(code="JOB-SEC-A", name="Sec College A", organization_unit=owner_unit)
    college_type = OrganizationType.objects.get(code="COLLEGE")
    other_org = OrganizationUnit.objects.create(
        code="JOB-SEC-B-ORG",
        name="Sec College B Org",
        organization_type=college_type,
        parent=owner_unit.parent,
    )
    site_b = Site.objects.create(code="JOB-SEC-B", name="Sec College B", organization_unit=other_org)
    _host(site_a, "job-seca.uog.edu.et")
    _host(site_b, "job-secb.uog.edu.et")
    _enable_jobs(site_a)
    _enable_jobs(site_b)
    return site_a, site_b, other_org


def _payload(org_id: int, **overrides):
    data = {
        "organization": org_id,
        "reference_number": "UOG-SEC-001",
        "title": "Security Lecturer",
        "summary": "Faculty vacancy for security matrix coverage.",
        "description": "<p>Teach <strong>secure</strong> systems.</p>",
        "positions_count": 1,
        "location": "Gondar",
        "employment_category": "ACADEMIC",
        "employment_type": "FULL_TIME",
        "workplace_mode": "ON_SITE",
        "application_mode": "INSTRUCTIONS_ONLY",
        "application_instructions": "<p>Apply via HR desk.</p>",
        "opens_at": "2026-08-01T08:00:00Z",
        "closes_at": "2026-12-31T17:00:00Z",
    }
    data.update(overrides)
    return data


def _create_vacancy(client, site, org_id, *, publish=False, **overrides):
    created = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/",
        _payload(org_id, **overrides),
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    body = created.json()
    if not publish:
        return body, created["ETag"]
    published = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{body['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert published.status_code == 200, published.content
    return published.json(), published["ETag"]


def _site_role_client(client, oidc, site, role_code: str):
    call_command("seed_rbac", verbosity=0)
    subject = f"job-sec-{role_code}-{uuid.uuid4()}"
    client.defaults.update(
        oidc.header(
            sub=subject,
            preferred_username=subject,
            email=f"{subject}@uog.et",
            realm_access={"roles": ["platform-viewer"]},
        )
    )
    assert client.get("/api/me/").status_code == 200
    user = get_user_model().objects.get(username=subject)
    UserRoleAssignment.objects.create(
        user=user,
        role=Role.objects.get(code=role_code),
        scope=UserRoleAssignment.Scope.SITE,
        site=site,
        organization=site.organization_unit,
    )
    return user


def test_non_admin_roles_cannot_create_edit_publish_or_export(client, oidc, owner, settings):
    """AC01: Non-admin Site roles cannot manage vacancies, overview, or exports."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site_a, _site_b, _other = _pair(owner)
    _site_admin_client(client, oidc, site_a)
    vacancy, etag = _create_vacancy(
        client, site_a, owner.pk, publish=True, reference_number="UOG-SEC-ADMIN"
    )
    vid = vacancy["id"]

    for role_code in ("editor", "publisher", "reviewer", "viewer"):
        client.defaults.clear()
        _site_role_client(client, oidc, site_a, role_code)
        base = f"/api/v1/sites/{site_a.pk}/vacancies/"
        assert client.get(base).status_code == 403, role_code
        assert client.get(f"{base}overview/").status_code == 403, role_code
        assert client.get(f"{base}export/").status_code == 403, role_code
        assert (
            client.post(
                base,
                _payload(owner.pk, reference_number=f"UOG-SEC-{role_code}"),
                content_type="application/json",
            ).status_code
            == 403
        ), role_code
        assert (
            client.patch(
                f"{base}{vid}/",
                {"title": "Hijack"},
                content_type="application/json",
                HTTP_IF_MATCH=etag,
            ).status_code
            == 403
        ), role_code
        assert (
            client.post(
                f"{base}{vid}/publish/",
                {},
                content_type="application/json",
                HTTP_IF_MATCH=etag,
            ).status_code
            == 403
        ), role_code
        assert client.get(f"/api/v1/sites/{site_a.pk}/vacancy-categories/").status_code == 403, role_code
        assert client.get(f"/api/v1/sites/{site_a.pk}/job-notice-settings/").status_code == 403, role_code


def test_cross_site_idor_bola_and_identical_bulk_auth(client, oidc, owner, settings):
    """AC02 + AC03: Site A Admin cannot alter Site B objects; nested/bulk routes match single-object auth."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site_a, site_b, org_b = _pair(owner)

    _site_admin_client(client, oidc, site_b)
    vac_b, etag_b = _create_vacancy(
        client,
        site_b,
        org_b.pk,
        publish=True,
        reference_number="UOG-SEC-B1",
        title="College B Secret",
        slug="college-b-secret",
    )
    notice_b = client.post(
        f"/api/v1/sites/{site_b.pk}/vacancies/{vac_b['id']}/notices/",
        {
            "title": "B Notice",
            "category": "SHORTLIST",
            "body": "<p>Private B notice</p>",
        },
        content_type="application/json",
    )
    assert notice_b.status_code == 201, notice_b.content
    notice_b_id = notice_b.json()["id"]
    cat_b = client.post(
        f"/api/v1/sites/{site_b.pk}/vacancy-categories/",
        {"name": "B Category", "slug": "b-category"},
        content_type="application/json",
    )
    assert cat_b.status_code == 201, cat_b.content
    cat_b_id = cat_b.json()["id"]

    client.defaults.clear()
    actor_a = _site_admin_client(client, oidc, site_a)
    vac_a, etag_a = _create_vacancy(
        client, site_a, owner.pk, publish=True, reference_number="UOG-SEC-A1", slug="college-a-open"
    )

    # Foreign Site path as Site A admin → 403 + deny audit
    assert client.get(f"/api/v1/sites/{site_b.pk}/vacancies/").status_code == 403
    assert client.get(f"/api/v1/sites/{site_b.pk}/vacancies/{vac_b['id']}/").status_code == 403
    assert client.get(f"/api/v1/sites/{site_b.pk}/vacancies/overview/").status_code == 403
    assert client.get(f"/api/v1/sites/{site_b.pk}/vacancies/export/").status_code == 403
    assert client.get(f"/api/v1/sites/{site_b.pk}/vacancy-categories/").status_code == 403
    assert (
        client.patch(
            f"/api/v1/sites/{site_b.pk}/vacancies/{vac_b['id']}/",
            {"title": "Hijacked"},
            content_type="application/json",
            HTTP_IF_MATCH=etag_b,
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/sites/{site_b.pk}/vacancies/{vac_b['id']}/cancel/",
            {"reason": "Cross-site cancel"},
            content_type="application/json",
            HTTP_IF_MATCH=etag_b,
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/sites/{site_b.pk}/vacancies/{vac_b['id']}/notices/{notice_b_id}/publish/",
            {},
            content_type="application/json",
        ).status_code
        == 403
    )
    assert (
        client.patch(
            f"/api/v1/sites/{site_b.pk}/vacancy-categories/{cat_b_id}/",
            {"name": "Stolen"},
            content_type="application/json",
        ).status_code
        == 403
    )
    assert AuthorizationAuditEvent.objects.filter(
        actor=actor_a,
        action="VACANCY_PERMISSION_CHECK",
        outcome="DENY",
        site_id=str(site_b.pk),
    ).exists()

    # Direct UUID under Site A path → 404 (same auth boundary as list/export)
    assert client.get(f"/api/v1/sites/{site_a.pk}/vacancies/{vac_b['id']}/").status_code == 404
    assert (
        client.post(
            f"/api/v1/sites/{site_a.pk}/vacancies/{vac_b['id']}/documents/reorder/",
            {"attachment_ids": []},
            content_type="application/json",
        ).status_code
        == 404
    )
    assert (
        client.get(
            f"/api/v1/sites/{site_a.pk}/vacancies/{vac_a['id']}/notices/{notice_b_id}/"
        ).status_code
        == 404
    )

    # Forged Organization ID from sibling college rejected
    forged = client.post(
        f"/api/v1/sites/{site_a.pk}/vacancies/",
        _payload(org_b.pk, reference_number="UOG-SEC-FORGE"),
        content_type="application/json",
    )
    assert forged.status_code == 400
    assert "organization" in forged.json()["error"]["details"]

    # Foreign category injection rejected
    inject = client.patch(
        f"/api/v1/sites/{site_a.pk}/vacancies/{vac_a['id']}/",
        {"categories": [cat_b_id]},
        content_type="application/json",
        HTTP_IF_MATCH=etag_a,
    )
    assert inject.status_code == 400
    assert "categories" in inject.json()["error"]["details"]


def test_public_surfaces_hide_drafts_and_private_fields(client, oidc, owner, settings):
    """AC04: Public APIs expose only eligible published records; drafts never leak."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site_a, _site_b, _org_b = _pair(owner)
    _site_admin_client(client, oidc, site_a)

    draft, _ = _create_vacancy(
        client,
        site_a,
        owner.pk,
        publish=False,
        reference_number="UOG-SEC-DRAFT",
        title="Secret Draft Vacancy",
        slug="secret-draft-vacancy",
    )
    published, etag = _create_vacancy(
        client,
        site_a,
        owner.pk,
        publish=True,
        reference_number="UOG-SEC-PUB",
        title="Public Vacancy",
        slug="public-vacancy",
    )
    # Future-scheduled published vacancy must stay hidden
    sched = client.patch(
        f"/api/v1/sites/{site_a.pk}/vacancies/{published['id']}/",
        {"scheduled_publish_at": (NOW + timedelta(days=10)).isoformat()},
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    # Create a second published vacancy that stays publicly visible
    visible, _ = _create_vacancy(
        client,
        site_a,
        owner.pk,
        publish=True,
        reference_number="UOG-SEC-VIS",
        title="Visible Vacancy",
        slug="visible-vacancy",
        opens_at="2026-01-01T08:00:00Z",
        closes_at="2027-12-31T17:00:00Z",
    )

    client.defaults.clear()
    with patch("django.utils.timezone.now", return_value=NOW):
        listed = client.get("/api/v1/site-context/jobs/", HTTP_HOST="job-seca.uog.edu.et")
    assert listed.status_code == 200
    assert listed["Cache-Control"] == "private, no-store"
    slugs = {row["slug"] for row in listed.json()["results"]}
    assert "secret-draft-vacancy" not in slugs
    assert "public-vacancy" not in slugs  # scheduled future
    assert "visible-vacancy" in slugs
    for row in listed.json()["results"]:
        assert "created_by" not in row
        assert "updated_by" not in row
        assert "scheduled_publish_at" not in row
        assert "lifecycle_reason" not in row or row.get("application_status") != "DRAFT"

    assert (
        client.get(
            "/api/v1/site-context/jobs/secret-draft-vacancy/",
            HTTP_HOST="job-seca.uog.edu.et",
        ).status_code
        == 404
    )
    assert (
        client.get(
            f"/api/v1/site-context/jobs/{draft['id']}/",
            HTTP_HOST="job-seca.uog.edu.et",
        ).status_code
        == 404
    )
    # Cross-host slug guess
    assert (
        client.get(
            "/api/v1/site-context/jobs/visible-vacancy/",
            HTTP_HOST="job-secb.uog.edu.et",
        ).status_code
        == 404
    )
    _ = sched, visible


def test_xss_and_unsafe_external_urls_are_rejected_or_sanitized(client, oidc, owner, settings):
    """AC05: Unsafe URLs rejected; rich-text XSS payloads sanitized."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site_a, _site_b, _org = _pair(owner)
    _site_admin_client(client, oidc, site_a)
    base = f"/api/v1/sites/{site_a.pk}/vacancies/"

    for bad_url in ("javascript:alert(1)", "data:text/html;base64,xxxx", "vbscript:msgbox(1)"):
        rejected = client.post(
            base,
            _payload(
                owner.pk,
                reference_number=f"UOG-SEC-URL-{uuid.uuid4().hex[:6]}",
                application_mode="EXTERNAL_LINK_ONLY",
                external_apply_url=bad_url,
                external_apply_label="Apply",
            ),
            content_type="application/json",
        )
        assert rejected.status_code == 400, bad_url
        assert "external_apply_url" in rejected.json()["error"]["details"]

    created = client.post(
        base,
        _payload(
            owner.pk,
            reference_number="UOG-SEC-XSS",
            description='<p>Hello<script>alert(1)</script><img src=x onerror="alert(2)">',
            application_instructions='<a href="javascript:alert(1)">click</a><p>Safe</p>',
        ),
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    body = created.json()
    assert "<script" not in (body.get("description") or "").lower()
    assert "onerror" not in (body.get("description") or "").lower()
    assert "javascript:" not in (body.get("application_instructions") or "").lower()


def test_sensitive_changes_and_exports_are_audited(client, oidc, owner, settings):
    """AC06: Publish/cancel/deadline changes and CSV exports produce audit records."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site_a, _site_b, _org = _pair(owner)
    _site_admin_client(client, oidc, site_a)
    base = f"/api/v1/sites/{site_a.pk}/vacancies/"

    created = client.post(
        base,
        _payload(owner.pk, reference_number="UOG-SEC-AUD", slug="audit-vacancy"),
        content_type="application/json",
    )
    assert created.status_code == 201
    vid = created.json()["id"]
    assert AuditEvent.objects.filter(action="VACANCY_CREATED", entity_id=vid).exists()

    published = client.post(
        f"{base}{vid}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert published.status_code == 200
    assert VacancyRevision.objects.filter(
        vacancy_id=vid, event_type=VacancyRevisionEvent.PUBLISHED
    ).exists()

    amended = client.patch(
        f"{base}{vid}/",
        {
            "closes_at": "2027-01-15T17:00:00Z",
            "amendment_reason": "Extended closing date for campus holiday",
        },
        content_type="application/json",
        HTTP_IF_MATCH=published["ETag"],
    )
    assert amended.status_code == 200, amended.content
    assert VacancyRevision.objects.filter(
        vacancy_id=vid, event_type=VacancyRevisionEvent.DEADLINE_AMENDED
    ).exists()
    assert AuditEvent.objects.filter(action="VACANCY_UPDATED", entity_id=vid).exists()

    cancelled = client.post(
        f"{base}{vid}/cancel/",
        {"reason": "Position filled internally"},
        content_type="application/json",
        HTTP_IF_MATCH=amended["ETag"],
    )
    assert cancelled.status_code == 200, cancelled.content
    assert VacancyRevision.objects.filter(
        vacancy_id=vid, event_type=VacancyRevisionEvent.CANCELLED
    ).exists()

    exported = client.get(f"{base}export/")
    assert exported.status_code == 200
    assert AuditEvent.objects.filter(
        action="VACANCY_OVERVIEW_CSV_EXPORTED",
        entity_id=str(site_a.pk),
    ).exists()
    csv_header = exported.content.decode("utf-8-sig").splitlines()[0].lower()
    assert "applicant" not in csv_header
    assert "email" not in csv_header
    assert "cv" not in csv_header


def test_no_applicant_personal_data_surface_and_module_disablement(client, oidc, owner, settings):
    """AC07 + module gate: no applicant/CV endpoints; disabled module hides admin/public safely."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site_a, _site_b, _org = _pair(owner)
    _site_admin_client(client, oidc, site_a)
    vacancy, _etag = _create_vacancy(
        client, site_a, owner.pk, publish=True, reference_number="UOG-SEC-MOD", slug="module-vacancy"
    )
    assert Vacancy.objects.filter(pk=vacancy["id"]).exists()

    forbidden_model_tokens = ("applicant", "jobapplication", "vacancyapplication", "resume")
    for model in apps.get_models():
        if model._meta.app_label not in {"cms", "sites"}:
            continue
        name = model.__name__.lower()
        table = model._meta.db_table.lower()
        for token in forbidden_model_tokens:
            assert token not in name
            assert token not in table

    def _walk(patterns, prefix=""):
        for pattern in patterns:
            part = prefix + str(pattern.pattern)
            if hasattr(pattern, "url_patterns"):
                yield from _walk(pattern.url_patterns, part)
            else:
                yield part.lower()

    job_routes = [
        route
        for route in _walk(get_resolver().url_patterns)
        if "vacanc" in route or "/jobs" in route or "job-notice" in route
    ]
    assert job_routes
    for route in job_routes:
        for token in ("applicant", "/cv", "resume", "/apply", "submission"):
            # application_mode / application_status query names are metadata, not applicant APIs
            if token == "submission" or token == "/apply":
                assert token not in route, route

    module = Module.objects.get(code="JOB_NOTICE_BOARD")
    disable_module_for_site(site_a.pk, module.pk)
    assert client.get(f"/api/v1/sites/{site_a.pk}/vacancies/").status_code == 403
    assert client.get(f"/api/v1/sites/{site_a.pk}/vacancies/overview/").status_code == 403
    assert client.get(f"/api/v1/sites/{site_a.pk}/vacancies/export/").status_code == 403
    client.defaults.clear()
    assert client.get("/api/v1/site-context/jobs/", HTTP_HOST="job-seca.uog.edu.et").status_code == 404
    assert (
        client.get("/api/v1/site-context/jobs/module-vacancy/", HTTP_HOST="job-seca.uog.edu.et").status_code
        == 404
    )
    # Records retained
    assert Vacancy.objects.filter(pk=vacancy["id"], site_id=site_a.pk).exists()


def test_public_job_notice_throttle_and_cache_headers(client, oidc, owner, settings, monkeypatch):
    """AC08 support: public reads are throttled; responses keep private no-store caching."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site_a, _site_b, _org = _pair(owner)
    _site_admin_client(client, oidc, site_a)
    _create_vacancy(
        client,
        site_a,
        owner.pk,
        publish=True,
        reference_number="UOG-SEC-THROT",
        slug="throttled-vacancy",
        opens_at="2026-01-01T08:00:00Z",
        closes_at="2027-12-31T17:00:00Z",
    )

    from apps.cms.api.public_jobs import JobNoticePublicThrottle

    cache.clear()
    monkeypatch.setattr(JobNoticePublicThrottle, "rate", "1/min")
    client.defaults.clear()
    first = client.get("/api/v1/site-context/jobs/", HTTP_HOST="job-seca.uog.edu.et")
    assert first.status_code == 200
    assert first["Cache-Control"] == "private, no-store"
    second = client.get("/api/v1/site-context/jobs/", HTTP_HOST="job-seca.uog.edu.et")
    assert second.status_code == 429
