"""Staff research keywords, publications, DOI/ORCID validation, steward auth, public omit."""
import pytest

from apps.cms.staff_affiliation_models import StaffAffiliation
from apps.cms.staff_profile_models import StaffProfile
from apps.cms.staff_research_models import StaffPublication, StaffPublicationAssociation, StaffProfileKeyword
from apps.sites.models import Module, Site, SiteDomain
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import enable_module_for_site
from tests.test_site_appearance_api import owner, _site_admin_client  # noqa: F401

pytestmark = pytest.mark.django_db


def _enable_staff(site):
    enable_module_for_site(site.pk, Module.objects.get(code="STAFF_DIRECTORY").pk)


def _create_profile(client, site, **fields):
    payload = {
        "full_name": "Ada Lovelace",
        "display_name": "Ada Lovelace",
        "slug": fields.pop("slug", "ada-research"),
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


def test_keywords_publications_order_duplicates_and_validation(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-RES-A", name="Research Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    created = _create_profile(client, site)
    profile_id = created.json()["id"]
    etag = created["ETag"]

    links = client.patch(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/",
        {
            "orcid": "0000-0002-1825-0097",
            "google_scholar_url": "https://scholar.google.com/citations?user=ABC",
            "research_url": "https://research.example.edu/ada",
        },
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert links.status_code == 200, links.content
    assert links.json()["orcid"] == "0000-0002-1825-0097"

    bad_orcid = client.patch(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/",
        {"orcid": "not-an-orcid"},
        content_type="application/json",
        HTTP_IF_MATCH=links["ETag"],
    )
    assert bad_orcid.status_code == 400

    keywords = client.put(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/research-keywords/",
        {"keywords": ["Symbolic Logic", "Computing", "symbolic logic"]},
        content_type="application/json",
    )
    assert keywords.status_code == 200, keywords.content
    labels = [row["label"] for row in keywords.json()["results"]]
    assert labels == ["Symbolic Logic", "Computing"]
    assert StaffProfileKeyword.objects.filter(staff_profile_id=profile_id).count() == 2

    keywords = client.put(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/research-keywords/",
        {"keywords": ["Computing"]},
        content_type="application/json",
    )
    assert [row["label"] for row in keywords.json()["results"]] == ["Computing"]

    p1 = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/publications/",
        {
            "title": "Notes on the Analytical Engine",
            "authors": "A. Lovelace",
            "year": 1843,
            "venue": "Scientific Memoirs",
            "doi": "10.1000/xyz123",
            "url": "https://example.edu/notes",
            "publication_type": "JOURNAL",
            "description": '<p>Safe</p><script>alert(1)</script>',
        },
        content_type="application/json",
    )
    assert p1.status_code == 201, p1.content
    assert "<script" not in (p1.json().get("publication_detail") or {}).get("description", "").lower()
    assoc1 = p1.json()["id"]

    p2 = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/publications/",
        {
            "title": "Sketch of the Analytical Engine",
            "authors": "L. F. Menabrea",
            "year": 1842,
            "publication_type": "REPORT",
        },
        content_type="application/json",
    )
    assert p2.status_code == 201, p2.content
    assoc2 = p2.json()["id"]

    listed = client.get(f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/publications/")
    assert [row["id"] for row in listed.json()["results"]] == [assoc1, assoc2]

    reordered = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/publications/reorder/",
        {"order": [assoc2, assoc1]},
        content_type="application/json",
    )
    assert reordered.status_code == 200, reordered.content
    assert [row["id"] for row in reordered.json()["results"]] == [assoc2, assoc1]

    # Same DOI creates a separate record with a warning (no auto-merge).
    dup = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/publications/",
        {
            "title": "Notes reprint",
            "doi": "https://doi.org/10.1000/xyz123",
            "publication_type": "OTHER",
        },
        content_type="application/json",
    )
    assert dup.status_code == 201, dup.content
    warnings = dup.json().get("duplicate_warnings") or []
    assert any(row.get("code") == "duplicate_doi" for row in warnings)
    assert StaffPublication.objects.filter(doi_normalized="10.1000/xyz123").count() == 2

    # Duplicate association for the same staff/publication is rejected.
    pub_id = p1.json()["publication"]
    again = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/publications/",
        {"publication": pub_id},
        content_type="application/json",
    )
    assert again.status_code == 400, again.content

    bad_doi = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/publications/",
        {"title": "Bad DOI", "doi": "not-a-doi", "publication_type": "OTHER"},
        content_type="application/json",
    )
    assert bad_doi.status_code == 400

    bad_url = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/publications/",
        {"title": "Bad URL", "url": "javascript:alert(1)", "publication_type": "OTHER"},
        content_type="application/json",
    )
    assert bad_url.status_code == 400


def test_shared_publication_public_omit_and_steward_auth(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    home = Site.objects.create(code="STAFF-RES-H", name="Home Research", organization_unit=owner)
    affiliate = Site.objects.create(code="STAFF-RES-F", name="Affiliate Research", organization_unit=owner)
    _enable_staff(home)
    _enable_staff(affiliate)
    _site_admin_client(client, oidc, home)

    first = _create_profile(client, home, slug="ada-shared")
    second = _create_profile(client, home, slug="charles-babbage", full_name="Charles Babbage", display_name="Charles Babbage")
    first_id = first.json()["id"]
    second_id = second.json()["id"]

    library = client.post(
        f"/api/v1/sites/{home.pk}/staff-publications/",
        {
            "title": "Shared Paper",
            "authors": "A. Lovelace; C. Babbage",
            "year": 1843,
            "doi": "10.5555/shared",
            "publication_type": "JOURNAL",
            "url": "https://example.edu/shared",
        },
        content_type="application/json",
    )
    assert library.status_code == 201, library.content
    publication_id = library.json()["id"]

    a1 = client.post(
        f"/api/v1/sites/{home.pk}/staff-profiles/{first_id}/publications/",
        {"publication": publication_id},
        content_type="application/json",
    )
    assert a1.status_code == 201, a1.content
    a2 = client.post(
        f"/api/v1/sites/{home.pk}/staff-profiles/{second_id}/publications/",
        {"publication": publication_id},
        content_type="application/json",
    )
    assert a2.status_code == 201, a2.content
    assert StaffPublicationAssociation.objects.filter(publication_id=publication_id).count() == 2

    client.put(
        f"/api/v1/sites/{home.pk}/staff-profiles/{first_id}/research-keywords/",
        {"keywords": ["Analytical engines"]},
        content_type="application/json",
    )
    detail = client.get(f"/api/v1/sites/{home.pk}/staff-profiles/{first_id}/")
    etag = detail["ETag"]
    orcid_patch = client.patch(
        f"/api/v1/sites/{home.pk}/staff-profiles/{first_id}/",
        {"orcid": "https://orcid.org/0000-0002-1825-0097"},
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert orcid_patch.status_code == 200, orcid_patch.content
    assert orcid_patch.json()["orcid"] == "0000-0002-1825-0097"
    etag = orcid_patch["ETag"]

    aff = client.post(
        f"/api/v1/sites/{home.pk}/staff-profiles/{first_id}/affiliations/",
        {"organization": owner.pk, "is_primary": True, "visibility": "PUBLIC"},
        content_type="application/json",
    )
    assert aff.status_code == 201, aff.content
    published = client.post(
        f"/api/v1/sites/{home.pk}/staff-profiles/{first_id}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert published.status_code == 200, published.content

    # Draft/unpublished second profile research must not appear publicly.
    activate_site(home.pk)
    SiteDomain.objects.create(site=home, hostname="research.staff.test", is_primary=True, status="ACTIVE")
    client.defaults.clear()
    missing = client.get("/api/v1/site-context/staff/charles-babbage/", HTTP_HOST="research.staff.test")
    assert missing.status_code == 404

    public = client.get("/api/v1/site-context/staff/ada-shared/", HTTP_HOST="research.staff.test")
    assert public.status_code == 200, public.content
    body = public.json()
    assert body["research_keywords"] == ["Analytical engines"]
    assert body["publications"][0]["title"] == "Shared Paper"
    assert body["publications"][0]["doi_url"] == "https://doi.org/10.5555/shared"
    assert body["orcid"] == "0000-0002-1825-0097"
    assert body["orcid_url"] == "https://orcid.org/0000-0002-1825-0097"
    assert "javascript:" not in (body["publications"][0].get("url") or "")

    # Non-steward Site Admin cannot edit canonical research.
    _site_admin_client(client, oidc, affiliate)
    visible = client.get(f"/api/v1/sites/{affiliate.pk}/staff-profiles/{first_id}/")
    assert visible.status_code == 200
    assert visible.json()["can_edit_canonical"] is False
    blocked_kw = client.put(
        f"/api/v1/sites/{affiliate.pk}/staff-profiles/{first_id}/research-keywords/",
        {"keywords": ["Hacked"]},
        content_type="application/json",
    )
    assert blocked_kw.status_code == 403, blocked_kw.content
    blocked_pub = client.post(
        f"/api/v1/sites/{affiliate.pk}/staff-profiles/{first_id}/publications/",
        {"title": "Hacked", "publication_type": "OTHER"},
        content_type="application/json",
    )
    assert blocked_pub.status_code == 403, blocked_pub.content
    assert StaffProfile.objects.get(pk=first_id).status == "PUBLISHED"
    assert StaffAffiliation.objects.filter(staff_profile_id=first_id).count() == 1
