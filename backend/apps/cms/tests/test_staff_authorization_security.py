"""Staff Directory authorization hardening: RBAC, IDOR/BOLA, module toggles and draft scope."""
from __future__ import annotations

import uuid

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command

from apps.authorization.models import Role, UserRoleAssignment
from apps.cms.tests.test_staff_affiliations import _affiliate, _create_profile, _dept, _enable_staff, _host, _publish
from apps.cms.tests.test_staff_leadership import _assign
from apps.organizations.models import OrganizationUnit
from apps.sites.models import Site
from tests.test_site_appearance_api import owner, _site_admin_client  # noqa: F401

pytestmark = pytest.mark.django_db


def _site_role_client(client, oidc, site, role_code: str):
    call_command("seed_rbac", verbosity=0)
    subject = f"staff-auth-{role_code}-{uuid.uuid4()}"
    client.defaults.update(oidc.header(
        sub=subject,
        preferred_username=subject,
        email=f"{subject}@uog.et",
        realm_access={"roles": ["platform-viewer"]},
    ))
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


def test_non_site_admin_roles_cannot_manage_staff_directory(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-AUTH-ROLES", name="Auth Roles", organization_unit=owner)
    _enable_staff(site)

    for role_code in ("editor", "publisher", "reviewer", "viewer"):
        client.defaults.clear()
        _site_role_client(client, oidc, site, role_code)
        listed = client.get(f"/api/v1/sites/{site.pk}/staff-profiles/")
        assert listed.status_code == 403, (role_code, listed.content)
        created = client.post(
            f"/api/v1/sites/{site.pk}/staff-profiles/",
            {
                "full_name": "Blocked User",
                "display_name": "Blocked User",
                "slug": f"blocked-{role_code}",
                "category": "OTHER",
                "professional_title": "Blocked",
            },
            content_type="application/json",
        )
        assert created.status_code == 403, (role_code, created.content)


def test_non_steward_site_only_sees_published_profiles(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    home = Site.objects.create(code="STAFF-AUTH-HOME", name="Home Staff", organization_unit=owner)
    affiliate = Site.objects.create(code="STAFF-AUTH-AFF", name="Affiliate Staff", organization_unit=owner)
    _enable_staff(home)
    _enable_staff(affiliate)

    _site_admin_client(client, oidc, home)
    created = _create_profile(client, home, slug="draft-hidden-cross-site")
    profile_id = created.json()["id"]

    client.defaults.clear()
    _site_admin_client(client, oidc, affiliate)
    listed_before = client.get(f"/api/v1/sites/{affiliate.pk}/staff-profiles/")
    assert listed_before.status_code == 200, listed_before.content
    assert all(row["id"] != profile_id for row in listed_before.json()["results"])
    hidden = client.get(f"/api/v1/sites/{affiliate.pk}/staff-profiles/{profile_id}/")
    assert hidden.status_code == 404, hidden.content

    client.defaults.clear()
    _site_admin_client(client, oidc, home)
    aff = _affiliate(client, home, profile_id, owner.pk, visibility="PUBLIC")
    assert aff.status_code == 201, aff.content
    published = _publish(client, home, profile_id, created["ETag"])
    assert published.status_code == 200, published.content

    client.defaults.clear()
    _site_admin_client(client, oidc, affiliate)
    listed_after = client.get(f"/api/v1/sites/{affiliate.pk}/staff-profiles/")
    assert listed_after.status_code == 200, listed_after.content
    assert any(row["id"] == profile_id for row in listed_after.json()["results"])
    visible = client.get(f"/api/v1/sites/{affiliate.pk}/staff-profiles/{profile_id}/")
    assert visible.status_code == 200, visible.content
    assert visible.json()["can_edit_canonical"] is False


def test_direct_object_ids_do_not_bypass_site_scope(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    university = owner.parent
    other_college = OrganizationUnit.objects.create(
        code="STAFF-AUTH-OTHER",
        name="Other College",
        organization_type=owner.organization_type,
        parent=university,
    )
    dept = _dept(owner, code="STAFF-AUTH-DEPT", name="Scoped Department")
    home = Site.objects.create(code="STAFF-AUTH-A", name="Home Site", organization_unit=owner)
    other = Site.objects.create(code="STAFF-AUTH-B", name="Other Site", organization_unit=other_college)
    _enable_staff(home)
    _enable_staff(other)

    _site_admin_client(client, oidc, home)
    created = _create_profile(client, home, slug="idor-target")
    profile_id = created.json()["id"]
    aff = _affiliate(client, home, profile_id, dept.pk, visibility="PUBLIC")
    assert aff.status_code == 201, aff.content
    published = _publish(client, home, profile_id, created["ETag"])
    assert published.status_code == 200, published.content
    lead = _assign(
        client,
        home,
        profile_id,
        organization=dept.pk,
        role="DEPARTMENT_HEAD",
        role_title="Department Head",
        is_public=True,
    )
    assert lead.status_code == 201, lead.content

    client.defaults.clear()
    _site_admin_client(client, oidc, other)
    profile = client.get(f"/api/v1/sites/{other.pk}/staff-profiles/{profile_id}/")
    assert profile.status_code == 404, profile.content
    blocked_aff_create = client.post(
        f"/api/v1/sites/{other.pk}/staff-profiles/{profile_id}/affiliations/",
        {"organization": other_college.pk, "is_primary": True, "visibility": "PUBLIC"},
        content_type="application/json",
    )
    assert blocked_aff_create.status_code == 404, blocked_aff_create.content
    blocked_lead_create = client.post(
        f"/api/v1/sites/{other.pk}/staff-profiles/{profile_id}/leadership/",
        {
            "organization": other_college.pk,
            "role": "DEAN",
            "role_title": "Dean",
            "is_public": True,
        },
        content_type="application/json",
    )
    assert blocked_lead_create.status_code == 404, blocked_lead_create.content
    blocked_aff_patch = client.patch(
        f"/api/v1/sites/{other.pk}/staff-profiles/{profile_id}/affiliations/{aff.json()['id']}/",
        {"position": "Hijacked"},
        content_type="application/json",
        HTTP_IF_MATCH=aff["ETag"],
    )
    assert blocked_aff_patch.status_code == 404, blocked_aff_patch.content
    blocked_lead_delete = client.delete(
        f"/api/v1/sites/{other.pk}/staff-profiles/{profile_id}/leadership/{lead.json()['id']}/",
        HTTP_IF_MATCH=lead["ETag"],
    )
    assert blocked_lead_delete.status_code == 404, blocked_lead_delete.content


def test_disabled_module_blocks_admin_public_and_widget_staff_routes(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-AUTH-DIS", name="Disabled Staff", organization_unit=owner)
    _host(site, "staff-disabled.uog.edu.et")

    _site_admin_client(client, oidc, site)
    admin = client.get(f"/api/v1/sites/{site.pk}/staff-profiles/")
    assert admin.status_code == 403, admin.content

    client.defaults.clear()
    public_list = client.get("/api/v1/site-context/staff/", HTTP_HOST="staff-disabled.uog.edu.et")
    assert public_list.status_code == 404, public_list.content
    public_detail = client.get("/api/v1/site-context/staff/anyone/", HTTP_HOST="staff-disabled.uog.edu.et")
    assert public_detail.status_code == 404, public_detail.content
    leadership = client.get("/api/v1/site-context/leadership/", HTTP_HOST="staff-disabled.uog.edu.et")
    assert leadership.status_code == 404, leadership.content
    widget = client.get("/api/v1/site-context/widgets/?source=staff", HTTP_HOST="staff-disabled.uog.edu.et")
    assert widget.status_code == 404, widget.content
