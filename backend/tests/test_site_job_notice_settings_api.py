"""P0-JOB-001: Job Notice Board activation, settings, scope, cache, RBAC and audit."""
import pytest
from django.core.cache import cache
from django.db import IntegrityError, transaction

from apps.audit.models import AuditEvent
from apps.authorization.models import AuthorizationAuditEvent
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.jobs import (
    job_notice_public_cache_key,
    resolve_job_notice_organization_scope,
)
from apps.sites.models import Module, Site, SiteDomain, SiteJobNoticeSettings, SiteModule
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import disable_module_for_site, enable_module_for_site
from tests.test_site_appearance_api import owner, _site_admin_client  # noqa: F401

pytestmark = pytest.mark.django_db


def _enable_jobs(site):
    enable_module_for_site(site.pk, Module.objects.get(code="JOB_NOTICE_BOARD").pk)


def test_site_admin_enables_and_disables_only_authorized_site_module(client, oidc, owner, settings):
    """AC01: Site Admin can enable and disable only their authorized Site module."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site_a = Site.objects.create(code="JOB-EN-A", name="Job Site A", organization_unit=owner)
    site_b = Site.objects.create(code="JOB-EN-B", name="Job Site B", organization_unit=owner)
    job_mod = Module.objects.get(code="JOB_NOTICE_BOARD")
    assert job_mod.status == "IMPLEMENTED" and job_mod.is_enabled is True

    _site_admin_client(client, oidc, site_a)
    created = client.post(
        f"/api/v1/sites/{site_a.pk}/modules/",
        {"module": job_mod.pk},
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    row_id = created.json()["id"]
    etag = created["ETag"]

    disabled = client.post(
        f"/api/v1/sites/{site_a.pk}/modules/{row_id}/disable/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert disabled.status_code == 200, disabled.content
    assert disabled.json()["is_enabled"] is False

    reenabled = client.post(
        f"/api/v1/sites/{site_a.pk}/modules/{row_id}/enable/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=disabled["ETag"],
    )
    assert reenabled.status_code == 200, reenabled.content
    assert reenabled.json()["is_enabled"] is True

    # Cross-Site module enablement attempt fails with 403.
    denied = client.post(
        f"/api/v1/sites/{site_b.pk}/modules/",
        {"module": job_mod.pk},
        content_type="application/json",
    )
    assert denied.status_code == 403, denied.content
    assert not SiteModule.objects.filter(site=site_b, module=job_mod).exists()


def test_job_notice_settings_validation_preconditions_isolation_and_audit(client, oidc, owner, settings):
    """AC05/AC06: Typed settings validation, ETag optimistic locking, isolation, and 403 audit."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    a = Site.objects.create(code="JOB-A", name="Job Site A", organization_unit=owner)
    b = Site.objects.create(code="JOB-B", name="Job Site B", organization_unit=owner)
    _enable_jobs(a)
    _enable_jobs(b)
    actor = _site_admin_client(client, oidc, a)
    url = f"/api/v1/sites/{a.pk}/job-notice-settings/"

    initial = client.get(url)
    assert initial.status_code == 200, initial.content
    body = initial.json()
    assert body["settings"] == {
        "page_size": 20,
        "default_sort": "CLOSING_SOONEST",
        "archive_visibility": "SHOW_CLOSED",
        "timezone": "Africa/Addis_Ababa",
        "public_list_path": "/jobs",
        "public_aggregation_eligible": False,
    }
    assert body["aggregation_write_access"] is False
    assert body["scope"]["organization_unit_id"] == owner.pk
    assert owner.pk in body["scope"]["organization_ids"]
    assert body["scope"]["mode"] == "mapped_organization"
    assert "JOB_NOTICE_BOARD" in body["modules"]
    assert not SiteJobNoticeSettings.objects.exists()

    payload = {
        "page_size": 30,
        "default_sort": "PUBLISHED_DESC",
        "archive_visibility": "ARCHIVE_TAB",
        "timezone": "UTC",
        "public_list_path": "/careers/vacancies",
        "public_aggregation_eligible": True,
    }
    saved = client.patch(url, payload, content_type="application/json", HTTP_IF_MATCH=initial["ETag"])
    assert saved.status_code == 200, saved.content
    assert saved.json()["version"] == 1
    assert saved.json()["settings"] == payload
    assert saved.json()["aggregation_write_access"] is False
    assert not SiteJobNoticeSettings.objects.filter(site=b).exists()

    stale = client.patch(url, {"page_size": 15}, content_type="application/json", HTTP_IF_MATCH=initial["ETag"])
    assert stale.status_code == 412
    missing = client.patch(url, {"page_size": 15}, content_type="application/json")
    assert missing.status_code == 428

    etag = client.get(url)["ETag"]
    for invalid in (
        {"page_size": 4},
        {"page_size": 101},
        {"page_size": "twenty"},
        {"default_sort": "RANDOM"},
        {"archive_visibility": "FOREVER"},
        {"timezone": "Mars/Olympus"},
        {"timezone": ""},
        {"public_list_path": "/"},
        {"public_list_path": "/Bad Path"},
        {"public_list_path": "jobs"},
        {"public_aggregation_eligible": "maybe"},
        {"site": b.pk},
        {"version": 99},
    ):
        response = client.patch(url, invalid, content_type="application/json", HTTP_IF_MATCH=etag)
        assert response.status_code == 400, (invalid, response.content)

    row = SiteJobNoticeSettings.objects.get(site=a)
    assert row.archive_visibility == "ARCHIVE_TAB" and row.updated_by == actor
    created_audit = AuditEvent.objects.get(
        action="SITE_JOB_NOTICE_SETTINGS_CREATED", entity_id=str(a.pk)
    )
    assert created_audit.actor_id == str(actor.pk)

    with pytest.raises(IntegrityError), transaction.atomic():
        SiteJobNoticeSettings.objects.filter(site=a).update(site=b)

    # AC05: Unauthorized cross-Site settings update returns 403 and is audited.
    denied_patch = client.patch(
        f"/api/v1/sites/{b.pk}/job-notice-settings/",
        {"page_size": 10},
        content_type="application/json",
        HTTP_IF_MATCH='"site-job-notice-settings:0:0"',
    )
    assert denied_patch.status_code == 403, denied_patch.content
    assert AuthorizationAuditEvent.objects.filter(
        action="API_PERMISSION_CHECK",
        outcome="DENY",
        actor=actor,
        site_id=str(b.pk),
        permission_code="sites.update",
    ).exists()

    client.defaults.clear()
    assert client.get(url).status_code in (401, 403)


def test_disabled_module_hides_public_board_widgets_and_admin_without_deleting_data(
    client, oidc, owner, settings
):
    """AC02/AC06: Disabling JOB_NOTICE_BOARD hides board, widgets, site-context, and admin while retaining data."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="JOB-OFF", name="Job Off Site", organization_unit=owner)
    activate_site(site.pk)
    SiteDomain.objects.create(
        site=site, hostname="jobs-off.uog.edu.et", is_primary=True, status="ACTIVE"
    )
    _enable_jobs(site)
    _site_admin_client(client, oidc, site)
    url = f"/api/v1/sites/{site.pk}/job-notice-settings/"
    initial = client.get(url)
    saved = client.patch(
        url,
        {"page_size": 25, "archive_visibility": "HIDE_CLOSED", "timezone": "UTC"},
        content_type="application/json",
        HTTP_IF_MATCH=initial["ETag"],
    )
    assert saved.status_code == 200, saved.content
    assert SiteJobNoticeSettings.objects.filter(site=site).exists()

    # Enabled public routes work.
    client.defaults.clear()
    assert client.get("/api/v1/site-context/jobs/", HTTP_HOST="jobs-off.uog.edu.et").status_code == 200
    assert client.get(
        "/api/v1/site-context/widgets/?source=jobs", HTTP_HOST="jobs-off.uog.edu.et"
    ).status_code == 200
    ctx = client.get("/api/v1/site-context/", HTTP_HOST="jobs-off.uog.edu.et")
    assert "JOB_NOTICE_BOARD" in ctx.json()["modules"]
    assert ctx.json()["configuration"]["job_notice_board"]["page_size"] == 25

    # Disable module -> hide public board, widgets, site-context, and block admin writes; retain DB row.
    disable_module_for_site(site.pk, Module.objects.get(code="JOB_NOTICE_BOARD").pk)
    assert client.get("/api/v1/site-context/jobs/", HTTP_HOST="jobs-off.uog.edu.et").status_code == 404
    assert client.get(
        "/api/v1/site-context/widgets/?source=jobs", HTTP_HOST="jobs-off.uog.edu.et"
    ).status_code == 404
    hidden_ctx = client.get("/api/v1/site-context/", HTTP_HOST="jobs-off.uog.edu.et")
    assert "JOB_NOTICE_BOARD" not in hidden_ctx.json()["modules"]
    assert "job_notice_board" not in hidden_ctx.json()["configuration"]

    _site_admin_client(client, oidc, site)
    assert client.get(url).status_code == 403
    assert client.patch(
        url, {"page_size": 10}, content_type="application/json", HTTP_IF_MATCH=saved["ETag"]
    ).status_code == 403
    assert AuthorizationAuditEvent.objects.filter(
        action="JOB_NOTICE_MODULE_GATE",
        outcome="DENY",
        site_id=str(site.pk),
    ).exists()
    assert SiteJobNoticeSettings.objects.filter(site=site, page_size=25).exists()


def test_college_scope_resolves_only_configured_organization_subtree(client, oidc, owner, settings):
    """AC03: A College Site resolves only its configured Organization subtree (never sibling Colleges)."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    dept_type, _ = OrganizationType.objects.get_or_create(
        code="DEPARTMENT", defaults={"name": "Department"}
    )
    college_type = OrganizationType.objects.get(code="COLLEGE")
    dept = OrganizationUnit.objects.create(
        code="JOB-DEPT-CS", name="Computer Science", organization_type=dept_type, parent=owner
    )
    sibling_college = OrganizationUnit.objects.create(
        code="JOB-SIB-COL", name="Sibling College", organization_type=college_type, parent=owner.parent
    )
    site = Site.objects.create(code="JOB-COLLEGE", name="College Jobs", organization_unit=owner)
    _enable_jobs(site)
    _site_admin_client(client, oidc, site)

    response = client.get(f"/api/v1/sites/{site.pk}/job-notice-settings/")
    assert response.status_code == 200, response.content
    scope = response.json()["scope"]
    assert scope["mode"] == "mapped_organization"
    assert scope["organization_unit_id"] == owner.pk
    assert {owner.pk, dept.pk}.issubset(set(scope["organization_ids"]))
    assert sibling_college.pk not in scope["organization_ids"]
    assert scope["aggregation_site_ids"] == []
    assert scope["aggregation_write_access"] is False


def test_university_main_aggregates_eligible_sites_read_only(client, oidc, owner, settings):
    """AC04: University Main aggregates eligible child Sites without changing ownership or granting writes."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    university = owner.parent
    assert university is not None
    college_type = OrganizationType.objects.get(code="COLLEGE")
    other_org = OrganizationUnit.objects.create(
        code="JOB-OTHER-COL", name="Other College", organization_type=college_type, parent=university
    )
    eligible_college = Site.objects.create(code="JOB-AGG-C", name="Eligible College", organization_unit=owner)
    ineligible_college = Site.objects.create(
        code="JOB-AGG-O", name="Ineligible College", organization_unit=other_org
    )
    main = Site.objects.create(
        code="JOB-AGG-M", name="University Main", organization_unit=university, is_main=True
    )
    for s in (eligible_college, ineligible_college, main):
        _enable_jobs(s)

    college_admin = _site_admin_client(client, oidc, eligible_college)
    college_url = f"/api/v1/sites/{eligible_college.pk}/job-notice-settings/"
    initial = client.get(college_url)
    saved = client.patch(
        college_url,
        {"public_aggregation_eligible": True},
        content_type="application/json",
        HTTP_IF_MATCH=initial["ETag"],
    )
    assert saved.status_code == 200, saved.content
    assert saved.json()["aggregation_write_access"] is False

    client.defaults.clear()
    _site_admin_client(client, oidc, main)
    main_body = client.get(f"/api/v1/sites/{main.pk}/job-notice-settings/").json()
    assert main_body["scope"]["mode"] == "main_with_eligible_aggregation"
    assert main_body["aggregation_write_access"] is False
    assert eligible_college.pk in main_body["scope"]["aggregation_site_ids"]
    assert ineligible_college.pk not in main_body["scope"]["aggregation_site_ids"]
    assert owner.pk in main_body["scope"]["organization_ids"]
    assert other_org.pk not in main_body["scope"]["organization_ids"]

    # Main admin cannot read or alter child Site's Job Notice settings (read-only aggregation).
    assert client.get(college_url).status_code == 403
    assert client.patch(
        college_url,
        {"page_size": 10},
        content_type="application/json",
        HTTP_IF_MATCH=saved["ETag"],
    ).status_code == 403
    assert SiteJobNoticeSettings.objects.get(site=eligible_college).updated_by_id == college_admin.pk


def test_settings_changes_reflected_immediately_after_cache_invalidation(client, oidc, owner, settings):
    """AC07: Settings changes invalidate cached public payload and appear immediately on public routes."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="JOB-CACHE", name="Job Cache Site", organization_unit=owner)
    activate_site(site.pk)
    SiteDomain.objects.create(
        site=site, hostname="jobs-cache.uog.edu.et", is_primary=True, status="ACTIVE"
    )
    _enable_jobs(site)
    cache.clear()

    # Warm public cache via public route.
    first = client.get("/api/v1/site-context/jobs/", HTTP_HOST="jobs-cache.uog.edu.et")
    assert first.status_code == 200, first.content
    assert first.json()["settings"]["page_size"] == 20
    assert first["X-Job-Notice-Settings-Version"] == "0"
    assert cache.get(job_notice_public_cache_key(site.pk)) is not None

    # Update settings as Site Admin -> must invalidate cache immediately.
    _site_admin_client(client, oidc, site)
    url = f"/api/v1/sites/{site.pk}/job-notice-settings/"
    etag = client.get(url)["ETag"]
    updated = client.patch(
        url,
        {
            "page_size": 50,
            "default_sort": "TITLE_ASC",
            "archive_visibility": "HIDE_CLOSED",
            "timezone": "Africa/Nairobi",
            "public_list_path": "/vacancies",
        },
        content_type="application/json",
        HTTP_IF_MATCH=etag,
    )
    assert updated.status_code == 200, updated.content
    assert cache.get(job_notice_public_cache_key(site.pk)) is None

    # Subsequent public reads reflect the updated settings immediately.
    client.defaults.clear()
    second = client.get("/api/v1/site-context/jobs/", HTTP_HOST="jobs-cache.uog.edu.et")
    assert second.status_code == 200, second.content
    assert second["X-Job-Notice-Settings-Version"] == "1"
    assert second.json()["settings"]["page_size"] == 50
    assert second.json()["settings"]["default_sort"] == "TITLE_ASC"
    assert second.json()["settings"]["archive_visibility"] == "HIDE_CLOSED"
    assert second.json()["settings"]["timezone"] == "Africa/Nairobi"
    assert second.json()["settings"]["public_list_path"] == "/vacancies"

    ctx = client.get("/api/v1/site-context/", HTTP_HOST="jobs-cache.uog.edu.et")
    assert ctx.json()["configuration"]["job_notice_board"]["public_list_path"] == "/vacancies"
