"""Staff profile CRUD: stewardship, publication eligibility, concurrency, archive and RBAC."""
import pytest
from django.contrib.auth import get_user_model

from apps.cms.staff_profile_models import StaffProfile, StaffProfileStatus
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.models import Module, Site
from apps.sites.services.modules import enable_module_for_site
from tests.test_site_appearance_api import owner, _site_admin_client  # noqa: F401

pytestmark = pytest.mark.django_db


def _enable_staff(site):
    enable_module_for_site(site.pk, Module.objects.get(code="STAFF_DIRECTORY").pk)


def _dept(parent, code="STAFF-P-DEPT", name="Department"):
    department_type, _ = OrganizationType.objects.get_or_create(
        code="DEPARTMENT", defaults={"name": "Department"},
    )
    return OrganizationUnit.objects.create(
        code=code, name=name, organization_type=department_type, parent=parent,
    )


def _create_draft(client, site, **fields):
    payload = {
        "full_name": "Ada Lovelace",
        "display_name": "Ada Lovelace",
        "slug": "ada-lovelace",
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


def test_site_admin_creates_and_edits_draft_profile(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-P-A", name="Staff A", organization_unit=owner)
    _enable_staff(site)
    actor = _site_admin_client(client, oidc, site)
    created = _create_draft(client, site)
    body = created.json()
    assert body["status"] == "DRAFT"
    assert body["home_site"] == site.pk
    assert body["steward_organization"] == owner.pk
    assert body["can_edit_canonical"] is True
    assert StaffProfile.objects.filter(pk=body["id"], created_by=actor).exists()
    # Creating a profile must not create a CMS/Keycloak user for the person.
    assert get_user_model().objects.filter(username__icontains="ada").count() == 0

    etag = created["ETag"]
    updated = client.patch(
        f"/api/v1/sites/{site.pk}/staff-profiles/{body['id']}/",
        {"professional_title": "Associate Professor", "full_name": "Ada Lovelace"},
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert updated.status_code == 200, updated.content
    assert updated.json()["professional_title"] == "Associate Professor"
    assert updated.json()["version"] == 2


def test_required_fields_and_slug_uniqueness(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-P-SLUG", name="Slug Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    first = _create_draft(client, site, slug="shared-slug")
    second = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/",
        {
            "full_name": "Other Person",
            "slug": "shared-slug",
            "category": "OTHER",
            "professional_title": "Lecturer",
        },
        content_type="application/json",
    )
    assert second.status_code == 400, second.content
    assert "slug" in second.json()["error"]["details"]

    etag = first["ETag"]
    affiliation = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{first.json()['id']}/affiliations/",
        {"organization": owner.pk, "is_primary": True, "visibility": "PUBLIC"},
        content_type="application/json",
    )
    assert affiliation.status_code == 201, affiliation.content
    publish = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{first.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert publish.status_code == 200, publish.content
    assert publish.json()["status"] == "PUBLISHED"

    incomplete = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/",
        {"full_name": "", "slug": "empty-name"},
        content_type="application/json",
    )
    assert incomplete.status_code == 201, incomplete.content
    draft_id = incomplete.json()["id"]
    blocked = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{draft_id}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=incomplete["ETag"],
    )
    assert blocked.status_code == 400
    details = blocked.json()["error"]["details"]
    assert "full_name" in details or "professional_title" in details or "status" in details


def test_publish_requires_active_public_affiliation(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-P-PUB", name="Publish Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    created = _create_draft(client, site, slug="requires-affiliation")

    blocked = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{created.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert blocked.status_code == 400, blocked.content
    assert "status" in blocked.json()["error"]["details"]

    department = _dept(owner)
    hidden = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{created.json()['id']}/affiliations/",
        {"organization": department.pk, "is_primary": True, "visibility": "HIDDEN"},
        content_type="application/json",
    )
    assert hidden.status_code == 201, hidden.content
    still_blocked = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{created.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert still_blocked.status_code == 400
    assert "status" in still_blocked.json()["error"]["details"]

    visible = client.patch(
        f"/api/v1/sites/{site.pk}/staff-profiles/{created.json()['id']}/affiliations/{hidden.json()['id']}/",
        {"visibility": "PUBLIC"},
        content_type="application/json",
        HTTP_IF_MATCH=hidden["ETag"],
    )
    assert visible.status_code == 200, visible.content
    ok = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{created.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert ok.status_code == 200, ok.content
    assert ok.json()["status"] == "PUBLISHED"


def test_list_supports_search_filters_and_pagination(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-P-LIST", name="List Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    for index in range(3):
        _create_draft(
            client,
            site,
            full_name=f"Person {index}",
            display_name=f"Person {index}",
            slug=f"person-{index}",
            category="FACULTY" if index == 0 else "RESEARCH",
            professional_title="Lecturer",
        )
    listed = client.get(f"/api/v1/sites/{site.pk}/staff-profiles/?search=Person%200&category=FACULTY")
    assert listed.status_code == 200
    assert listed.json()["count"] == 1
    assert listed.json()["results"][0]["slug"] == "person-0"
    page = client.get(f"/api/v1/sites/{site.pk}/staff-profiles/?page_size=2&page=1")
    assert page.status_code == 200
    assert len(page.json()["results"]) == 2
    assert page.json()["count"] == 3


def test_list_rows_include_affiliations_with_constant_query_count(client, oidc, owner, settings):
    from django.db import connection
    from django.test.utils import CaptureQueriesContext

    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-P-NPLUS", name="Query Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)

    def add_profile(index):
        created = _create_draft(
            client, site, full_name=f"Member {index}", display_name=f"Member {index}", slug=f"member-{index}",
        )
        response = client.post(
            f"/api/v1/sites/{site.pk}/staff-profiles/{created.json()['id']}/affiliations/",
            {"organization": owner.pk, "is_primary": True, "visibility": "PUBLIC", "position": "Lecturer"},
            content_type="application/json",
        )
        assert response.status_code == 201, response.content

    url = f"/api/v1/sites/{site.pk}/staff-profiles/"
    add_profile(0)
    with CaptureQueriesContext(connection) as one_row:
        single = client.get(url)
    assert single.status_code == 200
    for index in range(1, 5):
        add_profile(index)
    with CaptureQueriesContext(connection) as many_rows:
        listed = client.get(url)
    assert listed.status_code == 200

    rows = listed.json()["results"]
    assert len(rows) == 5
    assert rows[0]["affiliations"][0]["organization"] == owner.pk
    assert rows[0]["affiliations"][0]["is_primary"] is True
    # The list is a summary; the full credential and research lists come from the detail view.
    assert "publications" not in rows[0]
    assert len(many_rows.captured_queries) == len(one_row.captured_queries)


def test_duplicate_name_warns_without_merge_and_allows_identical_names(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-P-DUP", name="Dup Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    first = _create_draft(client, site, full_name="Jane Doe", display_name="Jane Doe", slug="jane-doe-1")
    second = _create_draft(client, site, full_name="Jane Doe", display_name="Jane Doe", slug="jane-doe-2")
    assert second.status_code == 201
    warnings = second.json()["duplicate_warnings"]
    assert any(item["code"] == "same_full_name" for item in warnings)
    assert StaffProfile.objects.filter(full_name="Jane Doe").count() == 2
    assert first.json()["id"] != second.json()["id"]


def test_archive_retains_row_and_audit(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-P-ARC", name="Archive Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    created = _create_draft(client, site, slug="archive-me")
    profile_id = created.json()["id"]
    archived = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/archive/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert archived.status_code == 200, archived.content
    row = StaffProfile.objects.get(pk=profile_id)
    assert row.status == StaffProfileStatus.ARCHIVED
    assert row.archived_at is not None
    from apps.audit.models import AuditEvent
    assert AuditEvent.objects.filter(entity_id=str(profile_id), action__icontains="STAFF_PROFILE").exists()


def test_non_steward_cannot_edit_canonical_fields(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    a = Site.objects.create(code="STAFF-P-STEW", name="Steward", organization_unit=owner)
    b = Site.objects.create(code="STAFF-P-OTH", name="Other", organization_unit=owner)
    _enable_staff(a)
    _enable_staff(b)
    _site_admin_client(client, oidc, a)
    created = _create_draft(client, a, slug="stewarded")
    profile_id = created.json()["id"]
    affiliation = client.post(
        f"/api/v1/sites/{a.pk}/staff-profiles/{profile_id}/affiliations/",
        {"organization": owner.pk, "is_primary": True, "visibility": "PUBLIC"},
        content_type="application/json",
    )
    assert affiliation.status_code == 201, affiliation.content
    published = client.post(
        f"/api/v1/sites/{a.pk}/staff-profiles/{profile_id}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert published.status_code == 200, published.content
    etag = published["ETag"]

    client.defaults.clear()
    _site_admin_client(client, oidc, b)
    # Visible in org scope for read, but canonical PATCH is denied.
    listed = client.get(f"/api/v1/sites/{b.pk}/staff-profiles/")
    assert listed.status_code == 200
    assert any(row["id"] == profile_id for row in listed.json()["results"])
    denied = client.patch(
        f"/api/v1/sites/{b.pk}/staff-profiles/{profile_id}/",
        {"professional_title": "Hijacked"},
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert denied.status_code == 403
    assert StaffProfile.objects.get(pk=profile_id).professional_title == "Professor"
    denied_unpublish = client.post(
        f"/api/v1/sites/{b.pk}/staff-profiles/{profile_id}/unpublish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert denied_unpublish.status_code == 403


def test_optimistic_concurrency_conflict(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-P-ETAG", name="ETag Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    created = _create_draft(client, site, slug="etag-me")
    profile_id = created.json()["id"]
    stale = created["ETag"]
    saved = client.patch(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/",
        {"professional_title": "Updated"},
        content_type="application/json",
        HTTP_IF_MATCH=stale,
    )
    assert saved.status_code == 200
    conflict = client.patch(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/",
        {"professional_title": "Stale"},
        content_type="application/json",
        HTTP_IF_MATCH=stale,
    )
    assert conflict.status_code == 412
    missing = client.patch(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/",
        {"professional_title": "No tag"},
        content_type="application/json",
    )
    assert missing.status_code == 428


def test_publish_rechecks_affiliation_state_after_concurrent_change(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-P-CONC", name="Concurrent Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    created = _create_draft(client, site, slug="concurrent-publish")
    profile_id = created.json()["id"]
    affiliation = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/affiliations/",
        {"organization": owner.pk, "is_primary": True, "visibility": "PUBLIC"},
        content_type="application/json",
    )
    assert affiliation.status_code == 201, affiliation.content

    ended = client.patch(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/affiliations/{affiliation.json()['id']}/",
        {"ends_on": "2000-01-01", "is_primary": False},
        content_type="application/json",
        HTTP_IF_MATCH=affiliation["ETag"],
    )
    assert ended.status_code == 200, ended.content

    blocked = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert blocked.status_code == 400, blocked.content
    assert "status" in blocked.json()["error"]["details"]


def test_steward_can_unpublish_back_to_draft(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-P-UNPUB", name="Unpublish Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    created = _create_draft(client, site, slug="unpublish-me")
    profile_id = created.json()["id"]
    affiliation = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/affiliations/",
        {"organization": owner.pk, "is_primary": True, "visibility": "PUBLIC"},
        content_type="application/json",
    )
    assert affiliation.status_code == 201, affiliation.content
    published = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert published.status_code == 200, published.content

    unpublished = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/unpublish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=published["ETag"],
    )
    assert unpublished.status_code == 200, unpublished.content
    assert unpublished.json()["status"] == "DRAFT"


def test_institutional_identifier_unique_when_set(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-P-ID", name="ID Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    _create_draft(client, site, slug="id-one", institutional_identifier="UOG-100")
    duplicate = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/",
        {
            "full_name": "Other",
            "slug": "id-two",
            "institutional_identifier": "UOG-100",
            "category": "OTHER",
            "professional_title": "Staff",
        },
        content_type="application/json",
    )
    assert duplicate.status_code == 400
    details = duplicate.json().get("error", {}).get("details", duplicate.json())
    assert "institutional_identifier" in details


def test_social_links_are_validated_per_platform_and_respect_public_visibility(client, oidc, owner, settings):
    from apps.cms.api.staff_profiles import serialize_public_staff_profile

    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-P-SOCIAL", name="Social Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    created = _create_draft(
        client,
        site,
        slug="social-person",
        social_links=[
            {"platform": "LINKEDIN", "url": "https://www.linkedin.com/in/ada"},
            {"platform": "X", "url": "https://x.com/ada"},
        ],
    )
    body = created.json()
    assert body["social_links"] == [
        {"platform": "LINKEDIN", "url": "https://www.linkedin.com/in/ada"},
        {"platform": "X", "url": "https://x.com/ada"},
    ]
    assert body["contact_visibility"]["social_links"] is True

    url = f"/api/v1/sites/{site.pk}/staff-profiles/{body['id']}/"
    wrong_host = client.patch(
        url,
        {"social_links": [{"platform": "LINKEDIN", "url": "https://evil.example/in/ada"}]},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert wrong_host.status_code == 400, wrong_host.content
    assert "social_links" in wrong_host.json()["error"]["details"]

    duplicate = client.patch(
        url,
        {"social_links": [
            {"platform": "GITHUB", "url": "https://github.com/ada"},
            {"platform": "GITHUB", "url": "https://github.com/ada2"},
        ]},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert duplicate.status_code == 400, duplicate.content

    plain_http = client.patch(
        url,
        {"social_links": [{"platform": "FACEBOOK", "url": "http://facebook.com/ada"}]},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert plain_http.status_code == 400, plain_http.content

    profile = StaffProfile.objects.get(pk=body["id"])
    assert serialize_public_staff_profile(profile)["social_links"][0]["platform"] == "LINKEDIN"
    profile.contact_visibility = {**profile.contact_visibility, "social_links": False}
    profile.save(update_fields=["contact_visibility"])
    assert "social_links" not in serialize_public_staff_profile(profile)
