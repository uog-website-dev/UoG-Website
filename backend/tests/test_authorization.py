"""Database-backed authorization contract and security regression tests."""
from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.exceptions import ValidationError
from django.utils import timezone

from apps.authorization.access import authorized_organization_ids, authorized_site_ids
from apps.authorization.catalog import CAPABILITIES, STANDARD_ROLES
from apps.authorization.models import AuthorizationAuditEvent, Permission, Role, RolePermission, UserRoleAssignment
from apps.authorization.services import permission_granted
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.models import Site

pytestmark = pytest.mark.django_db
User = get_user_model()


@pytest.fixture
def actor(client, oidc):
    client.get("/api/me/", **oidc.header())
    client.defaults.update(oidc.header())
    return client, User.objects.get(username="devuser")


def seeded_role(code):
    call_command("seed_rbac", verbosity=0)
    return Role.objects.get(code=code)


def grant(user, role, scope=UserRoleAssignment.Scope.PLATFORM, organization=None, site=None, expires_at=None):
    return UserRoleAssignment.objects.create(
        user=user, role=role, scope=scope, organization=organization, site=site,
        expires_at=expires_at,
    )


def organization_tree():
    university_type, _ = OrganizationType.objects.get_or_create(code="UNIVERSITY", defaults={"name": "University"})
    college_type, _ = OrganizationType.objects.get_or_create(code="COLLEGE", defaults={"name": "College"})
    root = OrganizationUnit.objects.create(code="UOG", name="University", organization_type=university_type)
    college = OrganizationUnit.objects.create(code="RBAC-COLLEGE", name="College", organization_type=college_type, parent=root)
    return root, college


def test_seed_is_idempotent_and_matches_all_reviewed_templates():
    call_command("seed_rbac", verbosity=0)
    initial = (Permission.objects.count(), Role.objects.count(), RolePermission.objects.count())
    call_command("seed_rbac", verbosity=0)
    assert (Permission.objects.count(), Role.objects.count(), RolePermission.objects.count()) == initial
    assert Role.objects.filter(is_system=True).count() == len(STANDARD_ROLES)
    for code, _name, _description, expected in STANDARD_ROLES:
        assert set(RolePermission.objects.filter(role__code=code).values_list("permission__code", flat=True)) == set(expected)
    assert Permission.objects.count() == len(CAPABILITIES)


def test_unknown_permissions_expired_and_revoked_assignments_fail_closed():
    call_command("seed_rbac", verbosity=0)
    user = User.objects.create_user(username="rbac-user")
    editor = Role.objects.get(code="editor")
    expired = grant(user, editor, UserRoleAssignment.Scope.PLATFORM)
    UserRoleAssignment.objects.filter(pk=expired.pk).update(expires_at=timezone.now() - timedelta(seconds=1))
    assert permission_granted(user, "content.pages.create", audit=False) is False
    assert permission_granted(user, "content.pages.not-registered", audit=False) is False
    expired.revoked_at = timezone.now()
    expired.save(update_fields=["revoked_at"])
    active = grant(user, editor, UserRoleAssignment.Scope.PLATFORM)
    assert permission_granted(user, "content.pages.create", audit=False) is True
    active.revoked_at = timezone.now()
    active.save(update_fields=["revoked_at"])
    assert permission_granted(user, "content.pages.create", audit=False) is False


def test_organization_and_site_scopes_do_not_leak_to_siblings_or_platform():
    call_command("seed_rbac", verbosity=0)
    user = User.objects.create_user(username="scoped-editor")
    root, college = organization_tree()
    other = OrganizationUnit.objects.create(code="OTHER-COLLEGE", name="Other", organization_type=college.organization_type, parent=root)
    site = Site.objects.create(code="SCOPED", name="Scoped", organization_unit=college)
    other_site = Site.objects.create(code="OTHER", name="Other", organization_unit=other)
    editor = Role.objects.get(code="editor")
    grant(user, editor, UserRoleAssignment.Scope.ORGANIZATION, organization=college)

    assert permission_granted(user, "content.pages.create", organization_id=college.pk, audit=False)
    assert permission_granted(user, "content.pages.create", organization_id=college.pk, site_id=site.pk, audit=False)
    assert not permission_granted(user, "content.pages.create", organization_id=other.pk, site_id=other_site.pk, audit=False)
    assert not permission_granted(user, "content.pages.create", audit=False)
    assert set(authorized_organization_ids(user, "content.pages.create")) == {college.pk}
    assert set(authorized_site_ids(user, "content.pages.create")) == {site.pk}


def test_platform_scope_is_explicit_and_audited():
    call_command("seed_rbac", verbosity=0)
    user = User.objects.create_user(username="platform-audited")
    role = seeded_role("platform-administrator")
    grant(user, role)
    before = AuthorizationAuditEvent.objects.filter(action="PLATFORM_ADMIN_BYPASS").count()
    assert permission_granted(user, "platform.organizations.view", audit=True)
    assert AuthorizationAuditEvent.objects.filter(action="PLATFORM_ADMIN_BYPASS").count() == before + 1
    assert authorized_organization_ids(user, "platform.organizations.view") is None


def test_api_rejects_keycloak_role_claims_and_requires_database_roles(actor):
    client, user = actor
    token_with_claim = client.get(
        "/api/v1/organizations/",
        HTTP_AUTHORIZATION=client.defaults["HTTP_AUTHORIZATION"],
    )
    assert token_with_claim.status_code == 403
    assert not user.is_staff
    assert client.get("/api/v1/authorization/assignments/user-search/?search=ab").status_code == 403


def test_page_writes_need_rbac_and_editor_cannot_publish(actor):
    client, user = actor
    response = client.post("/api/pages/", {
        "title": "Unassigned", "slug": "unassigned", "content": "body",
    }, content_type="application/json")
    assert response.status_code == 403

    call_command("seed_rbac", verbosity=0)
    grant(user, Role.objects.get(code="editor"))
    assert permission_granted(user, "content.pages.create", audit=False) is True
    unpublished = client.post("/api/pages/", {
        "title": "Draft", "slug": "draft-page", "content": "body", "is_published": False,
    }, content_type="application/json")
    assert unpublished.status_code == 201, unpublished.content
    published = client.post("/api/pages/", {
        "title": "Published", "slug": "editor-published", "content": "body", "is_published": True,
    }, content_type="application/json")
    assert published.status_code == 403


def test_page_site_scope_is_derived_from_site_and_wrong_site_denies(actor):
    client, user = actor
    call_command("seed_rbac", verbosity=0)
    root, college = organization_tree()
    other = OrganizationUnit.objects.create(code="OTHER-COLLEGE", name="Other", organization_type=college.organization_type, parent=root)
    site = Site.objects.create(code="EDITOR-SITE", name="Editor site", organization_unit=college)
    other_site = Site.objects.create(code="OTHER-SITE", name="Other site", organization_unit=other)
    role = Role.objects.create(code="scoped-page-editor", name="Scoped Page Editor")
    RolePermission.objects.create(role=role, permission=Permission.objects.get(code="content.pages.create"))
    grant(user, role, UserRoleAssignment.Scope.SITE, organization=college, site=site)

    allowed = client.post("/api/pages/", {
        "title": "Scoped", "slug": "scoped-page", "content": "body", "site": site.pk,
    }, content_type="application/json")
    assert allowed.status_code == 201, allowed.content
    denied = client.post("/api/pages/", {
        "title": "Other", "slug": "other-page", "content": "body", "site": other_site.pk,
    }, content_type="application/json")
    assert denied.status_code == 403


def test_permission_catalog_is_read_only_and_unknown_codes_cannot_be_added(actor):
    client, user = actor
    call_command("seed_rbac", verbosity=0)
    grant(user, seeded_role("platform-administrator"))
    from apps.authorization.catalog import CAPABILITY_CODES
    assert client.get("/api/v1/authorization/permissions/").status_code == 200
    role_response = client.post("/api/v1/authorization/roles/", {
        "code": "custom-editor", "name": "Custom Editor", "description": "Safe role",
    }, content_type="application/json")
    assert role_response.status_code == 201
    custom_role = Role.objects.get(code="custom-editor")
    permissions_response = client.put(
        f"/api/v1/authorization/roles/{custom_role.code}/permissions/",
        {"permissions": ["content.pages.create", "invented.capability.run"]},
        content_type="application/json",
    )
    assert permissions_response.status_code == 400
    assert not custom_role.permission_links.exists()
    assert set(CAPABILITY_CODES) == set(Permission.objects.values_list("code", flat=True))


def test_role_administrator_cannot_modify_system_templates_or_grant_self(actor):
    client, user = actor
    call_command("seed_rbac", verbosity=0)
    grant(user, seeded_role("platform-administrator"))
    platform_role = Role.objects.get(code="platform-administrator")
    changed = client.patch(
        f"/api/v1/authorization/roles/{platform_role.pk}/",
        {"name": "Overridden"}, content_type="application/json",
    )
    assert changed.status_code == 404
    self_assignment = client.post("/api/v1/authorization/assignments/", {
        "user": user.pk, "role": Role.objects.get(code="viewer").pk, "scope": "PLATFORM",
    }, content_type="application/json")
    assert self_assignment.status_code == 403


def test_site_user_directory_filters_apply_to_platform_administrators(actor):
    """Unrestricted (platform-scope) readers used to bypass search and role filters."""
    client, admin = actor
    call_command("seed_rbac", verbosity=0)
    _root, college = organization_tree()
    site = Site.objects.create(code="IAM-FILTER", name="Filter Site", organization_unit=college)
    grant(admin, Role.objects.get(code="platform-administrator"))
    reviewer = Role.objects.get(code="reviewer")
    editor = Role.objects.get(code="editor")
    alpha = User.objects.create_user(username="alpha-member", email="alpha@uog.edu.et", first_name="Alpha", last_name="Member")
    beta = User.objects.create_user(username="beta-member", email="beta@uog.edu.et", first_name="Beta", last_name="Member")
    grant(alpha, reviewer, UserRoleAssignment.Scope.SITE, organization=college, site=site)
    grant(beta, editor, UserRoleAssignment.Scope.SITE, organization=college, site=site)
    base = f"/api/v1/authorization/assignments/site-users/?site={site.pk}"

    everyone = client.get(base)
    assert everyone.status_code == 200, everyone.content
    assert {row["user"] for row in everyone.json()["results"]} == {alpha.pk, beta.pk}
    searched = client.get(f"{base}&search=alpha")
    assert [row["user"] for row in searched.json()["results"]] == [alpha.pk]
    assert client.get(f"{base}&search=no-such-person").json()["results"] == []
    by_role = client.get(f"{base}&role={editor.pk}")
    assert [row["user"] for row in by_role.json()["results"]] == [beta.pk]


def test_site_user_directory_paginates_members_in_sql(actor):
    """Pages hold distinct members in a stable order; cost does not grow with the Site's size."""
    from django.db import connection
    from django.test.utils import CaptureQueriesContext
    from apps.accounts.models import AccountProfile

    client, admin = actor
    call_command("seed_rbac", verbosity=0)
    _root, college = organization_tree()
    site = Site.objects.create(code="IAM-PAGES", name="Paged Site", organization_unit=college)
    grant(admin, Role.objects.get(code="platform-administrator"))
    reviewer, editor = Role.objects.get(code="reviewer"), Role.objects.get(code="editor")
    members = []
    for index in range(23):
        user = User.objects.create_user(username=f"member-{index:02d}", email=f"m{index}@uog.edu.et", first_name="Member", last_name=f"L{index:02d}")
        grant(user, reviewer, UserRoleAssignment.Scope.SITE, organization=college, site=site)
        members.append(user)
    # One member holds two roles: still one row, carrying both assignments.
    grant(members[5], editor, UserRoleAssignment.Scope.SITE, organization=college, site=site)
    AccountProfile.objects.create(user=members[0], state="ACTIVE", picture=b"\xff\xd8jpeg")
    base = f"/api/v1/authorization/assignments/site-users/?site={site.pk}"

    first = client.get(base).json()
    second = client.get(f"{base}&page=2").json()
    assert first["count"] == 23
    assert [row["user"] for row in first["results"]] == [user.pk for user in members[:20]]
    assert [row["user"] for row in second["results"]] == [user.pk for user in members[20:]]
    row5 = next(row for row in first["results"] if row["user"] == members[5].pk)
    assert sorted(item["role_name"] for item in row5["assignments"]) == ["Editor", "Reviewer"]
    assert first["results"][0]["profile_picture"].startswith("data:image/jpeg;base64,")
    descending = client.get(f"{base}&ordering=-name").json()["results"]
    assert descending[0]["user"] == members[22].pk
    newest = client.get(f"{base}&ordering=-assigned_at").json()["results"]
    assert newest[0]["user"] == members[5].pk  # its Editor grant is the latest assignment

    with CaptureQueriesContext(connection) as small:
        client.get(f"{base}&page=2")
    for index in range(23, 60):
        user = User.objects.create_user(username=f"member-{index:02d}", email=f"m{index}@uog.edu.et", last_name=f"L{index:02d}")
        grant(user, reviewer, UserRoleAssignment.Scope.SITE, organization=college, site=site)
    with CaptureQueriesContext(connection) as large:
        client.get(f"{base}&page=2")
    assert len(large.captured_queries) == len(small.captured_queries)


def test_site_user_directory_and_identity_search_are_site_scoped(actor):
    client, admin = actor
    call_command("seed_rbac", verbosity=0)
    root, college = organization_tree()
    other_college = OrganizationUnit.objects.create(code="OTHER-COLLEGE-2", name="Other", organization_type=college.organization_type, parent=root)
    site = Site.objects.create(code="IAM-SITE", name="IAM Site", organization_unit=college)
    other_site = Site.objects.create(code="IAM-OTHER", name="Other Site", organization_unit=other_college)
    admin_role = Role.objects.get(code="site-administrator")
    grant(admin, admin_role, UserRoleAssignment.Scope.SITE, organization=college, site=site)
    target = User.objects.create_user(username="site-target", email="target@uog.edu.et", first_name="Site", last_name="Target")
    other_target = User.objects.create_user(username="other-target", email="other@uog.edu.et")
    grant(target, Role.objects.get(code="reviewer"), UserRoleAssignment.Scope.SITE, organization=college, site=site)
    grant(other_target, Role.objects.get(code="reviewer"), UserRoleAssignment.Scope.SITE, organization=other_college, site=other_site)

    listing = client.get(f"/api/v1/authorization/assignments/site-users/?site={site.pk}")
    assert listing.status_code == 200, listing.content
    assert {row["user"] for row in listing.json()["results"]} == {admin.pk, target.pk}
    target_row = next(row for row in listing.json()["results"] if row["user"] == target.pk)
    assert target_row["user_email"] == target.email
    assert target_row["assignments"][0]["role_name"] == "Reviewer"
    search = client.get(f"/api/v1/authorization/assignments/site-user-search/?site={site.pk}&search=other-target")
    assert search.status_code == 200
    assert [row["id"] for row in search.json()] == [other_target.pk]
    platform_search = client.get("/api/v1/authorization/assignments/user-search/?search=target")
    assert platform_search.status_code == 200, platform_search.content
    assert {row["id"] for row in platform_search.json()} == {target.pk, other_target.pk}
    assert "assigned_role_ids" not in platform_search.json()[0]
    assert client.get("/api/v1/authorization/assignments/user-search/?search=t").status_code == 400
    existing_search = client.get(f"/api/v1/authorization/assignments/site-user-search/?site={site.pk}&search=site-target")
    assert existing_search.json()[0]["assigned_role_ids"] == [Role.objects.get(code="reviewer").pk]
    assert client.get(f"/api/v1/authorization/assignments/site-users/?site={other_site.pk}").status_code == 403
    roles = client.get(f"/api/v1/authorization/assignments/site-roles/?site={site.pk}")
    assert roles.status_code == 200
    role_options = {role["code"]: role for role in roles.json()}
    assert set(role_options) == {
        "site-administrator",
        "editor",
        "publisher",
        "reviewer",
        "whoswho-reviewer",
        "whoswho-approver",
        "whoswho-publisher",
        "event-manager",
        "payments-officer",
        "payments-administrator",
        "gebeya-administrator",
        "gebeya-product-manager",
        "gebeya-auditor",
        "viewer",
    }
    assert "platform-administrator" not in role_options
    assert "organization-administrator" not in role_options
    for code in role_options:
        assert role_options[code]["assignable"] is True
    assigned = client.post("/api/v1/authorization/assignments/", {
        "user": other_target.pk,
        "role": Role.objects.get(code="publisher").pk,
        "scope": "SITE",
        "organization": college.pk,
        "site": site.pk,
    }, content_type="application/json")
    assert assigned.status_code == 201, assigned.content
    blocked = client.post("/api/v1/authorization/assignments/", {
        "user": other_target.pk,
        "role": Role.objects.get(code="platform-administrator").pk,
        "scope": "SITE",
        "organization": college.pk,
        "site": site.pk,
    }, content_type="application/json")
    assert blocked.status_code == 400


def test_last_active_site_administrator_cannot_be_revoked(actor):
    client, platform_admin = actor
    call_command("seed_rbac", verbosity=0)
    _root, college = organization_tree()
    site = Site.objects.create(code="LAST-ADMIN", name="Last Admin", organization_unit=college)
    target = User.objects.create_user(username="last-site-admin")
    grant(platform_admin, Role.objects.get(code="platform-administrator"))
    last_admin = grant(target, Role.objects.get(code="site-administrator"), UserRoleAssignment.Scope.SITE, organization=college, site=site)
    response = client.post(f"/api/v1/authorization/assignments/{last_admin.pk}/revoke/", {}, content_type="application/json")
    assert response.status_code == 403
    last_admin.refresh_from_db()
    assert last_admin.revoked_at is None
