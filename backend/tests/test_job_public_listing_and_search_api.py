"""P0-JOB-008: Public Vacancy Listing, Search, Filters, Scoping, Aggregation, Timezone & Pagination."""
from datetime import datetime, timedelta, timezone as dt_timezone

import pytest
from django.test import Client

from apps.api.models import Category
from apps.cms.job_vacancy_models import (
    Vacancy,
    VacancyEmploymentType,
    VacancyNotice,
    VacancyNoticeCategory,
    VacancyNoticeStatus,
    VacancyStatus,
    VacancyWorkplaceMode,
)
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.models import Module, Site, SiteDomain, SiteJobNoticeSettings
from apps.sites.models.job_notice_settings import JobNoticeArchiveVisibility, JobNoticeSort
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import enable_module_for_site
from tests.test_site_appearance_api import owner  # noqa: F401

pytestmark = pytest.mark.django_db


def _setup_public_site(
    org,
    *,
    code: str,
    host: str,
    is_main: bool = False,
    enable_jobs: bool = True,
    aggregation_eligible: bool = False,
    archive_visibility: str = JobNoticeArchiveVisibility.SHOW_CLOSED,
    tz_name: str = "Africa/Addis_Ababa",
    page_size: int = 20,
    default_sort: str = JobNoticeSort.CLOSING_SOONEST,
):
    site = Site.objects.create(
        code=code,
        name=f"{code} Site",
        organization_unit=org,
        is_main=is_main,
    )
    activate_site(site.pk)
    SiteDomain.objects.create(site=site, hostname=host, is_primary=True, status="ACTIVE")
    if enable_jobs:
        enable_module_for_site(site.pk, Module.objects.get(code="JOB_NOTICE_BOARD").pk)
    SiteJobNoticeSettings.objects.create(
        site=site,
        page_size=page_size,
        default_sort=default_sort,
        archive_visibility=archive_visibility,
        timezone=tz_name,
        public_list_path="/jobs",
        public_aggregation_eligible=aggregation_eligible,
    )
    return site


def _make_category(site: Site, slug: str, name: str, *, position: int = 10, is_active: bool = True):
    return Category.objects.create(
        site=site,
        kind=Category.Kind.JOBS,
        code=f"JOB_{site.code}_{slug.upper().replace('-', '_')}"[:64],
        name=name,
        slug=slug,
        position=position,
        is_active=is_active,
    )


def _make_vacancy(
    site: Site,
    org: OrganizationUnit,
    *,
    ref: str,
    title: str,
    slug: str,
    status: str = VacancyStatus.PUBLISHED,
    summary: str = "",
    description: str = "",
    requirements: str = "",
    employment_type: str = VacancyEmploymentType.FULL_TIME,
    workplace_mode: str = VacancyWorkplaceMode.ON_SITE,
    opens_at=None,
    closes_at=None,
    published_at=None,
    scheduled_publish_at=None,
    categories=(),
):
    now = datetime.now(dt_timezone.utc)
    pub_ts = published_at
    if pub_ts is None and status in (
        VacancyStatus.PUBLISHED,
        VacancyStatus.CLOSED,
        VacancyStatus.CANCELLED,
        VacancyStatus.ARCHIVED,
    ):
        pub_ts = now - timedelta(days=1)
    vacancy = Vacancy.objects.create(
        site=site,
        organization=org,
        reference_number=ref,
        title=title,
        slug=slug,
        summary=summary or f"Summary for {title}",
        description=description or f"<p>Description for {title}</p>",
        requirements=requirements or "<p>Relevant degree</p>",
        employment_type=employment_type,
        workplace_mode=workplace_mode,
        opens_at=opens_at,
        closes_at=closes_at,
        published_at=pub_ts,
        scheduled_publish_at=scheduled_publish_at,
        status=status,
    )
    if categories:
        vacancy.categories.set(categories)
    return vacancy


def test_ac01_ac05_college_site_lists_only_own_organization_subtree_and_blocks_param_bypass(
    owner, settings
):
    """AC01 & AC05: College Site strictly enforces its Organization subtree and rejects query-param bypasses."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    dept_type, _ = OrganizationType.objects.get_or_create(
        code="DEPARTMENT", defaults={"name": "Department"}
    )
    college_type = OrganizationType.objects.get(code="COLLEGE")

    dept_a1 = OrganizationUnit.objects.create(
        code="P8-DEPT-A1", name="Department of Software Engineering", organization_type=dept_type, parent=owner
    )
    dept_a2 = OrganizationUnit.objects.create(
        code="P8-DEPT-A2", name="Department of Information Systems", organization_type=dept_type, parent=owner
    )
    college_b_org = OrganizationUnit.objects.create(
        code="P8-COL-B", name="College of Business", organization_type=college_type, parent=owner.parent
    )
    dept_b1 = OrganizationUnit.objects.create(
        code="P8-DEPT-B1", name="Department of Accounting", organization_type=dept_type, parent=college_b_org
    )

    site_a = _setup_public_site(owner, code="P8-COLA", host="p8-cola.uog.test")
    site_b = _setup_public_site(college_b_org, code="P8-COLB", host="p8-colb.uog.test")

    now = datetime.now(dt_timezone.utc)
    v_a_root = _make_vacancy(
        site_a, owner, ref="UOG-P8-A0", title="College Dean Assistant", slug="college-dean-assistant",
        closes_at=now + timedelta(days=10),
    )
    v_a_d1 = _make_vacancy(
        site_a, dept_a1, ref="UOG-P8-A1", title="Software Systems Lecturer", slug="software-systems-lecturer",
        closes_at=now + timedelta(days=12),
    )
    v_a_d2 = _make_vacancy(
        site_a, dept_a2, ref="UOG-P8-A2", title="Database Lab Instructor", slug="database-lab-instructor",
        closes_at=now + timedelta(days=14),
    )
    v_b_d1 = _make_vacancy(
        site_b, dept_b1, ref="UOG-P8-B1", title="Senior Accounting Lecturer", slug="senior-accounting-lecturer",
        closes_at=now + timedelta(days=10),
    )

    anon = Client()
    resp = anon.get("/api/v1/site-context/jobs/", HTTP_HOST="p8-cola.uog.test")
    assert resp.status_code == 200, resp.content
    body = resp.json()
    ids = {row["id"] for row in body["results"]}
    assert ids == {str(v_a_root.pk), str(v_a_d1.pk), str(v_a_d2.pk)}
    assert str(v_b_d1.pk) not in ids
    org_ids = {org["id"] for org in body["organizations"]}
    assert org_ids == {owner.pk, dept_a1.pk, dept_a2.pk}
    assert college_b_org.pk not in org_ids and dept_b1.pk not in org_ids

    # Filtering by College A root org includes its subtree; filtering by Dept A1 narrows to Dept A1 only.
    by_root = anon.get(f"/api/v1/site-context/jobs/?organization={owner.pk}", HTTP_HOST="p8-cola.uog.test").json()
    assert {row["id"] for row in by_root["results"]} == {str(v_a_root.pk), str(v_a_d1.pk), str(v_a_d2.pk)}
    by_dept = anon.get(f"/api/v1/site-context/jobs/?organization={dept_a1.pk}", HTTP_HOST="p8-cola.uog.test").json()
    assert [row["id"] for row in by_dept["results"]] == [str(v_a_d1.pk)]

    # AC05: Attempts to bypass Site scope via query parameters are rejected or ignored.
    for bypass_qs in (
        f"?organization={college_b_org.pk}",
        f"?organization={dept_b1.pk}",
        "?organization=P8-DEPT-B1",
    ):
        bypass = anon.get(f"/api/v1/site-context/jobs/{bypass_qs}", HTTP_HOST="p8-cola.uog.test")
        assert bypass.status_code == 200
        assert bypass.json()["count"] == 0
        assert bypass.json()["results"] == []

    # Spoofed site/site_id query parameters are completely ignored (still strictly Site A).
    spoof = anon.get(
        f"/api/v1/site-context/jobs/?site={site_b.pk}&site_id={site_b.pk}&include_drafts=true",
        HTTP_HOST="p8-cola.uog.test",
    ).json()
    assert {row["id"] for row in spoof["results"]} == {str(v_a_root.pk), str(v_a_d1.pk), str(v_a_d2.pk)}
    assert str(v_b_d1.pk) not in {row["id"] for row in spoof["results"]}


def test_ac02_university_main_aggregates_eligible_sites_without_duplicates(owner, settings):
    """AC02: University Main aggregates published eligible vacancies without duplicates, excluding ineligible Sites."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    university = owner.parent
    assert university is not None
    college_type = OrganizationType.objects.get(code="COLLEGE")
    dept_type, _ = OrganizationType.objects.get_or_create(
        code="DEPARTMENT", defaults={"name": "Department"}
    )

    central_hr = OrganizationUnit.objects.create(
        code="P8-CENTRAL-HR", name="Central HR Directorate", organization_type=dept_type, parent=university
    )
    ineligible_org = OrganizationUnit.objects.create(
        code="P8-INELIG-COL", name="Ineligible College", organization_type=college_type, parent=university
    )
    disabled_org = OrganizationUnit.objects.create(
        code="P8-DIS-COL", name="Disabled Module College", organization_type=college_type, parent=university
    )

    main_site = _setup_public_site(
        university, code="P8-MAIN", host="p8-main.uog.test", is_main=True
    )
    eligible_site = _setup_public_site(
        owner, code="P8-ELIG", host="p8-elig.uog.test", aggregation_eligible=True
    )
    ineligible_site = _setup_public_site(
        ineligible_org, code="P8-INELIG", host="p8-inelig.uog.test", aggregation_eligible=False
    )
    disabled_site = _setup_public_site(
        disabled_org, code="P8-DIS", host="p8-dis.uog.test", enable_jobs=False, aggregation_eligible=True
    )

    # Same slug "academic" exists on BOTH Main and Eligible College, plus second category to test M2M dedupe.
    cat_main_acad = _make_category(main_site, "academic", "Academic", position=10)
    cat_main_res = _make_category(main_site, "research", "Research", position=20)
    cat_elig_acad = _make_category(eligible_site, "academic", "Academic", position=10)
    cat_elig_tech = _make_category(eligible_site, "technical", "Technical", position=30)

    now = datetime.now(dt_timezone.utc)
    v_main = _make_vacancy(
        main_site,
        central_hr,
        ref="UOG-MAIN-01",
        title="University HR Policy Lead",
        slug="university-hr-policy-lead",
        closes_at=now + timedelta(days=5),
        categories=[cat_main_acad, cat_main_res],
    )
    v_elig = _make_vacancy(
        eligible_site,
        owner,
        ref="UOG-ELIG-01",
        title="College Informatics Fellow",
        slug="college-informatics-fellow",
        closes_at=now + timedelta(days=7),
        categories=[cat_elig_acad, cat_elig_tech],
    )
    v_elig_draft = _make_vacancy(
        eligible_site,
        owner,
        ref="UOG-ELIG-DRAFT",
        title="Unpublished College Draft",
        slug="unpublished-college-draft",
        status=VacancyStatus.DRAFT,
    )
    v_inelig = _make_vacancy(
        ineligible_site,
        ineligible_org,
        ref="UOG-INELIG-01",
        title="Private College Position",
        slug="private-college-position",
        closes_at=now + timedelta(days=6),
    )
    v_disabled = _make_vacancy(
        disabled_site,
        disabled_org,
        ref="UOG-DIS-01",
        title="Disabled Site Position",
        slug="disabled-site-position",
        closes_at=now + timedelta(days=6),
    )

    anon = Client()
    resp = anon.get("/api/v1/site-context/jobs/", HTTP_HOST="p8-main.uog.test")
    assert resp.status_code == 200, resp.content
    body = resp.json()
    assert body["scope_mode"] == "main_with_eligible_aggregation"

    returned_ids = [row["id"] for row in body["results"]]
    assert len(returned_ids) == len(set(returned_ids)), "Aggregated listing must never contain duplicates"
    assert set(returned_ids) == {str(v_main.pk), str(v_elig.pk)}
    assert str(v_elig_draft.pk) not in returned_ids
    assert str(v_inelig.pk) not in returned_ids
    assert str(v_disabled.pk) not in returned_ids

    # Categories sharing slug "academic" across Main and Eligible College are deduplicated with combined count.
    acad_cats = [c for c in body["categories"] if c["slug"] == "academic"]
    assert len(acad_cats) == 1
    assert acad_cats[0]["vacancy_count"] == 2

    # Filtering by ?category=academic returns BOTH without duplicates.
    by_acad = anon.get("/api/v1/site-context/jobs/?category=academic", HTTP_HOST="p8-main.uog.test").json()
    acad_ids = [row["id"] for row in by_acad["results"]]
    assert len(acad_ids) == 2 and set(acad_ids) == {str(v_main.pk), str(v_elig.pk)}

    # Attempting to filter University Main by ineligible College's org returns 0 results.
    by_inelig = anon.get(
        f"/api/v1/site-context/jobs/?organization={ineligible_org.pk}",
        HTTP_HOST="p8-main.uog.test",
    ).json()
    assert by_inelig["count"] == 0


def test_ac03_ac04_search_and_combined_filters_category_employment_status_organization(owner, settings):
    """AC03 & AC04: Server-side search and combined category/employment_type/status/organization filters."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    dept_type, _ = OrganizationType.objects.get_or_create(
        code="DEPARTMENT", defaults={"name": "Department"}
    )
    dept_cs = OrganizationUnit.objects.create(
        code="P8-CS", name="Computer Science", organization_type=dept_type, parent=owner
    )
    dept_stat = OrganizationUnit.objects.create(
        code="P8-STAT", name="Statistics", organization_type=dept_type, parent=owner
    )

    site = _setup_public_site(
        owner,
        code="P8-FILT",
        host="p8-filt.uog.test",
        archive_visibility=JobNoticeArchiveVisibility.SHOW_CLOSED,
    )
    cat_acad = _make_category(site, "academic", "Academic", position=10)
    cat_tech = _make_category(site, "technical", "Technical", position=20)

    now = datetime.now(dt_timezone.utc)
    v_open_cs = _make_vacancy(
        site,
        dept_cs,
        ref="UOG-CS-OPEN-01",
        title="Distributed Systems Professor",
        slug="distributed-systems-professor",
        description="<p>Research in Kubernetes and cloud orchestration.</p>",
        employment_type=VacancyEmploymentType.FULL_TIME,
        workplace_mode=VacancyWorkplaceMode.HYBRID,
        opens_at=now - timedelta(days=2),
        closes_at=now + timedelta(days=10),
        categories=[cat_acad],
    )
    v_upcoming_cs = _make_vacancy(
        site,
        dept_cs,
        ref="UOG-CS-UP-02",
        title="Network Security Specialist",
        slug="network-security-specialist",
        employment_type=VacancyEmploymentType.CONTRACT,
        workplace_mode=VacancyWorkplaceMode.REMOTE,
        opens_at=now + timedelta(days=3),
        closes_at=now + timedelta(days=20),
        categories=[cat_tech],
    )
    v_closed_stat = _make_vacancy(
        site,
        dept_stat,
        ref="UOG-STAT-CL-03",
        title="Biostatistics Research Associate",
        slug="biostatistics-research-associate",
        employment_type=VacancyEmploymentType.FULL_TIME,
        workplace_mode=VacancyWorkplaceMode.ON_SITE,
        opens_at=now - timedelta(days=20),
        closes_at=now - timedelta(days=1),
        categories=[cat_acad],
    )

    anon = Client()
    # AC03: Search by title, reference, and keyword in description (via search= and q=)
    assert [r["id"] for r in anon.get("/api/v1/site-context/jobs/?search=Distributed", HTTP_HOST="p8-filt.uog.test").json()["results"]] == [str(v_open_cs.pk)]
    assert [r["id"] for r in anon.get("/api/v1/site-context/jobs/?search=UOG-CS-UP-02", HTTP_HOST="p8-filt.uog.test").json()["results"]] == [str(v_upcoming_cs.pk)]
    assert [r["id"] for r in anon.get("/api/v1/site-context/jobs/?q=Kubernetes", HTTP_HOST="p8-filt.uog.test").json()["results"]] == [str(v_open_cs.pk)]

    # Status counts & status tabs (OPEN / UPCOMING / CLOSED)
    all_resp = anon.get("/api/v1/site-context/jobs/", HTTP_HOST="p8-filt.uog.test").json()
    assert all_resp["status_counts"] == {"all": 3, "open": 1, "upcoming": 1, "closed": 1}

    assert [r["id"] for r in anon.get("/api/v1/site-context/jobs/?status=OPEN", HTTP_HOST="p8-filt.uog.test").json()["results"]] == [str(v_open_cs.pk)]
    assert [r["id"] for r in anon.get("/api/v1/site-context/jobs/?status=UPCOMING", HTTP_HOST="p8-filt.uog.test").json()["results"]] == [str(v_upcoming_cs.pk)]
    assert [r["id"] for r in anon.get("/api/v1/site-context/jobs/?status=CLOSED", HTTP_HOST="p8-filt.uog.test").json()["results"]] == [str(v_closed_stat.pk)]

    # AC04: Combine category + employment_type + status + organization + search
    combo = anon.get(
        f"/api/v1/site-context/jobs/?category=academic&employment_type=FULL_TIME&status=OPEN&organization={dept_cs.pk}&search=Professor",
        HTTP_HOST="p8-filt.uog.test",
    ).json()
    assert combo["count"] == 1
    assert combo["results"][0]["id"] == str(v_open_cs.pk)

    # Non-matching combination yields clean 0 results
    no_match = anon.get(
        f"/api/v1/site-context/jobs/?category=academic&employment_type=CONTRACT&organization={dept_cs.pk}",
        HTTP_HOST="p8-filt.uog.test",
    ).json()
    assert no_match["count"] == 0
    assert no_match["results"] == []

    # Archive visibility policy HIDE_CLOSED hides closed vacancies even when ?status=CLOSED is requested
    SiteJobNoticeSettings.objects.filter(site=site).update(
        archive_visibility=JobNoticeArchiveVisibility.HIDE_CLOSED
    )
    from apps.sites.jobs import invalidate_job_notice_cache
    invalidate_job_notice_cache(site.pk)
    hidden = anon.get("/api/v1/site-context/jobs/?status=CLOSED", HTTP_HOST="p8-filt.uog.test").json()
    assert hidden["count"] == 0
    assert hidden["status_counts"]["closed"] == 0


def test_ac06_deadlines_and_statuses_use_configured_timezone(owner, settings):
    """AC06: Public listing and detail format deadlines and derive statuses using the configured Site timezone."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = _setup_public_site(
        owner,
        code="P8-TZ",
        host="p8-tz.uog.test",
        tz_name="Africa/Nairobi",
    )
    closes_utc = datetime.now(dt_timezone.utc).replace(
        hour=14, minute=0, second=0, microsecond=0
    ) + timedelta(days=5)
    vacancy = _make_vacancy(
        site,
        owner,
        ref="UOG-TZ-01",
        title="Timezone Verified Position",
        slug="timezone-verified-position",
        closes_at=closes_utc,
    )

    anon = Client()
    listing = anon.get("/api/v1/site-context/jobs/", HTTP_HOST="p8-tz.uog.test")
    assert listing.status_code == 200
    body = listing.json()
    assert body["timezone"] == "Africa/Nairobi"
    item = body["results"][0]
    assert item["id"] == str(vacancy.pk)
    assert item["effective_timezone"] == "Africa/Nairobi"
    # 14:00 UTC == 17:00 EAT in Africa/Nairobi
    assert "17:00" in item["closes_at_display"]
    assert "Africa/Nairobi" in item["closes_at_display"]
    assert item["application_status"] == "OPEN"


def test_ac07_pagination_and_sort_are_stable_across_identical_requests(owner, settings):
    """AC07: Server-side pagination and sorting are deterministic across repeated identical requests."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = _setup_public_site(owner, code="P8-PAGE", host="p8-page.uog.test", page_size=5)

    # Create 7 vacancies with intentional timestamp ties to verify deterministic ID tie-breaking.
    base_close = datetime.now(dt_timezone.utc) + timedelta(days=15)
    base_pub = datetime.now(dt_timezone.utc) - timedelta(days=1)
    created_ids = set()
    titles = [
        "Alpha Analyst",
        "Bravo Biologist",
        "Charlie Chemist",
        "Delta Designer",
        "Echo Engineer",
        "Foxtrot Fellow",
        "Golf Geologist",
    ]
    for idx, title in enumerate(titles):
        v = _make_vacancy(
            site,
            owner,
            ref=f"UOG-PG-{idx + 1:02d}",
            title=title,
            slug=f"pg-vacancy-{idx + 1}",
            closes_at=base_close if idx < 4 else base_close + timedelta(days=idx),
            published_at=base_pub,
        )
        created_ids.add(str(v.pk))

    anon = Client()
    for sort_key in JobNoticeSort.values:
        first_pass = []
        second_pass = []
        for page_num in (1, 2, 3):
            r1 = anon.get(
                f"/api/v1/site-context/jobs/?sort={sort_key}&page={page_num}&page_size=3",
                HTTP_HOST="p8-page.uog.test",
            )
            r2 = anon.get(
                f"/api/v1/site-context/jobs/?sort={sort_key}&page={page_num}&page_size=3",
                HTTP_HOST="p8-page.uog.test",
            )
            assert r1.status_code == 200 and r2.status_code == 200
            d1, d2 = r1.json(), r2.json()
            assert d1["sort"] == sort_key
            assert d1["page"] == page_num
            assert d1["page_size"] == 3
            assert d1["total_pages"] == 3
            assert [row["id"] for row in d1["results"]] == [row["id"] for row in d2["results"]]
            first_pass.extend(row["id"] for row in d1["results"])
            second_pass.extend(row["id"] for row in d2["results"])

        assert first_pass == second_pass
        assert len(first_pass) == len(set(first_pass)) == 7
        assert set(first_pass) == created_ids

    # Verify TITLE_ASC ordering specifically
    alpha_resp = anon.get(
        "/api/v1/site-context/jobs/?sort=TITLE_ASC&page=1&page_size=10",
        HTTP_HOST="p8-page.uog.test",
    ).json()
    assert [row["title"] for row in alpha_resp["results"]] == titles


def test_ac08_draft_scheduled_archived_vacancies_and_private_notices_never_leak(owner, settings):
    """AC08: Draft, future-scheduled, and archived vacancies never appear in active results or search."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = _setup_public_site(owner, code="P8-PRIV", host="p8-priv.uog.test")
    now = datetime.now(dt_timezone.utc)

    v_pub = _make_vacancy(
        site,
        owner,
        ref="UOG-PRV-PUB",
        title="Published Public Lecturer",
        slug="published-public-lecturer",
        closes_at=now + timedelta(days=10),
    )
    _make_vacancy(
        site,
        owner,
        ref="UOG-PRV-DRF",
        title="Secret Draft Director",
        slug="secret-draft-director",
        status=VacancyStatus.DRAFT,
    )
    _make_vacancy(
        site,
        owner,
        ref="UOG-PRV-SCH",
        title="Future Scheduled Dean",
        slug="future-scheduled-dean",
        status=VacancyStatus.PUBLISHED,
        scheduled_publish_at=now + timedelta(days=2),
        closes_at=now + timedelta(days=15),
    )
    _make_vacancy(
        site,
        owner,
        ref="UOG-PRV-ARC",
        title="Archived Historical Officer",
        slug="archived-historical-officer",
        status=VacancyStatus.ARCHIVED,
    )

    # Create a DRAFT follow-up notice with a unique secret keyword on the published vacancy.
    VacancyNotice.objects.create(
        site=site,
        vacancy=v_pub,
        title="Internal Draft Shortlist",
        category=VacancyNoticeCategory.SHORTLIST,
        body="<p>CONFIDENTIAL-DRAFT-TOKEN-991</p>",
        status=VacancyNoticeStatus.DRAFT,
    )

    anon = Client()
    active = anon.get("/api/v1/site-context/jobs/", HTTP_HOST="p8-priv.uog.test").json()
    assert active["count"] == 1
    assert [r["id"] for r in active["results"]] == [str(v_pub.pk)]
    assert active["results"][0]["notices"] == []

    # Explicit status=DRAFT or status=ARCHIVED returns 0 results in active view
    assert anon.get("/api/v1/site-context/jobs/?status=DRAFT", HTTP_HOST="p8-priv.uog.test").json()["count"] == 0
    assert anon.get("/api/v1/site-context/jobs/?status=ARCHIVED", HTTP_HOST="p8-priv.uog.test").json()["count"] == 0

    # Searching for draft/scheduled/archived titles or draft notice token never matches
    for secret in ("Secret Draft", "Future Scheduled", "Archived Historical", "CONFIDENTIAL-DRAFT-TOKEN-991"):
        res = anon.get(f"/api/v1/site-context/jobs/?search={secret}", HTTP_HOST="p8-priv.uog.test").json()
        assert res["count"] == 0, f"Leaked secret search term: {secret}"
