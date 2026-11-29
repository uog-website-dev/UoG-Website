"""P0-STAFF-014 release gate: University Main + pilot college Staff Directory workflow."""
from __future__ import annotations

import time

import pytest
from django.core.management import call_command
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.cms.staff_affiliation_models import (
    StaffAffiliation,
    StaffAffiliationType,
    StaffAffiliationVisibility,
)
from apps.cms.staff_profile_models import (
    StaffProfile,
    StaffProfileCategory,
    StaffProfileStatus,
)
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.models import Module, Site
from apps.sites.models.staff_directory_settings import SiteStaffDirectorySettings
from apps.sites.services.modules import enable_module_for_site
from tests.test_site_appearance_api import owner, _site_admin_client  # noqa: F401

from .test_staff_affiliations import _affiliate, _create_profile, _enable_staff, _host, _publish
from .test_staff_leadership import _assign
from .test_staff_profile_media import _ready_image

pytestmark = pytest.mark.django_db


def _update_profile(client, site, profile_id, etag, payload):
    response = client.patch(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/",
        payload,
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert response.status_code == 200, response.content
    return response


def test_staff_release_pilot_main_and_college_workflow(client, oidc, owner, settings):
    """Release acceptance for the representative Staff Directory pilot."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    root = owner.parent
    college_type = OrganizationType.objects.get(code="COLLEGE")
    college_b = OrganizationUnit.objects.create(
        code="STAFF-PILOT-COL-B",
        name="Pilot College B",
        parent=root,
        organization_type=college_type,
    )
    dept_a = OrganizationUnit.objects.create(
        code="STAFF-PILOT-DEPT-A",
        name="Computing Department",
        parent=owner,
        organization_type=OrganizationType.objects.get(code="DEPARTMENT"),
    )
    dept_b = OrganizationUnit.objects.create(
        code="STAFF-PILOT-DEPT-B",
        name="Mathematics Department",
        parent=college_b,
        organization_type=OrganizationType.objects.get(code="DEPARTMENT"),
    )
    research_type, _ = OrganizationType.objects.get_or_create(
        code="RESEARCH_CENTER", defaults={"name": "Research Center"},
    )
    research_center = OrganizationUnit.objects.create(
        code="STAFF-PILOT-RC",
        name="AI Research Center",
        parent=root,
        organization_type=research_type,
    )

    main = Site.objects.create(code="STAFF-PILOT-MAIN", name="University Main", organization_unit=root, is_main=True)
    college = Site.objects.create(code="STAFF-PILOT-A", name="Pilot College", organization_unit=owner)
    other = Site.objects.create(code="STAFF-PILOT-B", name="Pilot College B Site", organization_unit=college_b)
    research = Site.objects.create(code="STAFF-PILOT-R", name="Research Center Site", organization_unit=research_center)

    for site in (main, college, other, research):
        _enable_staff(site)
    menus_module, _ = Module.objects.get_or_create(
        code="MENUS",
        defaults={"name": "Navigation Menus", "category": "navigation"},
    )
    enable_module_for_site(main.pk, menus_module.pk)
    enable_module_for_site(college.pk, menus_module.pk)
    _host(main, "staff-pilot-main.uog.edu.et")
    _host(college, "staff-pilot-college.uog.edu.et")
    _host(other, "staff-pilot-other.uog.edu.et")
    _host(research, "staff-pilot-research.uog.edu.et")
    for site in (college, other, research):
        SiteStaffDirectorySettings.objects.update_or_create(
            site=site, defaults={"public_aggregation_eligible": True},
        )

    college_admin = _site_admin_client(client, oidc, college)
    ada_photo = _ready_image(college, college_admin)
    ada = _create_profile(
        client,
        college,
        slug="pilot-ada",
        full_name="Ada Lovelace",
        display_name="Dr. Ada Lovelace",
        category="FACULTY",
        professional_title="Professor of Computing",
    )
    ada_id = ada.json()["id"]
    ada_saved = _update_profile(
        client,
        college,
        ada_id,
        ada["ETag"],
        {
            "photo_asset": str(ada_photo.pk),
            "photo_alt_text": "Ada portrait",
            "institutional_email": "ada.private@uog.edu.et",
            "office_location": "Innovation Complex 201",
            "professional_website": "https://uog.edu.et/ada",
            "contact_visibility": {
                "photo": True,
                "institutional_email": False,
                "office_phone": False,
                "office_location": True,
                "professional_website": True,
                "approved_external_links": True,
            },
            "biography": "<p>Leads the symbolic systems programme.</p>",
            "responsibilities": "<p>Oversees the pilot college research track.</p>",
            "orcid": "0000-0002-1825-0097",
            "google_scholar_url": "https://scholar.google.com/citations?user=PILOTADA",
            "research_url": "https://research.uog.edu.et/ada",
        },
    )
    ada_qual = client.post(
        f"/api/v1/sites/{college.pk}/staff-profiles/{ada_id}/qualifications/",
        {"degree": "PhD", "field": "Computing", "institution": "UoG", "year_completed": 1843},
        content_type="application/json",
    )
    assert ada_qual.status_code == 201, ada_qual.content
    ada_keywords = client.put(
        f"/api/v1/sites/{college.pk}/staff-profiles/{ada_id}/research-keywords/",
        {"keywords": ["Symbolic Logic", "Analytical Engines"]},
        content_type="application/json",
    )
    assert ada_keywords.status_code == 200, ada_keywords.content
    ada_pub = client.post(
        f"/api/v1/sites/{college.pk}/staff-profiles/{ada_id}/publications/",
        {
            "title": "Notes on the Analytical Engine",
            "authors": "Ada Lovelace",
            "year": 1843,
            "venue": "Scientific Memoirs",
            "doi": "10.5555/analytical-engine",
            "publication_type": "JOURNAL",
            "url": "https://example.edu/analytical-engine",
        },
        content_type="application/json",
    )
    assert ada_pub.status_code == 201, ada_pub.content
    ada_aff_primary = _affiliate(client, college, ada_id, dept_a.pk, is_primary=True, rank="Professor", visibility="PUBLIC")
    assert ada_aff_primary.status_code == 201, ada_aff_primary.content
    ada_aff_joint = _affiliate(
        client, college, ada_id, owner.pk, is_primary=False, affiliation_type="JOINT", position="Faculty", visibility="PUBLIC",
    )
    assert ada_aff_joint.status_code == 201, ada_aff_joint.content
    ada_published = _publish(client, college, ada_id, ada_saved["ETag"])
    ada_updated = _update_profile(
        client,
        college,
        ada_id,
        ada_published["ETag"],
        {"professional_title": "Dean of Computing"},
    )
    ada_lead = _assign(
        client,
        college,
        ada_id,
        organization=owner.pk,
        role="DEAN",
        role_title="Dean",
        is_public=True,
    )
    assert ada_lead.status_code == 201, ada_lead.content

    bob = _create_profile(
        client, college, slug="pilot-bob", full_name="Bob Draft", display_name="Bob Draft", category="ADMINISTRATIVE", professional_title="Registrar",
    )
    bob_id = bob.json()["id"]
    bob_aff = _affiliate(client, college, bob_id, owner.pk, is_primary=True, visibility="PUBLIC")
    assert bob_aff.status_code == 201, bob_aff.content
    bob_published = _publish(client, college, bob_id, bob["ETag"])
    bob_unpublished = client.post(
        f"/api/v1/sites/{college.pk}/staff-profiles/{bob_id}/unpublish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=bob_published["ETag"],
    )
    assert bob_unpublished.status_code == 200, bob_unpublished.content
    bob_archived = client.post(
        f"/api/v1/sites/{college.pk}/staff-profiles/{bob_id}/archive/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=bob_unpublished["ETag"],
    )
    assert bob_archived.status_code == 200, bob_archived.content

    client.defaults.clear()
    other_admin = _site_admin_client(client, oidc, other)
    carol = _create_profile(
        client, other, slug="pilot-carol", full_name="Carol Science", display_name="Carol Science", category="FACULTY", professional_title="Associate Professor",
    )
    carol_id = carol.json()["id"]
    carol_aff = _affiliate(client, other, carol_id, dept_b.pk, is_primary=True, rank="Associate Professor", visibility="PUBLIC")
    assert carol_aff.status_code == 201, carol_aff.content
    carol_published = _publish(client, other, carol_id, carol["ETag"])
    assert carol_published.status_code == 200, carol_published.content

    client.defaults.clear()
    research_admin = _site_admin_client(client, oidc, research)
    rahel = _create_profile(
        client, research, slug="pilot-rahel", full_name="Rahel Tadesse", display_name="Rahel Tadesse", category="RESEARCH", professional_title="Research Director",
    )
    rahel_id = rahel.json()["id"]
    rahel_aff = _affiliate(client, research, rahel_id, research_center.pk, is_primary=True, visibility="PUBLIC")
    assert rahel_aff.status_code == 201, rahel_aff.content
    rahel_published = _publish(client, research, rahel_id, rahel["ETag"])
    assert rahel_published.status_code == 200, rahel_published.content

    client.defaults.clear()
    college_dir = client.get("/api/v1/site-context/staff/?page_size=20", HTTP_HOST="staff-pilot-college.uog.edu.et")
    assert college_dir.status_code == 200, college_dir.content
    college_ids = [row["id"] for row in college_dir.json()["results"]]
    assert college_ids == [ada_id]
    assert bob_id not in college_ids
    assert carol_id not in college_ids
    assert rahel_id not in college_ids

    main_dir = client.get("/api/v1/site-context/staff/?page_size=20", HTTP_HOST="staff-pilot-main.uog.edu.et")
    assert main_dir.status_code == 200, main_dir.content
    main_ids = [row["id"] for row in main_dir.json()["results"]]
    assert main_ids.count(ada_id) == 1
    assert {ada_id, carol_id, rahel_id}.issubset(set(main_ids))
    assert bob_id not in main_ids

    alpha = client.get(
        f"/api/v1/site-context/staff/?letter=A&search=Ada&college={owner.pk}",
        HTTP_HOST="staff-pilot-main.uog.edu.et",
    )
    assert alpha.status_code == 200, alpha.content
    assert [row["id"] for row in alpha.json()["results"]] == [ada_id]

    detail = client.get("/api/v1/site-context/staff/pilot-ada/", HTTP_HOST="staff-pilot-college.uog.edu.et")
    assert detail.status_code == 200, detail.content
    body = detail.json()
    assert body["professional_title"] == "Dean of Computing"
    assert body["qualifications"][0]["degree"] == "PhD"
    assert body["publications"][0]["doi_url"] == "https://doi.org/10.5555/analytical-engine"
    assert "institutional_email" not in body
    assert body["office_location"] == "Innovation Complex 201"

    leadership = client.get("/api/v1/site-context/leadership/", HTTP_HOST="staff-pilot-college.uog.edu.et")
    assert leadership.status_code == 200, leadership.content
    assert leadership.json()["results"][0]["staff_profile"]["slug"] == "pilot-ada"

    widget_staff = client.get("/api/v1/site-context/widgets/?source=staff&limit=5", HTTP_HOST="staff-pilot-college.uog.edu.et")
    assert widget_staff.status_code == 200, widget_staff.content
    assert [row["slug"] for row in widget_staff.json()["results"]] == ["pilot-ada"]
    widget_lead = client.get(
        "/api/v1/site-context/widgets/?source=leadership&limit=5&role=DEAN",
        HTTP_HOST="staff-pilot-college.uog.edu.et",
    )
    assert widget_lead.status_code == 200, widget_lead.content
    assert widget_lead.json()["results"][0]["slug"] == "pilot-ada"

    widget_main_staff = client.get("/api/v1/site-context/widgets/?source=staff&limit=5", HTTP_HOST="staff-pilot-main.uog.edu.et")
    assert widget_main_staff.status_code == 200, widget_main_staff.content
    assert "pilot-ada" in [row["slug"] for row in widget_main_staff.json()["results"]]

    for target_site, target_host in (
        (main, "staff-pilot-main.uog.edu.et"),
        (college, "staff-pilot-college.uog.edu.et"),
    ):
        client.defaults.clear()
        _site_admin_client(client, oidc, target_site)
        created_menu = client.post(
            f"/api/v1/sites/{target_site.pk}/menus/",
            {"name": f"Main Header {target_site.pk}", "location": "header"},
            content_type="application/json",
        )
        assert created_menu.status_code == 201, created_menu.content
        menu_url = f"/api/v1/sites/{target_site.pk}/menus/{created_menu.json()['id']}/"
        menu_etag = client.get(menu_url)["ETag"]
        added_item = client.post(
            menu_url + "items/",
            {"label": "Staff Directory", "item_type": "staff"},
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
        public_menus = client.get("/api/v1/site-context/menus/?location=header", HTTP_HOST=target_host)
        assert public_menus.status_code == 200, public_menus.content
        assert any(item["href"] == "/staff" for item in public_menus.json()["locations"]["header"])

    client.defaults.clear()
    _site_admin_client(client, oidc, other)
    blocked = client.patch(
        f"/api/v1/sites/{other.pk}/staff-profiles/{ada_id}/",
        {"professional_title": "Hijacked"},
        content_type="application/json",
        HTTP_IF_MATCH=ada_updated["ETag"],
    )
    assert blocked.status_code == 404, blocked.content
    hidden = client.get("/api/v1/site-context/staff/pilot-bob/", HTTP_HOST="staff-pilot-college.uog.edu.et")
    assert hidden.status_code == 404, hidden.content


def test_staff_directory_representative_load_performance_smoke(client, owner):
    """Representative-load smoke verifying bounded SQL queries and latency on Main + College."""
    root = owner.parent
    college_type = OrganizationType.objects.get(code="COLLEGE")
    dept_type = OrganizationType.objects.get(code="DEPARTMENT")
    college_b = OrganizationUnit.objects.create(
        code="STAFF-PERF-COL-B",
        name="Perf College B",
        parent=root,
        organization_type=college_type,
    )
    dept_a = OrganizationUnit.objects.create(
        code="STAFF-PERF-DEPT-A",
        name="Perf Department A",
        parent=owner,
        organization_type=dept_type,
    )
    dept_b = OrganizationUnit.objects.create(
        code="STAFF-PERF-DEPT-B",
        name="Perf Department B",
        parent=college_b,
        organization_type=dept_type,
    )
    main_site = Site.objects.create(
        code="STAFF-PERF-MAIN",
        name="Perf Main",
        organization_unit=root,
        is_main=True,
    )
    college_site = Site.objects.create(
        code="STAFF-PERF-COL-A",
        name="Perf College A",
        organization_unit=owner,
    )
    college_b_site = Site.objects.create(
        code="STAFF-PERF-COL-B",
        name="Perf College B",
        organization_unit=college_b,
    )
    for site, domain in (
        (main_site, "staff-perf-main.uog.edu.et"),
        (college_site, "staff-perf-college.uog.edu.et"),
        (college_b_site, "staff-perf-college-b.uog.edu.et"),
    ):
        _host(site, domain)
        _enable_staff(site)
    for site in (college_site, college_b_site):
        SiteStaffDirectorySettings.objects.update_or_create(
            site=site, defaults={"public_aggregation_eligible": True},
        )

    now = timezone.now()
    for index in range(40):
        is_a = index % 2 == 0
        unit = dept_a if is_a else dept_b
        profile = StaffProfile.objects.create(
            home_site=college_site if is_a else college_b_site,
            steward_organization=owner if is_a else college_b,
            slug=f"perf-staff-{index:03d}",
            full_name=f"Pilot Staff {index:03d}",
            display_name=f"Dr. Pilot Staff {index:03d}",
            category=StaffProfileCategory.FACULTY,
            professional_title="Associate Professor",
            status=StaffProfileStatus.PUBLISHED,
            published_at=now,
        )
        StaffAffiliation.objects.create(
            staff_profile=profile,
            organization=unit,
            position="Faculty",
            affiliation_type=StaffAffiliationType.PRIMARY_APPOINTMENT,
            visibility=StaffAffiliationVisibility.PUBLIC,
            is_primary=True,
        )
        if index % 4 == 0:
            StaffAffiliation.objects.create(
                staff_profile=profile,
                organization=dept_b if is_a else dept_a,
                position="Joint Faculty",
                affiliation_type=StaffAffiliationType.JOINT,
                visibility=StaffAffiliationVisibility.PUBLIC,
                is_primary=False,
            )

    t0 = time.perf_counter()
    with CaptureQueriesContext(connection) as main_queries:
        main_res = client.get("/api/v1/site-context/staff/?page_size=20", HTTP_HOST="staff-perf-main.uog.edu.et")
    main_ms = (time.perf_counter() - t0) * 1000.0
    assert main_res.status_code == 200, main_res.content
    assert main_res.json()["count"] == 40
    assert len(main_res.json()["results"]) == 20
    assert len(main_queries) <= 25, f"Too many queries on Main directory: {len(main_queries)}"
    assert main_ms < 2000.0, f"Main directory exceeded latency budget: {main_ms:.1f}ms"

    t1 = time.perf_counter()
    with CaptureQueriesContext(connection) as filtered_queries:
        filtered_res = client.get(
            f"/api/v1/site-context/staff/?letter=P&search=Pilot&college={owner.pk}&page_size=20",
            HTTP_HOST="staff-perf-main.uog.edu.et",
        )
    filtered_ms = (time.perf_counter() - t1) * 1000.0
    assert filtered_res.status_code == 200, filtered_res.content
    assert filtered_res.json()["count"] >= 20
    assert len(filtered_queries) <= 25, f"Too many queries on filtered directory: {len(filtered_queries)}"
    assert filtered_ms < 2000.0, f"Filtered directory exceeded latency budget: {filtered_ms:.1f}ms"


def test_seed_staff_pilot_management_command(client, owner):
    """Ops seed_staff_pilot seeds representative published + draft profiles and supports --replace."""
    root = owner.parent
    research_type = OrganizationType.objects.get(code="RESEARCH_CENTER")
    research_org = OrganizationUnit.objects.create(
        code="STAFF-SEED-RC",
        name="Seed Research Center",
        parent=root,
        organization_type=research_type,
    )
    college_site = Site.objects.create(
        code="STAFF-SEED-COL",
        name="Seed College",
        organization_unit=owner,
    )
    _host(college_site, "staff-seed-college.uog.edu.et")
    _enable_staff(college_site)

    call_command(
        "seed_staff_pilot",
        site_code="STAFF-SEED-COL",
        secondary_org_code="STAFF-SEED-RC",
        publish=True,
    )
    public_list = client.get("/api/v1/site-context/staff/", HTTP_HOST="staff-seed-college.uog.edu.et")
    assert public_list.status_code == 200, public_list.content
    slugs = [row["slug"] for row in public_list.json()["results"]]
    assert slugs == ["pilot-ada-lovelace"]
    assert "institutional_email" not in public_list.json()["results"][0]

    call_command(
        "seed_staff_pilot",
        site_code="STAFF-SEED-COL",
        secondary_org_code="STAFF-SEED-RC",
        publish=True,
        replace=True,
    )
    assert StaffProfile.objects.filter(home_site=college_site, slug="pilot-ada-lovelace").count() == 1
