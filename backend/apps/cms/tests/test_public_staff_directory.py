"""Public Staff Directory search, filters, scope, dedupe and pagination."""
from datetime import timedelta

import pytest
from django.utils import timezone

from apps.cms.staff_affiliation_models import StaffAffiliation
from apps.cms.staff_profile_models import StaffProfile
from apps.cms.staff_research_models import StaffProfileKeyword, StaffResearchKeyword
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.models import Module, Site, SiteDomain, SiteStaffDirectorySettings
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import enable_module_for_site
from tests.test_site_appearance_api import owner, _site_admin_client  # noqa: F401

pytestmark = pytest.mark.django_db


def _enable_staff(site):
    enable_module_for_site(site.pk, Module.objects.get(code="STAFF_DIRECTORY").pk)


def _dept(parent, *, code, name):
    department_type, _ = OrganizationType.objects.get_or_create(
        code="DEPARTMENT", defaults={"name": "Department"},
    )
    return OrganizationUnit.objects.create(
        code=code, name=name, organization_type=department_type, parent=parent,
    )


def _host(site, hostname):
    activate_site(site.pk)
    SiteDomain.objects.update_or_create(
        hostname=hostname,
        defaults={"site": site, "is_primary": True, "status": "ACTIVE"},
    )


def _create_profile(client, site, **fields):
    payload = {
        "full_name": fields.pop("full_name", "Ada Lovelace"),
        "display_name": fields.pop("display_name", "Ada Lovelace"),
        "slug": fields.pop("slug", "ada-directory"),
        "category": fields.pop("category", "FACULTY"),
        "professional_title": fields.pop("professional_title", "Professor"),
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
    payload = {
        "organization": organization_id,
        "is_primary": fields.pop("is_primary", True),
        "visibility": fields.pop("visibility", "PUBLIC"),
        "affiliation_type": fields.pop("affiliation_type", "PRIMARY_APPOINTMENT"),
        **fields,
    }
    return client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/affiliations/",
        payload,
        content_type="application/json",
    )


def test_college_descendants_filters_search_pagination_and_scope_guard(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    university = owner.parent
    dept = _dept(owner, code="STAFF-DIR-CS", name="Computer Science")
    other_college = OrganizationUnit.objects.create(
        code="STAFF-DIR-OTHER",
        name="Other College",
        organization_type=owner.organization_type,
        parent=university,
    )
    other_dept = _dept(other_college, code="STAFF-DIR-MATH", name="Mathematics")

    college = Site.objects.create(code="STAFF-DIR-A", name="Directory College", organization_unit=owner)
    outsider = Site.objects.create(code="STAFF-DIR-B", name="Other College Site", organization_unit=other_college)
    _enable_staff(college)
    _enable_staff(outsider)
    _site_admin_client(client, oidc, college)
    ada = _create_profile(client, college, slug="ada-dir", category="FACULTY", professional_title="Professor of Computing")
    ada_id = ada.json()["id"]
    assert _affiliate(
        client, college, ada_id, dept.pk, is_primary=True, rank="Professor", position="Chair",
    ).status_code == 201
    _publish(client, college, ada_id, ada["ETag"])
    client.put(
        f"/api/v1/sites/{college.pk}/staff-profiles/{ada_id}/research-keywords/",
        {"keywords": ["Symbolic Logic"]},
        content_type="application/json",
    )

    bob = _create_profile(
        client, college, slug="bob-dir", full_name="Bob Analyst", display_name="Bob Analyst",
        category="ADMINISTRATIVE", professional_title="Analyst",
    )
    bob_id = bob.json()["id"]
    assert _affiliate(client, college, bob_id, owner.pk, is_primary=True, rank="Staff").status_code == 201
    _publish(client, college, bob_id, bob["ETag"])

    draft = _create_profile(client, college, slug="draft-dir", full_name="Draft Person", display_name="Draft")
    assert _affiliate(client, college, draft.json()["id"], dept.pk).status_code == 201

    _site_admin_client(client, oidc, outsider)
    other = _create_profile(
        client, outsider, slug="other-dir", full_name="Other College Only", display_name="Other",
    )
    other_id = other.json()["id"]
    assert _affiliate(client, outsider, other_id, other_dept.pk).status_code == 201
    _publish(client, outsider, other_id, other["ETag"])

    _host(college, "dir-college.staff.test")
    _host(outsider, "dir-other.staff.test")
    client.defaults.clear()

    listed = client.get("/api/v1/site-context/staff/?page_size=10", HTTP_HOST="dir-college.staff.test")
    assert listed.status_code == 200, listed.content
    ids = [row["id"] for row in listed.json()["results"]]
    assert ada_id in ids and bob_id in ids
    assert other_id not in ids
    assert draft.json()["id"] not in ids
    assert listed.json()["count"] == 2
    assert "filters" in listed.json()
    assert any(row["id"] == dept.pk for row in listed.json()["filters"]["departments"])

    # AC01: department under college is included via college filter descendants.
    by_college = client.get(
        f"/api/v1/site-context/staff/?college={owner.pk}&page_size=10",
        HTTP_HOST="dir-college.staff.test",
    )
    assert {row["id"] for row in by_college.json()["results"]} == {ada_id, bob_id}

    by_dept = client.get(
        f"/api/v1/site-context/staff/?department={dept.pk}",
        HTTP_HOST="dir-college.staff.test",
    )
    assert [row["id"] for row in by_dept.json()["results"]] == [ada_id]

    search = client.get(
        "/api/v1/site-context/staff/?search=Symbolic&category=FACULTY&rank=Professor",
        HTTP_HOST="dir-college.staff.test",
    )
    assert [row["id"] for row in search.json()["results"]] == [ada_id]

    # Out-of-scope college/department ids cannot widen results.
    widened = client.get(
        f"/api/v1/site-context/staff/?college={other_college.pk}&department={other_dept.pk}&site_id={outsider.pk}",
        HTTP_HOST="dir-college.staff.test",
    )
    assert widened.status_code == 200
    assert other_id not in [row["id"] for row in widened.json()["results"]]
    assert all(row["id"] in {ada_id, bob_id} for row in widened.json()["results"])

    page1 = client.get("/api/v1/site-context/staff/?page_size=1&page=1&sort=NAME_ASC", HTTP_HOST="dir-college.staff.test")
    page2 = client.get("/api/v1/site-context/staff/?page_size=1&page=2&sort=NAME_ASC", HTTP_HOST="dir-college.staff.test")
    assert page1.json()["count"] == 2
    assert len(page1.json()["results"]) == 1
    assert len(page2.json()["results"]) == 1
    assert page1.json()["results"][0]["id"] != page2.json()["results"][0]["id"]


def test_main_aggregation_dedupe_excludes_ineligible_and_hidden(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    university = owner.parent
    dept = _dept(owner, code="STAFF-DIR-MAIN-CS", name="Main CS")
    other_college = OrganizationUnit.objects.create(
        code="STAFF-DIR-MAIN-O",
        name="Ineligible College Org",
        organization_type=owner.organization_type,
        parent=university,
    )
    other_dept = _dept(other_college, code="STAFF-DIR-MAIN-MATH", name="Main Math")

    college = Site.objects.create(code="STAFF-DIR-MAIN-C", name="Eligible College", organization_unit=owner)
    ineligible = Site.objects.create(code="STAFF-DIR-MAIN-I", name="Ineligible College", organization_unit=other_college)
    main = Site.objects.create(
        code="STAFF-DIR-MAIN", name="University Main Directory", organization_unit=university, is_main=True,
    )
    _enable_staff(college)
    _enable_staff(ineligible)
    _enable_staff(main)
    SiteStaffDirectorySettings.objects.update_or_create(
        site=college, defaults={"public_aggregation_eligible": True},
    )
    SiteStaffDirectorySettings.objects.update_or_create(
        site=ineligible, defaults={"public_aggregation_eligible": False},
    )

    _site_admin_client(client, oidc, college)
    ada = _create_profile(client, college, slug="ada-main-dir")
    ada_id = ada.json()["id"]
    assert _affiliate(client, college, ada_id, dept.pk, is_primary=True).status_code == 201
    assert _affiliate(
        client, college, ada_id, owner.pk, is_primary=False, affiliation_type="JOINT",
    ).status_code == 201
    _publish(client, college, ada_id, ada["ETag"])

    hidden = _create_profile(client, college, slug="hidden-main", full_name="Hidden Aff", display_name="Hidden")
    hidden_id = hidden.json()["id"]
    hidden_aff = _affiliate(client, college, hidden_id, dept.pk, is_primary=True)
    assert hidden_aff.status_code == 201, hidden_aff.content
    _publish(client, college, hidden_id, hidden["ETag"])
    hidden_saved = client.patch(
        f"/api/v1/sites/{college.pk}/staff-profiles/{hidden_id}/affiliations/{hidden_aff.json()['id']}/",
        {"visibility": "HIDDEN"},
        content_type="application/json",
        HTTP_IF_MATCH=hidden_aff["ETag"],
    )
    assert hidden_saved.status_code == 200, hidden_saved.content

    expired = _create_profile(client, college, slug="expired-main", full_name="Expired Aff", display_name="Expired")
    expired_id = expired.json()["id"]
    expired_aff = _affiliate(client, college, expired_id, dept.pk, is_primary=True)
    assert expired_aff.status_code == 201, expired_aff.content
    _publish(client, college, expired_id, expired["ETag"])
    yesterday = (timezone.localdate() - timedelta(days=1)).isoformat()
    ended = client.patch(
        f"/api/v1/sites/{college.pk}/staff-profiles/{expired_id}/affiliations/{expired_aff.json()['id']}/",
        {"ends_on": yesterday, "is_primary": False},
        content_type="application/json",
        HTTP_IF_MATCH=expired_aff["ETag"],
    )
    assert ended.status_code == 200, ended.content

    _site_admin_client(client, oidc, ineligible)
    other = _create_profile(client, ineligible, slug="ineligible-main", full_name="Ineligible Only", display_name="Ineligible")
    other_id = other.json()["id"]
    assert _affiliate(client, ineligible, other_id, other_dept.pk).status_code == 201
    _publish(client, ineligible, other_id, other["ETag"])

    _host(main, "dir-main.staff.test")
    client.defaults.clear()
    listed = client.get("/api/v1/site-context/staff/?page_size=50", HTTP_HOST="dir-main.staff.test")
    assert listed.status_code == 200, listed.content
    ids = [row["id"] for row in listed.json()["results"]]
    assert ids.count(ada_id) == 1
    assert listed.json()["count"] == ids.count(ada_id)  # canonical once
    assert ada_id in ids
    assert other_id not in ids
    assert hidden_id not in ids
    assert expired_id not in ids
    assert listed.json()["filters"]["scope_mode"] == "main_with_eligible_aggregation"
