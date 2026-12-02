"""Job Notice Board menu destinations + Loop Grid jobs source (P0-JOB-011)."""
from datetime import timedelta
from uuid import uuid4

import pytest
from django.core.cache import cache
from django.utils import timezone

from apps.cms.job_category_domain import create_vacancy_category
from apps.cms.job_vacancy_models import Vacancy, VacancyStatus
from apps.cms.models import MenuItem
from apps.cms.tests.test_menu_api import api, ready, _menu, _post, _tag  # noqa: F401
from apps.cms.tests.test_public_posts import _host
from apps.sites.jobs import invalidate_job_notice_cache, job_notice_widget_cache_key
from apps.sites.models import Module, Site, SiteDomain, SiteJobNoticeSettings
from apps.sites.models.job_notice_settings import JobNoticeArchiveVisibility, JobNoticeSort
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import disable_module_for_site, enable_module_for_site
from tests.test_site_appearance_api import owner  # noqa: F401

pytestmark = pytest.mark.django_db


def enable(api, code):
    enable_module_for_site(api.site.pk, Module.objects.get(code=code).pk)


def view(api, host):
    result = api.client.get("/api/v1/site-context/menus/?location=header", HTTP_HOST=host)
    assert result.status_code == 200, result.content
    return result.json()["locations"]["header"]


def publish(api, url):
    return _post(api, url + "activate/", {}, _tag(api, url))


def _enable_jobs(site, *, path="/jobs", eligible=False):
    enable_module_for_site(site.pk, Module.objects.get(code="JOB_NOTICE_BOARD").pk)
    SiteJobNoticeSettings.objects.update_or_create(
        site=site,
        defaults={
            "page_size": 20,
            "default_sort": JobNoticeSort.PUBLISHED_DESC,
            "archive_visibility": JobNoticeArchiveVisibility.SHOW_CLOSED,
            "timezone": "Africa/Addis_Ababa",
            "public_list_path": path,
            "public_aggregation_eligible": eligible,
        },
    )


def _vacancy(site, org, **overrides):
    now = timezone.now()
    payload = {
        "site": site,
        "organization": org,
        "reference_number": f"UOG-{uuid4().hex[:6].upper()}",
        "title": "Open Research Fellow",
        "slug": f"open-research-{uuid4().hex[:8]}",
        "summary": "Public vacancy",
        "description": "<p>Details</p>",
        "status": VacancyStatus.PUBLISHED,
        "published_at": now - timedelta(days=1),
        "opens_at": now - timedelta(days=1),
        "closes_at": now + timedelta(days=14),
        "is_featured": False,
    }
    payload.update(overrides)
    return Vacancy.objects.create(**payload)


def test_jobs_menu_destination_routes_and_hides_when_disabled(api):
    enable(api, "JOB_NOTICE_BOARD")
    SiteJobNoticeSettings.objects.update_or_create(
        site=api.site,
        defaults={"public_list_path": "/careers", "timezone": "Africa/Addis_Ababa"},
    )
    url = _menu(api)
    item = _post(api, url + "items/", {"label": "Careers", "item_type": "jobs"}, _tag(api, url))
    assert item.status_code == 201, item.content
    assert item.json()["destination_status"] == "ready"
    assert item.json()["item_type"] == "jobs"
    host = _host(api.site)
    assert publish(api, url).status_code == 200
    assert view(api, host)[0]["href"] == "/careers"
    targets = api.client.get(api.base + "targets/", **api.header).json()
    assert targets["jobsAvailable"] is True

    disable_module_for_site(api.site.pk, Module.objects.get(code="JOB_NOTICE_BOARD").pk)
    assert view(api, host) == []
    assert api.client.get(api.base + "targets/", **api.header).json()["jobsAvailable"] is False


def test_jobs_destination_rejected_without_module(api):
    url = _menu(api)
    before = MenuItem.objects.count()
    token = _tag(api, url)
    denied = _post(api, url + "items/", {"label": "Jobs", "item_type": "jobs"}, token)
    assert denied.status_code == 400
    assert MenuItem.objects.count() == before


def test_job_category_destination_resolves_within_site(api):
    enable(api, "JOB_NOTICE_BOARD")
    SiteJobNoticeSettings.objects.update_or_create(
        site=api.site, defaults={"public_list_path": "/jobs", "timezone": "Africa/Addis_Ababa"}
    )
    category = create_vacancy_category(
        api.site,
        {"name": "Academic", "slug": f"academic-{uuid4().hex[:6]}", "is_active": True},
        actor=api.user,
    )
    url = _menu(api)
    # Create as Job Board first to confirm module destination works, then add category link.
    board = _post(api, url + "items/", {"label": "All jobs", "item_type": "jobs"}, _tag(api, url))
    assert board.status_code == 201, board.content
    item = _post(
        api,
        url + "items/",
        {"label": "Academic jobs", "item_type": "jobcat", "category": str(category.pk)},
        _tag(api, url),
    )
    assert item.status_code == 201, item.content
    assert item.json()["destination_status"] == "ready"
    host = _host(api.site)
    assert publish(api, url).status_code == 200
    hrefs = {row["href"] for row in view(api, host)}
    assert "/jobs" in hrefs
    assert f"/jobs?category={category.slug}" in hrefs
    targets = api.client.get(api.base + "targets/", **api.header).json()
    assert any(row["id"] == str(category.pk) for row in targets["jobCategories"])


def test_loop_grid_jobs_source_filters_featured_status_module_and_idor(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    cache.clear()
    suffix = uuid4().hex[:6].upper()
    site_a = Site.objects.create(code=f"JWA-{suffix}", name="Widget A", organization_unit=owner)
    site_b = Site.objects.create(code=f"JWB-{suffix}", name="Widget B", organization_unit=owner)
    activate_site(site_a.pk)
    activate_site(site_b.pk)
    host_a = f"job-wa-{suffix.lower()}.uog.edu.et"
    host_b = f"job-wb-{suffix.lower()}.uog.edu.et"
    SiteDomain.objects.create(site=site_a, hostname=host_a, is_primary=True, status="ACTIVE")
    SiteDomain.objects.create(site=site_b, hostname=host_b, is_primary=True, status="ACTIVE")
    _enable_jobs(site_a)
    _enable_jobs(site_b)

    open_job = _vacancy(
        site_a, owner, title="Open Analyst", slug=f"open-analyst-{suffix.lower()}", is_featured=True
    )
    upcoming = _vacancy(
        site_a,
        owner,
        title="Upcoming Lecturer",
        slug=f"upcoming-lecturer-{suffix.lower()}",
        opens_at=timezone.now() + timedelta(days=3),
        closes_at=timezone.now() + timedelta(days=30),
        is_featured=False,
    )
    draft = _vacancy(
        site_a,
        owner,
        title="Secret draft",
        slug=f"secret-draft-{suffix.lower()}",
        status=VacancyStatus.DRAFT,
        published_at=None,
        is_featured=True,
    )
    foreign = _vacancy(
        site_b, owner, title="Other college", slug=f"other-college-{suffix.lower()}", is_featured=True
    )

    from apps.cms.job_vacancy_access import public_vacancies_for_site

    scoped_ids = set(public_vacancies_for_site(site_a, view="widget").values_list("id", flat=True))
    assert open_job.pk in scoped_ids
    assert upcoming.pk in scoped_ids
    assert draft.pk not in scoped_ids

    listed = client.get(
        "/api/v1/site-context/widgets/?source=jobs&limit=5&sort=PUBLISHED_DESC",
        HTTP_HOST=host_a,
    )
    assert listed.status_code == 200, listed.content
    rows = listed.json()["results"]
    ids = {row["id"] for row in rows}
    assert str(open_job.pk) in ids, rows
    assert str(upcoming.pk) in ids, rows
    assert str(draft.pk) not in ids
    assert str(foreign.pk) not in ids
    assert all(row["site"] == site_a.pk for row in rows)
    assert all(row.get("status") is None for row in rows)
    assert rows[0]["href"].startswith("/jobs/")
    for row in rows:
        if not row.get("is_accepting_applications"):
            assert row.get("cta") is None

    featured = client.get(
        "/api/v1/site-context/widgets/?source=jobs&limit=5&featured=true",
        HTTP_HOST=host_a,
    ).json()
    assert {row["id"] for row in featured["results"]} == {str(open_job.pk)}

    open_only = client.get(
        "/api/v1/site-context/widgets/?source=jobs&limit=5&status=OPEN",
        HTTP_HOST=host_a,
    ).json()
    assert str(open_job.pk) in {row["id"] for row in open_only["results"]}
    assert str(upcoming.pk) not in {row["id"] for row in open_only["results"]}

    disable_module_for_site(site_a.pk, Module.objects.get(code="JOB_NOTICE_BOARD").pk)
    gated = client.get(
        "/api/v1/site-context/widgets/?source=jobs&limit=5",
        HTTP_HOST=host_a,
    )
    assert gated.status_code == 404


def test_jobs_widget_cache_invalidates_on_status_change(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    cache.clear()
    suffix = uuid4().hex[:6].upper()
    site = Site.objects.create(code=f"JCH-{suffix}", name="Cache Site", organization_unit=owner)
    activate_site(site.pk)
    host = f"job-cache-{suffix.lower()}.uog.edu.et"
    SiteDomain.objects.create(site=site, hostname=host, is_primary=True, status="ACTIVE")
    _enable_jobs(site)
    vacancy = _vacancy(site, owner, title="Cacheable Role", slug=f"cacheable-role-{suffix.lower()}", is_featured=True)

    first = client.get(
        "/api/v1/site-context/widgets/?source=jobs&featured=true&limit=5",
        HTTP_HOST=host,
    )
    assert first.status_code == 200
    assert str(vacancy.pk) in {row["id"] for row in first.json()["results"]}
    version_before = cache.get(job_notice_widget_cache_key(site.pk))

    # Bypass model save guards; status/deadline updates must still invalidate widget payloads.
    updated = Vacancy.objects.filter(pk=vacancy.pk).update(
        is_featured=False,
        status=VacancyStatus.ARCHIVED,
        archived_at=timezone.now(),
    )
    assert updated == 1
    assert Vacancy.objects.filter(pk=vacancy.pk, status=VacancyStatus.ARCHIVED, is_featured=False).exists()
    from apps.cms.job_vacancy_access import public_vacancies_for_site
    from apps.cms.job_widget_public import jobs_widget_results

    assert vacancy.pk not in set(
        public_vacancies_for_site(site, view="widget").values_list("id", flat=True)
    )
    assert first.json()["site"] == site.pk
    invalidate_job_notice_cache(site.pk, include_main=False)
    version_after = cache.get(job_notice_widget_cache_key(site.pk))
    assert version_after != version_before
    # Generation bump forces widget helpers to miss prior payloads (AC07).
    assert jobs_widget_results(
        site,
        {
            "source": "jobs",
            "limit": 5,
            "featured": True,
            "lifecycle": "upcoming",
            "menu_code": "header",
            "taxonomy_code": "categories",
            "document_sort": "newest",
        },
    )["results"] == []


def test_main_jobs_widget_aggregates_only_eligible_published(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    cache.clear()
    university = owner.parent
    suffix = uuid4().hex[:6].upper()
    main = Site.objects.create(
        code=f"JMN-{suffix}", name="Main", organization_unit=university, is_main=True
    )
    child = Site.objects.create(code=f"JCD-{suffix}", name="Child", organization_unit=owner)
    other = Site.objects.create(code=f"JIN-{suffix}", name="Ineligible", organization_unit=owner)
    hosts = {
        main.pk: f"job-main-{suffix.lower()}.uog.edu.et",
        child.pk: f"job-child-{suffix.lower()}.uog.edu.et",
        other.pk: f"job-ineleg-{suffix.lower()}.uog.edu.et",
    }
    for site in (main, child, other):
        activate_site(site.pk)
        SiteDomain.objects.create(site=site, hostname=hosts[site.pk], is_primary=True, status="ACTIVE")
    _enable_jobs(main)
    _enable_jobs(child, eligible=True)
    _enable_jobs(other, eligible=False)

    own = _vacancy(main, university, title="Main Role", slug=f"main-role-{suffix.lower()}")
    eligible = _vacancy(child, owner, title="Eligible Role", slug=f"eligible-role-{suffix.lower()}")
    skipped = _vacancy(other, owner, title="Skipped Role", slug=f"skipped-role-{suffix.lower()}")

    listed = client.get(
        "/api/v1/site-context/widgets/?source=jobs&limit=10",
        HTTP_HOST=hosts[main.pk],
    )
    assert listed.status_code == 200, listed.content
    ids = {row["id"] for row in listed.json()["results"]}
    assert str(own.pk) in ids
    assert str(eligible.pk) in ids
    assert str(skipped.pk) not in ids
