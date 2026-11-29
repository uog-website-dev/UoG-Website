"""Alphabetical Staff Directory: letter filter, honorifics, Unicode, URL/pagination."""
import pytest

from apps.cms.staff_directory_names import (
    directory_keys_for_profile,
    directory_letter_for_name,
    normalize_directory_sort_key,
    parse_directory_letter,
)
from apps.cms.staff_profile_models import StaffProfile
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.models import Module, Site, SiteDomain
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


def _create_and_publish(client, site, **fields):
    organization_id = fields.pop("organization_id", None)
    payload = {
        "full_name": fields.pop("full_name", "Ada Lovelace"),
        "display_name": fields.pop("display_name", "Ada Lovelace"),
        "slug": fields.pop("slug", "ada-alpha"),
        "category": fields.pop("category", "FACULTY"),
        "professional_title": fields.pop("professional_title", "Professor"),
        **fields,
    }
    created = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/",
        payload,
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    profile_id = created.json()["id"]
    if organization_id is not None:
        affiliated = client.post(
            f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/affiliations/",
            {"organization": organization_id, "is_primary": True, "visibility": "PUBLIC"},
            content_type="application/json",
        )
        assert affiliated.status_code == 201, affiliated.content
    published = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert published.status_code == 200, published.content
    return published


def test_directory_name_normalization_honorifics_and_unicode():
    assert normalize_directory_sort_key("Dr. Ada Lovelace") == "ada lovelace"
    assert directory_letter_for_name("Prof. Bob") == "B"
    assert directory_letter_for_name("Mr Charles") == "C"
    # Ethiopic / non-Latin initial is not forced into A–Z.
    sort_key, letter = directory_keys_for_profile(display_name="አዳ ላቭሌስ", full_name="")
    assert sort_key.startswith("አ")
    assert letter == ""
    assert parse_directory_letter("a") == "A"
    assert parse_directory_letter("all") is None
    assert parse_directory_letter("1") is None


def test_letter_filter_combines_with_search_and_resets_scope(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    dept = _dept(owner, code="STAFF-ALPHA-CS", name="Alpha CS")
    site = Site.objects.create(code="STAFF-ALPHA", name="Alpha Site", organization_unit=owner)
    _enable_staff(site)
    _site_admin_client(client, oidc, site)

    ada = _create_and_publish(
        client, site, slug="ada-alpha", display_name="Dr. Ada Lovelace", full_name="Ada Lovelace", organization_id=dept.pk,
    )
    bob = _create_and_publish(
        client, site, slug="bob-alpha", display_name="Bob Analyst", full_name="Bob Analyst",
        category="ADMINISTRATIVE", professional_title="Analyst", organization_id=dept.pk,
    )
    amharic = _create_and_publish(
        client, site, slug="amharic-alpha", display_name="አዳ ተስፋ", full_name="Ada Tesfa", organization_id=dept.pk,
    )

    row = StaffProfile.objects.get(pk=ada.json()["id"])
    assert row.directory_letter == "A"
    assert row.directory_sort_key == "ada lovelace"

    _host(site, "alpha.staff.test")
    client.defaults.clear()

    all_rows = client.get("/api/v1/site-context/staff/?page_size=50", HTTP_HOST="alpha.staff.test")
    assert all_rows.status_code == 200
    assert all_rows.json()["count"] == 3
    assert all_rows.json()["letter"] is None
    letters = {row["value"]: row for row in all_rows.json()["filters"]["letters"]}
    assert letters["A"]["available"] is True and letters["A"]["count"] >= 1
    assert letters["B"]["available"] is True
    assert letters["Z"]["available"] is False
    assert letters["Z"]["count"] == 0

    only_a = client.get("/api/v1/site-context/staff/?letter=A", HTTP_HOST="alpha.staff.test")
    assert [row["id"] for row in only_a.json()["results"]] == [ada.json()["id"]]
    assert only_a.json()["letter"] == "A"

    only_b = client.get("/api/v1/site-context/staff/?letter=B", HTTP_HOST="alpha.staff.test")
    assert [row["id"] for row in only_b.json()["results"]] == [bob.json()["id"]]

    combined = client.get(
        "/api/v1/site-context/staff/?letter=A&search=Lovelace&department=" + str(dept.pk),
        HTTP_HOST="alpha.staff.test",
    )
    assert [row["id"] for row in combined.json()["results"]] == [ada.json()["id"]]

    # Non-Latin initial staff only under All.
    assert amharic.json()["id"] not in [row["id"] for row in only_a.json()["results"]]
    assert amharic.json()["id"] in [row["id"] for row in all_rows.json()["results"]]

    # Empty letter state.
    empty_z = client.get("/api/v1/site-context/staff/?letter=Z", HTTP_HOST="alpha.staff.test")
    assert empty_z.json()["count"] == 0
    assert empty_z.json()["results"] == []
