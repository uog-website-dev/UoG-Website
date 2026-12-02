"""P0-JOB-010: Alphabetical All/A–Z/Other vacancy browsing with combined filters, URL state and reference independence."""
from datetime import datetime, timedelta, timezone as dt_timezone

import pytest
from django.test import Client

from apps.cms.job_vacancy_alphabet import (
    OTHER_LETTER,
    normalize_vacancy_title_sort_key,
    parse_vacancy_letter,
    vacancy_title_keys,
    vacancy_title_letter,
)
from apps.cms.job_vacancy_models import Vacancy, VacancyEmploymentType, VacancyStatus
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.configuration import default_configuration
from apps.sites.models import Module, Site, SiteDomain, SiteJobNoticeSettings
from apps.sites.models.job_notice_settings import JobNoticeArchiveVisibility, JobNoticeSort
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import enable_module_for_site
from tests.test_site_appearance_api import owner  # noqa: F401

pytestmark = pytest.mark.django_db


def _setup_site(org, *, code: str, host: str, page_size: int = 20):
    site = Site.objects.create(
        code=code,
        name=f"{code} Site",
        organization_unit=org,
        default_language="en",
        configuration=default_configuration("en"),
    )
    activate_site(site.pk)
    SiteDomain.objects.create(site=site, hostname=host, is_primary=True, status="ACTIVE")
    enable_module_for_site(site.pk, Module.objects.get(code="JOB_NOTICE_BOARD").pk)
    SiteJobNoticeSettings.objects.create(
        site=site,
        page_size=page_size,
        default_sort=JobNoticeSort.TITLE_ASC,
        archive_visibility=JobNoticeArchiveVisibility.SHOW_CLOSED,
        timezone="Africa/Addis_Ababa",
        public_list_path="/jobs",
    )
    return site


def _make_vacancy(
    site: Site,
    org: OrganizationUnit,
    *,
    ref: str,
    title: str,
    slug: str,
    employment_type: str = VacancyEmploymentType.FULL_TIME,
    closes_days: int = 10,
):
    now = datetime.now(dt_timezone.utc)
    return Vacancy.objects.create(
        site=site,
        organization=org,
        reference_number=ref,
        title=title,
        slug=slug,
        summary=f"Summary for {title}",
        description=f"<p>Description for {title}</p>",
        employment_type=employment_type,
        opens_at=now - timedelta(days=1),
        closes_at=now + timedelta(days=closes_days),
        status=VacancyStatus.PUBLISHED,
        published_at=now - timedelta(days=1),
    )


def test_title_alphabet_helpers_normalize_unicode_and_other_grouping():
    """AC05 helper contract: Latin initials map to A–Z; non-Latin/numeral/symbol map to Other."""
    assert vacancy_title_letter("Assistant Professor") == "A"
    assert vacancy_title_letter("  *** Biology Lead") == "B"
    assert vacancy_title_keys("Cloud Engineer")[0] == normalize_vacancy_title_sort_key("Cloud Engineer")
    # Amharic / non-Latin initial -> Other (blank letter)
    assert vacancy_title_letter("አዲስ ሪሰርች ፖስት") == ""
    # Numeral leading -> Other
    assert vacancy_title_letter("7th Framework Research Fellow") == ""
    # Leading junk stripped before letter detection (# removed → H)
    assert vacancy_title_letter("#Hashtag Role") == "H"
    assert vacancy_title_letter("---Data Scientist") == "D"
    assert parse_vacancy_letter("a") == "A"
    assert parse_vacancy_letter("OTHER") == OTHER_LETTER
    assert parse_vacancy_letter("#") == OTHER_LETTER
    assert parse_vacancy_letter("all") is None
    assert parse_vacancy_letter("1") is None


def test_ac01_ac02_ac05_letter_filter_all_other_and_combined_filters(owner, settings):
    """AC01/AC02/AC05: A filters A-titles; All removes restriction; Other holds non-Latin; filters combine."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    dept_type, _ = OrganizationType.objects.get_or_create(
        code="DEPARTMENT", defaults={"name": "Department"}
    )
    dept_cs = OrganizationUnit.objects.create(
        code="P10-CS", name="Computer Science", organization_type=dept_type, parent=owner
    )
    dept_stat = OrganizationUnit.objects.create(
        code="P10-STAT", name="Statistics", organization_type=dept_type, parent=owner
    )
    site = _setup_site(owner, code="P10-AZ", host="p10-az.uog.test")

    v_a = _make_vacancy(
        site, dept_cs, ref="UOG-AZ-A1", title="Assistant Lecturer of Algorithms", slug="assistant-lecturer-algorithms"
    )
    v_b = _make_vacancy(
        site, dept_cs, ref="UOG-AZ-B1", title="Backend Platform Engineer", slug="backend-platform-engineer",
        employment_type=VacancyEmploymentType.CONTRACT,
    )
    v_am = _make_vacancy(
        site, dept_stat, ref="UOG-AZ-AM", title="አዲስ ባዮስታትስቲክስ ሪሰርቸር", slug="amharic-biostatistics-researcher"
    )
    v_num = _make_vacancy(
        site, dept_stat, ref="UOG-AZ-NUM", title="3D Visualization Specialist", slug="three-d-visualization-specialist"
    )

    # Denormalized keys persisted on save
    v_a.refresh_from_db()
    assert v_a.title_letter == "A"
    v_am.refresh_from_db()
    assert v_am.title_letter == ""
    v_num.refresh_from_db()
    assert v_num.title_letter == ""

    anon = Client()
    all_resp = anon.get("/api/v1/site-context/jobs/", HTTP_HOST="p10-az.uog.test")
    assert all_resp.status_code == 200, all_resp.content
    body = all_resp.json()
    assert body["letter"] is None
    assert body["count"] == 4
    letters = {row["value"]: row for row in body["letter_counts"]}
    assert letters["A"]["available"] is True and letters["A"]["count"] == 1
    assert letters["B"]["available"] is True and letters["B"]["count"] == 1
    assert letters["Z"]["available"] is False and letters["Z"]["count"] == 0
    assert letters["OTHER"]["available"] is True and letters["OTHER"]["count"] == 2

    # AC01: Selecting A displays only A titles
    only_a = anon.get("/api/v1/site-context/jobs/?letter=A", HTTP_HOST="p10-az.uog.test").json()
    assert only_a["letter"] == "A"
    assert [row["id"] for row in only_a["results"]] == [str(v_a.pk)]
    assert only_a["sort"] == JobNoticeSort.TITLE_ASC

    # AC01: All removes letter restriction
    all_again = anon.get("/api/v1/site-context/jobs/?letter=all", HTTP_HOST="p10-az.uog.test").json()
    assert all_again["letter"] is None
    assert all_again["count"] == 4

    # AC05: Other grouping holds non-Latin and numeral-leading titles
    other = anon.get("/api/v1/site-context/jobs/?letter=OTHER", HTTP_HOST="p10-az.uog.test").json()
    assert other["letter"] == "OTHER"
    assert {row["id"] for row in other["results"]} == {str(v_am.pk), str(v_num.pk)}

    # Non-Latin titles remain discoverable via All and keyword search
    search_am = anon.get(
        "/api/v1/site-context/jobs/?search=%E1%8A%A0%E1%8B%B2%E1%88%B5",
        HTTP_HOST="p10-az.uog.test",
    ).json()
    assert str(v_am.pk) in {row["id"] for row in search_am["results"]}

    # AC02: Letter combines with employment_type + organization
    combo = anon.get(
        f"/api/v1/site-context/jobs/?letter=B&employment_type=CONTRACT&organization={dept_cs.pk}",
        HTTP_HOST="p10-az.uog.test",
    ).json()
    assert [row["id"] for row in combo["results"]] == [str(v_b.pk)]

    # Empty Z letter state
    empty_z = anon.get("/api/v1/site-context/jobs/?letter=Z", HTTP_HOST="p10-az.uog.test").json()
    assert empty_z["count"] == 0
    assert empty_z["results"] == []


def test_ac03_ac04_ac06_url_letter_state_pagination_reset_and_reference_search_independence(
    owner, settings
):
    """AC03/AC04/AC06: Letter persists in response metadata; page resets; reference search bypasses letter."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = _setup_site(owner, code="P10-PG", host="p10-pg.uog.test", page_size=5)

    titles = [
        ("Alpha Analyst", "UOG-PG-A1", "alpha-analyst"),
        ("Alpine Architect", "UOG-PG-A2", "alpine-architect"),
        ("Amber Auditor", "UOG-PG-A3", "amber-auditor"),
        ("Anchor Advisor", "UOG-PG-A4", "anchor-advisor"),
        ("Apex Associate", "UOG-PG-A5", "apex-associate"),
        ("Azure Assistant", "UOG-PG-A6", "azure-assistant"),
        ("Backend Builder", "UOG-PG-B1", "backend-builder"),
    ]
    created = {}
    for title, ref, slug in titles:
        created[ref] = _make_vacancy(site, owner, ref=ref, title=title, slug=slug)

    anon = Client()
    # AC03: letter appears in response (shareable URL state is client-side; server echoes letter)
    page1 = anon.get(
        "/api/v1/site-context/jobs/?letter=A&page=1&page_size=5",
        HTTP_HOST="p10-pg.uog.test",
    ).json()
    assert page1["letter"] == "A"
    assert page1["page"] == 1
    assert page1["count"] == 6
    assert page1["total_pages"] == 2
    assert all(row["title"].startswith("A") for row in page1["results"])

    page2 = anon.get(
        "/api/v1/site-context/jobs/?letter=A&page=2&page_size=5",
        HTTP_HOST="p10-pg.uog.test",
    ).json()
    assert page2["page"] == 2
    assert len(page2["results"]) == 1

    # AC04: Changing letter (server-side) returns page 1 results for the new letter —
    # clients must reset page; requesting letter=B&page=2 with only 1 B result yields empty/last page.
    letter_b = anon.get(
        "/api/v1/site-context/jobs/?letter=B&page=1&page_size=5",
        HTTP_HOST="p10-pg.uog.test",
    ).json()
    assert letter_b["letter"] == "B"
    assert letter_b["page"] == 1
    assert [row["id"] for row in letter_b["results"]] == [str(created["UOG-PG-B1"].pk)]

    # AC06: Reference-number search finds Backend Builder even when letter=A is selected
    ref_hit = anon.get(
        "/api/v1/site-context/jobs/?letter=A&search=UOG-PG-B1",
        HTTP_HOST="p10-pg.uog.test",
    ).json()
    assert str(created["UOG-PG-B1"].pk) in {row["id"] for row in ref_hit["results"]}
    # Title-only search still respects letter
    title_only = anon.get(
        "/api/v1/site-context/jobs/?letter=A&search=Backend",
        HTTP_HOST="p10-pg.uog.test",
    ).json()
    assert str(created["UOG-PG-B1"].pk) not in {row["id"] for row in title_only["results"]}


def test_ac07_letter_and_spoofed_params_never_bypass_site_scope(owner, settings):
    """AC07: Letter/filter/query parameters cannot expose out-of-scope vacancies."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    university = owner.parent
    college_type = OrganizationType.objects.get(code="COLLEGE")
    other_org = OrganizationUnit.objects.create(
        code="P10-OTHER", name="Other College", organization_type=college_type, parent=university
    )
    site_a = _setup_site(owner, code="P10-A", host="p10-a.uog.test")
    site_b = _setup_site(other_org, code="P10-B", host="p10-b.uog.test")

    v_a = _make_vacancy(
        site_a, owner, ref="UOG-P10-A", title="Analytics Lead", slug="analytics-lead-a"
    )
    v_b = _make_vacancy(
        site_b, other_org, ref="UOG-P10-B", title="Analytics Lead Sibling", slug="analytics-lead-b"
    )

    anon = Client()
    # site=/site_id=/include_drafts= are ignored; Host-resolved Site A scope still applies with letter.
    scoped = anon.get(
        f"/api/v1/site-context/jobs/?letter=A&search=Analytics&site={site_b.pk}&site_id={site_b.pk}&include_drafts=true",
        HTTP_HOST="p10-a.uog.test",
    ).json()
    ids = {row["id"] for row in scoped["results"]}
    assert str(v_a.pk) in ids
    assert str(v_b.pk) not in ids
    assert scoped["count"] == 1

    # Out-of-scope organization filter intersects to empty and never leaks sibling-site vacancies.
    bypass = anon.get(
        f"/api/v1/site-context/jobs/?letter=A&organization={other_org.pk}",
        HTTP_HOST="p10-a.uog.test",
    ).json()
    assert bypass["count"] == 0
    assert bypass["results"] == []
    assert str(v_b.pk) not in {row["id"] for row in bypass["results"]}
