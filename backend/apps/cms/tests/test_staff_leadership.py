"""Staff leadership assignments: exclusive roles, dates, scope, public listings."""
from datetime import timedelta

import pytest
from django.utils import timezone

from apps.audit.models import AuditEvent
from apps.cms.staff_leadership_models import StaffLeadershipAssignment
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.models import Module, Site, SiteDomain
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import enable_module_for_site
from tests.test_site_appearance_api import owner, _site_admin_client  # noqa: F401

pytestmark = pytest.mark.django_db


def _enable_staff(site):
    enable_module_for_site(site.pk, Module.objects.get(code="STAFF_DIRECTORY").pk)


def _dept(parent, code="STAFF-LEAD-DEPT", name="Leadership Dept"):
    department_type, _ = OrganizationType.objects.get_or_create(
        code="DEPARTMENT", defaults={"name": "Department"},
    )
    return OrganizationUnit.objects.create(
        code=code, name=name, organization_type=department_type, parent=parent,
    )


def _create_profile(client, site, **fields):
    payload = {
        "full_name": fields.pop("full_name", "Ada Lovelace"),
        "display_name": fields.pop("display_name", "Ada Lovelace"),
        "slug": fields.pop("slug", "ada-leadership"),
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
    payload = {"organization": organization_id, "is_primary": True, "visibility": "PUBLIC", **fields}
    response = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/affiliations/",
        payload,
        content_type="application/json",
    )
    assert response.status_code == 201, response.content
    return response


def _assign(client, site, profile_id, **fields):
    response = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/leadership/",
        fields,
        content_type="application/json",
    )
    return response


def _host(site, hostname):
    activate_site(site.pk)
    SiteDomain.objects.update_or_create(
        hostname=hostname,
        defaults={"site": site, "is_primary": True, "status": "ACTIVE"},
    )


def test_site_admin_assigns_dean_and_public_listing(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-LEAD-A", name="College Leadership", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    created = _create_profile(client, site, slug="dean-ada")
    profile_id = created.json()["id"]
    _affiliate(client, site, profile_id, owner.pk)
    published = _publish(client, site, profile_id, created["ETag"])
    assigned = _assign(
        client,
        site,
        profile_id,
        organization=owner.pk,
        role="DEAN",
        role_title="Dean of College",
        is_public=True,
        sort_order=1,
    )
    assert assigned.status_code == 201, assigned.content
    body = assigned.json()
    assert body["role"] == "DEAN"
    assert body["is_exclusive"] is True
    assert AuditEvent.objects.filter(
        action="STAFF_LEADERSHIP_CREATED",
        entity_type="cms.staff_leadership_assignment",
        entity_id=str(body["id"]),
    ).exists()

    _host(site, "lead-a.test")
    listed = client.get("/api/v1/site-context/leadership/", HTTP_HOST="lead-a.test")
    assert listed.status_code == 200, listed.content
    results = listed.json()["results"]
    assert len(results) == 1
    assert results[0]["role_title"] == "Dean of College"
    assert results[0]["staff_profile"]["slug"] == "dean-ada"
    assert results[0]["staff_profile"]["profile_path"] == "/staff/dean-ada"


def test_department_head_scoped_and_multi_roles(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    dept = _dept(owner)
    site = Site.objects.create(code="STAFF-LEAD-B", name="Dept Leadership", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    created = _create_profile(client, site, slug="head-ada", full_name="Ada Head")
    profile_id = created.json()["id"]
    _affiliate(client, site, profile_id, dept.pk)
    _publish(client, site, profile_id, created["ETag"])

    head = _assign(client, site, profile_id, organization=dept.pk, role="DEPARTMENT_HEAD")
    assert head.status_code == 201, head.content
    coordinator = _assign(
        client,
        site,
        profile_id,
        organization=owner.pk,
        role="COORDINATOR",
        is_exclusive=False,
    )
    assert coordinator.status_code == 201, coordinator.content

    _host(site, "lead-b.test")
    dept_only = client.get(
        f"/api/v1/site-context/leadership/?organization={dept.pk}",
        HTTP_HOST="lead-b.test",
    )
    assert dept_only.status_code == 200
    roles = {row["role"] for row in dept_only.json()["results"]}
    assert roles == {"DEPARTMENT_HEAD"}

    college = client.get(
        f"/api/v1/site-context/leadership/?organization={owner.pk}",
        HTTP_HOST="lead-b.test",
    )
    assert {row["role"] for row in college.json()["results"]} == {"COORDINATOR"}


def test_expired_hidden_excluded_and_exclusive_conflict(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-LEAD-C", name="Exclusive Leadership", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    first = _create_profile(client, site, slug="dean-one", full_name="Dean One")
    first_id = first.json()["id"]
    _affiliate(client, site, first_id, owner.pk)
    _publish(client, site, first_id, first["ETag"])
    second = _create_profile(client, site, slug="dean-two", full_name="Dean Two", display_name="Dean Two")
    second_id = second.json()["id"]
    _affiliate(client, site, second_id, owner.pk)
    _publish(client, site, second_id, second["ETag"])

    today = timezone.localdate()
    expired = _assign(
        client,
        site,
        first_id,
        organization=owner.pk,
        role="DIRECTOR",
        starts_on=(today - timedelta(days=400)).isoformat(),
        ends_on=(today - timedelta(days=10)).isoformat(),
        is_public=True,
    )
    assert expired.status_code == 201, expired.content
    hidden = _assign(
        client,
        site,
        first_id,
        organization=owner.pk,
        role="VICE_DEAN",
        is_public=False,
    )
    assert hidden.status_code == 201, hidden.content

    active = _assign(client, site, first_id, organization=owner.pk, role="DEAN")
    assert active.status_code == 201, active.content
    conflict = _assign(client, site, second_id, organization=owner.pk, role="DEAN")
    assert conflict.status_code == 400, conflict.content
    assert "role" in conflict.json().get("error", {}).get("details", {})

    _host(site, "lead-c.test")
    listed = client.get("/api/v1/site-context/leadership/", HTTP_HOST="lead-c.test")
    assert listed.status_code == 200
    roles = {row["role"] for row in listed.json()["results"]}
    assert roles == {"DEAN"}


def test_cross_site_assignment_rejected(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    university = owner.parent
    other_org = OrganizationUnit.objects.create(
        code="STAFF-LEAD-OTHER",
        name="Other College",
        organization_type=owner.organization_type,
        parent=university,
    )
    site = Site.objects.create(code="STAFF-LEAD-D", name="Scoped Leadership", organization_unit=owner)
    other_site = Site.objects.create(code="STAFF-LEAD-E", name="Other Leadership", organization_unit=other_org)
    _enable_staff(site)
    _enable_staff(other_site)
    _site_admin_client(client, oidc, site)
    created = _create_profile(client, site, slug="cross-ada")
    profile_id = created.json()["id"]
    _affiliate(client, site, profile_id, owner.pk)
    _publish(client, site, profile_id, created["ETag"])

    rejected = _assign(client, site, profile_id, organization=other_org.pk, role="DEAN")
    assert rejected.status_code == 400, rejected.content
    assert "organization" in rejected.json().get("error", {}).get("details", {})
    assert StaffLeadershipAssignment.objects.count() == 0
