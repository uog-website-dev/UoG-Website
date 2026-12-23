"""Staff qualifications, experience and biography: CRUD, order, sanitize, steward auth."""
from datetime import date, timedelta

import pytest

from apps.cms.staff_affiliation_models import StaffAffiliation
from apps.cms.staff_credential_models import StaffExperience, StaffQualification
from apps.cms.staff_profile_models import StaffProfile
from apps.organizations.models import OrganizationUnit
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
        "slug": fields.pop("slug", "ada-credentials"),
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


def test_qualifications_experience_order_and_validation(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="STAFF-CRED-A", name="Cred Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)
    created = _create_profile(client, site)
    profile_id = created.json()["id"]
    status_before = created.json()["status"]

    q1 = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/qualifications/",
        {"degree": "PhD", "field": "Mathematics", "institution": "UoG", "year_completed": 1843},
        content_type="application/json",
    )
    assert q1.status_code == 201, q1.content
    q2 = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/qualifications/",
        {"degree": "BSc", "field": "Computing", "institution": "UoG", "year_completed": 1840},
        content_type="application/json",
    )
    assert q2.status_code == 201, q2.content
    listed = client.get(f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/qualifications/")
    assert [row["degree"] for row in listed.json()["results"]] == ["PhD", "BSc"]

    reordered = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/qualifications/reorder/",
        {"order": [q2.json()["id"], q1.json()["id"]]},
        content_type="application/json",
    )
    assert reordered.status_code == 200, reordered.content
    assert [row["degree"] for row in reordered.json()["results"]] == ["BSc", "PhD"]

    bad_year = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/qualifications/",
        {"degree": "MSc", "year_completed": 999},
        content_type="application/json",
    )
    assert bad_year.status_code == 400

    e1 = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/experiences/",
        {"employer": "Analytical Engine Lab", "role_title": "Director", "starts_on": "1842-01-01"},
        content_type="application/json",
    )
    assert e1.status_code == 201, e1.content
    e2 = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/experiences/",
        {"employer": "Royal Society", "role_title": "Fellow", "starts_on": "1843-01-01"},
        content_type="application/json",
    )
    assert e2.status_code == 201, e2.content
    bad_dates = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/experiences/",
        {
            "employer": "Bad Range",
            "starts_on": (date.today() + timedelta(days=10)).isoformat(),
            "ends_on": date.today().isoformat(),
        },
        content_type="application/json",
    )
    assert bad_dates.status_code == 400

    # Editing credentials must not change affiliations or publication status.
    assert StaffAffiliation.objects.filter(staff_profile_id=profile_id).count() == 0
    assert StaffProfile.objects.get(pk=profile_id).status == status_before
    assert StaffQualification.objects.filter(staff_profile_id=profile_id).count() == 2
    assert StaffExperience.objects.filter(staff_profile_id=profile_id).count() == 2


def test_biography_sanitized_empty_sections_and_steward_auth(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    home = Site.objects.create(code="STAFF-CRED-H", name="Home Cred", organization_unit=owner)
    # Same Organization scope so the profile is visible, but not the stewarding home Site.
    affiliate = Site.objects.create(code="STAFF-CRED-F", name="Affiliate Cred", organization_unit=owner)
    _enable_staff(home)
    _enable_staff(affiliate)
    _site_admin_client(client, oidc, home)
    created = _create_profile(client, home, slug="ada-bio")
    profile_id = created.json()["id"]
    etag = created["ETag"]

    saved = client.patch(
        f"/api/v1/sites/{home.pk}/staff-profiles/{profile_id}/",
        {
            "biography": '<p>Safe</p><script>alert(1)</script><img src=x onerror=alert(1)>',
            "teaching_interests": "",
            "responsibilities": "<p>Leads analytics</p>",
        },
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert saved.status_code == 200, saved.content
    body = saved.json()
    assert "<script" not in body["biography"].lower()
    assert "onerror" not in body["biography"].lower()
    assert "Safe" in body["biography"]
    assert body["teaching_interests"] == ""
    assert "Leads analytics" in body["responsibilities"]
    assert body["about_sections"] == [{"title": "Responsibilities", "body": body["responsibilities"]}]

    sectioned = client.patch(
        f"/api/v1/sites/{home.pk}/staff-profiles/{profile_id}/",
        {
            "about_sections": [
                {"title": "Grants and awards", "body": "<p>Campus teaching grant</p><script>alert(1)</script>"},
                {"title": "", "body": ""},
            ],
        },
        content_type="application/json",
        HTTP_IF_MATCH=saved["ETag"],
    )
    assert sectioned.status_code == 200, sectioned.content
    section_body = sectioned.json()
    assert section_body["about_sections"][0]["title"] == "Grants and awards"
    assert "Campus teaching grant" in section_body["about_sections"][0]["body"]
    assert "<script" not in section_body["about_sections"][0]["body"].lower()
    assert section_body["responsibilities"] == ""

    qual = client.post(
        f"/api/v1/sites/{home.pk}/staff-profiles/{profile_id}/qualifications/",
        {"degree": "PhD", "field": "Math", "institution": "UoG", "year_completed": 1843},
        content_type="application/json",
    )
    assert qual.status_code == 201, qual.content
    aff = client.post(
        f"/api/v1/sites/{home.pk}/staff-profiles/{profile_id}/affiliations/",
        {"organization": owner.pk, "is_primary": True, "visibility": "PUBLIC"},
        content_type="application/json",
    )
    assert aff.status_code == 201, aff.content
    published = client.post(
        f"/api/v1/sites/{home.pk}/staff-profiles/{profile_id}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=sectioned["ETag"],
    )
    assert published.status_code == 200, published.content

    activate_site(home.pk)
    SiteDomain.objects.create(site=home, hostname="cred.staff.test", is_primary=True, status="ACTIVE")
    client.defaults.clear()
    public = client.get("/api/v1/site-context/staff/ada-bio/", HTTP_HOST="cred.staff.test")
    assert public.status_code == 200, public.content
    public_body = public.json()
    assert "biography" in public_body
    assert "teaching_interests" not in public_body
    assert "responsibilities" not in public_body
    assert public_body["about_sections"][0]["title"] == "Grants and awards"
    assert public_body["qualifications"][0]["degree"] == "PhD"
    assert "experiences" not in public_body
    assert "<script" not in public_body["biography"].lower()

    # Non-steward Site Admin can view but cannot change qualifications.
    _site_admin_client(client, oidc, affiliate)
    visible = client.get(f"/api/v1/sites/{affiliate.pk}/staff-profiles/{profile_id}/")
    assert visible.status_code == 200, visible.content
    assert visible.json()["can_edit_canonical"] is False
    blocked = client.post(
        f"/api/v1/sites/{affiliate.pk}/staff-profiles/{profile_id}/qualifications/",
        {"degree": "Hacked"},
        content_type="application/json",
    )
    assert blocked.status_code == 403, blocked.content
    assert StaffQualification.objects.filter(staff_profile_id=profile_id).count() == 1
    assert StaffProfile.objects.get(pk=profile_id).status == "PUBLISHED"
    assert StaffAffiliation.objects.filter(staff_profile_id=profile_id).count() == 1
