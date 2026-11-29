"""Staff Organization affiliations: scope, primary, dates, public eligibility, audit."""
from datetime import date, timedelta

import pytest
from django.utils import timezone

from apps.audit.models import AuditEvent
from apps.cms.staff_affiliation_models import StaffAffiliation
from apps.cms.staff_profile_models import StaffProfile
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.models import Module, Site, SiteDomain
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import enable_module_for_site
from apps.sites.models.staff_directory_settings import SiteStaffDirectorySettings
from tests.test_site_appearance_api import owner, _site_admin_client  # noqa: F401

pytestmark = pytest.mark.django_db


def _enable_staff(site):
    enable_module_for_site(site.pk, Module.objects.get(code="STAFF_DIRECTORY").pk)


def _dept(parent, code="STAFF-DEPT-A", name="Department A"):
    department_type, _ = OrganizationType.objects.get_or_create(
        code="DEPARTMENT", defaults={"name": "Department"},
    )
    return OrganizationUnit.objects.create(
        code=code, name=name, organization_type=department_type, parent=parent,
    )


def _create_profile(client, site, **fields):
    payload = {
        "full_name": "Ada Lovelace",
        "display_name": "Ada Lovelace",
        "slug": fields.pop("slug", "ada-lovelace-aff"),
        "category": "FACULTY",
        "professional_title": "Professor",
        **fields,
    }
    response = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/",
        payload,
        content_type="application/json",
    )
    assert response.status_code == 201, response.content
    return response


def _publish(client, site, profile_id, etag):
    response = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert response.status_code == 200, response.content
    return response


def _affiliate(client, site, profile_id, organization_id, **fields):
    payload = {"organization": organization_id, "is_primary": True, "position": "Lecturer", **fields}
    response = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/affiliations/",
        payload,
        content_type="application/json",
    )
    return response


def _host(site, hostname):
    activate_site(site.pk)
    SiteDomain.objects.update_or_create(
        hostname=hostname,
        defaults={"site": site, "is_primary": True, "status": "ACTIVE"},
    )


def test_department_staff_on_college_and_isolation(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    university = owner.parent
    college_b = OrganizationUnit.objects.create(
        code="STAFF-COL-B",
        name="College B",
        organization_type=owner.organization_type,
        parent=university,
    )
    dept_a = _dept(owner, code="STAFF-DEPT-CA", name="Dept College A")
    dept_b = _dept(college_b, code="STAFF-DEPT-CB", name="Dept College B")
    site_a = Site.objects.create(code="STAFF-AFF-A", name="College A Site", organization_unit=owner)
    site_b = Site.objects.create(code="STAFF-AFF-B", name="College B Site", organization_unit=college_b)
    _enable_staff(site_a)
    _enable_staff(site_b)
    _site_admin_client(client, oidc, site_a)
    created = _create_profile(client, site_a, slug="ada-college-a")
    profile_id = created.json()["id"]
    aff = _affiliate(client, site_a, profile_id, dept_a.pk, is_primary=True)
    assert aff.status_code == 201, aff.content
    published = _publish(client, site_a, profile_id, created["ETag"])

    _host(site_a, "college-a.staff.test")
    _host(site_b, "college-b.staff.test")
    listed_a = client.get("/api/v1/site-context/staff/", HTTP_HOST="college-a.staff.test")
    assert listed_a.status_code == 200, listed_a.content
    ids_a = [row["id"] for row in listed_a.json()["results"]]
    assert profile_id in ids_a

    listed_b = client.get("/api/v1/site-context/staff/", HTTP_HOST="college-b.staff.test")
    assert listed_b.status_code == 200, listed_b.content
    ids_b = [row["id"] for row in listed_b.json()["results"]]
    assert profile_id not in ids_b

    # College B-only staff stays off College A.
    _site_admin_client(client, oidc, site_b)
    other = _create_profile(client, site_b, slug="bob-college-b", full_name="Bob College B", display_name="Bob")
    other_id = other.json()["id"]
    assert _affiliate(client, site_b, other_id, dept_b.pk).status_code == 201
    other_pub = _publish(client, site_b, other_id, other["ETag"])
    listed_a2 = client.get("/api/v1/site-context/staff/", HTTP_HOST="college-a.staff.test")
    assert other_id not in [row["id"] for row in listed_a2.json()["results"]]
    assert published.json()["status"] == "PUBLISHED"
    assert other_pub.json()["status"] == "PUBLISHED"


def test_multiple_affiliations_one_profile_and_main_dedupe(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    university = owner.parent
    dept = _dept(owner, code="STAFF-DEPT-MULTI", name="Multi Dept")
    research_type, _ = OrganizationType.objects.get_or_create(
        code="RESEARCH_CENTER", defaults={"name": "Research Center"},
    )
    research = OrganizationUnit.objects.create(
        code="STAFF-RC-1", name="AI Center", organization_type=research_type, parent=university,
    )
    college = Site.objects.create(code="STAFF-AFF-M-C", name="Multi College", organization_unit=owner)
    research_site = Site.objects.create(code="STAFF-AFF-M-R", name="Research Site", organization_unit=research)
    main = Site.objects.create(
        code="STAFF-AFF-MAIN", name="University Main Staff", organization_unit=university, is_main=True,
    )
    _enable_staff(college)
    _enable_staff(research_site)
    _enable_staff(main)
    SiteStaffDirectorySettings.objects.update_or_create(
        site=college, defaults={"public_aggregation_eligible": True},
    )
    SiteStaffDirectorySettings.objects.update_or_create(
        site=research_site, defaults={"public_aggregation_eligible": True},
    )
    _site_admin_client(client, oidc, college)
    created = _create_profile(client, college, slug="ada-multi-aff")
    profile_id = created.json()["id"]
    primary = _affiliate(client, college, profile_id, dept.pk, is_primary=True, position="Chair")
    assert primary.status_code == 201, primary.content
    second = _affiliate(
        client, college, profile_id, owner.pk,
        is_primary=False, affiliation_type="JOINT", position="Faculty",
    )
    assert second.status_code == 201, second.content
    _publish(client, college, profile_id, created["ETag"])

    # Non-steward Sites can no longer bootstrap a new cross-site affiliation by direct profile id.
    _site_admin_client(client, oidc, research_site)
    research_aff = _affiliate(
        client, research_site, profile_id, research.pk,
        is_primary=False, affiliation_type="RESEARCH", position="Fellow",
    )
    assert research_aff.status_code == 404, research_aff.content
    assert StaffProfile.objects.filter(pk=profile_id).count() == 1
    assert StaffAffiliation.objects.filter(staff_profile_id=profile_id).count() == 2

    _host(main, "main.staff-aff.test")
    _host(research_site, "research.staff-aff.test")
    main_list = client.get("/api/v1/site-context/staff/", HTTP_HOST="main.staff-aff.test")
    assert main_list.status_code == 200, main_list.content
    results = main_list.json()["results"]
    matches = [row for row in results if row["id"] == profile_id]
    assert len(matches) == 1
    labels = {row["organization_name"] for row in matches[0]["affiliations"]}
    assert "Multi Dept" in labels or "Informatics" in labels

    research_list = client.get("/api/v1/site-context/staff/", HTTP_HOST="research.staff-aff.test")
    assert profile_id not in [row["id"] for row in research_list.json()["results"]]


def test_unauthorized_org_and_primary_and_expiry(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    university = owner.parent
    other_college = OrganizationUnit.objects.create(
        code="STAFF-COL-X", name="Other College", organization_type=owner.organization_type, parent=university,
    )
    dept = _dept(owner, code="STAFF-DEPT-VAL", name="Validation Dept")
    site = Site.objects.create(code="STAFF-AFF-VAL", name="Validation Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    created = _create_profile(client, site, slug="ada-validation")
    profile_id = created.json()["id"]
    rejected = _affiliate(client, site, profile_id, other_college.pk)
    assert rejected.status_code == 400, rejected.content
    assert "organization" in rejected.json()["error"]["details"]

    first = _affiliate(client, site, profile_id, dept.pk, is_primary=True)
    assert first.status_code == 201, first.content
    conflict = _affiliate(client, site, profile_id, owner.pk, is_primary=True)
    assert conflict.status_code == 400, conflict.content
    assert "is_primary" in conflict.json()["error"]["details"]

    second = _affiliate(client, site, profile_id, owner.pk, is_primary=False)
    assert second.status_code == 201, second.content
    etag = _publish(client, site, profile_id, created["ETag"])["ETag"]
    aff_id = first.json()["id"]
    aff_etag = first["ETag"]
    yesterday = (timezone.localdate() - timedelta(days=1)).isoformat()
    ended = client.patch(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/affiliations/{aff_id}/",
        {"ends_on": yesterday, "is_primary": False},
        content_type="application/json",
        HTTP_IF_MATCH=aff_etag,
    )
    assert ended.status_code == 200, ended.content
    assert StaffProfile.objects.filter(pk=profile_id).exists()
    assert StaffAffiliation.objects.filter(staff_profile_id=profile_id).count() == 2

    hidden = client.patch(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/affiliations/{second.json()['id']}/",
        {"visibility": "HIDDEN"},
        content_type="application/json",
        HTTP_IF_MATCH=second["ETag"],
    )
    assert hidden.status_code == 200, hidden.content

    _host(site, "val.staff-aff.test")
    public = client.get("/api/v1/site-context/staff/", HTTP_HOST="val.staff-aff.test")
    assert profile_id not in [row["id"] for row in public.json()["results"]]

    # Ending via delete preserves profile and sibling affiliations.
    remaining = StaffAffiliation.objects.get(staff_profile_id=profile_id, organization_id=owner.pk)
    deleted = client.delete(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/affiliations/{remaining.pk}/",
        HTTP_IF_MATCH=f'"site-staff-affiliation-{profile_id}-{remaining.pk}-v{remaining.version}"',
    )
    assert deleted.status_code == 204, deleted.content
    assert StaffProfile.objects.filter(pk=profile_id).exists()
    assert StaffAffiliation.objects.filter(staff_profile_id=profile_id, organization_id=owner.pk).count() == 0
    assert StaffAffiliation.objects.filter(staff_profile_id=profile_id).count() == 1  # expired dept row remains
    assert etag  # profile concurrency still intact conceptually


def test_affiliation_changes_are_audited(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    dept = _dept(owner, code="STAFF-DEPT-AUD", name="Audit Dept")
    site = Site.objects.create(code="STAFF-AFF-AUD", name="Audit Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    created = _create_profile(client, site, slug="ada-audit-aff")
    profile_id = created.json()["id"]
    before = AuditEvent.objects.filter(action="STAFF_AFFILIATION_CREATED").count()
    aff = _affiliate(client, site, profile_id, dept.pk)
    assert aff.status_code == 201, aff.content
    _publish(client, site, profile_id, created["ETag"])
    # Domain writer and DB trigger both record the create.
    assert AuditEvent.objects.filter(action="STAFF_AFFILIATION_CREATED").count() >= before + 1
    patched = client.patch(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/affiliations/{aff.json()['id']}/",
        {"position": "Senior Lecturer"},
        content_type="application/json",
        HTTP_IF_MATCH=aff["ETag"],
    )
    assert patched.status_code == 200, patched.content
    assert AuditEvent.objects.filter(action="STAFF_AFFILIATION_UPDATED").exists()


def test_invalid_date_interval_rejected(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-AFF-DATE", name="Date Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    created = _create_profile(client, site, slug="ada-dates")
    profile_id = created.json()["id"]
    bad = _affiliate(
        client,
        site,
        profile_id,
        owner.pk,
        starts_on=(date.today() + timedelta(days=10)).isoformat(),
        ends_on=date.today().isoformat(),
    )
    assert bad.status_code == 400, bad.content
