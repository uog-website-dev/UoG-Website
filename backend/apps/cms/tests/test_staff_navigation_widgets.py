"""Staff Directory menu destination + Loop Grid staff/leadership sources."""
from datetime import timedelta

import pytest
from django.utils import timezone

from apps.cms.models import MenuItem
from apps.cms.staff_leadership_models import StaffLeadershipAssignment
from apps.cms.tests.test_menu_api import api, ready, _menu, _post, _tag  # noqa: F401
from apps.cms.tests.test_public_posts import _host
from apps.cms.tests.test_staff_affiliations import _affiliate, _create_profile, _enable_staff, _publish
from apps.sites.models import Module, Site, SiteDomain
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import disable_module_for_site, enable_module_for_site
from tests.test_site_appearance_api import owner, _site_admin_client  # noqa: F401

pytestmark = pytest.mark.django_db


def enable(api, code):
    enable_module_for_site(api.site.pk, Module.objects.get(code=code).pk)


def view(api, host):
    result = api.client.get("/api/v1/site-context/menus/?location=header", HTTP_HOST=host)
    assert result.status_code == 200, result.content
    return result.json()["locations"]["header"]


def publish(api, url):
    return _post(api, url + "activate/", {}, _tag(api, url))


def test_staff_menu_destination_routes_and_hides_when_disabled(api):
    enable(api, "STAFF_DIRECTORY")
    url = _menu(api)
    item = _post(api, url + "items/", {"label": "Staff Directory", "item_type": "staff"}, _tag(api, url))
    assert item.status_code == 201, item.content
    assert item.json()["destination_status"] == "ready"
    assert item.json()["item_type"] == "staff"
    host = _host(api.site)
    assert publish(api, url).status_code == 200
    assert view(api, host)[0]["href"] == "/staff"
    targets = api.client.get(api.base + "targets/", **api.header).json()
    assert targets["staffAvailable"] is True

    disable_module_for_site(api.site.pk, Module.objects.get(code="STAFF_DIRECTORY").pk)
    assert view(api, host) == []
    assert api.client.get(api.base + "targets/", **api.header).json()["staffAvailable"] is False


def test_staff_destination_rejected_without_module(api):
    url = _menu(api)
    before = MenuItem.objects.count()
    token = _tag(api, url)
    denied = _post(api, url + "items/", {"label": "Staff", "item_type": "staff"}, token)
    assert denied.status_code == 400
    assert MenuItem.objects.count() == before


def test_loop_grid_staff_and_leadership_sources(client, oidc, owner, settings):
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    from apps.organizations.models import OrganizationUnit

    university = owner.parent
    other_org = OrganizationUnit.objects.create(
        code="STAFF-W-OTHER",
        name="Other Widget College",
        organization_type=owner.organization_type,
        parent=university,
    )
    site = Site.objects.create(code="STAFF-W-A", name="Staff Widget A", organization_unit=owner)
    other = Site.objects.create(code="STAFF-W-B", name="Staff Widget B", organization_unit=other_org)
    activate_site(site.pk)
    activate_site(other.pk)
    SiteDomain.objects.create(site=site, hostname="staff-wa.uog.edu.et", is_primary=True, status="ACTIVE")
    SiteDomain.objects.create(site=other, hostname="staff-wb.uog.edu.et", is_primary=True, status="ACTIVE")
    _enable_staff(site)
    _enable_staff(other)
    _site_admin_client(client, oidc, site)

    created = _create_profile(client, site, slug="widget-ada", full_name="Ada Widget")
    profile_id = created.json()["id"]
    _publish(client, site, profile_id, created["ETag"])
    _affiliate(client, site, profile_id, owner.pk)
    lead = client.post(
        f"/api/v1/sites/{site.pk}/staff-profiles/{profile_id}/leadership/",
        {"organization": owner.pk, "role": "DEAN", "is_public": True},
        content_type="application/json",
    )
    assert lead.status_code == 201, lead.content

    # Foreign published profile should not leak into this Site widget.
    _site_admin_client(client, oidc, other)
    foreign = _create_profile(client, other, slug="foreign-widget", full_name="Foreign Widget")
    foreign_id = foreign.json()["id"]
    _publish(client, other, foreign_id, foreign["ETag"])
    _affiliate(client, other, foreign_id, other_org.pk)

    staff = client.get(
        "/api/v1/site-context/widgets/?source=staff&limit=5",
        HTTP_HOST="staff-wa.uog.edu.et",
    )
    assert staff.status_code == 200, staff.content
    rows = staff.json()["results"]
    assert [row["slug"] for row in rows] == ["widget-ada"]
    assert all(row["site"] == site.pk for row in rows)
    assert rows[0]["href"] == "/staff/widget-ada"

    leadership = client.get(
        "/api/v1/site-context/widgets/?source=leadership&limit=5&role=DEAN",
        HTTP_HOST="staff-wa.uog.edu.et",
    )
    assert leadership.status_code == 200, leadership.content
    lead_rows = leadership.json()["results"]
    assert len(lead_rows) == 1
    assert lead_rows[0]["role"] == "DEAN"
    assert lead_rows[0]["href"] == "/staff/widget-ada"

    # Expired leadership excluded.
    assignment = StaffLeadershipAssignment.objects.get(pk=lead.json()["id"])
    assignment.ends_on = timezone.localdate() - timedelta(days=1)
    assignment.save()
    expired = client.get(
        "/api/v1/site-context/widgets/?source=leadership&limit=5",
        HTTP_HOST="staff-wa.uog.edu.et",
    )
    assert expired.json()["results"] == []

    # Out-of-scope organization filter yields empty, not widened results.
    empty = client.get(
        "/api/v1/site-context/widgets/?source=staff&organization=999999",
        HTTP_HOST="staff-wa.uog.edu.et",
    )
    assert empty.status_code == 200
    assert empty.json()["results"] == []

    disable_module_for_site(site.pk, Module.objects.get(code="STAFF_DIRECTORY").pk)
    assert client.get(
        "/api/v1/site-context/widgets/?source=staff",
        HTTP_HOST="staff-wa.uog.edu.et",
    ).status_code == 404
