"""API, independence, HR confirmation, ACL, privacy, post-deadline, and anti-HR-evaluation tests for P0-JOB-007."""
from __future__ import annotations

from datetime import timedelta
from uuid import uuid4

from django.apps import apps
from django.core.cache import cache
from django.urls import get_resolver
from django.utils import timezone
import pytest

from apps.audit.models import AuditEvent
from apps.authorization.models import AuthorizationAuditEvent
from apps.cms.job_vacancy_models import (
    Vacancy,
    VacancyNotice,
    VacancyNoticeCategory,
    VacancyNoticeRevision,
    VacancyNoticeStatus,
    VacancyRevision,
)
from apps.cms.models import ContentStatus, Document, Visibility
from apps.media.models import MediaAsset
from apps.organizations.models import OrganizationUnit
from apps.sites.jobs import job_notice_public_cache_key, job_notice_search_cache_key
from tests.test_job_documents_api import (
    _create_document,
    _create_ready_asset,
    _create_vacancy,
    _setup_site,
    doc_storage,  # noqa: F401
)
from tests.test_site_appearance_api import _site_admin_client, owner  # noqa: F401

pytestmark = pytest.mark.django_db


def test_ac01_ac02_publish_notice_with_hr_confirmation_without_altering_vacancy(
    client, oidc, owner, doc_storage
):
    site = _setup_site(owner, code="JOBNOT-A", host="jobnot-a.uog.test")
    admin_user = _site_admin_client(client, oidc, site)
    vacancy_data = _create_vacancy(client, site, owner.pk, "UOG-NOT-001", "Software Architect")
    vacancy_before = Vacancy.objects.get(pk=vacancy_data["id"])
    rev_count_before = VacancyRevision.objects.filter(vacancy=vacancy_before).count()

    # Create draft follow-up notice with unsafe HTML -> sanitized server-side
    created = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy_data['id']}/notices/",
        {
            "title": "Shortlisted Candidates for Written Exam",
            "category": VacancyNoticeCategory.SHORTLIST,
            "body": '<p>Exam at <strong>Main Hall</strong>.</p><script>alert("xss")</script>',
        },
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    notice = created.json()
    assert notice["status"] == VacancyNoticeStatus.DRAFT
    assert "<script>" not in notice["body"]
    assert "<strong>Main Hall</strong>" in notice["body"]
    assert notice["hr_approval_confirmed"] is False

    # Publishing WITHOUT explicit HR approval confirmation is blocked (400)
    unconfirmed = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy_data['id']}/notices/{notice['id']}/publish/",
        {"hr_approval_confirmed": False},
        content_type="application/json",
    )
    assert unconfirmed.status_code == 400
    assert "hr_approval_confirmed" in unconfirmed.json()["error"]["details"]

    # Publishing WITH explicit HR approval confirmation succeeds (AC01)
    published = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy_data['id']}/notices/{notice['id']}/publish/",
        {"hr_approval_confirmed": True},
        content_type="application/json",
    )
    assert published.status_code == 200, published.content
    pub_json = published.json()
    assert pub_json["status"] == VacancyNoticeStatus.PUBLISHED
    assert pub_json["hr_approval_confirmed"] is True
    assert pub_json["hr_approval_confirmed_by"] == admin_user.pk
    assert pub_json["published_at"] is not None

    # Edit notice title independently
    edited = client.patch(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy_data['id']}/notices/{notice['id']}/",
        {"title": "Shortlisted Candidates — Updated Room"},
        content_type="application/json",
    )
    assert edited.status_code == 200
    assert edited.json()["title"] == "Shortlisted Candidates — Updated Room"

    # AC02: Parent vacancy was NOT altered or republished in any way!
    vacancy_after = Vacancy.objects.get(pk=vacancy_data["id"])
    assert vacancy_after.version == vacancy_before.version
    assert vacancy_after.status == vacancy_before.status
    assert vacancy_after.published_at == vacancy_before.published_at
    assert vacancy_after.updated_at == vacancy_before.updated_at
    assert vacancy_after.lifecycle_override == vacancy_before.lifecycle_override
    assert VacancyRevision.objects.filter(vacancy=vacancy_before).count() == rev_count_before

    # Audit trail exists and is recorded on VacancyNoticeRevision + AuditEvent
    history = client.get(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy_data['id']}/notices/{notice['id']}/history/"
    )
    assert history.status_code == 200
    events = [row["event_type"] for row in history.json()["results"]]
    assert {"CREATED", "PUBLISHED", "UPDATED"}.issubset(set(events))
    assert AuditEvent.objects.filter(entity_type="cms.vacancy_notice", entity_id=notice["id"]).exists()


def test_ac03_ac04_public_timeline_order_and_draft_withdrawn_inaccessible(
    client, oidc, owner, doc_storage
):
    site = _setup_site(owner, code="JOBNOT-B", host="jobnot-b.uog.test")
    admin_user = _site_admin_client(client, oidc, site)
    vacancy = _create_vacancy(client, site, owner.pk, "UOG-NOT-002", "Clinical Pharmacist")

    pdf_asset = _create_ready_asset(site, admin_user, doc_storage, filename="list.pdf", body=b"%PDF-1.4 list")
    pub_doc = _create_document(site, admin_user, pdf_asset, title="Official Shortlist PDF")

    n_draft = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/notices/",
        {
            "title": "Internal Draft Note",
            "category": VacancyNoticeCategory.OTHER,
            "document_ids": [str(pub_doc.pk)],
        },
        content_type="application/json",
    ).json()
    n_shortlist = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/notices/",
        {"title": "Shortlist Announcement", "category": VacancyNoticeCategory.SHORTLIST},
        content_type="application/json",
    ).json()
    n_exam = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/notices/",
        {"title": "Written Exam Schedule", "category": VacancyNoticeCategory.EXAM},
        content_type="application/json",
    ).json()
    n_withdrawn = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/notices/",
        {
            "title": "Withdrawn Errata",
            "category": VacancyNoticeCategory.RESULT,
            "document_ids": [str(pub_doc.pk)],
        },
        content_type="application/json",
    ).json()

    # Publish shortlist, exam, and withdrawn (then withdraw it)
    for nid in (n_shortlist["id"], n_exam["id"], n_withdrawn["id"]):
        res = client.post(
            f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/notices/{nid}/publish/",
            {"hr_approval_confirmed": True},
            content_type="application/json",
        )
        assert res.status_code == 200

    # Prime caches and verify withdrawal invalidates them immediately
    cache.set(job_notice_public_cache_key(site.pk), {"stale": True}, 60)
    cache.set(job_notice_search_cache_key(site.pk), {"stale": True}, 60)
    wd = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/notices/{n_withdrawn['id']}/withdraw/",
        {"reason": "Superseded by revised HR notice"},
        content_type="application/json",
    )
    assert wd.status_code == 200
    assert wd.json()["status"] == VacancyNoticeStatus.WITHDRAWN
    assert cache.get(job_notice_public_cache_key(site.pk)) is None
    assert cache.get(job_notice_search_cache_key(site.pk)) is None

    # Reorder so Exam comes first, then Shortlist (configured display_order)
    reorder = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/notices/reorder/",
        {
            "notice_ids": [
                n_exam["id"],
                n_shortlist["id"],
                n_draft["id"],
                n_withdrawn["id"],
            ]
        },
        content_type="application/json",
    )
    assert reorder.status_code == 200

    # AC03 & AC04: Public vacancy detail & public notices endpoint show ONLY published notices in configured order
    anon = client.__class__()
    detail = anon.get(f"/api/v1/site-context/jobs/{vacancy['slug']}/", HTTP_HOST="jobnot-b.uog.test")
    assert detail.status_code == 200
    assert "no-store" in detail["Cache-Control"]
    public_notices = detail.json()["notices"]
    assert [row["id"] for row in public_notices] == [n_exam["id"], n_shortlist["id"]]

    timeline = anon.get(
        f"/api/v1/site-context/jobs/{vacancy['slug']}/notices/",
        HTTP_HOST="jobnot-b.uog.test",
    )
    assert timeline.status_code == 200
    assert "no-store" in timeline["Cache-Control"]
    assert [row["id"] for row in timeline.json()["results"]] == [n_exam["id"], n_shortlist["id"]]

    # Guessing direct attachment URLs for DRAFT or WITHDRAWN notices returns 404 (AC04)
    draft_att_id = n_draft["documents"][0]["id"]
    withdrawn_att_id = n_withdrawn["documents"][0]["id"]
    assert (
        anon.get(
            f"/api/v1/site-context/jobs/{vacancy['slug']}/notices/{n_draft['id']}/documents/{draft_att_id}/file/",
            HTTP_HOST="jobnot-b.uog.test",
        ).status_code
        == 404
    )
    assert (
        anon.get(
            f"/api/v1/site-context/jobs/{vacancy['slug']}/notices/{n_withdrawn['id']}/documents/{withdrawn_att_id}/file/",
            HTTP_HOST="jobnot-b.uog.test",
        ).status_code
        == 404
    )


def test_ac05_notices_can_be_published_after_vacancy_deadline(client, oidc, owner, doc_storage):
    site = _setup_site(owner, code="JOBNOT-C", host="jobnot-c.uog.test")
    _site_admin_client(client, oidc, site)

    # Create and publish a vacancy whose closing deadline is ALREADY in the past
    past_open = (timezone.now() - timedelta(days=30)).isoformat()
    past_close = (timezone.now() - timedelta(days=2)).isoformat()
    created = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/",
        {
            "organization": owner.pk,
            "reference_number": "UOG-NOT-003",
            "title": "Laboratory Technologist",
            "summary": "Past-deadline vacancy.",
            "description": "<p>Details.</p>",
            "positions_count": 1,
            "location": "Gondar",
            "workplace_mode": "ON_SITE",
            "employment_type": "FULL_TIME",
            "application_mode": "EXTERNAL_LINK_ONLY",
            "external_apply_url": "https://careers.uog.edu.et/apply/lab-tech",
            "opens_at": past_open,
            "closes_at": past_close,
        },
        content_type="application/json",
    )
    assert created.status_code == 201
    pub_vac = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{created.json()['id']}/publish/",
        {},
        content_type="application/json",
        HTTP_IF_MATCH=created["ETag"],
    )
    assert pub_vac.status_code == 200
    vacancy = pub_vac.json()
    assert vacancy["application_status"] == "CLOSED"

    # Publish a final result notice AFTER the closing deadline (AC05)
    result_notice = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/notices/",
        {
            "title": "Final Selection Result",
            "category": VacancyNoticeCategory.RESULT,
            "body": "<p>Approved final result from University HR Directorate.</p>",
        },
        content_type="application/json",
    ).json()
    pub_notice = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/notices/{result_notice['id']}/publish/",
        {"hr_approval_confirmed": True},
        content_type="application/json",
    )
    assert pub_notice.status_code == 200

    # Public visitor sees the closed vacancy (CTA disabled) AND the post-deadline Result notice!
    anon = client.__class__()
    detail = anon.get(f"/api/v1/site-context/jobs/{vacancy['slug']}/", HTTP_HOST="jobnot-c.uog.test")
    assert detail.status_code == 200
    body = detail.json()
    assert body["application_status"] == "CLOSED"
    assert body["cta"]["apply_enabled"] is False
    assert len(body["notices"]) == 1
    assert body["notices"][0]["category"] == VacancyNoticeCategory.RESULT
    assert body["notices"][0]["title"] == "Final Selection Result"


def test_ac06_notice_attachments_obey_document_library_visibility_and_permissions(
    client, oidc, owner, doc_storage
):
    site = _setup_site(owner, code="JOBNOT-D", host="jobnot-d.uog.test")
    admin_user = _site_admin_client(client, oidc, site)
    vacancy = _create_vacancy(client, site, owner.pk, "UOG-NOT-004", "Data Systems Analyst")

    pub_bytes = b"%PDF-1.4 public-shortlist"
    hidden_bytes = b"%PDF-1.4 hidden-memo"
    draft_bytes = b"%PDF-1.4 draft-memo"
    login_bytes = b"%PDF-1.4 staff-result"

    a_pub = _create_ready_asset(site, admin_user, doc_storage, filename="shortlist.pdf", body=pub_bytes)
    a_hid = _create_ready_asset(site, admin_user, doc_storage, filename="hidden.pdf", body=hidden_bytes)
    a_drf = _create_ready_asset(site, admin_user, doc_storage, filename="draft.pdf", body=draft_bytes)
    a_log = _create_ready_asset(site, admin_user, doc_storage, filename="login.pdf", body=login_bytes)

    d_pub = _create_document(site, admin_user, a_pub, title="Public Shortlist PDF")
    d_hid = _create_document(site, admin_user, a_hid, title="Hidden HR Evaluation", visibility=Visibility.HIDDEN)
    d_drf = _create_document(site, admin_user, a_drf, title="Unpublished Draft", status=ContentStatus.DRAFT)
    d_log = _create_document(site, admin_user, a_log, title="Login Gated Notice", require_login_to_download=True)

    notice = client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/notices/",
        {"title": "Interview Shortlist", "category": VacancyNoticeCategory.INTERVIEW},
        content_type="application/json",
    ).json()

    atts = {}
    for key, doc in (("pub", d_pub), ("hid", d_hid), ("drf", d_drf), ("log", d_log)):
        res = client.post(
            f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/notices/{notice['id']}/documents/",
            {"document_id": str(doc.pk)},
            content_type="application/json",
        )
        assert res.status_code == 201, res.content
        atts[key] = res.json()

    assert (
        client.post(
            f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/notices/{notice['id']}/publish/",
            {"hr_approval_confirmed": True},
            content_type="application/json",
        ).status_code
        == 200
    )

    anon = client.__class__()
    detail = anon.get(f"/api/v1/site-context/jobs/{vacancy['slug']}/", HTTP_HOST="jobnot-d.uog.test").json()
    notice_docs = detail["notices"][0]["documents"]
    titles = [d["title"] for d in notice_docs]
    assert "Public Shortlist PDF" in titles
    assert "Login Gated Notice" in titles
    assert "Hidden HR Evaluation" not in titles
    assert "Unpublished Draft" not in titles

    # Public PDF downloads & previews cleanly
    pub_entry = next(d for d in notice_docs if d["title"] == "Public Shortlist PDF")
    dl = anon.get(pub_entry["download_url"], HTTP_HOST="jobnot-d.uog.test")
    assert dl.status_code == 200
    assert b"".join(dl.streaming_content) == pub_bytes
    assert dl["X-Content-Type-Options"] == "nosniff"
    assert "sandbox" in dl["Content-Security-Policy"]

    pv = anon.get(pub_entry["preview_url"], HTTP_HOST="jobnot-d.uog.test")
    assert pv.status_code == 200
    assert "inline" in pv["Content-Disposition"]

    # Hidden & Draft documents return 404 when URL is guessed
    for key in ("hid", "drf"):
        guessed = anon.get(
            f"/api/v1/site-context/jobs/{vacancy['slug']}/notices/{notice['id']}/documents/{atts[key]['id']}/file/",
            HTTP_HOST="jobnot-d.uog.test",
        )
        assert guessed.status_code == 404

    # Login-required document rejects anonymous caller (401) and allows authenticated user (200)
    log_url = f"/api/v1/site-context/jobs/{vacancy['slug']}/notices/{notice['id']}/documents/{atts['log']['id']}/file/"
    assert anon.get(log_url, HTTP_HOST="jobnot-d.uog.test").status_code == 401
    authed = client.get(log_url, HTTP_HOST="jobnot-d.uog.test")
    assert authed.status_code == 200
    assert b"".join(authed.streaming_content) == login_bytes

    # Detaching does NOT delete the shared Document or MediaAsset
    det = client.delete(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/notices/{notice['id']}/documents/{atts['pub']['id']}/"
    )
    assert det.status_code == 204
    assert Document.objects.filter(pk=d_pub.pk).exists()
    assert MediaAsset.objects.filter(pk=a_pub.pk, deleted_at__isnull=True).exists()


def test_ac07_no_hr_evaluation_scoring_scheduling_or_candidate_management():
    # Ensure no candidate, applicant, scoring, or interview scheduling models exist
    forbidden_model_tokens = (
        "candidate",
        "applicant",
        "shortlistscore",
        "evaluationscore",
        "interviewschedule",
        "applicationsubmission",
    )
    for model in apps.get_models():
        name = model.__name__.lower()
        table = model._meta.db_table.lower()
        for token in forbidden_model_tokens:
            assert token not in name, f"Forbidden HR evaluation model detected: {model.__name__}"
            assert token not in table, f"Forbidden HR evaluation table detected: {table}"

    # Ensure no job/vacancy route exposes scoring, candidate management, or interview scheduling
    forbidden_route_tokens = (
        "candidate",
        "applicant",
        "score",
        "scoring",
        "evaluate",
        "interview-schedule",
        "shortlist-compute",
        "resume",
        "/cv",
        "/apply",
        "submission",
    )

    def _walk(patterns, prefix=""):
        for pattern in patterns:
            part = prefix + str(pattern.pattern)
            if hasattr(pattern, "url_patterns"):
                yield from _walk(pattern.url_patterns, part)
            else:
                yield part.lower()

    job_routes = [route for route in _walk(get_resolver().url_patterns) if "vacanc" in route or "jobs" in route]
    assert job_routes
    for route in job_routes:
        for token in forbidden_route_tokens:
            assert token not in route, f"Forbidden HR evaluation route detected: {route}"


def test_ac08_cross_site_notice_modifications_and_restricted_docs_rejected(
    client, oidc, owner, doc_storage
):
    other_org = OrganizationUnit.objects.create(
        code="ORG-NOT-B",
        name="Other Notice College",
        organization_type=owner.organization_type,
        parent=owner.parent,
    )
    site_a = _setup_site(owner, code="JOBNOT-SA", host="jobnot-sa.uog.test")
    site_b = _setup_site(other_org, code="JOBNOT-SB", host="jobnot-sb.uog.test")

    admin_a_user = _site_admin_client(client, oidc, site_a)
    vacancy_a = _create_vacancy(client, site_a, owner.pk, "UOG-NOT-005", "Site A Position")
    notice_a = client.post(
        f"/api/v1/sites/{site_a.pk}/vacancies/{vacancy_a['id']}/notices/",
        {"title": "Site A Notice", "category": VacancyNoticeCategory.SHORTLIST},
        content_type="application/json",
    ).json()

    # Site A admin cannot attach Site B's restricted document to Site A's notice
    b_asset = _create_ready_asset(site_b, admin_a_user, doc_storage, filename="b-sec.pdf", body=b"%PDF-1.4 sec")
    b_restricted = _create_document(
        site_b, admin_a_user, b_asset, title="Site B Restricted", visibility=Visibility.HIDDEN
    )
    cross_doc = client.post(
        f"/api/v1/sites/{site_a.pk}/vacancies/{vacancy_a['id']}/notices/{notice_a['id']}/documents/",
        {"document_id": str(b_restricted.pk)},
        content_type="application/json",
    )
    assert cross_doc.status_code == 403
    assert AuthorizationAuditEvent.objects.filter(
        action="VACANCY_DOCUMENT_ATTACH", outcome="DENY", site_id=site_a.pk
    ).exists()

    # Site B admin cannot create, edit, publish, withdraw, or reorder Site A's notices (403)
    client_b = client.__class__()
    _site_admin_client(client_b, oidc, site_b)

    assert (
        client_b.post(
            f"/api/v1/sites/{site_a.pk}/vacancies/{vacancy_a['id']}/notices/",
            {"title": "Injected", "category": VacancyNoticeCategory.OTHER},
            content_type="application/json",
        ).status_code
        == 403
    )
    assert (
        client_b.patch(
            f"/api/v1/sites/{site_a.pk}/vacancies/{vacancy_a['id']}/notices/{notice_a['id']}/",
            {"title": "Tampered"},
            content_type="application/json",
        ).status_code
        == 403
    )
    assert (
        client_b.post(
            f"/api/v1/sites/{site_a.pk}/vacancies/{vacancy_a['id']}/notices/{notice_a['id']}/publish/",
            {"hr_approval_confirmed": True},
            content_type="application/json",
        ).status_code
        == 403
    )
    assert (
        client_b.post(
            f"/api/v1/sites/{site_a.pk}/vacancies/{vacancy_a['id']}/notices/{notice_a['id']}/withdraw/",
            {"reason": "Sabotage"},
            content_type="application/json",
        ).status_code
        == 403
    )
    # Site B admin trying to address Site A's vacancy under Site B's URL gets 404
    assert (
        client_b.get(
            f"/api/v1/sites/{site_b.pk}/vacancies/{vacancy_a['id']}/notices/",
        ).status_code
        == 404
    )
    assert VacancyNotice.objects.get(pk=notice_a["id"]).title == "Site A Notice"
    assert VacancyNoticeRevision.objects.filter(notice_id=notice_a["id"]).count() == 1
