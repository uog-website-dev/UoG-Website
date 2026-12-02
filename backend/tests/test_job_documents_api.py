"""API, ACL, file URL security, versioning, shared-unlink and graceful fallback tests for P0-JOB-006."""
from __future__ import annotations

from contextlib import contextmanager
import hashlib
import io
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.db import connection, transaction
from django.utils import timezone
import pytest

from apps.audit.models import AuditEvent
from apps.authorization.models import AuthorizationAuditEvent, Role, UserRoleAssignment
from apps.cms.job_vacancy_models import (
    VacancyDocumentAttachment,
    VacancyDocumentType,
    VacancyDocumentVersionPolicy,
    VacancyRevision,
)
from apps.cms.models import ContentStatus, Document, Visibility
from apps.cms.services.revisions import (
    content_revision_delete,
    content_revision_write,
    create_content_revision,
    revision_snapshot,
)
from apps.cms.tests.support import transition_with_site_role
from apps.media.models import MediaAsset, MediaProcessing
from apps.media.services import _media_write_session
from apps.organizations.models import OrganizationUnit
from apps.sites.configuration import default_configuration
from apps.sites.models import Module, Site, SiteDomain, SiteJobNoticeSettings
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import enable_module_for_site
from tests.test_site_appearance_api import _site_admin_client, owner  # noqa: F401

pytestmark = pytest.mark.django_db


def _setup_site(owner_unit, *, code: str, host: str) -> Site:
    site = Site.objects.create(
        code=code,
        name=f"Site {code}",
        organization_unit=owner_unit,
        default_language="en",
        configuration=default_configuration("en"),
    )
    SiteDomain.objects.create(site=site, hostname=host, is_primary=True, status="ACTIVE")
    activate_site(site.pk)
    enable_module_for_site(site.pk, Module.objects.get(code="JOB_NOTICE_BOARD").pk)
    SiteJobNoticeSettings.objects.update_or_create(
        site=site,
        defaults={"timezone": "Africa/Addis_Ababa", "archive_visibility": "SHOW_CLOSED"},
    )
    return site


def _vacancy_payload(org_id: int, ref: str, title: str) -> dict:
    return {
        "organization": org_id,
        "reference_number": ref,
        "title": title,
        "summary": "Official recruitment notice.",
        "description": "<p>Vacancy details.</p>",
        "positions_count": 1,
        "location": "Gondar",
        "workplace_mode": "ON_SITE",
        "employment_type": "FULL_TIME",
        "application_mode": "INSTRUCTIONS_ONLY",
        "application_instructions": "<p>Review attached official notice and forms.</p>",
        "opens_at": "2026-01-01T08:00:00Z",
        "closes_at": "2028-12-31T14:00:00Z",
    }


def _create_vacancy(admin_client, site: Site, org_id: int, ref: str, title: str, *, publish: bool = True) -> dict:
    created = admin_client.post(
        f"/api/v1/sites/{site.pk}/vacancies/",
        _vacancy_payload(org_id, ref, title),
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    data = created.json()
    if publish:
        pub = admin_client.post(
            f"/api/v1/sites/{site.pk}/vacancies/{data['id']}/publish/",
            {},
            content_type="application/json",
            HTTP_IF_MATCH=created["ETag"],
        )
        assert pub.status_code == 200, pub.content
        return pub.json()
    return data


@pytest.fixture
def doc_storage(monkeypatch):
    """In-memory ObjectStorage harness for streaming document file tests."""
    blobs: dict[tuple[str, str], bytes] = {}

    @contextmanager
    def open_object(self, bucket, key):
        if (bucket, key) not in blobs:
            from django.http import Http404

            raise Http404("Stored object not found.")
        yield io.BytesIO(blobs[(bucket, key)])

    monkeypatch.setattr("apps.media.storage.ObjectStorage.open", open_object)
    return blobs


def _create_ready_asset(
    site: Site,
    user,
    blobs: dict[tuple[str, str], bytes],
    *,
    filename: str = "official-notice.pdf",
    mime: str = "application/pdf",
    body: bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n",
    status: str = MediaAsset.Status.READY,
    processing_state: str = "READY",
) -> MediaAsset:
    key = f"sites/{site.pk}/assets/{uuid4()}"
    bucket = "platform-documents"
    blobs[(bucket, key)] = body
    with transaction.atomic(), _media_write_session(user, site.pk):
        asset = MediaAsset.objects.create(
            site=site,
            storage_reference=f"{bucket}:{key}",
            original_filename=filename,
            detected_mime=mime,
            byte_count=len(body),
            checksum=hashlib.sha256(body).hexdigest(),
            status=MediaAsset.Status.PENDING,
            created_by=user,
            updated_by=user,
        )
        proc = MediaProcessing.objects.create(asset=asset, state="QUEUED")
        if processing_state != "QUEUED":
            with connection.cursor() as cursor:
                cursor.execute("SET LOCAL media.processing = 'on'")
            proc.state = processing_state
            proc.save(update_fields=("state",))
        if status != MediaAsset.Status.PENDING:
            asset.status = status
            asset.save(update_fields=("status",))
    return asset


def _create_document(
    site: Site,
    user,
    asset: MediaAsset,
    *,
    title: str,
    version: str = "1.0",
    revision_number: int = 1,
    status: str = ContentStatus.PUBLISHED,
    visibility: str = Visibility.PUBLIC,
    visible_to_public: bool = True,
    require_login_to_download: bool = False,
) -> Document:
    doc = Document.objects.create(
        site=site,
        locale="en",
        title=title,
        slug=f"{title.lower().replace(' ', '-')}-{uuid4().hex[:6]}",
        file_reference=f"sites/{site.pk}/assets/{asset.pk}",
        version=version,
        revision_number=revision_number,
        status=ContentStatus.DRAFT,
        visibility=visibility,
        visible_to_public=visible_to_public,
        require_login_to_download=require_login_to_download,
        created_by=user,
        updated_by=user,
    )
    if status == ContentStatus.PUBLISHED:
        author = get_user_model().objects.create_user(username=f"auth-{uuid4().hex[:8]}")
        transition_with_site_role(doc, "submit", author)
        reviewer = get_user_model().objects.create_user(username=f"rev-{uuid4().hex[:8]}")
        transition_with_site_role(doc, "approve", reviewer)
        publisher = get_user_model().objects.create_user(username=f"pub-{uuid4().hex[:8]}")
        transition_with_site_role(doc, "publish", publisher)
        doc.refresh_from_db()
    return doc


def test_ac01_admin_attach_update_reorder_and_detach_documents(client, oidc, owner, doc_storage):
    site = _setup_site(owner, code="JOBDOC-A", host="jobdoc-a.uog.test")
    admin_user = _site_admin_client(client, oidc, site)
    admin_client = client
    vacancy = _create_vacancy(admin_client, site, owner.pk, "UOG-DOC-001", "Senior Lecturer")

    asset1 = _create_ready_asset(site, admin_user, doc_storage, filename="notice.pdf", body=b"%PDF-1.4 notice")
    asset2 = _create_ready_asset(
        site,
        admin_user,
        doc_storage,
        filename="form.docx",
        mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        body=b"PK\x03\x04docx-form-content",
    )
    doc1 = _create_document(site, admin_user, asset1, title="Official Vacancy Notice", version="1.0")
    doc2 = _create_document(site, admin_user, asset2, title="Standard Application Form", version="1.0")

    # Available documents endpoint lists READY site documents
    avail = admin_client.get(f"/api/v1/sites/{site.pk}/vacancies/available-documents/")
    assert avail.status_code == 200, avail.content
    avail_ids = {row["id"] for row in avail.json()["results"]}
    assert {str(doc1.pk), str(doc2.pk)}.issubset(avail_ids)

    # Attach both documents
    a1 = admin_client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/documents/",
        {
            "document_id": str(doc1.pk),
            "document_type": VacancyDocumentType.OFFICIAL_NOTICE,
            "version_policy": VacancyDocumentVersionPolicy.PINNED,
        },
        content_type="application/json",
    )
    assert a1.status_code == 201, a1.content
    att1 = a1.json()
    assert att1["position"] == 0
    assert att1["effective_visibility"] == "PUBLIC"
    assert att1["file_size"] == len(b"%PDF-1.4 notice")
    assert att1["can_preview_inline"] is True

    # Duplicate attachment is rejected
    dup = admin_client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/documents/",
        {"document_id": str(doc1.pk)},
        content_type="application/json",
    )
    assert dup.status_code == 400

    a2 = admin_client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/documents/",
        {
            "document_id": str(doc2.pk),
            "title": "Official HR Form (DOCX)",
            "document_type": VacancyDocumentType.APPLICATION_FORM,
            "version_policy": VacancyDocumentVersionPolicy.LATEST,
        },
        content_type="application/json",
    )
    assert a2.status_code == 201, a2.content
    att2 = a2.json()
    assert att2["position"] == 1
    assert att2["title"] == "Official HR Form (DOCX)"
    assert att2["can_preview_inline"] is False

    # Update attachment label/type
    patched = admin_client.patch(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/documents/{att1['id']}/",
        {"title": "Signed Vacancy Notice PDF", "document_type": VacancyDocumentType.ADDENDUM},
        content_type="application/json",
    )
    assert patched.status_code == 200, patched.content
    assert patched.json()["title"] == "Signed Vacancy Notice PDF"
    assert patched.json()["document_type"] == VacancyDocumentType.ADDENDUM

    # Reorder: incomplete list rejected
    bad_reorder = admin_client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/documents/reorder/",
        {"attachment_ids": [att2["id"]]},
        content_type="application/json",
    )
    assert bad_reorder.status_code == 400

    # Reorder: put att2 before att1
    reordered = admin_client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/documents/reorder/",
        {"attachment_ids": [att2["id"], att1["id"]]},
        content_type="application/json",
    )
    assert reordered.status_code == 200, reordered.content
    assert [row["id"] for row in reordered.json()["results"]] == [att2["id"], att1["id"]]

    # Public detail reflects reordered display order
    pub_detail = client.get(
        f"/api/v1/site-context/jobs/{vacancy['slug']}/",
        HTTP_HOST="jobdoc-a.uog.test",
    )
    assert pub_detail.status_code == 200, pub_detail.content
    assert [row["id"] for row in pub_detail.json()["documents"]] == [att2["id"], att1["id"]]

    # Detach att2
    detached = admin_client.delete(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/documents/{att2['id']}/"
    )
    assert detached.status_code == 204
    remaining = admin_client.get(f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/documents/")
    assert [row["id"] for row in remaining.json()["results"]] == [att1["id"]]
    assert VacancyRevision.objects.filter(vacancy_id=vacancy["id"], changed_fields__contains=["documents"]).exists()
    assert AuditEvent.objects.filter(action="VACANCY_DOCUMENT_ATTACHED", entity_id=vacancy["id"]).exists()
    assert AuditEvent.objects.filter(action="VACANCY_DOCUMENT_UPDATED", entity_id=vacancy["id"]).exists()
    assert AuditEvent.objects.filter(action="VACANCY_DOCUMENT_REORDERED", entity_id=vacancy["id"]).exists()
    assert AuditEvent.objects.filter(action="VACANCY_DOCUMENT_DETACHED", entity_id=vacancy["id"]).exists()


def test_ac02_public_download_and_preview_only_public_docs_on_published_vacancies(client, oidc, owner, doc_storage):
    site = _setup_site(owner, code="JOBDOC-B", host="jobdoc-b.uog.test")
    admin_user = _site_admin_client(client, oidc, site)
    admin_client = client
    pub_vacancy = _create_vacancy(admin_client, site, owner.pk, "UOG-DOC-002", "Published Role", publish=True)
    draft_vacancy = _create_vacancy(admin_client, site, owner.pk, "UOG-DOC-003", "Draft Role", publish=False)

    pdf_bytes = b"%PDF-1.4\nofficial-vacancy-pdf-body\n%%EOF"
    docx_bytes = b"PK\x03\x04official-docx-form"
    pdf_asset = _create_ready_asset(site, admin_user, doc_storage, filename="notice.pdf", body=pdf_bytes)
    docx_asset = _create_ready_asset(
        site,
        admin_user,
        doc_storage,
        filename="application-form.docx",
        mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        body=docx_bytes,
    )
    pdf_doc = _create_document(site, admin_user, pdf_asset, title="Official Notice PDF")
    docx_doc = _create_document(site, admin_user, docx_asset, title="Official Form DOCX")

    att_pdf = admin_client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{pub_vacancy['id']}/documents/",
        {"document_id": str(pdf_doc.pk)},
        content_type="application/json",
    ).json()
    att_docx = admin_client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{pub_vacancy['id']}/documents/",
        {"document_id": str(docx_doc.pk)},
        content_type="application/json",
    ).json()
    att_draft_vac = admin_client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{draft_vacancy['id']}/documents/",
        {"document_id": str(pdf_doc.pk)},
        content_type="application/json",
    ).json()

    # Public detail lists both public documents with accessible metadata & URLs
    anon = client.__class__()
    detail = anon.get(f"/api/v1/site-context/jobs/{pub_vacancy['slug']}/", HTTP_HOST="jobdoc-b.uog.test")
    assert detail.status_code == 200
    docs = detail.json()["documents"]
    assert len(docs) == 2
    assert docs[0]["download_url"].endswith(f"/documents/{att_pdf['id']}/file/")
    assert docs[0]["preview_url"].endswith(f"/documents/{att_pdf['id']}/file/?inline=1")
    assert docs[1]["preview_url"] is None

    # Download PDF (attachment)
    dl = anon.get(docs[0]["download_url"], HTTP_HOST="jobdoc-b.uog.test")
    assert dl.status_code == 200
    assert b"".join(dl.streaming_content) == pdf_bytes
    assert dl["X-Content-Type-Options"] == "nosniff"
    assert "sandbox" in dl["Content-Security-Policy"]
    assert "no-store" in dl["Cache-Control"]
    assert "attachment" in dl["Content-Disposition"]
    assert AuditEvent.objects.filter(action="DOCUMENT_FILE_DELIVERED", entity_id=str(pdf_doc.pk)).exists()

    # Inline preview PDF
    preview = anon.get(docs[0]["preview_url"], HTTP_HOST="jobdoc-b.uog.test")
    assert preview.status_code == 200
    assert "inline" in preview["Content-Disposition"]
    assert b"".join(preview.streaming_content) == pdf_bytes

    # DOCX forces attachment even when ?inline=1 is requested
    docx_inline = anon.get(docs[1]["download_url"] + "?inline=1", HTTP_HOST="jobdoc-b.uog.test")
    assert docx_inline.status_code == 200
    assert "attachment" in docx_inline["Content-Disposition"]

    # Unexpected query parameters rejected
    bad_qs = anon.get(docs[0]["download_url"] + "?download=1", HTTP_HOST="jobdoc-b.uog.test")
    assert bad_qs.status_code == 400

    # Document linked to a DRAFT vacancy cannot be fetched publicly even by guessing exact URL!
    draft_dl = anon.get(
        f"/api/v1/site-context/jobs/{draft_vacancy['slug']}/documents/{att_draft_vac['id']}/file/",
        HTTP_HOST="jobdoc-b.uog.test",
    )
    assert draft_dl.status_code == 404


def test_ac03_restricted_or_draft_documents_cannot_be_retrieved_by_guessing_urls(client, oidc, owner, doc_storage):
    site = _setup_site(owner, code="JOBDOC-C", host="jobdoc-c.uog.test")
    admin_user = _site_admin_client(client, oidc, site)
    admin_client = client
    vacancy = _create_vacancy(admin_client, site, owner.pk, "UOG-DOC-004", "Security Officer")

    a_draft = _create_ready_asset(site, admin_user, doc_storage, filename="draft.pdf", body=b"%PDF-1.4 draft")
    a_hidden = _create_ready_asset(site, admin_user, doc_storage, filename="hidden.pdf", body=b"%PDF-1.4 hidden")
    a_unlisted = _create_ready_asset(site, admin_user, doc_storage, filename="unlisted.pdf", body=b"%PDF-1.4 unlisted")
    a_not_pub = _create_ready_asset(site, admin_user, doc_storage, filename="internal.pdf", body=b"%PDF-1.4 internal")
    a_login = _create_ready_asset(site, admin_user, doc_storage, filename="staff-only.pdf", body=b"%PDF-1.4 staff")

    d_draft = _create_document(site, admin_user, a_draft, title="Secret Draft", status=ContentStatus.DRAFT)
    d_hidden = _create_document(site, admin_user, a_hidden, title="Hidden HR Memo", visibility=Visibility.HIDDEN)
    d_unlisted = _create_document(site, admin_user, a_unlisted, title="Unlisted File", visibility=Visibility.UNLISTED)
    d_not_pub = _create_document(site, admin_user, a_not_pub, title="Internal Only", visible_to_public=False)
    d_login = _create_document(site, admin_user, a_login, title="Login Gated Form", require_login_to_download=True)

    attachments = {}
    for key, doc in [
        ("draft", d_draft),
        ("hidden", d_hidden),
        ("unlisted", d_unlisted),
        ("not_pub", d_not_pub),
        ("login", d_login),
    ]:
        res = admin_client.post(
            f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/documents/",
            {"document_id": str(doc.pk)},
            content_type="application/json",
        )
        assert res.status_code == 201, res.content
        attachments[key] = res.json()

    # Public detail excludes draft/hidden/unlisted/non-public completely (no title or ID leak)
    anon = client.__class__()
    detail = anon.get(f"/api/v1/site-context/jobs/{vacancy['slug']}/", HTTP_HOST="jobdoc-c.uog.test")
    assert detail.status_code == 200
    public_titles = [d["title"] for d in detail.json()["documents"]]
    assert "Secret Draft" not in public_titles
    assert "Hidden HR Memo" not in public_titles
    assert "Unlisted File" not in public_titles
    assert "Internal Only" not in public_titles
    assert "Login Gated Form" in public_titles

    # Guessing direct file URLs for draft/restricted/random IDs yields 404 + audit denial
    for key in ("draft", "hidden", "unlisted", "not_pub"):
        guessed = anon.get(
            f"/api/v1/site-context/jobs/{vacancy['slug']}/documents/{attachments[key]['id']}/file/",
            HTTP_HOST="jobdoc-c.uog.test",
        )
        assert guessed.status_code == 404, f"{key} should return 404"

    random_guess = anon.get(
        f"/api/v1/site-context/jobs/{vacancy['slug']}/documents/{uuid4()}/file/",
        HTTP_HOST="jobdoc-c.uog.test",
    )
    assert random_guess.status_code == 404
    assert AuditEvent.objects.filter(action="DOCUMENT_FILE_ACCESS_DENIED").exists()

    # Login-gated document refuses anonymous request (401) and allows authenticated user (200)
    anon_login_doc = anon.get(
        f"/api/v1/site-context/jobs/{vacancy['slug']}/documents/{attachments['login']['id']}/file/",
        HTTP_HOST="jobdoc-c.uog.test",
    )
    assert anon_login_doc.status_code == 401
    authed_login_doc = admin_client.get(
        f"/api/v1/site-context/jobs/{vacancy['slug']}/documents/{attachments['login']['id']}/file/",
        HTTP_HOST="jobdoc-c.uog.test",
    )
    assert authed_login_doc.status_code == 200
    assert b"".join(authed_login_doc.streaming_content) == b"%PDF-1.4 staff"


def test_ac04_site_admin_cannot_attach_other_sites_restricted_or_unauthorized_file(
    client, oidc, owner, doc_storage, monkeypatch
):
    other_org = OrganizationUnit.objects.create(
        code="ORG-OTHER",
        name="Other College",
        organization_type=owner.organization_type,
        parent=owner.parent,
    )
    site_a = _setup_site(owner, code="JOBDOC-SA", host="jobdoc-sa.uog.test")
    site_b = _setup_site(other_org, code="JOBDOC-SB", host="jobdoc-sb.uog.test")

    admin_a_user = _site_admin_client(client, oidc, site_a)
    admin_a_client = client
    vacancy_a = _create_vacancy(admin_a_client, site_a, owner.pk, "UOG-DOC-005", "Site A Role")

    b_restricted_asset = _create_ready_asset(site_b, admin_a_user, doc_storage, filename="b-secret.pdf", body=b"%PDF-1.4 secret")
    b_public_asset = _create_ready_asset(site_b, admin_a_user, doc_storage, filename="b-public.pdf", body=b"%PDF-1.4 public")
    b_restricted_doc = _create_document(
        site_b,
        admin_a_user,
        b_restricted_asset,
        title="Site B Restricted File",
        visibility=Visibility.HIDDEN,
    )
    b_public_doc = _create_document(
        site_b,
        admin_a_user,
        b_public_asset,
        title="Site B Public Guide",
        visibility=Visibility.PUBLIC,
    )

    # Site A Admin cannot attach Site B's restricted document
    deny_restricted = admin_a_client.post(
        f"/api/v1/sites/{site_a.pk}/vacancies/{vacancy_a['id']}/documents/",
        {"document_id": str(b_restricted_doc.pk)},
        content_type="application/json",
    )
    assert deny_restricted.status_code == 403
    assert AuthorizationAuditEvent.objects.filter(
        action="VACANCY_DOCUMENT_ATTACH", outcome="DENY", site_id=site_a.pk
    ).exists()

    # Site A Admin without Site B grant cannot attach Site B's public document either
    deny_ungranted_public = admin_a_client.post(
        f"/api/v1/sites/{site_a.pk}/vacancies/{vacancy_a['id']}/documents/",
        {"document_id": str(b_public_doc.pk)},
        content_type="application/json",
    )
    assert deny_ungranted_public.status_code == 403

    # Grant explicit Site Admin role on Site B to admin_a_user
    UserRoleAssignment.objects.create(
        user=admin_a_user,
        role=Role.objects.get(code="site-administrator"),
        scope=UserRoleAssignment.Scope.SITE,
        site=site_b,
        organization=site_b.organization_unit,
    )

    # Even with Site B grant, another Site's RESTRICTED document still cannot be cross-attached
    still_deny_restricted = admin_a_client.post(
        f"/api/v1/sites/{site_a.pk}/vacancies/{vacancy_a['id']}/documents/",
        {"document_id": str(b_restricted_doc.pk)},
        content_type="application/json",
    )
    assert still_deny_restricted.status_code == 403

    # Explicitly granted cross-Site PUBLIC document CAN be attached
    allowed_cross = admin_a_client.post(
        f"/api/v1/sites/{site_a.pk}/vacancies/{vacancy_a['id']}/documents/",
        {"document_id": str(b_public_doc.pk)},
        content_type="application/json",
    )
    assert allowed_cross.status_code == 201, allowed_cross.content

    # Unsafe file type (e.g., text/html returned by media check) on owning Site is rejected (400)
    from types import SimpleNamespace

    a_doc_asset = _create_ready_asset(site_a, admin_a_user, doc_storage, filename="check.pdf", body=b"%PDF-1.4 check")
    a_doc = _create_document(site_a, admin_a_user, a_doc_asset, title="Unsafe MIME Check")
    monkeypatch.setattr(
        "apps.cms.job_document_domain.validate_document_file",
        lambda *_a, **_kw: SimpleNamespace(
            detected_mime="text/html",
            processing=SimpleNamespace(state="READY"),
        ),
    )
    reject_unsafe = admin_a_client.post(
        f"/api/v1/sites/{site_a.pk}/vacancies/{vacancy_a['id']}/documents/",
        {"document_id": str(a_doc.pk)},
        content_type="application/json",
    )
    assert reject_unsafe.status_code == 400


def test_ac05_unlinking_does_not_delete_shared_document(client, oidc, owner, doc_storage):
    site = _setup_site(owner, code="JOBDOC-D", host="jobdoc-d.uog.test")
    admin_user = _site_admin_client(client, oidc, site)
    admin_client = client
    vac1 = _create_vacancy(admin_client, site, owner.pk, "UOG-DOC-006", "Vacancy One")
    vac2 = _create_vacancy(admin_client, site, owner.pk, "UOG-DOC-007", "Vacancy Two")

    shared_bytes = b"%PDF-1.4 shared-university-form"
    shared_asset = _create_ready_asset(site, admin_user, doc_storage, filename="shared-form.pdf", body=shared_bytes)
    shared_doc = _create_document(site, admin_user, shared_asset, title="University Standard Form")

    att1 = admin_client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vac1['id']}/documents/",
        {"document_id": str(shared_doc.pk)},
        content_type="application/json",
    ).json()
    att2 = admin_client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vac2['id']}/documents/",
        {"document_id": str(shared_doc.pk)},
        content_type="application/json",
    ).json()

    # Unlink from Vacancy 1
    res = admin_client.delete(
        f"/api/v1/sites/{site.pk}/vacancies/{vac1['id']}/documents/{att1['id']}/"
    )
    assert res.status_code == 204

    # Shared Document, MediaAsset, and Vacancy 2 attachment/download remain completely intact
    assert Document.objects.filter(pk=shared_doc.pk).exists()
    assert MediaAsset.objects.filter(pk=shared_asset.pk, deleted_at__isnull=True).exists()
    assert VacancyDocumentAttachment.objects.filter(pk=att2["id"], document_id=shared_doc.pk).exists()

    anon = client.__class__()
    dl2 = anon.get(
        f"/api/v1/site-context/jobs/{vac2['slug']}/documents/{att2['id']}/file/",
        HTTP_HOST="jobdoc-d.uog.test",
    )
    assert dl2.status_code == 200
    assert b"".join(dl2.streaming_content) == shared_bytes


def test_ac06_updated_document_versions_follow_defined_policy(client, oidc, owner, doc_storage):
    site = _setup_site(owner, code="JOBDOC-E", host="jobdoc-e.uog.test")
    admin_user = _site_admin_client(client, oidc, site)
    admin_client = client
    vac_pinned = _create_vacancy(admin_client, site, owner.pk, "UOG-DOC-008", "Pinned Version Role")
    vac_latest = _create_vacancy(admin_client, site, owner.pk, "UOG-DOC-009", "Latest Version Role")

    v1_bytes = b"%PDF-1.4 version-1-content"
    v2_bytes = b"%PDF-1.4 version-2-updated-content"
    asset_v1 = _create_ready_asset(site, admin_user, doc_storage, filename="notice-v1.pdf", body=v1_bytes)
    asset_v2 = _create_ready_asset(site, admin_user, doc_storage, filename="notice-v2.pdf", body=v2_bytes)
    doc = _create_document(site, admin_user, asset_v1, title="Guidelines PDF", version="1.0", revision_number=1)

    att_pinned = admin_client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vac_pinned['id']}/documents/",
        {"document_id": str(doc.pk), "version_policy": VacancyDocumentVersionPolicy.PINNED},
        content_type="application/json",
    ).json()
    att_latest = admin_client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vac_latest['id']}/documents/",
        {"document_id": str(doc.pk), "version_policy": VacancyDocumentVersionPolicy.LATEST},
        content_type="application/json",
    ).json()

    # Document Management publishes version 2.0 pointing at asset_v2
    with transaction.atomic(), content_revision_write(using="default"):
        Document.objects.filter(pk=doc.pk).update(
            version="2.0",
            revision_number=doc.revision_number + 1,
            file_reference=f"sites/{site.pk}/assets/{asset_v2.pk}",
        )
        doc.refresh_from_db()
        create_content_revision(
            doc,
            snapshot=revision_snapshot(doc),
            changed_fields=["version", "file_reference"],
            using="default",
        )

    anon = client.__class__()
    # PINNED attachment preserves v1.0 and flags has_newer_version=True in admin
    admin_pinned_list = admin_client.get(
        f"/api/v1/sites/{site.pk}/vacancies/{vac_pinned['id']}/documents/"
    ).json()["results"]
    assert admin_pinned_list[0]["effective_version"] == "1.0"
    assert admin_pinned_list[0]["latest_version"] == "2.0"
    assert admin_pinned_list[0]["has_newer_version"] is True

    dl_pinned = anon.get(
        f"/api/v1/site-context/jobs/{vac_pinned['slug']}/documents/{att_pinned['id']}/file/",
        HTTP_HOST="jobdoc-e.uog.test",
    )
    assert dl_pinned.status_code == 200
    assert b"".join(dl_pinned.streaming_content) == v1_bytes

    # LATEST attachment immediately serves v2.0
    pub_latest = anon.get(f"/api/v1/site-context/jobs/{vac_latest['slug']}/", HTTP_HOST="jobdoc-e.uog.test").json()
    assert pub_latest["documents"][0]["version"] == "2.0"
    dl_latest = anon.get(
        f"/api/v1/site-context/jobs/{vac_latest['slug']}/documents/{att_latest['id']}/file/",
        HTTP_HOST="jobdoc-e.uog.test",
    )
    assert dl_latest.status_code == 200
    assert b"".join(dl_latest.streaming_content) == v2_bytes

    # Admin explicitly syncs PINNED attachment to latest -> now serves v2.0
    synced = admin_client.patch(
        f"/api/v1/sites/{site.pk}/vacancies/{vac_pinned['id']}/documents/{att_pinned['id']}/",
        {"sync_to_latest": True},
        content_type="application/json",
    )
    assert synced.status_code == 200
    assert synced.json()["effective_version"] == "2.0"
    assert synced.json()["has_newer_version"] is False
    dl_after_sync = anon.get(
        f"/api/v1/site-context/jobs/{vac_pinned['slug']}/documents/{att_pinned['id']}/file/",
        HTTP_HOST="jobdoc-e.uog.test",
    )
    assert dl_after_sync.status_code == 200
    assert b"".join(dl_after_sync.streaming_content) == v2_bytes


def test_ac07_missing_documents_fail_gracefully_without_breaking_vacancy_page(client, oidc, owner, doc_storage):
    site = _setup_site(owner, code="JOBDOC-F", host="jobdoc-f.uog.test")
    admin_user = _site_admin_client(client, oidc, site)
    admin_client = client
    vacancy = _create_vacancy(admin_client, site, owner.pk, "UOG-DOC-010", "Resilient Vacancy Page")

    good_bytes = b"%PDF-1.4 healthy-doc"
    good_asset = _create_ready_asset(site, admin_user, doc_storage, filename="healthy.pdf", body=good_bytes)
    broken_asset = _create_ready_asset(site, admin_user, doc_storage, filename="removed-file.pdf", body=b"%PDF-1.4 bye")
    orphan_asset = _create_ready_asset(site, admin_user, doc_storage, filename="orphan.pdf", body=b"%PDF-1.4 orphan")

    good_doc = _create_document(site, admin_user, good_asset, title="Healthy Notice")
    broken_doc = _create_document(site, admin_user, broken_asset, title="Removed Asset Doc")
    orphan_doc = _create_document(site, admin_user, orphan_asset, title="Deleted Document Record")

    att_good = admin_client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/documents/",
        {"document_id": str(good_doc.pk)},
        content_type="application/json",
    ).json()
    att_broken = admin_client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/documents/",
        {"document_id": str(broken_doc.pk)},
        content_type="application/json",
    ).json()
    att_orphan = admin_client.post(
        f"/api/v1/sites/{site.pk}/vacancies/{vacancy['id']}/documents/",
        {"document_id": str(orphan_doc.pk), "title": "Archived Addendum"},
        content_type="application/json",
    ).json()

    # Simulate dangling pinned file reference (missing MediaAsset) and orphaned Document reference (document=None)
    VacancyDocumentAttachment.objects.filter(pk=att_broken["id"]).update(
        pinned_file_reference=f"sites/{site.pk}/assets/{uuid4()}"
    )
    VacancyDocumentAttachment.objects.filter(pk=att_orphan["id"]).update(document=None)

    # Public vacancy detail STILL returns 200 OK without crashing!
    anon = client.__class__()
    detail = anon.get(f"/api/v1/site-context/jobs/{vacancy['slug']}/", HTTP_HOST="jobdoc-f.uog.test")
    assert detail.status_code == 200, detail.content
    docs_by_id = {row["id"]: row for row in detail.json()["documents"]}
    assert docs_by_id[att_good["id"]]["available"] is True
    assert docs_by_id[att_good["id"]]["download_url"] is not None

    assert docs_by_id[att_broken["id"]]["available"] is False
    assert docs_by_id[att_broken["id"]]["download_url"] is None
    assert docs_by_id[att_broken["id"]]["effective_visibility"] == "UNAVAILABLE"

    assert docs_by_id[att_orphan["id"]]["available"] is False
    assert docs_by_id[att_orphan["id"]]["download_url"] is None
    assert docs_by_id[att_orphan["id"]]["title"] == "Archived Addendum"

    # Hitting unavailable file URLs returns clean 404, while healthy sibling still downloads
    assert (
        anon.get(
            f"/api/v1/site-context/jobs/{vacancy['slug']}/documents/{att_broken['id']}/file/",
            HTTP_HOST="jobdoc-f.uog.test",
        ).status_code
        == 404
    )
    assert (
        anon.get(
            f"/api/v1/site-context/jobs/{vacancy['slug']}/documents/{att_orphan['id']}/file/",
            HTTP_HOST="jobdoc-f.uog.test",
        ).status_code
        == 404
    )
    ok_dl = anon.get(
        f"/api/v1/site-context/jobs/{vacancy['slug']}/documents/{att_good['id']}/file/",
        HTTP_HOST="jobdoc-f.uog.test",
    )
    assert ok_dl.status_code == 200
    assert b"".join(ok_dl.streaming_content) == good_bytes
