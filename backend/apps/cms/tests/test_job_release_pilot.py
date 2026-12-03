"""P0-JOB-014 release gate: University Main + pilot Colleges + Department Job Notice Board workflow."""
from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

import pytest
from django.core.management import call_command
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.audit.models import AuditEvent
from apps.cms.job_pilot import PILOT_SLUGS, build_pilot_vacancies
from apps.cms.job_vacancy_models import Vacancy, VacancyStatus
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.models import Module, Site, SiteDomain, SiteJobNoticeSettings
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import disable_module_for_site, enable_module_for_site
from tests.test_site_appearance_api import owner, _site_admin_client  # noqa: F401

pytestmark = pytest.mark.django_db

NOW = datetime(2026, 10, 15, 12, 0, 0, tzinfo=dt_timezone.utc)


def _enable_jobs(site: Site) -> None:
    enable_module_for_site(site.pk, Module.objects.get(code="JOB_NOTICE_BOARD").pk)
    SiteJobNoticeSettings.objects.update_or_create(
        site=site,
        defaults={
            "timezone": "Africa/Addis_Ababa",
            "archive_visibility": "SHOW_CLOSED",
            "public_aggregation_eligible": not site.is_main,
        },
    )


def _host(site: Site, hostname: str) -> None:
    SiteDomain.objects.create(site=site, hostname=hostname, is_primary=True, status="ACTIVE")
    activate_site(site.pk)


def _payload(org_id: int, **overrides):
    data = {
        "organization": org_id,
        "reference_number": "UOG-REL-001",
        "title": "Release Pilot Lecturer",
        "summary": "End-to-end release pilot vacancy.",
        "description": "<p>Teach and mentor undergraduate students.</p>",
        "positions_count": 1,
        "location": "Gondar",
        "employment_category": "ACADEMIC",
        "employment_type": "FULL_TIME",
        "workplace_mode": "ON_SITE",
        "application_mode": "BOTH",
        "application_instructions": "<p>Submit the official form to College HR.</p>",
        "application_contact": "HR Desk",
        "external_apply_url": "https://careers.uog.edu.et/apply/release-pilot",
        "external_apply_label": "Apply on External Website",
        "opens_at": "2026-10-01T08:00:00Z",
        "closes_at": "2026-11-30T17:00:00Z",
    }
    data.update(overrides)
    return data


def test_job_release_pilot_main_college_department_workflow(client, oidc, owner, settings):
    """AC01–AC07 release acceptance across Main, two Colleges, and a Department Site."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    root = owner.parent
    college_type = OrganizationType.objects.get(code="COLLEGE")
    dept_type = OrganizationType.objects.get(code="DEPARTMENT")
    college_b_org = OrganizationUnit.objects.create(
        code="JOB-PILOT-COL-B",
        name="Pilot College B",
        parent=root,
        organization_type=college_type,
    )
    dept_org = OrganizationUnit.objects.create(
        code="JOB-PILOT-DEPT",
        name="Computing Department",
        parent=owner,
        organization_type=dept_type,
    )

    main = Site.objects.create(
        code="JOB-PILOT-MAIN", name="University Main", organization_unit=root, is_main=True
    )
    college_a = Site.objects.create(
        code="JOB-PILOT-A", name="Pilot College A", organization_unit=owner
    )
    college_b = Site.objects.create(
        code="JOB-PILOT-B", name="Pilot College B Site", organization_unit=college_b_org
    )
    dept = Site.objects.create(
        code="JOB-PILOT-D", name="Computing Department Site", organization_unit=dept_org
    )
    for site in (main, college_a, college_b, dept):
        _enable_jobs(site)
    menus_module, _ = Module.objects.get_or_create(
        code="MENUS",
        defaults={"name": "Navigation Menus", "category": "navigation"},
    )
    enable_module_for_site(main.pk, menus_module.pk)
    enable_module_for_site(college_a.pk, menus_module.pk)
    _host(main, "job-pilot-main.uog.edu.et")
    _host(college_a, "job-pilot-college-a.uog.edu.et")
    _host(college_b, "job-pilot-college-b.uog.edu.et")
    _host(dept, "job-pilot-dept.uog.edu.et")

    # College A: full admin-to-public flow
    _site_admin_client(client, oidc, college_a)
    created = client.post(
        f"/api/v1/sites/{college_a.pk}/vacancies/",
        _payload(
            owner.pk,
            reference_number="UOG-REL-A-OPEN",
            title="College A Open Lecturer",
            slug="college-a-open-lecturer",
        ),
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    vac_a_id = created.json()["id"]
    cat = client.post(
        f"/api/v1/sites/{college_a.pk}/vacancy-categories/",
        {"name": "Academic", "slug": "academic"},
        content_type="application/json",
    )
    assert cat.status_code == 201, cat.content
    classified = client.patch(
        f"/api/v1/sites/{college_a.pk}/vacancies/{vac_a_id}/",
        {"categories": [cat.json()["id"]], "is_featured": True},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert classified.status_code == 200, classified.content
    published = client.post(
        f"/api/v1/sites/{college_a.pk}/vacancies/{vac_a_id}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=classified["ETag"],
    )
    assert published.status_code == 200, published.content

    notice = client.post(
        f"/api/v1/sites/{college_a.pk}/vacancies/{vac_a_id}/notices/",
        {
            "title": "Shortlist for written exam",
            "category": "SHORTLIST",
            "body": "<p>Eligible candidates report to Hall A.</p><script>alert(1)</script>",
        },
        content_type="application/json",
    )
    assert notice.status_code == 201, notice.content
    assert "<script>" not in notice.json()["body"]
    notice_pub = client.post(
        f"/api/v1/sites/{college_a.pk}/vacancies/{vac_a_id}/notices/{notice.json()['id']}/publish/",
        {"hr_approval_confirmed": True},
        content_type="application/json",
    )
    assert notice_pub.status_code == 200, notice_pub.content

    draft_a = client.post(
        f"/api/v1/sites/{college_a.pk}/vacancies/",
        _payload(
            owner.pk,
            reference_number="UOG-REL-A-DRAFT",
            title="College A Secret Draft",
            slug="college-a-secret-draft",
        ),
        content_type="application/json",
    )
    assert draft_a.status_code == 201

    # Seed lifecycle set on College A for boundary coverage
    with patch("django.utils.timezone.now", return_value=NOW):
        seeded_a = build_pilot_vacancies(
            college_a, owner, now=NOW, ref_suffix="A-SEED"
        )

    # College B private open vacancy
    client.defaults.clear()
    _site_admin_client(client, oidc, college_b)
    created_b = client.post(
        f"/api/v1/sites/{college_b.pk}/vacancies/",
        _payload(
            college_b_org.pk,
            reference_number="UOG-REL-B-OPEN",
            title="College B Private Lecturer",
            slug="college-b-private-lecturer",
        ),
        content_type="application/json",
    )
    assert created_b.status_code == 201, created_b.content
    pub_b = client.post(
        f"/api/v1/sites/{college_b.pk}/vacancies/{created_b.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created_b["ETag"],
    )
    assert pub_b.status_code == 200, pub_b.content

    # Department open vacancy (eligible for Main aggregation)
    client.defaults.clear()
    _site_admin_client(client, oidc, dept)
    created_d = client.post(
        f"/api/v1/sites/{dept.pk}/vacancies/",
        _payload(
            dept_org.pk,
            reference_number="UOG-REL-D-OPEN",
            title="Department Open Analyst",
            slug="department-open-analyst",
        ),
        content_type="application/json",
    )
    assert created_d.status_code == 201, created_d.content
    pub_d = client.post(
        f"/api/v1/sites/{dept.pk}/vacancies/{created_d.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created_d["ETag"],
    )
    assert pub_d.status_code == 200, pub_d.content

    # AC01: College A public sees own vacancies, not College B
    client.defaults.clear()
    with patch("django.utils.timezone.now", return_value=NOW):
        college_list = client.get(
            "/api/v1/site-context/jobs/?page_size=50",
            HTTP_HOST="job-pilot-college-a.uog.edu.et",
        )
    assert college_list.status_code == 200, college_list.content
    assert college_list["Cache-Control"] == "private, no-store"
    a_slugs = [row["slug"] for row in college_list.json()["results"]]
    assert "college-a-open-lecturer" in a_slugs
    assert "pilot-vacancy-open" in a_slugs
    assert "pilot-vacancy-upcoming" in a_slugs
    assert "college-a-secret-draft" not in a_slugs
    assert "college-b-private-lecturer" not in a_slugs
    assert "department-open-analyst" not in a_slugs

    # AC02: Main aggregates eligible vacancies once (no College B private unless eligible — B is eligible)
    with patch("django.utils.timezone.now", return_value=NOW):
        main_list = client.get(
            "/api/v1/site-context/jobs/?page_size=50",
            HTTP_HOST="job-pilot-main.uog.edu.et",
        )
    assert main_list.status_code == 200, main_list.content
    main_slugs = [row["slug"] for row in main_list.json()["results"]]
    assert main_slugs.count("college-a-open-lecturer") == 1
    assert main_slugs.count("college-b-private-lecturer") == 1
    assert main_slugs.count("department-open-analyst") == 1
    assert "college-a-secret-draft" not in main_slugs
    assert "pilot-vacancy-draft" not in main_slugs
    assert "pilot-vacancy-archived" not in main_slugs

    # AC03/AC04: detail + external apply + instructions (no applicant collection)
    with patch("django.utils.timezone.now", return_value=NOW):
        detail = client.get(
            "/api/v1/site-context/jobs/college-a-open-lecturer/",
            HTTP_HOST="job-pilot-college-a.uog.edu.et",
        )
    assert detail.status_code == 200, detail.content
    body = detail.json()
    assert body["application_status"] == "OPEN"
    assert body["cta"]["apply_enabled"] is True
    assert body["cta"]["external_url"] == "https://careers.uog.edu.et/apply/release-pilot"
    assert "created_by" not in body
    assert any(n["title"] == "Shortlist for written exam" for n in body.get("notices", []))
    assert client.post(
        "/api/v1/site-context/jobs/college-a-open-lecturer/apply/",
        {"applicant_name": "Jane"},
        content_type="application/json",
        HTTP_HOST="job-pilot-college-a.uog.edu.et",
    ).status_code == 404

    # AC06: status transitions / deadline boundaries via seeded set
    with patch("django.utils.timezone.now", return_value=NOW):
        open_only = client.get(
            "/api/v1/site-context/jobs/?status=OPEN",
            HTTP_HOST="job-pilot-college-a.uog.edu.et",
        )
        upcoming_only = client.get(
            "/api/v1/site-context/jobs/?status=UPCOMING",
            HTTP_HOST="job-pilot-college-a.uog.edu.et",
        )
        closed_only = client.get(
            "/api/v1/site-context/jobs/?status=CLOSED",
            HTTP_HOST="job-pilot-college-a.uog.edu.et",
        )
    assert "pilot-vacancy-open" in [r["slug"] for r in open_only.json()["results"]]
    assert "pilot-vacancy-upcoming" in [r["slug"] for r in upcoming_only.json()["results"]]
    assert "pilot-vacancy-closed" in [r["slug"] for r in closed_only.json()["results"]]
    assert "pilot-vacancy-cancelled" not in [r["slug"] for r in open_only.json()["results"]]

    # AC07: A–Z + filters + widgets + dashboard/export
    with patch("django.utils.timezone.now", return_value=NOW):
        alpha = client.get(
            "/api/v1/site-context/jobs/?letter=C&search=College",
            HTTP_HOST="job-pilot-college-a.uog.edu.et",
        )
        widgets = client.get(
            "/api/v1/site-context/widgets/?source=jobs&limit=5&featured=true",
            HTTP_HOST="job-pilot-college-a.uog.edu.et",
        )
    assert alpha.status_code == 200
    assert any(r["slug"] == "college-a-open-lecturer" for r in alpha.json()["results"])
    assert widgets.status_code == 200
    assert any(r.get("slug") == "college-a-open-lecturer" for r in widgets.json()["results"])

    _site_admin_client(client, oidc, college_a)
    overview = client.get(f"/api/v1/sites/{college_a.pk}/vacancies/overview/")
    assert overview.status_code == 200
    assert overview.json()["counts"]["total"] >= 2
    exported = client.get(f"/api/v1/sites/{college_a.pk}/vacancies/export/")
    assert exported.status_code == 200
    assert AuditEvent.objects.filter(
        action="VACANCY_OVERVIEW_CSV_EXPORTED", entity_id=str(college_a.pk)
    ).exists()
    header = exported.content.decode("utf-8-sig").splitlines()[0].lower()
    assert "applicant" not in header

    # Menus destinations
    for target_site, target_host in (
        (main, "job-pilot-main.uog.edu.et"),
        (college_a, "job-pilot-college-a.uog.edu.et"),
    ):
        client.defaults.clear()
        _site_admin_client(client, oidc, target_site)
        created_menu = client.post(
            f"/api/v1/sites/{target_site.pk}/menus/",
            {"name": f"Jobs Header {target_site.pk}", "location": "header"},
            content_type="application/json",
        )
        assert created_menu.status_code == 201, created_menu.content
        menu_url = f"/api/v1/sites/{target_site.pk}/menus/{created_menu.json()['id']}/"
        menu_etag = client.get(menu_url)["ETag"]
        added_item = client.post(
            menu_url + "items/",
            {"label": "Job Notice Board", "item_type": "jobs"},
            content_type="application/json",
            HTTP_IF_MATCH=menu_etag,
        )
        assert added_item.status_code == 201, added_item.content
        activated = client.post(
            menu_url + "activate/",
            {},
            content_type="application/json",
            HTTP_IF_MATCH=client.get(menu_url)["ETag"],
        )
        assert activated.status_code == 200, activated.content
        client.defaults.clear()
        public_menus = client.get(
            "/api/v1/site-context/menus/?location=header", HTTP_HOST=target_host
        )
        assert public_menus.status_code == 200, public_menus.content
        assert any(
            item.get("href") == "/jobs" for item in public_menus.json()["locations"]["header"]
        )

    # AC01/AC08: cross-Site IDOR fail closed
    client.defaults.clear()
    _site_admin_client(client, oidc, college_b)
    assert client.get(f"/api/v1/sites/{college_a.pk}/vacancies/{vac_a_id}/").status_code == 403
    assert (
        client.get(f"/api/v1/sites/{college_b.pk}/vacancies/{vac_a_id}/").status_code == 404
    )
    assert (
        client.get(
            "/api/v1/site-context/jobs/college-a-secret-draft/",
            HTTP_HOST="job-pilot-college-a.uog.edu.et",
        ).status_code
        == 404
    )

    # Module disable retains rows but hides public/admin
    module = Module.objects.get(code="JOB_NOTICE_BOARD")
    disable_module_for_site(college_a.pk, module.pk)
    assert client.get(f"/api/v1/sites/{college_a.pk}/vacancies/").status_code == 403
    client.defaults.clear()
    assert (
        client.get(
            "/api/v1/site-context/jobs/", HTTP_HOST="job-pilot-college-a.uog.edu.et"
        ).status_code
        == 404
    )
    assert Vacancy.objects.filter(pk=vac_a_id, site_id=college_a.pk).exists()
    assert seeded_a["open"].status == VacancyStatus.PUBLISHED


def test_job_notice_representative_load_performance_smoke(client, owner):
    """AC10: Representative-load smoke verifying bounded SQL and latency on Main + College."""
    root = owner.parent
    college_type = OrganizationType.objects.get(code="COLLEGE")
    college_b = OrganizationUnit.objects.create(
        code="JOB-PERF-COL-B",
        name="Perf College B",
        parent=root,
        organization_type=college_type,
    )
    main_site = Site.objects.create(
        code="JOB-PERF-MAIN", name="Perf Main", organization_unit=root, is_main=True
    )
    college_site = Site.objects.create(
        code="JOB-PERF-A", name="Perf College A", organization_unit=owner
    )
    college_b_site = Site.objects.create(
        code="JOB-PERF-B", name="Perf College B", organization_unit=college_b
    )
    for site, host in (
        (main_site, "job-perf-main.uog.edu.et"),
        (college_site, "job-perf-college-a.uog.edu.et"),
        (college_b_site, "job-perf-college-b.uog.edu.et"),
    ):
        _host(site, host)
        _enable_jobs(site)

    now = timezone.now()
    for index in range(40):
        is_a = index % 2 == 0
        site = college_site if is_a else college_b_site
        org = owner if is_a else college_b
        Vacancy.objects.create(
            site=site,
            organization=org,
            reference_number=f"UOG-PERF-{index:03d}",
            title=f"Perf Vacancy {index:03d}",
            slug=f"perf-vacancy-{index:03d}",
            summary="Performance smoke vacancy.",
            description="<p>Load test</p>",
            positions_count=1,
            location="Gondar",
            status=VacancyStatus.PUBLISHED,
            published_at=now - timedelta(days=1),
            opens_at=now - timedelta(days=2),
            closes_at=now + timedelta(days=30),
            original_closes_at=now + timedelta(days=30),
            application_mode="INSTRUCTIONS_ONLY",
            application_instructions="<p>Apply via HR.</p>",
        )

    t0 = time.perf_counter()
    with CaptureQueriesContext(connection) as main_queries:
        main_res = client.get(
            "/api/v1/site-context/jobs/?page_size=20",
            HTTP_HOST="job-perf-main.uog.edu.et",
        )
    main_ms = (time.perf_counter() - t0) * 1000.0
    assert main_res.status_code == 200, main_res.content
    assert main_res.json()["count"] == 40
    assert len(main_res.json()["results"]) == 20
    # Main aggregation across eligible Sites is heavier than a single-college list;
    # keep a smoke ceiling that fails closed on N+1 explosions without false alarms.
    assert len(main_queries) <= 80, f"Too many queries on Main jobs list: {len(main_queries)}"
    assert main_ms < 2500.0, f"Main jobs list exceeded latency budget: {main_ms:.1f}ms"

    t1 = time.perf_counter()
    with CaptureQueriesContext(connection) as filtered_queries:
        filtered = client.get(
            "/api/v1/site-context/jobs/?letter=P&search=Perf&status=OPEN&page_size=20",
            HTTP_HOST="job-perf-main.uog.edu.et",
        )
    filtered_ms = (time.perf_counter() - t1) * 1000.0
    assert filtered.status_code == 200, filtered.content
    assert filtered.json()["count"] >= 20
    assert len(filtered_queries) <= 80, f"Too many queries on filtered jobs: {len(filtered_queries)}"
    assert filtered_ms < 2500.0, f"Filtered jobs exceeded latency budget: {filtered_ms:.1f}ms"


def test_seed_job_pilot_management_command(client, owner):
    """Ops seed_job_pilot seeds lifecycle vacancies and supports --replace."""
    college_site = Site.objects.create(
        code="JOB-SEED-COL", name="Seed College", organization_unit=owner
    )
    _host(college_site, "job-seed-college.uog.edu.et")
    _enable_jobs(college_site)

    with patch("django.utils.timezone.now", return_value=NOW):
        call_command(
            "seed_job_pilot",
            site_code="JOB-SEED-COL",
            publish=True,
            aggregation_eligible=True,
        )
    public_list = client.get(
        "/api/v1/site-context/jobs/?page_size=50",
        HTTP_HOST="job-seed-college.uog.edu.et",
    )
    assert public_list.status_code == 200, public_list.content
    slugs = {row["slug"] for row in public_list.json()["results"]}
    assert "pilot-vacancy-open" in slugs
    assert "pilot-vacancy-upcoming" in slugs
    assert "pilot-vacancy-draft" not in slugs
    assert "pilot-vacancy-archived" not in slugs
    assert Vacancy.objects.filter(site=college_site, slug__in=PILOT_SLUGS).count() == 6

    call_command(
        "seed_job_pilot",
        site_code="JOB-SEED-COL",
        publish=True,
        replace=True,
    )
    assert Vacancy.objects.filter(site=college_site, slug="pilot-vacancy-open").count() == 1
