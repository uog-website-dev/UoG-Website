"""Staff photograph and contact visibility: media auth, privacy and public payloads."""
import uuid

import pytest

from apps.cms.staff_profile_models import StaffProfile
from apps.media.models import MediaAsset
from apps.media.services import _media_write_session
from apps.sites.models import Module, Site, SiteDomain
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import enable_module_for_site
from tests.test_site_appearance_api import owner, _site_admin_client  # noqa: F401

pytestmark = pytest.mark.django_db


def _enable_staff(site):
    enable_module_for_site(site.pk, Module.objects.get(code="STAFF_DIRECTORY").pk)


def _ready_image(site, user, *, mime="image/png", name="portrait.png"):
    with _media_write_session(user, site.pk):
        asset = MediaAsset.objects.create(
            site=site,
            storage_reference=f"platform-private:sites/{site.pk}/staff/{uuid.uuid4()}",
            original_filename=name,
            detected_mime=mime,
            byte_count=128,
            checksum="c" * 64,
            status="PENDING",
            width=400,
            height=400,
            created_by=user,
            updated_by=user,
        )
        asset.status = "READY"
        asset.save(update_fields=("status",))
    return asset


def _create_profile(client, site, **fields):
    payload = {
        "full_name": "Ada Lovelace",
        "display_name": "Ada Lovelace",
        "slug": fields.pop("slug", "ada-lovelace-photo"),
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


def test_photo_picker_preview_and_foreign_media_rejected(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    a = Site.objects.create(code="STAFF-M-A", name="Media A", organization_unit=owner)
    b = Site.objects.create(code="STAFF-M-B", name="Media B", organization_unit=owner)
    _enable_staff(a)
    _enable_staff(b)
    actor = _site_admin_client(client, oidc, a)
    foreign = _ready_image(b, actor)
    local = _ready_image(a, actor)

    created = _create_profile(client, a)
    profile_id = created.json()["id"]
    etag = created["ETag"]

    rejected = client.patch(
        f"/api/v1/sites/{a.pk}/staff-profiles/{profile_id}/",
        {"photo_asset": str(foreign.pk), "photo_alt_text": "Foreign"},
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert rejected.status_code == 400
    details = rejected.json().get("error", {}).get("details", rejected.json())
    assert "photo_asset" in details

    saved = client.patch(
        f"/api/v1/sites/{a.pk}/staff-profiles/{profile_id}/",
        {
            "photo_asset": str(local.pk),
            "photo_alt_text": "Ada portrait",
            "institutional_email": "ada@uog.edu.et",
            "office_phone": "+251111",
            "office_location": "Block A",
            "professional_website": "https://uog.edu.et/ada",
            "contact_visibility": {
                "photo": True,
                "institutional_email": False,
                "office_phone": False,
                "office_location": True,
                "professional_website": True,
                "approved_external_links": True,
            },
        },
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert saved.status_code == 200, saved.content
    body = saved.json()
    assert body["photo_asset"] == str(local.pk)
    assert body["photo_url"].endswith(f"/assets/{local.pk}/image/?variant=display")
    assert body["institutional_email"] == "ada@uog.edu.et"


def test_removing_photo_preserves_media_asset(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-M-CLR", name="Clear Photo", organization_unit=owner)
    _enable_staff(site)
    actor = _site_admin_client(client, oidc, site)
    asset = _ready_image(site, actor)
    created = _create_profile(client, site, slug="clear-photo")
    profile_id = created.json()["id"]
    attached = client.patch(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/",
        {"photo_asset": str(asset.pk), "photo_alt_text": "Portrait"},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert attached.status_code == 200
    cleared = client.patch(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/",
        {"photo_asset": None},
        content_type="application/json",
        HTTP_IF_MATCH=attached["ETag"],
    )
    assert cleared.status_code == 200, cleared.content
    assert cleared.json()["photo_asset"] is None
    assert cleared.json()["photo_url"] is None
    assert MediaAsset.objects.filter(pk=asset.pk, deleted_at__isnull=True).exists()


def test_invalid_email_url_and_file_types_rejected(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-M-VAL", name="Validate", organization_unit=owner)
    _enable_staff(site)
    actor = _site_admin_client(client, oidc, site)
    pdf = _ready_image(site, actor, mime="application/pdf", name="cv.pdf")
    created = _create_profile(client, site, slug="validate-me")
    profile_id = created.json()["id"]
    etag = created["ETag"]

    for payload in (
        {"institutional_email": "not-an-email"},
        {"professional_website": "javascript:alert(1)"},
        {"professional_website": "ftp://files.example"},
        {"photo_asset": str(pdf.pk), "photo_alt_text": "PDF"},
        {"approved_external_links": [{"label": "Bad", "url": "javascript:alert(1)"}]},
    ):
        response = client.patch(
            f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/",
            payload,
            content_type="application/json",
            HTTP_IF_MATCH=etag,
        )
        assert response.status_code == 400, payload


def test_public_payload_omits_private_contacts_and_shows_fallback_fields(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-M-PUB", name="Public Staff", organization_unit=owner)
    activate_site(site.pk)
    SiteDomain.objects.create(site=site, hostname="staff-media.uog.edu.et", is_primary=True, status="ACTIVE")
    _enable_staff(site)
    actor = _site_admin_client(client, oidc, site)
    asset = _ready_image(site, actor)
    created = _create_profile(client, site, slug="public-ada")
    profile_id = created.json()["id"]
    saved = client.patch(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/",
        {
            "photo_asset": str(asset.pk),
            "photo_alt_text": "Ada",
            "institutional_email": "private@uog.edu.et",
            "office_phone": "+251000",
            "office_location": "Lab 3",
            "professional_website": "https://uog.edu.et/ada",
            "contact_visibility": {
                "photo": True,
                "institutional_email": False,
                "office_phone": False,
                "office_location": True,
                "professional_website": True,
                "approved_external_links": False,
            },
        },
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert saved.status_code == 200, saved.content
    # Public eligibility requires an active public Organization affiliation.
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
        HTTP_IF_MATCH=saved["ETag"],
    )
    assert published.status_code == 200, published.content

    client.defaults.clear()
    public = client.get("/api/v1/site-context/staff/public-ada/", HTTP_HOST="staff-media.uog.edu.et")
    assert public.status_code == 200, public.content
    body = public.json()
    assert "institutional_email" not in body
    assert "office_phone" not in body
    assert "approved_external_links" not in body
    assert "contact_visibility" not in body
    assert body["office_location"] == "Lab 3"
    assert body["professional_website"] == "https://uog.edu.et/ada"
    assert body["photo_url"] == f"/api/v1/site-context/media/{asset.pk}/?variant=display"
    assert public["Cache-Control"] == "private, no-store"

    listing = client.get("/api/v1/site-context/staff/", HTTP_HOST="staff-media.uog.edu.et")
    assert listing.status_code == 200
    assert listing.json()["count"] == 1
    assert "institutional_email" not in listing.json()["results"][0]
    assert listing["Cache-Control"] == "private, no-store"

    # Hidden photo omits photo_url so public UI uses fallback avatar.
    _site_admin_client(client, oidc, site)
    detail = client.get(f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/")
    hidden = client.patch(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/",
        {"contact_visibility": {**detail.json()["contact_visibility"], "photo": False}},
        content_type="application/json",
        HTTP_IF_MATCH=detail["ETag"],
    )
    assert hidden.status_code == 200
    client.defaults.clear()
    public_hidden = client.get("/api/v1/site-context/staff/public-ada/", HTTP_HOST="staff-media.uog.edu.et")
    assert public_hidden.status_code == 200
    assert "photo_url" not in public_hidden.json()
    assert StaffProfile.objects.get(pk=profile_id).photo_asset_id == asset.pk
    _site_admin_client(client, oidc, site)
    unpublished = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/unpublish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=hidden["ETag"],
    )
    assert unpublished.status_code == 200, unpublished.content
    client.defaults.clear()
    removed = client.get("/api/v1/site-context/staff/public-ada/", HTTP_HOST="staff-media.uog.edu.et")
    assert removed.status_code == 404
    listed_after_unpublish = client.get("/api/v1/site-context/staff/", HTTP_HOST="staff-media.uog.edu.et")
    assert listed_after_unpublish.status_code == 200
    assert listed_after_unpublish.json()["count"] == 0
    # Canonical id/slug resolver: UUID-prefixed route resolves but does not widen scope.
    _site_admin_client(client, oidc, site)
    restored = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=unpublished["ETag"],
    )
    assert restored.status_code == 200, restored.content
    client.defaults.clear()
    by_id = client.get(f"/api/v1/site-context/staff/{profile_id}-anything/", HTTP_HOST="staff-media.uog.edu.et")
    assert by_id.status_code == 200, by_id.content
    assert by_id.json()["slug"] == "public-ada"


def test_public_profile_route_stays_host_scoped_and_hides_unpublished(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    university = owner.parent
    other_org = owner
    if university is not None:
        from apps.organizations.models import OrganizationUnit
        other_org = OrganizationUnit.objects.create(
            code="STAFF-M-OTHER-ORG",
            name="Other Staff Org",
            organization_type=owner.organization_type,
            parent=university,
        )
    other_college = Site.objects.create(code="STAFF-M-OTHER", name="Other Staff", organization_unit=other_org)
    site = Site.objects.create(code="STAFF-M-THIS", name="This Staff", organization_unit=owner)
    activate_site(site.pk)
    activate_site(other_college.pk)
    SiteDomain.objects.create(site=site, hostname="scope-a.staff.uog.edu.et", is_primary=True, status="ACTIVE")
    SiteDomain.objects.create(site=other_college, hostname="scope-b.staff.uog.edu.et", is_primary=True, status="ACTIVE")
    _enable_staff(site)
    _enable_staff(other_college)

    _site_admin_client(client, oidc, site)
    draft = _create_profile(client, site, slug="draft-hidden")
    published = _create_profile(client, site, slug="published-visible")
    published_id = published.json()["id"]
    aff = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{published_id}/affiliations/",
        {"organization": owner.pk, "is_primary": True, "visibility": "PUBLIC"},
        content_type="application/json",
    )
    assert aff.status_code == 201, aff.content
    ok = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{published_id}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=published["ETag"],
    )
    assert ok.status_code == 200, ok.content

    client.defaults.clear()
    hidden = client.get("/api/v1/site-context/staff/draft-hidden/", HTTP_HOST="scope-a.staff.uog.edu.et")
    assert hidden.status_code == 404
    visible = client.get("/api/v1/site-context/staff/published-visible/", HTTP_HOST="scope-a.staff.uog.edu.et")
    assert visible.status_code == 200
    offsite = client.get("/api/v1/site-context/staff/published-visible/", HTTP_HOST="scope-b.staff.uog.edu.et")
    assert offsite.status_code == 404
