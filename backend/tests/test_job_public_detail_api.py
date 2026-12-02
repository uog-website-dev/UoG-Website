"""P0-JOB-009: Public Vacancy Detail Page, Canonical Slug/UUID Resolution, SEO, Access Controls & Follow-up Notices."""
from datetime import datetime, timedelta, timezone as dt_timezone
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from django.test import Client

from apps.cms.job_vacancy_models import (
    Vacancy,
    VacancyApplicationMode,
    VacancyDocumentAttachment,
    VacancyDocumentType,
    VacancyEmploymentCategory,
    VacancyEmploymentType,
    VacancyLifecycleOverride,
    VacancyNotice,
    VacancyNoticeCategory,
    VacancyNoticeDocument,
    VacancyNoticeStatus,
    VacancySalaryDisclosure,
    VacancyStatus,
    VacancyWorkplaceMode,
)
from apps.cms.models import Visibility
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.configuration import default_configuration
from apps.sites.models import Module, Site, SiteDomain, SiteJobNoticeSettings
from apps.sites.models.job_notice_settings import JobNoticeArchiveVisibility
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import enable_module_for_site
from tests.test_job_documents_api import _create_document, _create_ready_asset, doc_storage  # noqa: F401
from tests.test_site_appearance_api import owner  # noqa: F401

pytestmark = pytest.mark.django_db

FORBIDDEN_PRIVATE_KEYS = {
    "created_by",
    "updated_by",
    "created_at",
    "updated_at",
    "version",
    "archived_at",
    "closed_at",
    "cancelled_at",
    "duplicated_from",
    "scheduled_publish_at",
    "is_scheduled_pending",
    "external_apply_url",
    "hr_approval_confirmed_by",
}


def _setup_site(
    org,
    *,
    code: str,
    host: str,
    name: str | None = None,
    is_main: bool = False,
    enable_jobs: bool = True,
    aggregation_eligible: bool = False,
    archive_visibility: str = JobNoticeArchiveVisibility.SHOW_CLOSED,
    tz_name: str = "Africa/Addis_Ababa",
    public_list_path: str = "/jobs",
):
    site = Site.objects.create(
        code=code,
        name=name or f"{code} Site",
        organization_unit=org,
        is_main=is_main,
        default_language="en",
        configuration=default_configuration("en"),
    )
    activate_site(site.pk)
    SiteDomain.objects.create(site=site, hostname=host, is_primary=True, status="ACTIVE")
    if enable_jobs:
        enable_module_for_site(site.pk, Module.objects.get(code="JOB_NOTICE_BOARD").pk)
    SiteJobNoticeSettings.objects.create(
        site=site,
        page_size=20,
        archive_visibility=archive_visibility,
        timezone=tz_name,
        public_list_path=public_list_path,
        public_aggregation_eligible=aggregation_eligible,
    )
    return site


def _make_doc(site: Site, blobs: dict, *, title: str, slug: str, visibility: str = Visibility.PUBLIC):
    user = get_user_model().objects.create_user(username=f"p9-doc-{uuid4().hex[:8]}")
    asset = _create_ready_asset(site, user, blobs, filename=f"{slug}.pdf")
    return _create_document(
        site,
        user,
        asset,
        title=title,
        visibility=visibility,
        visible_to_public=(visibility == Visibility.PUBLIC),
    )


def test_ac01_ac02_canonical_detail_by_slug_and_uuid_with_seo_breadcrumbs_documents_and_dates(
    owner, settings, doc_storage
):
    """AC01 & AC02: Published eligible vacancy opens by canonical slug or UUID with SEO, breadcrumbs, dates, org, and documents."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = _setup_site(
        owner,
        code="P9-DET",
        name="College of Informatics",
        host="p9-det.uog.test",
        tz_name="Africa/Addis_Ababa",
        public_list_path="/jobs",
    )
    now = datetime.now(dt_timezone.utc)
    vacancy = Vacancy.objects.create(
        site=site,
        organization=owner,
        reference_number="UOG-P9-2026-01",
        title="Assistant Professor of Data Science",
        slug="assistant-professor-data-science",
        summary="Lead graduate data science instruction and research.",
        description="<p>Teach graduate courses.</p><script>alert(1)</script>",
        duties="<ul><li>Supervise MSc theses</li></ul>",
        requirements="<p>PhD in Computer Science or Data Science.</p>",
        positions_count=2,
        location="Gondar, Maraki Campus",
        workplace_mode=VacancyWorkplaceMode.HYBRID,
        employment_category=VacancyEmploymentCategory.ACADEMIC,
        employment_type=VacancyEmploymentType.FULL_TIME,
        salary_disclosure=VacancySalaryDisclosure.INSTITUTIONAL_SCALE,
        salary_note="University academic salary scale",
        application_mode=VacancyApplicationMode.BOTH,
        application_instructions="<p>Submit CV and academic transcripts.</p>",
        application_contact="College Dean Office, Room 104",
        external_apply_url="https://careers.uog.edu.et/apply/ds-prof",
        external_apply_label="Apply on External Website",
        opens_at=now - timedelta(days=1),
        closes_at=now + timedelta(days=14),
        status=VacancyStatus.PUBLISHED,
        published_at=now - timedelta(days=1),
    )
    pub_doc = _make_doc(site, doc_storage, title="Official Terms of Reference", slug="p9-tor")
    VacancyDocumentAttachment.objects.create(
        site=site,
        vacancy=vacancy,
        document=pub_doc,
        document_type=VacancyDocumentType.JOB_DESCRIPTION,
        position=0,
    )

    anon = Client()
    # AC01: Open via listing card canonical slug
    listing = anon.get("/api/v1/site-context/jobs/", HTTP_HOST="p9-det.uog.test").json()
    assert listing["results"][0]["slug"] == "assistant-professor-data-science"
    assert listing["results"][0]["canonical_path"] == "/jobs/assistant-professor-data-science"

    by_slug = anon.get(
        "/api/v1/site-context/jobs/assistant-professor-data-science/",
        HTTP_HOST="p9-det.uog.test",
    )
    by_uuid = anon.get(
        f"/api/v1/site-context/jobs/{vacancy.pk}/",
        HTTP_HOST="p9-det.uog.test",
    )
    assert by_slug.status_code == 200, by_slug.content
    assert by_uuid.status_code == 200, by_uuid.content
    detail = by_slug.json()
    assert by_uuid.json()["id"] == detail["id"]
    assert by_uuid.json()["slug"] == "assistant-professor-data-science"

    # AC02: Sanitized description, requirements, org, timezone dates, documents, SEO, breadcrumbs
    assert "<script>" not in detail["description"]
    assert "Teach graduate courses." in detail["description"]
    assert "PhD in Computer Science" in detail["requirements"]
    assert detail["organization_name"] == owner.name
    assert detail["effective_timezone"] == "Africa/Addis_Ababa"
    assert "Africa/Addis_Ababa" in detail["closes_at_display"]
    assert detail["canonical_path"] == "/jobs/assistant-professor-data-science"
    assert "College of Informatics" in detail["seo"]["meta_title"]
    assert detail["seo"]["robots"] == "index, follow"
    assert [b["label"] for b in detail["breadcrumbs"]] == [
        "Home",
        "Job Notice Board",
        "Assistant Professor of Data Science",
    ]
    assert len(detail["documents"]) == 1
    assert detail["documents"][0]["title"] == "Official Terms of Reference"
    assert detail["documents"][0]["available"] is True
    assert not (FORBIDDEN_PRIVATE_KEYS & set(detail.keys()))


def test_ac03_ac04_external_cta_active_only_when_configured_and_open_disabled_when_closed_or_cancelled(
    owner, settings
):
    """AC03 & AC04: External CTA enabled only when configured and open; disabled for closed/cancelled/upcoming/instructions-only."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = _setup_site(owner, code="P9-CTA", host="p9-cta.uog.test")
    now = datetime.now(dt_timezone.utc)

    base_kwargs = dict(
        site=site,
        organization=owner,
        application_instructions="<p>Submit documents.</p>",
        external_apply_url="https://careers.uog.edu.et/apply/job",
        external_apply_label="Apply Now",
        status=VacancyStatus.PUBLISHED,
        published_at=now - timedelta(days=2),
    )

    Vacancy.objects.create(
        **base_kwargs,
        reference_number="UOG-CTA-OPEN",
        title="Open External Role",
        slug="open-external-role",
        application_mode=VacancyApplicationMode.BOTH,
        opens_at=now - timedelta(days=1),
        closes_at=now + timedelta(days=5),
    )
    Vacancy.objects.create(
        **base_kwargs,
        reference_number="UOG-CTA-INSTR",
        title="Instructions Only Role",
        slug="instructions-only-role",
        application_mode=VacancyApplicationMode.INSTRUCTIONS_ONLY,
        opens_at=now - timedelta(days=1),
        closes_at=now + timedelta(days=5),
    )
    Vacancy.objects.create(
        **base_kwargs,
        reference_number="UOG-CTA-UP",
        title="Upcoming Role",
        slug="upcoming-role",
        application_mode=VacancyApplicationMode.BOTH,
        opens_at=now + timedelta(days=2),
        closes_at=now + timedelta(days=10),
    )
    Vacancy.objects.create(
        **base_kwargs,
        reference_number="UOG-CTA-CLOSED",
        title="Expired Closed Role",
        slug="expired-closed-role",
        application_mode=VacancyApplicationMode.BOTH,
        opens_at=now - timedelta(days=10),
        closes_at=now - timedelta(days=1),
    )
    Vacancy.objects.create(
        **base_kwargs,
        reference_number="UOG-CTA-CAN",
        title="Cancelled Role",
        slug="cancelled-role",
        application_mode=VacancyApplicationMode.BOTH,
        opens_at=now - timedelta(days=1),
        closes_at=now + timedelta(days=10),
        lifecycle_override=VacancyLifecycleOverride.CANCELLED,
        lifecycle_reason="Budget frozen",
    )

    anon = Client()
    open_d = anon.get("/api/v1/site-context/jobs/open-external-role/", HTTP_HOST="p9-cta.uog.test").json()
    assert open_d["cta"]["apply_enabled"] is True
    assert open_d["cta"]["external_url"] == "https://careers.uog.edu.et/apply/job"
    assert "noopener" in open_d["cta"]["rel"]

    for slug in ("instructions-only-role", "upcoming-role", "expired-closed-role", "cancelled-role"):
        d = anon.get(f"/api/v1/site-context/jobs/{slug}/", HTTP_HOST="p9-cta.uog.test").json()
        assert d["cta"]["apply_enabled"] is False, slug
        assert d["cta"]["external_url"] is None, slug
        assert "external_apply_url" not in d


def test_ac05_ac06_published_follow_up_notices_appear_while_drafts_withdrawn_and_private_fields_never_leak(
    owner, settings, doc_storage
):
    """AC05 & AC06: Published notices & approved docs appear on historic/archived detail; drafts/withdrawn/restricted/private fields never appear."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    site = _setup_site(
        owner,
        code="P9-NOT",
        host="p9-not.uog.test",
        archive_visibility=JobNoticeArchiveVisibility.ARCHIVE_TAB,
    )
    now = datetime.now(dt_timezone.utc)
    vacancy = Vacancy.objects.create(
        site=site,
        organization=owner,
        reference_number="UOG-P9-HIST",
        title="Archived Historic Vacancy",
        slug="archived-historic-vacancy",
        status=VacancyStatus.ARCHIVED,
        published_at=now - timedelta(days=30),
        closes_at=now - timedelta(days=15),
    )

    pub_doc = _make_doc(site, doc_storage, title="Approved Shortlist PDF", slug="p9-shortlist", visibility=Visibility.PUBLIC)
    priv_doc = _make_doc(site, doc_storage, title="HR Confidential Scores", slug="p9-secret", visibility=Visibility.HIDDEN)

    pub_notice = VacancyNotice.objects.create(
        site=site,
        vacancy=vacancy,
        title="Published Shortlist Notice",
        category=VacancyNoticeCategory.SHORTLIST,
        body="<p>Shortlisted applicants report to Hall A.</p>",
        status=VacancyNoticeStatus.PUBLISHED,
        hr_approval_confirmed=True,
        published_at=now - timedelta(days=10),
        display_order=0,
    )
    VacancyNoticeDocument.objects.create(site=site, notice=pub_notice, document=pub_doc, position=0)
    VacancyNoticeDocument.objects.create(site=site, notice=pub_notice, document=priv_doc, position=1)

    VacancyNotice.objects.create(
        site=site,
        vacancy=vacancy,
        title="Unpublished Draft Interview",
        category=VacancyNoticeCategory.INTERVIEW,
        body="<p>SECRET-DRAFT-BODY</p>",
        status=VacancyNoticeStatus.DRAFT,
        display_order=1,
    )
    VacancyNotice.objects.create(
        site=site,
        vacancy=vacancy,
        title="Withdrawn Result",
        category=VacancyNoticeCategory.RESULT,
        body="<p>WITHDRAWN-SECRET</p>",
        status=VacancyNoticeStatus.WITHDRAWN,
        display_order=2,
    )

    anon = Client()
    resp = anon.get("/api/v1/site-context/jobs/archived-historic-vacancy/", HTTP_HOST="p9-not.uog.test")
    assert resp.status_code == 200, resp.content
    detail = resp.json()
    assert detail["seo"]["robots"] == "noindex, follow"
    assert detail["cta"]["apply_enabled"] is False
    assert not (FORBIDDEN_PRIVATE_KEYS & set(detail.keys()))

    # AC05 & AC06: Only the published notice and its public document appear
    assert [n["title"] for n in detail["notices"]] == ["Published Shortlist Notice"]
    notice_docs = detail["notices"][0]["documents"]
    assert [d["title"] for d in notice_docs] == ["Approved Shortlist PDF"]
    assert notice_docs[0]["available"] is True
    assert "SECRET-DRAFT-BODY" not in str(detail)
    assert "WITHDRAWN-SECRET" not in str(detail)
    assert "HR Confidential Scores" not in str(detail)


def test_ac07_ac09_guessed_urls_cannot_bypass_site_scope_and_invalid_slugs_return_404(owner, settings):
    """AC07 & AC09: Guessed slugs/UUIDs cannot bypass Site scope; drafts, disabled sites, and invalid slugs return 404."""
    settings.DEBUG = True
    settings.ORGANIZATIONS_DEV_WRITES_ENABLED = True
    university = owner.parent
    assert university is not None
    college_type = OrganizationType.objects.get(code="COLLEGE")
    other_org = OrganizationUnit.objects.create(
        code="P9-COL-B", name="College of Law", organization_type=college_type, parent=university
    )

    main_site = _setup_site(
        university, code="P9-MAIN", name="University of Gondar", host="p9-main.uog.test", is_main=True
    )
    site_a = _setup_site(
        owner, code="P9-A", name="College of Informatics", host="p9-a.uog.test", aggregation_eligible=True
    )
    site_b = _setup_site(
        other_org, code="P9-B", name="College of Law", host="p9-b.uog.test", aggregation_eligible=False
    )
    disabled_site = _setup_site(
        other_org, code="P9-OFF", host="p9-off.uog.test", enable_jobs=False
    )

    now = datetime.now(dt_timezone.utc)
    v_a = Vacancy.objects.create(
        site=site_a,
        organization=owner,
        reference_number="UOG-P9-A1",
        title="Eligible College Vacancy",
        slug="eligible-college-vacancy",
        status=VacancyStatus.PUBLISHED,
        published_at=now - timedelta(days=1),
        closes_at=now + timedelta(days=10),
    )
    v_b = Vacancy.objects.create(
        site=site_b,
        organization=other_org,
        reference_number="UOG-P9-B1",
        title="Other College Private Vacancy",
        slug="other-college-private-vacancy",
        status=VacancyStatus.PUBLISHED,
        published_at=now - timedelta(days=1),
        closes_at=now + timedelta(days=10),
    )
    v_draft = Vacancy.objects.create(
        site=site_a,
        organization=owner,
        reference_number="UOG-P9-DRF",
        title="Draft Vacancy",
        slug="draft-vacancy-p9",
        status=VacancyStatus.DRAFT,
    )
    v_future = Vacancy.objects.create(
        site=site_a,
        organization=owner,
        reference_number="UOG-P9-FUT",
        title="Future Scheduled Vacancy",
        slug="future-scheduled-p9",
        status=VacancyStatus.PUBLISHED,
        scheduled_publish_at=now + timedelta(days=3),
    )

    anon = Client()

    # AC07: College A cannot open College B's vacancy by slug or UUID (even with spoofed params)
    assert anon.get(f"/api/v1/site-context/jobs/{v_b.slug}/", HTTP_HOST="p9-a.uog.test").status_code == 404
    assert anon.get(f"/api/v1/site-context/jobs/{v_b.pk}/", HTTP_HOST="p9-a.uog.test").status_code == 404
    assert (
        anon.get(
            f"/api/v1/site-context/jobs/{v_b.slug}/?site={site_b.pk}&include_drafts=true",
            HTTP_HOST="p9-a.uog.test",
        ).status_code
        == 404
    )

    # University Main CAN open Eligible College A's vacancy (with Main's branding in SEO),
    # but CANNOT open Ineligible College B's vacancy by slug or UUID.
    main_ok = anon.get(f"/api/v1/site-context/jobs/{v_a.slug}/", HTTP_HOST="p9-main.uog.test")
    assert main_ok.status_code == 200
    assert "University of Gondar" in main_ok.json()["seo"]["meta_title"]
    assert anon.get(f"/api/v1/site-context/jobs/{v_b.slug}/", HTTP_HOST="p9-main.uog.test").status_code == 404
    assert anon.get(f"/api/v1/site-context/jobs/{v_b.pk}/", HTTP_HOST="p9-main.uog.test").status_code == 404

    # AC09: Drafts, future-scheduled, disabled module, and invalid/missing slugs return 404
    assert anon.get(f"/api/v1/site-context/jobs/{v_draft.slug}/", HTTP_HOST="p9-a.uog.test").status_code == 404
    assert anon.get(f"/api/v1/site-context/jobs/{v_draft.pk}/", HTTP_HOST="p9-a.uog.test").status_code == 404
    assert anon.get(f"/api/v1/site-context/jobs/{v_future.slug}/", HTTP_HOST="p9-a.uog.test").status_code == 404
    assert anon.get("/api/v1/site-context/jobs/non-existent-slug/", HTTP_HOST="p9-a.uog.test").status_code == 404
    assert anon.get(f"/api/v1/site-context/jobs/{uuid4()}/", HTTP_HOST="p9-a.uog.test").status_code == 404
    assert anon.get(f"/api/v1/site-context/jobs/{v_b.slug}/", HTTP_HOST="p9-off.uog.test").status_code == 404
    assert main_site.is_main is True and disabled_site.code == "P9-OFF"
