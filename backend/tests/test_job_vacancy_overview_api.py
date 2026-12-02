"""P0-JOB-012: Vacancy overview dashboard aggregates, auth scoping, formula-safe CSV export & audit."""
from __future__ import annotations

from datetime import datetime, timezone as dt_timezone
from unittest.mock import patch

import pytest

from apps.audit.models import AuditEvent
from apps.authorization.models import AuthorizationAuditEvent
from apps.cms.event_registration_domain import neutralize_csv_cell
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.models import Module, Site, SiteJobNoticeSettings
from apps.sites.services.modules import enable_module_for_site
from tests.test_site_appearance_api import _site_admin_client, owner  # noqa: F401

pytestmark = pytest.mark.django_db

NOW = datetime(2026, 6, 15, 12, 0, 0, tzinfo=dt_timezone.utc)


def _enable_jobs(site):
    enable_module_for_site(site.pk, Module.objects.get(code="JOB_NOTICE_BOARD").pk)
    SiteJobNoticeSettings.objects.update_or_create(
        site=site,
        defaults={"timezone": "Africa/Addis_Ababa"},
    )


def _sibling(owner, code: str, name: str) -> OrganizationUnit:
    college_type = OrganizationType.objects.get(code="COLLEGE")
    return OrganizationUnit.objects.create(
        code=code,
        name=name,
        organization_type=college_type,
        parent=owner.parent,
    )


def _payload(org_id: int, **overrides):
    base = {
        "organization": org_id,
        "reference_number": "UOG-OV-001",
        "title": "Assistant Professor",
        "summary": "Teach undergraduate courses.",
        "description": "<p>Faculty role.</p>",
        "positions_count": 1,
        "location": "Gondar",
        "employment_category": "ACADEMIC",
        "employment_type": "FULL_TIME",
        "workplace_mode": "ON_SITE",
        "opens_at": "2026-06-01T08:00:00Z",
        "closes_at": "2026-06-20T17:00:00Z",
    }
    base.update(overrides)
    return base


def _create_and_publish(client, site, org_id, **overrides):
    created = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/",
        _payload(org_id, **overrides),
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    published = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{created.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert published.status_code == 200, published.content
    return published


def test_overview_counts_match_authorized_status_logic_and_timezone_filters(
    client, oidc, owner, settings
):
    """AC01 + AC06: Counts follow editorial/application status rules; date bounds use Site timezone."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="JOB12-OV", name="Overview Site", organization_unit=owner)
    _enable_jobs(site)
    _site_admin_client(client, oidc, site)
    base = f"/api/v1/sites/{site.pk}/vacancies/"

    with patch("django.utils.timezone.now", return_value=NOW):
        # Draft
        draft = client.post(
            base,
            _payload(owner.pk, reference_number="UOG-OV-DRAFT", title="Draft Role"),
            content_type="application/json",
        )
        assert draft.status_code == 201

        # Open published (closes in 5 days from NOW)
        _create_and_publish(
            client,
            site,
            owner.pk,
            reference_number="UOG-OV-OPEN",
            title="=Open Formula",
            opens_at="2026-06-01T08:00:00Z",
            closes_at="2026-06-20T17:00:00Z",
        )

        # Upcoming published
        _create_and_publish(
            client,
            site,
            owner.pk,
            reference_number="UOG-OV-UP",
            title="Upcoming Role",
            opens_at="2026-07-01T08:00:00Z",
            closes_at="2026-07-31T17:00:00Z",
        )

        # Closed by deadline
        _create_and_publish(
            client,
            site,
            owner.pk,
            reference_number="UOG-OV-CL",
            title="Closed Role",
            opens_at="2026-05-01T08:00:00Z",
            closes_at="2026-06-01T17:00:00Z",
        )

        cat = client.post(
            f"/api/v1/sites/{site.pk}/vacancy-categories/",
            {"name": "Academic", "slug": "academic"},
            content_type="application/json",
        )
        assert cat.status_code == 201, cat.content
        cat_id = cat.json()["id"]
        open_row = client.get(f"{base}?search=UOG-OV-OPEN").json()["results"][0]
        patched = client.patch(
            f"{base}{open_row['id']}/",
            {"categories": [cat_id]},
            content_type="application/json",
            HTTP_IF_MATCH=open_row["etag"],
        )
        assert patched.status_code == 200, patched.content

        overview = client.get(f"{base}overview/?closing_within_days=7")
        assert overview.status_code == 200, overview.content
        body = overview.json()
        assert body["timezone"] == "Africa/Addis_Ababa"
        assert body["counts"]["total"] == 4
        assert body["counts"]["editorial"]["DRAFT"] == 1
        assert body["counts"]["editorial"]["PUBLISHED"] == 3
        assert body["counts"]["application"]["DRAFT"] == 1
        assert body["counts"]["application"]["OPEN"] == 1
        assert body["counts"]["application"]["UPCOMING"] == 1
        assert body["counts"]["application"]["CLOSED"] == 1
        assert body["counts"]["closing_soon"] == 1
        assert any(row["count"] >= 1 for row in body["by_organization"])
        assert any(row["slug"] == "academic" for row in body["by_category"])
        assert all("applicant" not in row for row in body["results"])
        assert all("email" not in row for row in body["results"])

        # Date bounds use Site timezone (Africa/Addis_Ababa): local 2026-06-15 covers UTC NOW
        filtered = client.get(
            f"{base}overview/?date_from=2026-06-15&date_to=2026-06-15&date_field=updated_at"
        )
        assert filtered.status_code == 200
        assert filtered.json()["timezone"] == "Africa/Addis_Ababa"
        assert filtered.json()["filters"]["count_window"]["date_from"] == "2026-06-15"
        assert filtered.json()["counts"]["total"] >= 1

        # closes_at window in Site timezone excludes the July upcoming vacancy
        by_close = client.get(
            f"{base}overview/?date_from=2026-06-01&date_to=2026-06-30&date_field=closes_at"
        )
        assert by_close.status_code == 200
        # Draft + Open + Closed close in June; Upcoming closes in July
        assert by_close.json()["counts"]["total"] == 3
        refs = {row["reference_number"] for row in by_close.json()["results"]}
        assert "UOG-OV-UP" not in refs


def test_site_admin_sees_only_own_site_and_main_does_not_imply_college_rights(
    client, oidc, owner, settings
):
    """AC02 + AC03: Overview is owning-Site scoped; Main cannot see college vacancies by implication."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    org_b = _sibling(owner, "JOB12-COL-B", "Other College Org")
    site_a = Site.objects.create(code="JOB12-A", name="College A", organization_unit=owner)
    site_b = Site.objects.create(code="JOB12-B", name="College B", organization_unit=org_b)
    university = owner.parent
    assert university is not None
    main = Site.objects.create(
        code="JOB12-MAIN",
        name="University Main",
        organization_unit=university,
        is_main=True,
    )
    _enable_jobs(site_a)
    _enable_jobs(site_b)
    _enable_jobs(main)

    _site_admin_client(client, oidc, site_b)
    _create_and_publish(
        client,
        site_b,
        org_b.pk,
        reference_number="UOG-B-ONLY",
        title="College B Vacancy",
    )

    _site_admin_client(client, oidc, site_a)
    _create_and_publish(
        client,
        site_a,
        owner.pk,
        reference_number="UOG-A-ONLY",
        title="College A Vacancy",
    )

    with patch("django.utils.timezone.now", return_value=NOW):
        own = client.get(f"/api/v1/sites/{site_a.pk}/vacancies/overview/")
    assert own.status_code == 200
    refs = {row["reference_number"] for row in own.json()["results"]}
    assert "UOG-A-ONLY" in refs
    assert "UOG-B-ONLY" not in refs

    # Site A admin cannot read Site B overview
    assert client.get(f"/api/v1/sites/{site_b.pk}/vacancies/overview/").status_code == 403
    assert client.get(f"/api/v1/sites/{site_b.pk}/vacancies/export/").status_code == 403

    # Main Site Admin only sees Main-owned vacancies, not college ones
    _site_admin_client(client, oidc, main)
    with patch("django.utils.timezone.now", return_value=NOW):
        main_overview = client.get(f"/api/v1/sites/{main.pk}/vacancies/overview/")
    assert main_overview.status_code == 200
    main_refs = {row["reference_number"] for row in main_overview.json()["results"]}
    assert "UOG-A-ONLY" not in main_refs
    assert "UOG-B-ONLY" not in main_refs


def test_csv_export_metadata_only_formula_safe_audited_and_auth_gated(
    client, oidc, owner, settings
):
    """AC04–AC05 + AC07–AC08: CSV has vacancy metadata only, escapes formulas, audits, rejects unauthorized."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="JOB12-CSV", name="CSV Site", organization_unit=owner)
    site_disabled = Site.objects.create(
        code="JOB12-OFF", name="Disabled Jobs", organization_unit=owner
    )
    _enable_jobs(site)
    _site_admin_client(client, oidc, site)

    _create_and_publish(
        client,
        site,
        owner.pk,
        reference_number="UOG-CSV-01",
        title="=HYPERLINK(\"http://evil\")",
        location="+Gondar",
    )

    with patch("django.utils.timezone.now", return_value=NOW):
        exported = client.get(f"/api/v1/sites/{site.pk}/vacancies/export/")
    assert exported.status_code == 200
    assert exported["Content-Type"].startswith("text/csv")
    assert "attachment" in exported["Content-Disposition"]
    csv_text = exported.content.decode("utf-8-sig")
    header = csv_text.splitlines()[0]
    assert "reference_number" in header
    assert "title" in header
    assert "applicant" not in header.lower()
    assert "email" not in header.lower()
    assert "phone" not in header.lower()
    assert "cv" not in header.lower()
    assert "'=HYPERLINK" in csv_text
    assert "'+Gondar" in csv_text
    assert neutralize_csv_cell("=CMD") == "'=CMD"

    assert AuditEvent.objects.filter(
        action="VACANCY_OVERVIEW_CSV_EXPORTED",
        entity_id=str(site.pk),
    ).exists()

    # Unauthorized: disabled module
    _site_admin_client(client, oidc, site_disabled)
    denied = client.get(f"/api/v1/sites/{site_disabled.pk}/vacancies/overview/")
    assert denied.status_code == 403
    assert AuthorizationAuditEvent.objects.filter(
        action="JOB_NOTICE_MODULE_GATE",
        outcome="DENY",
        site_id=str(site_disabled.pk),
    ).exists()
    assert client.get(f"/api/v1/sites/{site_disabled.pk}/vacancies/export/").status_code == 403


def test_export_rejects_oversized_result_sets(client, oidc, owner, settings):
    """Export enforces pagination/size limits (AC performance / size guard)."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = Site.objects.create(code="JOB12-LIM", name="Limit Site", organization_unit=owner)
    _enable_jobs(site)
    _site_admin_client(client, oidc, site)
    _create_and_publish(
        client,
        site,
        owner.pk,
        reference_number="UOG-LIM-01",
        title="Limited Role",
    )

    with patch("apps.cms.job_vacancy_overview.EXPORT_MAX_ROWS", 0):
        response = client.get(f"/api/v1/sites/{site.pk}/vacancies/export/")
    assert response.status_code == 400
    assert "export" in response.json()["error"]["details"]
