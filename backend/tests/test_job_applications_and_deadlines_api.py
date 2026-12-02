"""API & domain tests for P0-JOB-004: Application Instructions, External Links, Deadlines & Timezones."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone as dt_timezone

from django.apps import apps
from django.urls import URLPattern, URLResolver, get_resolver
import pytest

from apps.cms.job_vacancy_domain import evaluate_vacancy_application
from apps.cms.job_vacancy_models import Vacancy, VacancyRevision
from apps.sites.models import Module, Site, SiteDomain, SiteJobNoticeSettings
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import enable_module_for_site
from tests.test_site_appearance_api import _site_admin_client, owner  # noqa: F401

pytestmark = pytest.mark.django_db


def _setup_job_site(owner, *, code: str, host: str, tz: str = "Africa/Addis_Ababa"):
    site = Site.objects.create(code=code, name=f"Site {code}", organization_unit=owner)
    SiteDomain.objects.create(site=site, hostname=host, is_primary=True, status="ACTIVE")
    activate_site(site.pk)
    enable_module_for_site(site.pk, Module.objects.get(code="JOB_NOTICE_BOARD").pk)
    SiteJobNoticeSettings.objects.update_or_create(site=site, defaults={"timezone": tz})
    return site


def _payload(org_id: int, **overrides):
    data = {
        "organization": org_id,
        "reference_number": "UOG-APP-001",
        "title": "Software Systems Engineer",
        "summary": "Build and maintain academic infrastructure.",
        "description": "<p>University ICT systems role.</p>",
        "positions_count": 1,
        "location": "Gondar, Maraki Campus",
        "workplace_mode": "ON_SITE",
        "employment_type": "FULL_TIME",
        "application_mode": "INSTRUCTIONS_ONLY",
        "application_instructions": "<p>Deliver sealed documents to HR.</p>",
        "application_contact": "HR Office, Admin Building Room 204",
        "opens_at": "2026-01-01T06:00:00Z",
        "closes_at": "2027-12-31T14:00:00Z",
    }
    data.update(overrides)
    return data


def _collect_url_patterns(resolver=None, prefix=""):
    resolver = resolver or get_resolver()
    found = []
    for entry in resolver.url_patterns:
        if isinstance(entry, URLPattern):
            found.append(prefix + str(entry.pattern))
        elif isinstance(entry, URLResolver):
            found.extend(_collect_url_patterns(entry, prefix + str(entry.pattern)))
    return found


def test_application_modes_instructions_external_and_both(client, oidc, owner, settings):
    """AC01, AC03, AC04: Configure instructions-only, external-link-only, or both; verify public CTA contract."""
    settings.DEBUG = True
    site = _setup_job_site(owner, code="APP1", host="app1.uog.edu.et")
    _site_admin_client(client, oidc, site)
    base = f"/api/v1/sites/{site.pk}/vacancies/"

    # 1. Instructions only (AC01, AC04)
    instr_with_url = client.post(
        base,
        _payload(
            site.organization_unit_id,
            reference_number="UOG-APP-BAD-MODE",
            application_mode="INSTRUCTIONS_ONLY",
            external_apply_url="https://careers.uog.edu.et/apply/1",
        ),
        content_type="application/json",
    )
    assert instr_with_url.status_code == 400
    assert "external_apply_url" in instr_with_url.json()["error"]["details"]

    v_instr = client.post(
        base,
        _payload(
            site.organization_unit_id,
            reference_number="UOG-APP-INSTR",
            slug="instructions-only-role",
            application_mode="INSTRUCTIONS_ONLY",
            application_instructions=(
                '<p>Submit to <a href="https://uog.edu.et/hr-guide">HR Guide</a>'
                "<script>alert(1)</script></p>"
            ),
            application_contact="HR Desk Room 204, Mon-Fri 08:30-17:00",
        ),
        content_type="application/json",
    )
    assert v_instr.status_code == 201, v_instr.content
    assert "<script>" not in v_instr.json()["application_instructions"]
    assert 'rel="noopener noreferrer"' in v_instr.json()["application_instructions"]

    pub_instr = client.post(
        f"{base}{v_instr.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=v_instr["ETag"],
    )
    assert pub_instr.status_code == 200

    # 2. External link only (AC01, AC03)
    v_ext = client.post(
        base,
        _payload(
            site.organization_unit_id,
            reference_number="UOG-APP-EXT",
            slug="external-only-role",
            application_mode="EXTERNAL_LINK_ONLY",
            application_instructions="",
            application_contact="",
            external_apply_url="https://careers.uog.edu.et/jobs/external-only-role",
            external_apply_label="Apply on External Website",
        ),
        content_type="application/json",
    )
    assert v_ext.status_code == 201, v_ext.content
    assert v_ext.json()["external_apply_domain"] == "careers.uog.edu.et"
    pub_ext = client.post(
        f"{base}{v_ext.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=v_ext["ETag"],
    )
    assert pub_ext.status_code == 200

    # 3. Both instructions and external link (AC01, AC03)
    v_both = client.post(
        base,
        _payload(
            site.organization_unit_id,
            reference_number="UOG-APP-BOTH",
            slug="both-mode-role",
            application_mode="BOTH",
            application_instructions="<p>Prepare CV and degree transcripts before applying online.</p>",
            application_contact="Registrar Office Room 12",
            external_apply_url="https://portal.careers.uog.edu.et/apply/both",
            external_apply_label="",
        ),
        content_type="application/json",
    )
    assert v_both.status_code == 201, v_both.content
    pub_both = client.post(
        f"{base}{v_both.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=v_both["ETag"],
    )
    assert pub_both.status_code == 200

    # Verify public detail CTA contracts
    client.defaults.clear()

    # Instructions-only: NEVER shows external Apply CTA (AC04)
    p_instr = client.get("/api/v1/site-context/jobs/instructions-only-role/", HTTP_HOST="app1.uog.edu.et")
    assert p_instr.status_code == 200
    body_instr = p_instr.json()
    assert body_instr["application_mode"] == "INSTRUCTIONS_ONLY"
    assert body_instr["cta"]["type"] == "HOW_TO_APPLY"
    assert body_instr["cta"]["apply_enabled"] is False
    assert body_instr["cta"]["external_url"] is None
    assert body_instr["external_apply_domain"] is None
    assert "HR Desk Room 204" in body_instr["application_contact"]

    # External-only: explicit external website CTA + destination domain + safe rel (AC03)
    p_ext = client.get("/api/v1/site-context/jobs/external-only-role/", HTTP_HOST="app1.uog.edu.et")
    assert p_ext.status_code == 200
    body_ext = p_ext.json()
    assert body_ext["application_mode"] == "EXTERNAL_LINK_ONLY"
    assert body_ext["cta"]["type"] == "EXTERNAL_APPLY"
    assert body_ext["cta"]["apply_enabled"] is True
    assert body_ext["cta"]["is_external"] is True
    assert body_ext["cta"]["label"] == "Apply on External Website"
    assert body_ext["cta"]["destination_domain"] == "careers.uog.edu.et"
    assert "external website" in body_ext["cta"]["external_notice"].lower()
    assert body_ext["cta"]["rel"] == "noopener noreferrer nofollow"
    assert body_ext["cta"]["external_url"] == "https://careers.uog.edu.et/jobs/external-only-role"

    # Both mode: retains instructions + defaults label to "Apply on External Website"
    p_both = client.get("/api/v1/site-context/jobs/both-mode-role/", HTTP_HOST="app1.uog.edu.et")
    assert p_both.status_code == 200
    body_both = p_both.json()
    assert body_both["cta"]["type"] == "EXTERNAL_APPLY"
    assert body_both["cta"]["label"] == "Apply on External Website"
    assert body_both["cta"]["destination_domain"] == "portal.careers.uog.edu.et"
    assert "Prepare CV" in body_both["application_instructions"]


def test_unsafe_protocols_malformed_urls_and_http_policy(client, oidc, owner, settings):
    """AC02: Unsafe protocols and malformed URLs are rejected server-side; http requires approved policy."""
    settings.DEBUG = True
    site = _setup_job_site(owner, code="APP2", host="app2.uog.edu.et")
    _site_admin_client(client, oidc, site)
    base = f"/api/v1/sites/{site.pk}/vacancies/"

    unsafe_urls = [
        "javascript:alert(1)",
        "JAVASCRIPT:void(0)",
        "data:text/html,<script>alert(1)</script>",
        "vbscript:msgbox(1)",
        "file:///etc/passwd",
        "ftp://careers.uog.edu.et/apply",
        "mailto:hr@uog.edu.et",
        "/apply/internal",
        "//evil.example.com/apply",
        "https://user:secret@careers.uog.edu.et/apply",
        "https://careers.uog.edu.et/apply with spaces",
        "https://localhost/apply",
        "not-a-url",
        "http://careers.uog.edu.et/apply",
        "",
    ]

    for idx, bad_url in enumerate(unsafe_urls):
        resp = client.post(
            base,
            _payload(
                site.organization_unit_id,
                reference_number=f"UOG-BADURL-{idx}",
                application_mode="EXTERNAL_LINK_ONLY",
                external_apply_url=bad_url,
            ),
            content_type="application/json",
        )
        assert resp.status_code == 400, f"Expected 400 for unsafe URL {bad_url!r}, got {resp.status_code}"
        assert "external_apply_url" in resp.json()["error"]["details"]

    # Explicit approved HTTP host policy allows ONLY approved hosts
    settings.JOB_NOTICE_ALLOWED_HTTP_HOSTS = ("legacy-portal.uog.edu.et",)
    approved_http = client.post(
        base,
        _payload(
            site.organization_unit_id,
            reference_number="UOG-HTTP-OK",
            application_mode="EXTERNAL_LINK_ONLY",
            external_apply_url="http://legacy-portal.uog.edu.et/apply/10",
        ),
        content_type="application/json",
    )
    assert approved_http.status_code == 201, approved_http.content
    assert approved_http.json()["external_apply_domain"] == "legacy-portal.uog.edu.et"

    unapproved_http = client.post(
        base,
        _payload(
            site.organization_unit_id,
            reference_number="UOG-HTTP-DENY",
            application_mode="EXTERNAL_LINK_ONLY",
            external_apply_url="http://other.example.com/apply/10",
        ),
        content_type="application/json",
    )
    assert unapproved_http.status_code == 400
    assert "external_apply_url" in unapproved_http.json()["error"]["details"]


def test_deadline_validation_opening_after_closing_and_required_on_publish(client, oidc, owner, settings):
    """AC06 + required deadline: opening >= closing rejected; publishing without closes_at rejected."""
    settings.DEBUG = True
    site = _setup_job_site(owner, code="APP3", host="app3.uog.edu.et")
    _site_admin_client(client, oidc, site)
    base = f"/api/v1/sites/{site.pk}/vacancies/"

    # Opening after closing -> rejected (AC06)
    bad_order = client.post(
        base,
        _payload(
            site.organization_unit_id,
            reference_number="UOG-DATE-BAD1",
            opens_at="2027-06-15T10:00:00Z",
            closes_at="2027-06-14T10:00:00Z",
        ),
        content_type="application/json",
    )
    assert bad_order.status_code == 400
    assert "closes_at" in bad_order.json()["error"]["details"]

    # Opening equal to closing -> rejected (strictly before deadline)
    equal_dates = client.post(
        base,
        _payload(
            site.organization_unit_id,
            reference_number="UOG-DATE-BAD2",
            opens_at="2027-06-15T10:00:00Z",
            closes_at="2027-06-15T10:00:00Z",
        ),
        content_type="application/json",
    )
    assert equal_dates.status_code == 400
    assert "closes_at" in equal_dates.json()["error"]["details"]

    # Draft without closes_at allowed, but publish MUST require closes_at
    no_deadline = client.post(
        base,
        _payload(
            site.organization_unit_id,
            reference_number="UOG-NO-DEADLINE",
            opens_at=None,
            closes_at=None,
        ),
        content_type="application/json",
    )
    assert no_deadline.status_code == 201
    vid = no_deadline.json()["id"]

    pub_missing = client.post(
        f"{base}{vid}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=no_deadline["ETag"],
    )
    assert pub_missing.status_code == 400
    assert "closes_at" in pub_missing.json()["error"]["details"]

    # Set valid deadline, then publish succeeds
    patched = client.patch(
        f"{base}{vid}/",
        {"closes_at": "2027-12-31T14:00:00Z"},
        content_type="application/json",
        HTTP_IF_MATCH=no_deadline["ETag"],
    )
    assert patched.status_code == 200
    pub_ok = client.post(
        f"{base}{vid}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=patched["ETag"],
    )
    assert pub_ok.status_code == 200

    # Clearing deadline on a published vacancy is rejected
    clear_deadline = client.patch(
        f"{base}{vid}/",
        {"closes_at": None},
        content_type="application/json",
        HTTP_IF_MATCH=pub_ok["ETag"],
    )
    assert clear_deadline.status_code == 400
    assert "closes_at" in clear_deadline.json()["error"]["details"]


def test_timezone_dst_formatting_and_inclusive_deadline_boundary(client, oidc, owner, settings):
    """AC05 + QA: Deadline displays in configured Site timezone (including DST) and is inclusive."""
    settings.DEBUG = True
    # 1. DST-observing timezone (America/New_York)
    site_ny = _setup_job_site(owner, code="APPNY", host="appny.uog.edu.et", tz="America/New_York")
    _site_admin_client(client, oidc, site_ny)
    base_ny = f"/api/v1/sites/{site_ny.pk}/vacancies/"

    # Summer DST instant (UTC-4 EDT): 2027-07-15T21:00:00Z => Jul 15, 2027, 17:00 EDT (America/New_York)
    v_summer = client.post(
        base_ny,
        _payload(
            site_ny.organization_unit_id,
            reference_number="UOG-DST-SUM",
            slug="dst-summer",
            application_mode="EXTERNAL_LINK_ONLY",
            external_apply_url="https://careers.uog.edu.et/dst-summer",
            opens_at="2027-07-01T12:00:00Z",
            closes_at="2027-07-15T21:00:00Z",
        ),
        content_type="application/json",
    )
    assert v_summer.status_code == 201
    assert v_summer.json()["effective_timezone"] == "America/New_York"
    assert v_summer.json()["closes_at_local"] == "2027-07-15T17:00:00-04:00"
    assert "Jul 15, 2027, 17:00 EDT (America/New_York)" == v_summer.json()["closes_at_display"]

    # Winter standard instant (UTC-5 EST): 2027-12-15T22:00:00Z => Dec 15, 2027, 17:00 EST (America/New_York)
    v_winter = client.post(
        base_ny,
        _payload(
            site_ny.organization_unit_id,
            reference_number="UOG-DST-WIN",
            slug="dst-winter",
            application_mode="EXTERNAL_LINK_ONLY",
            external_apply_url="https://careers.uog.edu.et/dst-winter",
            opens_at="2027-12-01T13:00:00Z",
            closes_at="2027-12-15T22:00:00Z",
        ),
        content_type="application/json",
    )
    assert v_winter.status_code == 201
    assert v_winter.json()["closes_at_local"] == "2027-12-15T17:00:00-05:00"
    assert "Dec 15, 2027, 17:00 EST (America/New_York)" == v_winter.json()["closes_at_display"]

    # Publish summer vacancy and verify exact inclusive boundaries
    pub = client.post(
        f"{base_ny}{v_summer.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=v_summer["ETag"],
    )
    assert pub.status_code == 200
    vac_obj = Vacancy.objects.select_related("site").get(pk=v_summer.json()["id"])

    opens_instant = datetime(2027, 7, 1, 12, 0, 0, tzinfo=dt_timezone.utc)
    closes_instant = datetime(2027, 7, 15, 21, 0, 0, tzinfo=dt_timezone.utc)

    # 1 second before opening -> UPCOMING, CTA disabled
    before_open = evaluate_vacancy_application(vac_obj, now=opens_instant - timedelta(seconds=1))
    assert before_open["application_state"] == "UPCOMING"
    assert before_open["is_accepting_applications"] is False
    assert before_open["cta"]["apply_enabled"] is False
    assert before_open["cta"]["external_url"] is None

    # Exact opening instant -> OPEN, CTA enabled
    at_open = evaluate_vacancy_application(vac_obj, now=opens_instant)
    assert at_open["application_state"] == "OPEN"
    assert at_open["is_accepting_applications"] is True
    assert at_open["cta"]["apply_enabled"] is True

    # Exact closing deadline instant (INCLUSIVE) -> still OPEN, CTA enabled
    at_close = evaluate_vacancy_application(vac_obj, now=closes_instant)
    assert at_close["application_state"] == "OPEN"
    assert at_close["is_accepting_applications"] is True
    assert at_close["cta"]["apply_enabled"] is True
    assert at_close["cta"]["external_url"] == "https://careers.uog.edu.et/dst-summer"

    # 1 second after closing deadline -> CLOSED, CTA disabled & URL withheld
    after_close = evaluate_vacancy_application(vac_obj, now=closes_instant + timedelta(seconds=1))
    assert after_close["application_state"] == "CLOSED"
    assert after_close["is_accepting_applications"] is False
    assert after_close["cta"]["apply_enabled"] is False
    assert after_close["cta"]["external_url"] is None

    # 2. Default Africa/Addis_Ababa timezone (UTC+3 EAT)
    site_eat = _setup_job_site(owner, code="APPEAT", host="appeat.uog.edu.et", tz="Africa/Addis_Ababa")
    _site_admin_client(client, oidc, site_eat)
    v_eat = client.post(
        f"/api/v1/sites/{site_eat.pk}/vacancies/",
        _payload(
            site_eat.organization_unit_id,
            reference_number="UOG-EAT-01",
            slug="eat-role",
            opens_at="2027-01-01T06:00:00Z",
            closes_at="2027-12-31T14:00:00Z",
        ),
        content_type="application/json",
    )
    assert v_eat.status_code == 201
    assert v_eat.json()["closes_at_local"] == "2027-12-31T17:00:00+03:00"
    assert "Dec 31, 2027, 17:00 EAT (Africa/Addis_Ababa)" == v_eat.json()["closes_at_display"]


def test_closed_and_cancelled_vacancies_retain_instructions_and_disable_apply_cta(
    client, oidc, owner, settings
):
    """AC07: After closing or cancellation, public page retains instructions/history but disables Apply CTA."""
    settings.DEBUG = True
    site = _setup_job_site(owner, code="APP4", host="app4.uog.edu.et")
    _site_admin_client(client, oidc, site)
    base = f"/api/v1/sites/{site.pk}/vacancies/"

    # 1. Past-deadline published vacancy
    expired = client.post(
        base,
        _payload(
            site.organization_unit_id,
            reference_number="UOG-EXP-01",
            slug="expired-vacancy",
            application_mode="BOTH",
            application_instructions="<p>Original instructions kept for public history.</p>",
            application_contact="HR Office Room 101",
            external_apply_url="https://careers.uog.edu.et/expired-vacancy",
            opens_at="2020-01-01T08:00:00Z",
            closes_at="2020-02-01T14:00:00Z",
        ),
        content_type="application/json",
    )
    assert expired.status_code == 201
    pub_exp = client.post(
        f"{base}{expired.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=expired["ETag"],
    )
    assert pub_exp.status_code == 200

    # 2. Explicitly cancelled vacancy (after publication)
    cancelled = client.post(
        base,
        _payload(
            site.organization_unit_id,
            reference_number="UOG-CAN-01",
            slug="cancelled-vacancy",
            application_mode="BOTH",
            application_instructions="<p>Cancellation notice and original application steps.</p>",
            external_apply_url="https://careers.uog.edu.et/cancelled-vacancy",
        ),
        content_type="application/json",
    )
    assert cancelled.status_code == 201
    pub_can = client.post(
        f"{base}{cancelled.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=cancelled["ETag"],
    )
    assert pub_can.status_code == 200
    do_cancel = client.post(
        f"{base}{cancelled.json()['id']}/cancel/",
        {"reason": "Position cancelled due to budget revision"},
        content_type="application/json",
        HTTP_IF_MATCH=pub_can["ETag"],
    )
    assert do_cancel.status_code == 200
    assert do_cancel.json()["editorial_status"] == "PUBLISHED"
    assert do_cancel.json()["application_status"] == "CANCELLED"
    assert do_cancel.json()["lifecycle_override"] == "CANCELLED"
    assert VacancyRevision.objects.filter(
        vacancy_id=cancelled.json()["id"], event_type="CANCELLED"
    ).exists()

    # Verify public detail retains instructions/history while disabling Apply CTA
    client.defaults.clear()

    pub_exp_detail = client.get("/api/v1/site-context/jobs/expired-vacancy/", HTTP_HOST="app4.uog.edu.et")
    assert pub_exp_detail.status_code == 200
    exp_body = pub_exp_detail.json()
    assert exp_body["application_state"] == "CLOSED"
    assert exp_body["is_accepting_applications"] is False
    assert exp_body["cta"]["type"] == "CLOSED"
    assert exp_body["cta"]["apply_enabled"] is False
    assert exp_body["cta"]["external_url"] is None
    assert "Original instructions kept for public history" in exp_body["application_instructions"]
    assert exp_body["application_contact"] == "HR Office Room 101"

    pub_can_detail = client.get("/api/v1/site-context/jobs/cancelled-vacancy/", HTTP_HOST="app4.uog.edu.et")
    assert pub_can_detail.status_code == 200
    can_body = pub_can_detail.json()
    assert can_body["application_state"] == "CANCELLED"
    assert can_body["cta"]["type"] == "CLOSED"
    assert can_body["cta"]["apply_enabled"] is False
    assert can_body["cta"]["external_url"] is None
    assert "Cancellation notice" in can_body["application_instructions"]

    # When Site configures HIDE_CLOSED, board list hides closed/cancelled notices,
    # while direct detail URL still retains historical instructions (AC07).
    SiteJobNoticeSettings.objects.filter(site=site).update(archive_visibility="HIDE_CLOSED")
    board = client.get("/api/v1/site-context/jobs/", HTTP_HOST="app4.uog.edu.et")
    assert board.status_code == 200
    assert board.json()["count"] == 0
    assert client.get("/api/v1/site-context/jobs/expired-vacancy/", HTTP_HOST="app4.uog.edu.et").status_code == 200


def test_no_applicant_cv_or_application_submission_endpoints_exist(client, owner, settings):
    """AC08: No application submission, CV upload, or applicant record endpoints or models exist."""
    settings.DEBUG = True
    _setup_job_site(owner, code="APP5", host="app5.uog.edu.et")

    # 1. URLconf check: no applicant / CV / submit-application routes under jobs or vacancies
    all_routes = _collect_url_patterns()
    job_routes = [r.lower() for r in all_routes if "job" in r.lower() or "vacanc" in r.lower()]
    forbidden_tokens = ("applicant", "application", "/apply", "resume", "/cv", "submission")
    for route in job_routes:
        for token in forbidden_tokens:
            assert token not in route, f"Forbidden applicant/submission route detected: {route}"

    # 2. Model registry check: no applicant / job-application / CV models in cms or sites
    for model in apps.get_models():
        name = model.__name__.lower()
        if model._meta.app_label in {"cms", "sites"}:
            assert "applicant" not in name
            assert "jobapplication" not in name
            assert "vacancyapplication" not in name
            assert "resume" not in name

    # 3. Public jobs routes are strictly read-only (POST is rejected)
    client.defaults.clear()
    post_list = client.post(
        "/api/v1/site-context/jobs/",
        {"applicant_name": "Jane Doe", "cv": "base64..."},
        content_type="application/json",
        HTTP_HOST="app5.uog.edu.et",
    )
    assert post_list.status_code == 405

    post_apply = client.post(
        "/api/v1/site-context/jobs/some-slug/apply/",
        {"applicant_name": "Jane Doe"},
        content_type="application/json",
        HTTP_HOST="app5.uog.edu.et",
    )
    assert post_apply.status_code == 404
