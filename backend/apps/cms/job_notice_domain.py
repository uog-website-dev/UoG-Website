"""Domain logic, independent lifecycle, HR confirmation, ACL, and public delivery for Vacancy Follow-up Notices."""
from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Max
from django.http import Http404
from django.utils import timezone
from rest_framework.exceptions import NotAuthenticated, NotFound

from apps.audit.context import audit_context, current_audit_context
from apps.cms.blocks import sanitize_rich_text
from apps.cms.job_document_domain import (
    _is_document_public_eligible,
    _record_vacancy_doc_denial,
    _resolve_ready_asset_for_reference,
    authorize_document_for_vacancy_attach,
    effective_version_fields,
)
from apps.cms.job_vacancy_domain import (
    format_local_datetime,
    require_job_notice_admin,
    resolve_vacancy_timezone,
)
from apps.cms.job_vacancy_models import (
    Vacancy,
    VacancyDocumentVersionPolicy,
    VacancyNotice,
    VacancyNoticeCategory,
    VacancyNoticeDocument,
    VacancyNoticeRevision,
    VacancyNoticeRevisionEvent,
    VacancyNoticeStatus,
)
from apps.cms.models import ContentStatus, Document, Visibility
from apps.organizations.hierarchy_lock import hierarchy_write
from apps.sites.jobs import invalidate_job_notice_cache


def notice_etag(notice: VacancyNotice) -> str:
    return f'"site-vacancy-notice-{notice.site_id}-{notice.pk}-v{notice.version}"'


def _notice_snapshot(notice: VacancyNotice) -> dict[str, Any]:
    return {
        "title": notice.title,
        "category": notice.category,
        "status": notice.status,
        "display_order": notice.display_order,
        "hr_approval_confirmed": bool(notice.hr_approval_confirmed),
        "hr_approval_confirmed_at": (
            notice.hr_approval_confirmed_at.isoformat() if notice.hr_approval_confirmed_at else None
        ),
        "published_at": notice.published_at.isoformat() if notice.published_at else None,
        "withdrawn_at": notice.withdrawn_at.isoformat() if notice.withdrawn_at else None,
        "withdrawal_reason": notice.withdrawal_reason,
        "document_ids": [
            str(att.document_id or att.document_id_snapshot)
            for att in notice.document_attachments.order_by("position", "created_at", "id")
        ],
    }


def _record_notice_revision(
    notice: VacancyNotice,
    *,
    event_type: str,
    actor,
    changed_fields: list[str] | None = None,
    reason: str = "",
) -> VacancyNoticeRevision:
    return VacancyNoticeRevision.objects.create(
        site=notice.site,
        vacancy=notice.vacancy,
        notice=notice,
        version=notice.version,
        event_type=event_type,
        status=notice.status,
        reason=(reason or "")[:500],
        changed_fields=list(changed_fields or []),
        snapshot=_notice_snapshot(notice),
        actor=actor if getattr(actor, "is_authenticated", False) else None,
    )


def serialize_admin_notice_document(
    attachment: VacancyNoticeDocument,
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
        "notice": str(attachment.notice_id),
        "site": attachment.site_id,
        "document_id": (
            str(doc.pk)
            if doc is not None
            else (str(attachment.document_id_snapshot) if attachment.document_id_snapshot else None)
        ),
        "document_site": doc.site_id if doc is not None else None,
        "title": display_title,
        "custom_title": attachment.title,
        "document_title": doc.title if doc is not None else None,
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


def serialize_public_notice_documents(
    vacancy: Vacancy,
    notice: VacancyNotice,
    *,
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    """Return only public-safe Document Library attachments for a PUBLISHED follow-up notice (AC06)."""
    current_now = now or timezone.now()
    attachments = list(
        notice.document_attachments.select_related("document", "document__site").order_by(
            "position", "created_at", "id"
        )
    )
    results: list[dict[str, Any]] = []
    for attachment in attachments:
        doc = attachment.document
        if doc is None:
            results.append(
                {
                    "id": str(attachment.pk),
                    "title": (attachment.title or "").strip() or "Official Notice Attachment",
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

        # Never leak draft, future-scheduled, hidden, or unlisted documents (AC04, AC06)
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

        base_url = (
            f"/api/v1/site-context/jobs/{vacancy.slug}"
            f"/notices/{notice.pk}/documents/{attachment.pk}/file/"
        )
        can_preview = asset.detected_mime == "application/pdf"
        results.append(
            {
                "id": str(attachment.pk),
                "title": display_title,
                "position": attachment.position,
                "version_policy": attachment.version_policy,
                "version": effective_ver,
                "revision_number": effective_rev,
                "effective_visibility": (
                    "LOGIN_REQUIRED" if doc.require_login_to_download else "PUBLIC"
                ),
                "available": True,
                "unavailable_reason": "",
                "original_filename": asset.original_filename,
                "file_type": asset.detected_mime,
                "file_size": asset.byte_count,
                "can_preview_inline": can_preview,
                "require_login": bool(doc.require_login_to_download),
                "download_url": base_url,
                "preview_url": f"{base_url}?inline=1" if can_preview else None,
            }
        )
    return results


def serialize_admin_vacancy_notice(
    notice: VacancyNotice,
    *,
    now: datetime | None = None,
    include_etag: bool = False,
) -> dict[str, Any]:
    current_now = now or timezone.now()
    tz_name, tz_info = resolve_vacancy_timezone(notice.vacancy)
    docs = list(
        notice.document_attachments.select_related("document", "document__site").order_by(
            "position", "created_at", "id"
        )
    )
    payload = {
        "id": str(notice.pk),
        "site": notice.site_id,
        "vacancy": str(notice.vacancy_id),
        "title": notice.title,
        "category": notice.category,
        "body": notice.body,
        "status": notice.status,
        "display_order": notice.display_order,
        "hr_approval_confirmed": bool(notice.hr_approval_confirmed),
        "hr_approval_confirmed_at": (
            notice.hr_approval_confirmed_at.isoformat() if notice.hr_approval_confirmed_at else None
        ),
        "hr_approval_confirmed_by": notice.hr_approval_confirmed_by_id,
        "published_at": notice.published_at.isoformat() if notice.published_at else None,
        "published_at_display": format_local_datetime(notice.published_at, tz_info, tz_name),
        "withdrawn_at": notice.withdrawn_at.isoformat() if notice.withdrawn_at else None,
        "withdrawal_reason": notice.withdrawal_reason,
        "version": notice.version,
        "documents": [serialize_admin_notice_document(att, now=current_now) for att in docs],
        "created_by": notice.created_by_id,
        "updated_by": notice.updated_by_id,
        "created_at": notice.created_at.isoformat() if notice.created_at else None,
        "updated_at": notice.updated_at.isoformat() if notice.updated_at else None,
    }
    if include_etag:
        payload["etag"] = notice_etag(notice)
    return payload


def serialize_public_vacancy_notices(
    vacancy: Vacancy,
    *,
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    """Serialize ONLY PUBLISHED follow-up notices in configured chronological order (AC03, AC04)."""
    current_now = now or timezone.now()
    tz_name, tz_info = resolve_vacancy_timezone(vacancy)
    published_notices = list(
        vacancy.notices.filter(status=VacancyNoticeStatus.PUBLISHED)
        .prefetch_related("document_attachments__document", "document_attachments__document__site")
        .order_by("display_order", "published_at", "created_at", "id")
    )
    results: list[dict[str, Any]] = []
    for notice in published_notices:
        results.append(
            {
                "id": str(notice.pk),
                "title": notice.title,
                "category": notice.category,
                "body": notice.body,
                "display_order": notice.display_order,
                "published_at": notice.published_at.isoformat() if notice.published_at else None,
                "published_at_display": format_local_datetime(
                    notice.published_at, tz_info, tz_name
                ),
                "documents": serialize_public_notice_documents(vacancy, notice, now=current_now),
            }
        )
    return results


def serialize_notice_revision(rev: VacancyNoticeRevision) -> dict[str, Any]:
    return {
        "id": str(rev.pk),
        "site": rev.site_id,
        "vacancy": str(rev.vacancy_id),
        "notice": str(rev.notice_id),
        "version": rev.version,
        "event_type": rev.event_type,
        "status": rev.status,
        "reason": rev.reason,
        "changed_fields": list(rev.changed_fields or []),
        "snapshot": dict(rev.snapshot or {}),
        "actor": rev.actor_id,
        "actor_email": getattr(rev.actor, "email", None) if rev.actor_id else None,
        "created_at": rev.created_at.isoformat() if rev.created_at else None,
    }


def _validate_notice_fields(
    data: dict[str, Any], *, partial: bool = False
) -> dict[str, Any]:
    errors: dict[str, list[str]] = {}
    cleaned: dict[str, Any] = {}

    if not partial or "title" in data:
        title = (data.get("title") or "").strip()
        if not title:
            errors.setdefault("title", []).append("Notice title is required.")
        elif len(title) > 255:
            errors.setdefault("title", []).append("Notice title must be 255 characters or fewer.")
        else:
            cleaned["title"] = title

    if not partial or "category" in data:
        category = data.get("category") or VacancyNoticeCategory.OTHER
        if category not in VacancyNoticeCategory.values:
            errors.setdefault("category", []).append("Choose a valid follow-up notice category.")
        else:
            cleaned["category"] = category

    if not partial or "body" in data:
        raw_body = data.get("body")
        if raw_body is None:
            raw_body = ""
        if not isinstance(raw_body, str):
            errors.setdefault("body", []).append("Notice body must be text.")
        else:
            cleaned["body"] = sanitize_rich_text(raw_body)

    if "display_order" in data and data["display_order"] is not None:
        order = data["display_order"]
        if isinstance(order, bool) or not isinstance(order, int) or order < 0:
            errors.setdefault("display_order", []).append(
                "Display order must be a whole number 0 or greater."
            )
        else:
            cleaned["display_order"] = order

    if "hr_approval_confirmed" in data:
        val = data["hr_approval_confirmed"]
        if not isinstance(val, bool):
            errors.setdefault("hr_approval_confirmed", []).append(
                "HR approval confirmation must be true or false."
            )
        else:
            cleaned["hr_approval_confirmed"] = val

    if errors:
        raise ValidationError(errors)
    return cleaned


def _attach_document_rows_to_notice(
    notice: VacancyNotice,
    document_ids: list[UUID],
    *,
    actor,
    request=None,
) -> None:
    if not document_ids:
        return
    seen: set[UUID] = set()
    existing_doc_ids = set(
        VacancyNoticeDocument.objects.filter(notice=notice, document__isnull=False).values_list(
            "document_id", flat=True
        )
    )
    max_pos = (
        VacancyNoticeDocument.objects.filter(notice=notice).aggregate(m=Max("position"))["m"]
    )
    next_pos = 0 if max_pos is None else max_pos + 1

    for raw_id in document_ids:
        uid = raw_id if isinstance(raw_id, UUID) else UUID(str(raw_id))
        if uid in seen or uid in existing_doc_ids:
            continue
        seen.add(uid)
        doc = Document.objects.select_related("site").filter(pk=uid).first()
        if doc is None:
            raise ValidationError({"document_ids": ["Selected document was not found."]})
        authorize_document_for_vacancy_attach(actor, notice.vacancy, doc, request=request)
        VacancyNoticeDocument.objects.create(
            site=notice.site,
            notice=notice,
            document=doc,
            document_id_snapshot=doc.pk,
            title="",
            position=next_pos,
            version_policy=VacancyDocumentVersionPolicy.PINNED,
            pinned_revision_number=doc.revision_number,
            pinned_version_label=doc.version,
            pinned_file_reference=doc.file_reference,
            created_by=actor,
            updated_by=actor,
        )
        next_pos += 1


def create_vacancy_notice(
    vacancy: Vacancy,
    data: dict[str, Any],
    *,
    actor,
    request=None,
) -> VacancyNotice:
    """Create a DRAFT follow-up notice linked to a vacancy without altering the vacancy row (AC01, AC02, AC05)."""
    require_job_notice_admin(actor, vacancy.site, request=request)
    cleaned = _validate_notice_fields(data, partial=False)
    doc_ids = list(data.get("document_ids") or [])

    with hierarchy_write(), transaction.atomic():
        if "display_order" not in cleaned:
            max_order = VacancyNotice.objects.filter(vacancy=vacancy).aggregate(m=Max("display_order"))["m"]
            cleaned["display_order"] = 0 if max_order is None else max_order + 1

        now = timezone.now()
        confirmed = bool(cleaned.get("hr_approval_confirmed", False))
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            notice = VacancyNotice.objects.create(
                site=vacancy.site,
                vacancy=vacancy,
                title=cleaned["title"],
                category=cleaned["category"],
                body=cleaned["body"],
                status=VacancyNoticeStatus.DRAFT,
                display_order=cleaned["display_order"],
                hr_approval_confirmed=confirmed,
                hr_approval_confirmed_at=now if confirmed else None,
                hr_approval_confirmed_by=actor if confirmed else None,
                created_by=actor,
                updated_by=actor,
            )
            _attach_document_rows_to_notice(notice, doc_ids, actor=actor, request=request)
            _record_notice_revision(
                notice,
                event_type=VacancyNoticeRevisionEvent.CREATED,
                actor=actor,
                changed_fields=sorted(cleaned.keys()) + (["documents"] if doc_ids else []),
            )
        return notice


def get_admin_vacancy_notice(vacancy: Vacancy, notice_id) -> VacancyNotice:
    try:
        uid = notice_id if isinstance(notice_id, UUID) else UUID(str(notice_id))
    except (TypeError, ValueError, AttributeError) as error:
        raise NotFound("Vacancy notice was not found.") from error
    notice = (
        VacancyNotice.objects.select_related("vacancy", "site")
        .filter(pk=uid, vacancy_id=vacancy.pk, site_id=vacancy.site_id)
        .first()
    )
    if notice is None:
        raise NotFound("Vacancy notice was not found.")
    return notice


def update_vacancy_notice(
    vacancy: Vacancy,
    notice_id,
    data: dict[str, Any],
    *,
    actor,
    request=None,
) -> VacancyNotice:
    """Update a follow-up notice independently of its parent vacancy (AC02)."""
    require_job_notice_admin(actor, vacancy.site, request=request)
    cleaned = _validate_notice_fields(data, partial=True)

    with hierarchy_write(), transaction.atomic():
        notice = (
            VacancyNotice.objects.select_for_update()
            .select_related("vacancy", "site")
            .filter(pk=notice_id, vacancy_id=vacancy.pk, site_id=vacancy.site_id)
            .first()
        )
        if notice is None:
            raise NotFound("Vacancy notice was not found.")

        changed: list[str] = []
        now = timezone.now()
        for field_name in ("title", "category", "body", "display_order"):
            if field_name in cleaned and getattr(notice, field_name) != cleaned[field_name]:
                setattr(notice, field_name, cleaned[field_name])
                changed.append(field_name)

        if "hr_approval_confirmed" in cleaned:
            confirmed = bool(cleaned["hr_approval_confirmed"])
            if notice.hr_approval_confirmed != confirmed:
                notice.hr_approval_confirmed = confirmed
                notice.hr_approval_confirmed_at = now if confirmed else None
                notice.hr_approval_confirmed_by = actor if confirmed else None
                changed.append("hr_approval_confirmed")

        if changed:
            context = current_audit_context()
            with audit_context(
                actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id
            ):
                notice.updated_by = actor
                notice.save()
                _record_notice_revision(
                    notice,
                    event_type=VacancyNoticeRevisionEvent.UPDATED,
                    actor=actor,
                    changed_fields=changed,
                )
            if notice.status == VacancyNoticeStatus.PUBLISHED:
                invalidate_job_notice_cache(vacancy.site_id, include_main=True)
        return notice


def publish_vacancy_notice(
    vacancy: Vacancy,
    notice_id,
    *,
    actor,
    hr_approval_confirmed: bool = False,
    request=None,
) -> VacancyNotice:
    """Publish a follow-up notice with mandatory HR approval confirmation without touching parent Vacancy (AC01, AC02, AC05)."""
    require_job_notice_admin(actor, vacancy.site, request=request)
    if hr_approval_confirmed is not True:
        raise ValidationError(
            {
                "hr_approval_confirmed": [
                    "Confirm that this HR-approved follow-up notice is suitable for public publication before publishing."
                ]
            }
        )

    with hierarchy_write(), transaction.atomic():
        notice = (
            VacancyNotice.objects.select_for_update()
            .select_related("vacancy", "site")
            .filter(pk=notice_id, vacancy_id=vacancy.pk, site_id=vacancy.site_id)
            .first()
        )
        if notice is None:
            raise NotFound("Vacancy notice was not found.")
        if not (notice.title or "").strip():
            raise ValidationError({"title": ["Notice title is required before publishing."]})

        now = timezone.now()
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            notice.status = VacancyNoticeStatus.PUBLISHED
            notice.hr_approval_confirmed = True
            notice.hr_approval_confirmed_at = now
            notice.hr_approval_confirmed_by = actor
            if notice.published_at is None or notice.withdrawn_at is not None:
                notice.published_at = now
            notice.withdrawn_at = None
            notice.withdrawal_reason = ""
            notice.updated_by = actor
            notice.save()
            _record_notice_revision(
                notice,
                event_type=VacancyNoticeRevisionEvent.PUBLISHED,
                actor=actor,
                changed_fields=["status", "published_at", "hr_approval_confirmed"],
                reason="HR-approved notice confirmed for publication",
            )
        invalidate_job_notice_cache(vacancy.site_id, include_main=True)
        return notice


def withdraw_vacancy_notice(
    vacancy: Vacancy,
    notice_id,
    *,
    actor,
    reason: str = "",
    request=None,
) -> VacancyNotice:
    """Withdraw a follow-up notice from public view independently of the parent vacancy (AC02, AC04)."""
    require_job_notice_admin(actor, vacancy.site, request=request)
    clean_reason = (reason or "").strip()
    if len(clean_reason) > 500:
        raise ValidationError({"reason": ["Withdrawal reason must be 500 characters or fewer."]})

    with hierarchy_write(), transaction.atomic():
        notice = (
            VacancyNotice.objects.select_for_update()
            .select_related("vacancy", "site")
            .filter(pk=notice_id, vacancy_id=vacancy.pk, site_id=vacancy.site_id)
            .first()
        )
        if notice is None:
            raise NotFound("Vacancy notice was not found.")

        now = timezone.now()
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            notice.status = VacancyNoticeStatus.WITHDRAWN
            notice.withdrawn_at = now
            notice.withdrawal_reason = clean_reason
            notice.updated_by = actor
            notice.save()
            _record_notice_revision(
                notice,
                event_type=VacancyNoticeRevisionEvent.WITHDRAWN,
                actor=actor,
                changed_fields=["status", "withdrawn_at", "withdrawal_reason"],
                reason=clean_reason or "Notice withdrawn from public display",
            )
        invalidate_job_notice_cache(vacancy.site_id, include_main=True)
        return notice


def reorder_vacancy_notices(
    vacancy: Vacancy,
    notice_ids: list[UUID],
    *,
    actor,
    request=None,
) -> list[VacancyNotice]:
    require_job_notice_admin(actor, vacancy.site, request=request)
    existing = list(
        VacancyNotice.objects.select_related("vacancy", "site")
        .filter(vacancy_id=vacancy.pk, site_id=vacancy.site_id)
        .order_by("display_order", "published_at", "created_at", "id")
    )
    by_id = {item.pk: item for item in existing}
    if len(notice_ids) != len(existing) or set(notice_ids) != set(by_id.keys()):
        raise ValidationError(
            {"notice_ids": ["Provide all follow-up notice IDs for this vacancy in the desired order."]}
        )

    with hierarchy_write(), transaction.atomic():
        context = current_audit_context()
        ordered: list[VacancyNotice] = []
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            for idx, uid in enumerate(notice_ids):
                item = by_id[uid]
                if item.display_order != idx:
                    item.display_order = idx
                    item.updated_by = actor
                    item.save()
                    _record_notice_revision(
                        item,
                        event_type=VacancyNoticeRevisionEvent.REORDERED,
                        actor=actor,
                        changed_fields=["display_order"],
                    )
                ordered.append(item)
        invalidate_job_notice_cache(vacancy.site_id, include_main=True)
        return ordered


def attach_notice_document(
    vacancy: Vacancy,
    notice_id,
    data: dict[str, Any],
    *,
    actor,
    request=None,
) -> VacancyNoticeDocument:
    require_job_notice_admin(actor, vacancy.site, request=request)
    notice = get_admin_vacancy_notice(vacancy, notice_id)

    doc_id = data.get("document_id")
    if not doc_id:
        raise ValidationError({"document_id": ["Choose a document to attach."]})
    document = Document.objects.select_related("site").filter(pk=doc_id).first()
    if document is None:
        raise ValidationError({"document_id": ["Selected document was not found."]})

    authorize_document_for_vacancy_attach(actor, vacancy, document, request=request)

    version_policy = data.get("version_policy") or VacancyDocumentVersionPolicy.PINNED
    if version_policy not in VacancyDocumentVersionPolicy.values:
        raise ValidationError({"version_policy": ["Choose PINNED or LATEST version policy."]})

    title = (data.get("title") or "").strip()
    if len(title) > 255:
        raise ValidationError({"title": ["Document label must be 255 characters or fewer."]})

    if VacancyNoticeDocument.objects.filter(notice=notice, document=document).exists():
        raise ValidationError({"document_id": ["This document is already attached to this notice."]})

    with hierarchy_write(), transaction.atomic():
        max_pos = (
            VacancyNoticeDocument.objects.filter(notice=notice).aggregate(m=Max("position"))["m"]
        )
        next_pos = 0 if max_pos is None else max_pos + 1
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            attachment = VacancyNoticeDocument.objects.create(
                site=vacancy.site,
                notice=notice,
                document=document,
                document_id_snapshot=document.pk,
                title=title,
                position=next_pos,
                version_policy=version_policy,
                pinned_revision_number=document.revision_number,
                pinned_version_label=document.version,
                pinned_file_reference=document.file_reference,
                created_by=actor,
                updated_by=actor,
            )
            _record_notice_revision(
                notice,
                event_type=VacancyNoticeRevisionEvent.DOCUMENTS_UPDATED,
                actor=actor,
                changed_fields=["documents"],
                reason=f"Attached document {document.title}",
            )
        if notice.status == VacancyNoticeStatus.PUBLISHED:
            invalidate_job_notice_cache(vacancy.site_id, include_main=True)
        return attachment


def detach_notice_document(
    vacancy: Vacancy,
    notice_id,
    attachment_id,
    *,
    actor,
    request=None,
) -> None:
    """Unlink a document from a notice without deleting the shared Document or MediaAsset."""
    require_job_notice_admin(actor, vacancy.site, request=request)
    notice = get_admin_vacancy_notice(vacancy, notice_id)
    attachment = (
        VacancyNoticeDocument.objects.select_related("document")
        .filter(pk=attachment_id, notice_id=notice.pk, site_id=vacancy.site_id)
        .first()
    )
    if attachment is None:
        raise NotFound("Notice document attachment was not found.")

    label = (attachment.title or "").strip() or (
        attachment.document.title if attachment.document else str(attachment.pk)
    )
    with hierarchy_write(), transaction.atomic():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            attachment.delete()
            _record_notice_revision(
                notice,
                event_type=VacancyNoticeRevisionEvent.DOCUMENTS_UPDATED,
                actor=actor,
                changed_fields=["documents"],
                reason=f"Detached document {label}",
            )
        if notice.status == VacancyNoticeStatus.PUBLISHED:
            invalidate_job_notice_cache(vacancy.site_id, include_main=True)


def authorize_public_vacancy_notice_document_file(
    vacancy: Vacancy,
    notice_id,
    attachment_id,
    *,
    user,
    request=None,
    now: datetime | None = None,
):
    """Enforce live notice publication + Document Library ACL for notice attachment download (AC04, AC06)."""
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
        n_uid = notice_id if isinstance(notice_id, UUID) else UUID(str(notice_id))
        a_uid = attachment_id if isinstance(attachment_id, UUID) else UUID(str(attachment_id))
    except (TypeError, ValueError, AttributeError) as error:
        raise Http404("Notice document is unavailable.") from error

    notice = (
        VacancyNotice.objects.filter(
            pk=n_uid,
            vacancy_id=vacancy.pk,
            site_id=vacancy.site_id,
            status=VacancyNoticeStatus.PUBLISHED,
        )
        .first()
    )
    if notice is None:
        _record_vacancy_doc_denial(request, n_uid, vacancy.site_id, "NOTICE_NOT_PUBLISHED")
        raise Http404("Notice document is unavailable.")

    attachment = (
        VacancyNoticeDocument.objects.select_related("document", "document__site")
        .filter(pk=a_uid, notice_id=notice.pk)
        .first()
    )
    if attachment is None or attachment.document is None:
        _record_vacancy_doc_denial(request, a_uid, vacancy.site_id, "NOTICE_ATTACHMENT_MISSING")
        raise Http404("Notice document is unavailable.")

    document = attachment.document
    if not _is_document_public_eligible(document, now=current_now):
        _record_vacancy_doc_denial(request, document.pk, vacancy.site_id, "DOCUMENT_NOT_PUBLIC")
        raise Http404("Notice document is unavailable.")

    if document.require_login_to_download and not (
        getattr(user, "is_authenticated", False) and getattr(user, "is_active", False)
    ):
        _record_vacancy_doc_denial(request, document.pk, vacancy.site_id, "LOGIN_REQUIRED")
        raise NotAuthenticated("Sign in to download this document.")

    file_ref, _rev, _ver = effective_version_fields(attachment)
    asset = _resolve_ready_asset_for_reference(file_ref, document.site_id)
    if asset is None:
        _record_vacancy_doc_denial(request, document.pk, vacancy.site_id, "ASSET_NOT_READY")
        raise Http404("Notice document is unavailable.")

    bucket, key = asset.storage_reference.split(":", 1)
    return document, asset, bucket, key
