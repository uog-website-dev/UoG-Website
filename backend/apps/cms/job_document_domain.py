"""Domain logic, ACL validation, versioning and graceful delivery helpers for Vacancy Document Attachments."""
from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.db.models import Max, Q
from django.http import Http404
from django.utils import timezone
from rest_framework.exceptions import NotAuthenticated, NotFound

from apps.audit.context import audit_context, current_audit_context
from apps.audit.writer import record_event
from apps.authorization.access import effective_scope_for_site
from apps.authorization.services import permission_granted, record_decision
from apps.cms.authorization import cms_administrator_allows
from apps.cms.job_vacancy_domain import (
    _record_revision,
    editorial_status_for,
    require_job_notice_admin,
)
from apps.cms.job_vacancy_models import (
    Vacancy,
    VacancyDocumentAttachment,
    VacancyDocumentType,
    VacancyDocumentVersionPolicy,
    VacancyRevisionEvent,
    VacancyStatus,
)
from apps.cms.models import ContentStatus, Document, Visibility
from apps.media.document_references import validate_document_file
from apps.media.models import MediaAsset
from apps.organizations.hierarchy_lock import hierarchy_write
from apps.sites.jobs import invalidate_job_notice_cache
from apps.sites.models import Site

SAFE_VACANCY_DOCUMENT_MIMES = frozenset(
    {
        "application/pdf",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/zip",
    }
)
ALLOWED_DOCUMENT_BUCKETS = frozenset({"platform-private", "platform-documents"})


def _is_document_public_eligible(document: Document, *, now: datetime) -> bool:
    return bool(
        document.status == ContentStatus.PUBLISHED
        and document.published_at is not None
        and document.published_at <= now
        and document.visibility == Visibility.PUBLIC
        and document.visible_to_public
    )


def _resolve_ready_asset_for_reference(file_reference: str, doc_site_id: int) -> MediaAsset | None:
    if not file_reference:
        return None
    try:
        asset = validate_document_file(file_reference, doc_site_id)
    except (ValidationError, Http404):
        return None
    if (
        asset.site_id != doc_site_id
        or asset.status != MediaAsset.Status.READY
        or asset.deleted_at is not None
        or asset.detected_mime not in SAFE_VACANCY_DOCUMENT_MIMES
        or getattr(getattr(asset, "processing", None), "state", None) != "READY"
    ):
        return None
    try:
        bucket, key = asset.storage_reference.split(":", 1)
    except ValueError:
        return None
    if bucket not in ALLOWED_DOCUMENT_BUCKETS or not key.startswith(f"sites/{doc_site_id}/"):
        return None
    return asset


def _can_actor_attach_cross_site_document(actor, document: Document, *, now: datetime) -> bool:
    """Explicit cross-Site document access check.

    A Site Admin may attach a document from another Site ONLY if:
    1. The actor ALSO holds explicit authorization on the document's owning Site, AND
    2. The document is publicly published and NOT restricted (PUBLIC, visible_to_public,
       and does not require login).
    """
    if not _is_document_public_eligible(document, now=now) or document.require_login_to_download:
        return False
    doc_org_id = effective_scope_for_site(document.site_id)
    has_site_grant = permission_granted(
        actor,
        "sites.update",
        site_id=document.site_id,
        organization_id=doc_org_id,
        audit=False,
    )
    has_cms_grant = cms_administrator_allows(actor, document.site_id)
    return bool(has_site_grant or has_cms_grant)


def authorize_document_for_vacancy_attach(
    actor,
    vacancy: Vacancy,
    document: Document,
    *,
    request=None,
) -> MediaAsset:
    """Enforce Site ownership or explicit cross-Site authorization and safe file validation."""
    now = timezone.now()
    if document.site_id != vacancy.site_id:
        if not _can_actor_attach_cross_site_document(actor, document, now=now):
            record_decision(
                user=actor,
                action="VACANCY_DOCUMENT_ATTACH",
                outcome="DENY",
                permission_code="sites.update",
                organization_id=effective_scope_for_site(vacancy.site_id),
                site_id=vacancy.site_id,
                request=request,
            )
            raise PermissionDenied(
                "You cannot attach a restricted or unauthorized document from another Site."
            )

    try:
        asset = validate_document_file(document.file_reference, document.site_id)
    except ValidationError as error:
        raise ValidationError(
            {"document_id": ["The selected document file is missing, unsafe, or still being scanned."]}
        ) from error
    if asset.detected_mime not in SAFE_VACANCY_DOCUMENT_MIMES:
        raise ValidationError({"document_id": ["The document file type is not permitted."]})
    if getattr(getattr(asset, "processing", None), "state", None) != "READY":
        raise ValidationError(
            {"document_id": ["The selected document file has not passed security scanning."]}
        )
    return asset


def effective_version_fields(attachment: VacancyDocumentAttachment) -> tuple[str, int | None, str]:
    """Return (file_reference, revision_number, version_label) honoring PINNED vs LATEST policy."""
    doc = attachment.document
    if attachment.version_policy == VacancyDocumentVersionPolicy.PINNED:
        file_ref = attachment.pinned_file_reference or (doc.file_reference if doc else "")
        rev_num = (
            attachment.pinned_revision_number
            if attachment.pinned_revision_number is not None
            else (doc.revision_number if doc else None)
        )
        ver_label = attachment.pinned_version_label or (doc.version if doc else "")
        return file_ref, rev_num, ver_label
    if doc is None:
        return "", None, ""
    return doc.file_reference, doc.revision_number, doc.version


def serialize_admin_vacancy_document(
    attachment: VacancyDocumentAttachment,
    *,
    now: datetime | None = None,
) -> dict[str, Any]:
    current_now = now or timezone.now()
    doc = attachment.document
    file_ref, effective_rev, effective_ver = effective_version_fields(attachment)
    asset = _resolve_ready_asset_for_reference(file_ref, doc.site_id) if doc is not None else None

    if doc is None:
        effective_visibility = "UNAVAILABLE"
        available = False
        unavailable_reason = "The referenced document was removed or is no longer available."
    elif asset is None:
        effective_visibility = "UNAVAILABLE"
        available = False
        unavailable_reason = "The referenced file is missing, archived, or failed security validation."
    elif doc.status != ContentStatus.PUBLISHED or (
        doc.published_at is not None and doc.published_at > current_now
    ):
        effective_visibility = "DRAFT"
        available = True
        unavailable_reason = "Document is not published yet and will not appear publicly."
    elif doc.visibility != Visibility.PUBLIC or not doc.visible_to_public:
        effective_visibility = "RESTRICTED"
        available = True
        unavailable_reason = "Document visibility is restricted and will not appear publicly."
    elif doc.require_login_to_download:
        effective_visibility = "LOGIN_REQUIRED"
        available = True
        unavailable_reason = "Document requires authentication to download."
    else:
        effective_visibility = "PUBLIC"
        available = True
        unavailable_reason = ""

    latest_rev = doc.revision_number if doc is not None else None
    has_newer_version = bool(
        doc is not None
        and attachment.version_policy == VacancyDocumentVersionPolicy.PINNED
        and attachment.pinned_revision_number is not None
        and latest_rev is not None
        and latest_rev > attachment.pinned_revision_number
    )
    display_title = (attachment.title or "").strip() or (
        doc.title if doc is not None else "Unavailable document"
    )
    can_preview = bool(asset is not None and asset.detected_mime == "application/pdf")

    return {
        "id": str(attachment.pk),
        "vacancy": str(attachment.vacancy_id),
        "site": attachment.site_id,
        "document_id": str(doc.pk) if doc is not None else (
            str(attachment.document_id_snapshot) if attachment.document_id_snapshot else None
        ),
        "document_site": doc.site_id if doc is not None else None,
        "title": display_title,
        "custom_title": attachment.title,
        "document_title": doc.title if doc is not None else None,
        "document_type": attachment.document_type,
        "position": attachment.position,
        "version_policy": attachment.version_policy,
        "effective_version": effective_ver,
        "effective_revision_number": effective_rev,
        "latest_version": doc.version if doc is not None else None,
        "latest_revision_number": latest_rev,
        "has_newer_version": has_newer_version,
        "document_status": doc.status if doc is not None else "MISSING",
        "effective_visibility": effective_visibility,
        "available": available,
        "unavailable_reason": unavailable_reason,
        "original_filename": asset.original_filename if asset is not None else None,
        "file_type": asset.detected_mime if asset is not None else None,
        "file_size": asset.byte_count if asset is not None else None,
        "can_preview_inline": can_preview,
        "created_at": attachment.created_at.isoformat() if attachment.created_at else None,
        "updated_at": attachment.updated_at.isoformat() if attachment.updated_at else None,
    }


def serialize_public_vacancy_documents(
    vacancy: Vacancy,
    *,
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    """Serialize public-safe document attachments for a published vacancy.

    - Restricted, hidden, unlisted, or draft documents are strictly excluded so
      their titles/IDs never leak (AC02, AC03).
    - Missing/broken assets for otherwise public or orphaned attachments degrade
      gracefully without breaking the vacancy detail page (AC07).
    """
    current_now = now or timezone.now()
    attachments = list(
        vacancy.document_attachments.select_related("document", "document__site").order_by(
            "position", "created_at", "id"
        )
    )
    results: list[dict[str, Any]] = []
    for attachment in attachments:
        doc = attachment.document
        if doc is None:
            # Orphaned reference (e.g. Document removed out-of-band): fail gracefully without breaking page (AC07)
            results.append(
                {
                    "id": str(attachment.pk),
                    "title": (attachment.title or "").strip() or "Official Document",
                    "document_type": attachment.document_type,
                    "position": attachment.position,
                    "version_policy": attachment.version_policy,
                    "version": attachment.pinned_version_label,
                    "revision_number": attachment.pinned_revision_number,
                    "effective_visibility": "UNAVAILABLE",
                    "available": False,
                    "unavailable_reason": "This document is currently unavailable.",
                    "original_filename": None,
                    "file_type": None,
                    "file_size": None,
                    "can_preview_inline": False,
                    "require_login": False,
                    "download_url": None,
                    "preview_url": None,
                }
            )
            continue

        # Never expose draft, future-scheduled, hidden, or unlisted documents publicly (AC02, AC03)
        if not _is_document_public_eligible(doc, now=current_now):
            continue

        file_ref, effective_rev, effective_ver = effective_version_fields(attachment)
        asset = _resolve_ready_asset_for_reference(file_ref, doc.site_id)
        display_title = (attachment.title or "").strip() or doc.title
        if asset is None:
            results.append(
                {
                    "id": str(attachment.pk),
                    "title": display_title,
                    "document_type": attachment.document_type,
                    "position": attachment.position,
                    "version_policy": attachment.version_policy,
                    "version": effective_ver,
                    "revision_number": effective_rev,
                    "effective_visibility": "UNAVAILABLE",
                    "available": False,
                    "unavailable_reason": "This document file is currently unavailable.",
                    "original_filename": None,
                    "file_type": None,
                    "file_size": None,
                    "can_preview_inline": False,
                    "require_login": bool(doc.require_login_to_download),
                    "download_url": None,
                    "preview_url": None,
                }
            )
            continue

        base_file_url = f"/api/v1/site-context/jobs/{vacancy.slug}/documents/{attachment.pk}/file/"
        can_preview = asset.detected_mime == "application/pdf"
        results.append(
            {
                "id": str(attachment.pk),
                "title": display_title,
                "document_type": attachment.document_type,
                "position": attachment.position,
                "version_policy": attachment.version_policy,
                "version": effective_ver,
                "revision_number": effective_rev,
                "effective_visibility": "LOGIN_REQUIRED" if doc.require_login_to_download else "PUBLIC",
                "available": True,
                "unavailable_reason": "",
                "original_filename": asset.original_filename,
                "file_type": asset.detected_mime,
                "file_size": asset.byte_count,
                "can_preview_inline": can_preview,
                "require_login": bool(doc.require_login_to_download),
                "download_url": base_file_url,
                "preview_url": f"{base_file_url}?inline=1" if can_preview else None,
            }
        )
    return results


def authorize_public_vacancy_document_file(
    vacancy: Vacancy,
    attachment_id,
    *,
    user,
    request=None,
    now: datetime | None = None,
):
    """Authorize live public download/preview of a Vacancy-attached document.

    - Rejects restricted, draft, hidden, unlisted, or missing documents with 404 (AC02, AC03, AC07).
    - Enforces login if ``require_login_to_download`` is enabled.
    - Serves the exact pinned or latest version according to ``attachment.version_policy`` (AC06).
    """
    current_now = now or timezone.now()
    if request is not None:
        params = request.query_params
        if (
            set(params.keys()) - {"inline"}
            or any(len(params.getlist(name)) != 1 for name in params)
            or ("inline" in params and params.get("inline") != "1")
        ):
            from rest_framework.exceptions import ValidationError as APIValidationError
            raise APIValidationError({"query": "Only a single inline=1 parameter is supported."})

    try:
        uid = attachment_id if isinstance(attachment_id, UUID) else UUID(str(attachment_id))
    except (TypeError, ValueError, AttributeError) as error:
        raise Http404("Vacancy document is unavailable.") from error

    attachment = (
        VacancyDocumentAttachment.objects.select_related("document", "document__site")
        .filter(pk=uid, vacancy_id=vacancy.pk)
        .first()
    )
    if attachment is None or attachment.document is None:
        _record_vacancy_doc_denial(request, uid, vacancy.site_id, "ATTACHMENT_OR_DOCUMENT_MISSING")
        raise Http404("Vacancy document is unavailable.")

    document = attachment.document
    if not _is_document_public_eligible(document, now=current_now):
        _record_vacancy_doc_denial(request, document.pk, vacancy.site_id, "DOCUMENT_NOT_PUBLIC")
        raise Http404("Vacancy document is unavailable.")

    if document.require_login_to_download and not (
        getattr(user, "is_authenticated", False) and getattr(user, "is_active", False)
    ):
        _record_vacancy_doc_denial(request, document.pk, vacancy.site_id, "LOGIN_REQUIRED")
        raise NotAuthenticated("Sign in to download this document.")

    file_ref, _rev, _ver = effective_version_fields(attachment)
    asset = _resolve_ready_asset_for_reference(file_ref, document.site_id)
    if asset is None:
        _record_vacancy_doc_denial(request, document.pk, vacancy.site_id, "ASSET_NOT_READY")
        raise Http404("Vacancy document is unavailable.")

    bucket, key = asset.storage_reference.split(":", 1)
    return document, asset, bucket, key


def _record_vacancy_doc_denial(request, entity_id, site_id: int, reason: str) -> None:
    if request is None:
        return
    record_event(
        action="DOCUMENT_FILE_ACCESS_DENIED",
        entity_type="cms.vacancy_document",
        entity_id=entity_id,
        after={"site_id": site_id, "reason": reason},
        changed_fields=("access_denied",),
    )


def list_available_documents_for_vacancy_site(
    site: Site,
    *,
    actor,
    search: str = "",
    request=None,
) -> list[dict[str, Any]]:
    require_job_notice_admin(actor, site, request=request)
    now = timezone.now()
    qs = Document.objects.filter(site_id=site.pk).order_by("-updated_at", "id")
    if search.strip():
        q = search.strip()
        qs = qs.filter(Q(title__icontains=q) | Q(slug__icontains=q) | Q(version__icontains=q))
    items: list[dict[str, Any]] = []
    for doc in qs[:50]:
        asset = _resolve_ready_asset_for_reference(doc.file_reference, doc.site_id)
        if asset is None:
            continue
        is_pub = _is_document_public_eligible(doc, now=now)
        items.append(
            {
                "id": str(doc.pk),
                "site": doc.site_id,
                "title": doc.title,
                "slug": doc.slug,
                "version": doc.version,
                "revision_number": doc.revision_number,
                "status": doc.status,
                "visibility": doc.visibility,
                "visible_to_public": doc.visible_to_public,
                "require_login_to_download": doc.require_login_to_download,
                "is_publicly_eligible": is_pub and not doc.require_login_to_download,
                "original_filename": asset.original_filename,
                "file_type": asset.detected_mime,
                "file_size": asset.byte_count,
            }
        )
    return items


def attach_vacancy_document(
    vacancy: Vacancy,
    data: dict[str, Any],
    *,
    actor,
    request=None,
) -> VacancyDocumentAttachment:
    require_job_notice_admin(actor, vacancy.site, request=request)
    doc_id = data.get("document_id")
    if not doc_id:
        raise ValidationError({"document_id": ["Choose a document to attach."]})
    document = Document.objects.select_related("site").filter(pk=doc_id).first()
    if document is None:
        raise ValidationError({"document_id": ["Selected document was not found."]})

    authorize_document_for_vacancy_attach(actor, vacancy, document, request=request)

    doc_type = data.get("document_type") or VacancyDocumentType.OFFICIAL_NOTICE
    if doc_type not in VacancyDocumentType.values:
        raise ValidationError({"document_type": ["Choose a valid document type."]})

    version_policy = data.get("version_policy") or VacancyDocumentVersionPolicy.PINNED
    if version_policy not in VacancyDocumentVersionPolicy.values:
        raise ValidationError({"version_policy": ["Choose PINNED or LATEST version policy."]})

    title = (data.get("title") or "").strip()
    if len(title) > 255:
        raise ValidationError({"title": ["Document label must be 255 characters or fewer."]})

    if VacancyDocumentAttachment.objects.filter(vacancy=vacancy, document=document).exists():
        raise ValidationError({"document_id": ["This document is already attached to the vacancy."]})

    with hierarchy_write(), transaction.atomic():
        next_pos = data.get("position")
        if next_pos is None:
            max_pos = (
                VacancyDocumentAttachment.objects.filter(vacancy=vacancy).aggregate(m=Max("position"))["m"]
            )
            next_pos = 0 if max_pos is None else max_pos + 1
        elif isinstance(next_pos, bool) or not isinstance(next_pos, int) or next_pos < 0:
            raise ValidationError({"position": ["Display order must be a whole number 0 or greater."]})

        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            attachment = VacancyDocumentAttachment.objects.create(
                site=vacancy.site,
                vacancy=vacancy,
                document=document,
                document_id_snapshot=document.pk,
                title=title,
                document_type=doc_type,
                position=next_pos,
                version_policy=version_policy,
                pinned_revision_number=document.revision_number,
                pinned_version_label=document.version,
                pinned_file_reference=document.file_reference,
                created_by=actor,
                updated_by=actor,
            )
            _record_revision(
                vacancy,
                event_type=VacancyRevisionEvent.UPDATED,
                actor=actor,
                changed_fields=["documents"],
                reason=f"Attached document {document.title}",
            )
            record_event(
                action="VACANCY_DOCUMENT_ATTACHED",
                entity_type="cms.vacancy",
                entity_id=vacancy.pk,
                after={
                    "site": vacancy.site_id,
                    "vacancy": str(vacancy.pk),
                    "attachment": str(attachment.pk),
                    "document": str(document.pk),
                    "document_title": document.title,
                    "document_type": doc_type,
                    "version_policy": version_policy,
                },
                changed_fields=["documents"],
            )
        if editorial_status_for(vacancy) == VacancyStatus.PUBLISHED:
            invalidate_job_notice_cache(vacancy.site_id, include_main=True)
        return attachment


def update_vacancy_document(
    vacancy: Vacancy,
    attachment_id,
    data: dict[str, Any],
    *,
    actor,
    request=None,
) -> VacancyDocumentAttachment:
    require_job_notice_admin(actor, vacancy.site, request=request)
    attachment = (
        VacancyDocumentAttachment.objects.select_related("document", "document__site")
        .filter(pk=attachment_id, vacancy_id=vacancy.pk, site_id=vacancy.site_id)
        .first()
    )
    if attachment is None:
        raise NotFound("Vacancy document attachment was not found.")

    with hierarchy_write(), transaction.atomic():
        if "title" in data:
            title = (data["title"] or "").strip()
            if len(title) > 255:
                raise ValidationError({"title": ["Document label must be 255 characters or fewer."]})
            attachment.title = title
        if "document_type" in data:
            if data["document_type"] not in VacancyDocumentType.values:
                raise ValidationError({"document_type": ["Choose a valid document type."]})
            attachment.document_type = data["document_type"]
        if "position" in data:
            pos = data["position"]
            if isinstance(pos, bool) or not isinstance(pos, int) or pos < 0:
                raise ValidationError({"position": ["Display order must be a whole number 0 or greater."]})
            attachment.position = pos
        if "version_policy" in data:
            if data["version_policy"] not in VacancyDocumentVersionPolicy.values:
                raise ValidationError({"version_policy": ["Choose PINNED or LATEST version policy."]})
            attachment.version_policy = data["version_policy"]
        if data.get("sync_to_latest") and attachment.document is not None:
            doc = attachment.document
            authorize_document_for_vacancy_attach(actor, vacancy, doc, request=request)
            attachment.pinned_revision_number = doc.revision_number
            attachment.pinned_version_label = doc.version
            attachment.pinned_file_reference = doc.file_reference

        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            attachment.updated_by = actor
            attachment.save()
            _record_revision(
                vacancy,
                event_type=VacancyRevisionEvent.UPDATED,
                actor=actor,
                changed_fields=["documents"],
                reason="Updated attached document settings",
            )
            record_event(
                action="VACANCY_DOCUMENT_UPDATED",
                entity_type="cms.vacancy",
                entity_id=vacancy.pk,
                after={
                    "site": vacancy.site_id,
                    "vacancy": str(vacancy.pk),
                    "attachment": str(attachment.pk),
                    "document_type": attachment.document_type,
                    "version_policy": attachment.version_policy,
                    "position": attachment.position,
                },
                changed_fields=["documents"],
            )
        if editorial_status_for(vacancy) == VacancyStatus.PUBLISHED:
            invalidate_job_notice_cache(vacancy.site_id, include_main=True)
        return attachment


def reorder_vacancy_documents(
    vacancy: Vacancy,
    attachment_ids: list[UUID],
    *,
    actor,
    request=None,
) -> list[VacancyDocumentAttachment]:
    require_job_notice_admin(actor, vacancy.site, request=request)
    existing = list(
        VacancyDocumentAttachment.objects.select_related("document", "document__site")
        .filter(vacancy_id=vacancy.pk, site_id=vacancy.site_id)
        .order_by("position", "created_at", "id")
    )
    existing_by_id = {item.pk: item for item in existing}
    if len(attachment_ids) != len(existing) or set(attachment_ids) != set(existing_by_id.keys()):
        raise ValidationError(
            {"attachment_ids": ["Provide all attached document IDs for this vacancy in the desired order."]}
        )

    with hierarchy_write(), transaction.atomic():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            ordered: list[VacancyDocumentAttachment] = []
            for idx, uid in enumerate(attachment_ids):
                item = existing_by_id[uid]
                if item.position != idx:
                    item.position = idx
                    item.updated_by = actor
                    item.save(update_fields=["position", "updated_by", "updated_at"])
                ordered.append(item)
            _record_revision(
                vacancy,
                event_type=VacancyRevisionEvent.UPDATED,
                actor=actor,
                changed_fields=["documents"],
                reason="Reordered attached documents",
            )
            record_event(
                action="VACANCY_DOCUMENT_REORDERED",
                entity_type="cms.vacancy",
                entity_id=vacancy.pk,
                after={
                    "site": vacancy.site_id,
                    "vacancy": str(vacancy.pk),
                    "attachment_ids": [str(uid) for uid in attachment_ids],
                },
                changed_fields=["documents"],
            )
        if editorial_status_for(vacancy) == VacancyStatus.PUBLISHED:
            invalidate_job_notice_cache(vacancy.site_id, include_main=True)
        return ordered


def detach_vacancy_document(
    vacancy: Vacancy,
    attachment_id,
    *,
    actor,
    request=None,
) -> None:
    """Unlink a document reference from a vacancy without deleting the shared Document or MediaAsset (AC05)."""
    require_job_notice_admin(actor, vacancy.site, request=request)
    attachment = (
        VacancyDocumentAttachment.objects.select_related("document")
        .filter(pk=attachment_id, vacancy_id=vacancy.pk, site_id=vacancy.site_id)
        .first()
    )
    if attachment is None:
        raise NotFound("Vacancy document attachment was not found.")
    label = (attachment.title or "").strip() or (
        attachment.document.title if attachment.document else str(attachment.pk)
    )
    with hierarchy_write(), transaction.atomic():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            attachment_id_str = str(attachment.pk)
            document_id_str = str(attachment.document_id) if attachment.document_id else None
            attachment.delete()
            _record_revision(
                vacancy,
                event_type=VacancyRevisionEvent.UPDATED,
                actor=actor,
                changed_fields=["documents"],
                reason=f"Detached document {label}",
            )
            record_event(
                action="VACANCY_DOCUMENT_DETACHED",
                entity_type="cms.vacancy",
                entity_id=vacancy.pk,
                after={
                    "site": vacancy.site_id,
                    "vacancy": str(vacancy.pk),
                    "attachment": attachment_id_str,
                    "document": document_id_str,
                    "document_title": label,
                },
                changed_fields=["documents"],
            )
        if editorial_status_for(vacancy) == VacancyStatus.PUBLISHED:
            invalidate_job_notice_cache(vacancy.site_id, include_main=True)
