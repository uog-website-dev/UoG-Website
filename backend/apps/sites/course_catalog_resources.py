"""Document associations for Program and Course catalog records."""
from __future__ import annotations

from django.core.exceptions import PermissionDenied, ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.db.models import Max, Q
from django.http import Http404
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.audit.writer import record_event
from apps.authorization.access import effective_scope_for_site
from apps.authorization.services import record_decision
from apps.cms.models import ContentStatus, Document
from apps.cms.services.document_access import (
    actor_can_attach_cross_site_document,
    document_is_public_eligible,
)
from apps.media.document_references import validate_document_file
from apps.media.models import MediaAsset
from apps.sites.course_catalog import public_catalog_settings_payload
from apps.sites.models import (
    CourseCatalogCourse,
    CourseCatalogCourseResource,
    CourseCatalogProgram,
    CourseCatalogProgramResource,
    CourseCatalogResourceVisibility,
)
from apps.sites.selectors.modules import module_is_available


RESOURCE_MODELS = {
    "programs": (CourseCatalogProgram, CourseCatalogProgramResource, "program"),
    "courses": (CourseCatalogCourse, CourseCatalogCourseResource, "course"),
}
SAFE_DOCUMENT_MIMES = frozenset({
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/zip",
})


def resource_model(owner_type: str):
    try:
        return RESOURCE_MODELS[owner_type]
    except KeyError as error:
        raise Http404("Catalog resource is unavailable.") from error


def _ready_asset(document):
    if not document or not module_is_available(document.site_id, "DOCUMENTS"):
        return None
    try:
        asset = validate_document_file(document.file_reference, document.site_id)
    except (DjangoValidationError, Http404):
        return None
    if (
        asset.site_id != document.site_id
        or asset.status != MediaAsset.Status.READY
        or asset.deleted_at is not None
        or asset.detected_mime not in SAFE_DOCUMENT_MIMES
        or getattr(getattr(asset, "processing", None), "state", None) != "READY"
    ):
        return None
    try:
        bucket, key = asset.storage_reference.split(":", 1)
    except ValueError:
        return None
    if bucket not in {"platform-private", "platform-documents"} or not key.startswith(
        f"sites/{document.site_id}/"
    ):
        return None
    return asset


def _authorize_document_attach(*, actor, site, document, request=None):
    if not module_is_available(document.site_id, "DOCUMENTS"):
        raise ValidationError({"document_id": ["The selected document is unavailable."]})
    if document.status == ContentStatus.ARCHIVED:
        raise ValidationError({"document_id": ["Archived documents cannot be attached."]})
    if document.site_id != site.pk and not actor_can_attach_cross_site_document(actor, document):
        record_decision(
            user=actor,
            action="COURSE_CATALOG_RESOURCE_ATTACH",
            outcome="DENY",
            permission_code="sites.update",
            organization_id=effective_scope_for_site(site.pk),
            site_id=site.pk,
            request=request,
        )
        raise PermissionDenied("You cannot attach this document from another Site.")
    try:
        asset = validate_document_file(document.file_reference, document.site_id)
    except (DjangoValidationError, Http404) as error:
        raise ValidationError({
            "document_id": ["The selected document file is unavailable or has not passed security scanning."]
        }) from error
    if (
        asset.site_id != document.site_id
        or asset.status != MediaAsset.Status.READY
        or asset.deleted_at is not None
        or asset.detected_mime not in SAFE_DOCUMENT_MIMES
        or getattr(getattr(asset, "processing", None), "state", None) != "READY"
    ):
        raise ValidationError({
            "document_id": ["The selected document file is unavailable or has not passed security scanning."]
        })
    return asset


def _effective_visibility(resource, document, asset, *, now):
    if not document or asset is None:
        return "UNAVAILABLE"
    if document.status == ContentStatus.ARCHIVED:
        return "UNAVAILABLE"
    if document.status != ContentStatus.PUBLISHED or (
        document.published_at is None or document.published_at > now
    ):
        return "DRAFT"
    if document.visibility != "PUBLIC" or not document.visible_to_public:
        return "RESTRICTED"
    if resource.visibility != CourseCatalogResourceVisibility.PUBLIC:
        return "RESTRICTED"
    if document.require_login_to_download:
        return "LOGIN_REQUIRED"
    return "PUBLIC"


def serialize_admin_resource(resource, *, actor, now=None):
    current_now = now or timezone.now()
    document = resource.document
    if document and document.site_id != resource.site_id:
        if not actor_can_attach_cross_site_document(actor, document, now=current_now):
            document = None
    asset = _ready_asset(document) if document and document.status != ContentStatus.ARCHIVED else None
    effective_visibility = _effective_visibility(resource, document, asset, now=current_now)
    if document is None:
        reason = "The linked document is no longer available to this Site."
    elif asset is None:
        reason = "The document file is missing, archived, or failed security validation."
    elif effective_visibility == "DRAFT":
        reason = "The document is not published and will not appear publicly."
    elif effective_visibility == "RESTRICTED":
        reason = "The document or resource is restricted and will not appear publicly."
    elif effective_visibility == "LOGIN_REQUIRED":
        reason = "Authentication is required to download this document."
    else:
        reason = ""
    return {
        "id": str(resource.pk),
        "site": resource.site_id,
        "owner_type": "program" if hasattr(resource, "program_id") else "course",
        "owner_id": resource.program_id if hasattr(resource, "program_id") else resource.course_id,
        "document_id": str(
            document.pk if document else resource.document_id_snapshot
        ) if document or resource.document_id_snapshot else None,
        "document_site_id": document.site_id if document else None,
        "document_title": document.title if document else None,
        "title": (resource.title or "").strip() or (document.title if document else "Unavailable document"),
        "description": resource.description,
        "resource_type": resource.resource_type,
        "visibility": resource.visibility,
        "position": resource.position,
        "document_status": document.status if document else "MISSING",
        "document_version": document.version if document else None,
        "effective_visibility": effective_visibility,
        "available": asset is not None,
        "unavailable_reason": reason,
        "original_filename": asset.original_filename if asset else None,
        "file_type": asset.detected_mime if asset else None,
        "file_size": asset.byte_count if asset else None,
        "can_preview_inline": bool(asset and asset.detected_mime == "application/pdf"),
        "created_at": resource.created_at.isoformat() if resource.created_at else None,
        "updated_at": resource.updated_at.isoformat() if resource.updated_at else None,
    }


def list_available_documents(site, *, actor, search=""):
    now = timezone.now()
    local = Document.objects.filter(site_id=site.pk).exclude(
        status=ContentStatus.ARCHIVED,
    )
    cross_site = Document.objects.none()
    if search:
        local = local.filter(
            Q(title__icontains=search) | Q(slug__icontains=search) | Q(version__icontains=search)
        )
        cross_site = Document.objects.exclude(site_id=site.pk).filter(
            status=ContentStatus.PUBLISHED,
            published_at__lte=now,
            visibility="PUBLIC",
            visible_to_public=True,
            require_login_to_download=False,
        ).filter(
            Q(title__icontains=search) | Q(slug__icontains=search) | Q(version__icontains=search)
        )
    rows = list(local.select_related("site").order_by("-updated_at", "id")[:100])
    if search:
        rows.extend(cross_site.select_related("site").order_by("-updated_at", "id")[:100])
    results = []
    for document in rows:
        if document.site_id != site.pk and not actor_can_attach_cross_site_document(
            actor, document, now=now,
        ):
            continue
        asset = _ready_asset(document)
        if asset is None:
            continue
        results.append({
            "id": str(document.pk),
            "site": document.site_id,
            "title": document.title,
            "slug": document.slug,
            "description": document.description,
            "version": document.version,
            "status": document.status,
            "visibility": document.visibility,
            "visible_to_public": document.visible_to_public,
            "require_login_to_download": document.require_login_to_download,
            "is_cross_site": document.site_id != site.pk,
            "is_publicly_eligible": document_is_public_eligible(document, now=now)
            and not document.require_login_to_download,
            "original_filename": asset.original_filename,
            "file_type": asset.detected_mime,
            "file_size": asset.byte_count,
        })
    return results


def attach_resource(*, owner, owner_type, data, actor, request=None):
    owner_model, model, owner_attr = resource_model(owner_type)
    owner_field = owner_attr
    try:
        with transaction.atomic():
            owner = owner_model.objects.select_for_update().select_related("site").get(pk=owner.pk)
            if owner.status == "ARCHIVED":
                raise ValidationError({"owner": ["Archived Programs and Courses cannot receive resources."]})
            document = Document.objects.select_related("site").filter(pk=data["document_id"]).first()
            if document is None:
                raise ValidationError({"document_id": ["The selected document is unavailable."]})
            _authorize_document_attach(actor=actor, site=owner.site, document=document, request=request)
            if model.objects.filter(**{owner_attr: owner, "document": document}).exists():
                raise ValidationError({"document_id": ["This document is already attached to this catalog record."]})
            position = data.get("position")
            if position is None:
                maximum = model.objects.filter(**{owner_attr: owner}).aggregate(value=Max("position"))["value"]
                position = 0 if maximum is None else maximum + 1
            kwargs = {
                "site": owner.site,
                owner_field: owner,
                "document": document,
                "document_id_snapshot": document.pk,
                "title": data.get("title", "").strip(),
                "description": data.get("description", "").strip(),
                "resource_type": data["resource_type"],
                "visibility": data["visibility"],
                "position": position,
                "created_by": actor,
                "updated_by": actor,
            }
            resource = model.objects.create(**kwargs)
            record_event(
                action="COURSE_CATALOG_RESOURCE_ATTACHED",
                entity_type=f"sites.course_catalog_{owner_type[:-1]}_resource",
                entity_id=str(resource.pk),
                after=_resource_audit_payload(resource),
                changed_fields=("document", "title", "description", "resource_type", "visibility", "position"),
            )
    except IntegrityError as error:
        raise ValidationError({"document_id": ["This document is already attached to this catalog record."]}) from error
    return resource


def update_resource(resource, data, *, actor):
    with transaction.atomic():
        resource = type(resource).objects.select_for_update().get(pk=resource.pk)
        if resource.document_id:
            _authorize_document_attach(
                actor=actor, site=resource.site, document=resource.document, request=None,
            )
        before = _resource_audit_payload(resource)
        for field in ("title", "description", "resource_type", "visibility", "position"):
            if field in data:
                value = data[field]
                setattr(resource, field, value.strip() if field in {"title", "description"} else value)
        resource.updated_by = actor
        resource.save()
        after = _resource_audit_payload(resource)
        changed = tuple(field for field in after if before.get(field) != after[field])
        if changed:
            record_event(
                action="COURSE_CATALOG_RESOURCE_UPDATED",
                entity_type=f"sites.course_catalog_{'program' if hasattr(resource, 'program_id') else 'course'}_resource",
                entity_id=str(resource.pk),
                before=before,
                after=after,
                changed_fields=changed,
            )
    return resource


def reorder_resources(*, owner, owner_type, resource_ids, actor):
    owner_model, model, owner_attr = resource_model(owner_type)
    with transaction.atomic():
        owner_model.objects.select_for_update().get(pk=owner.pk)
        existing = list(
            model.objects.select_for_update().filter(
                **{owner_attr: owner, "site_id": owner.site_id},
            ).order_by("position", "created_at", "id")
        )
        by_id = {resource.pk: resource for resource in existing}
        if len(resource_ids) != len(existing) or set(resource_ids) != set(by_id):
            raise ValidationError({
                "resource_ids": ["Provide every attached resource exactly once in the requested order."]
            })
        for position, resource_id in enumerate(resource_ids):
            resource = by_id[resource_id]
            if resource.position != position:
                resource.position = position
                resource.updated_by = actor
                resource.save(update_fields=("position", "updated_by", "updated_at"))
        record_event(
            action="COURSE_CATALOG_RESOURCE_REORDERED",
            entity_type=f"sites.course_catalog_{owner_type[:-1]}",
            entity_id=str(owner.pk),
            after={"site_id": owner.site_id, "resource_ids": [str(value) for value in resource_ids]},
            changed_fields=("resources",),
        )
    return [
        by_id[resource_id]
        for resource_id in resource_ids
    ]


def detach_resource(resource, *, actor):
    with transaction.atomic():
        resource = type(resource).objects.select_for_update().get(pk=resource.pk)
        payload = _resource_audit_payload(resource)
        resource_id = str(resource.pk)
        owner_id = resource.program_id if hasattr(resource, "program_id") else resource.course_id
        resource_type = "program" if hasattr(resource, "program_id") else "course"
        resource.delete()
        record_event(
            action="COURSE_CATALOG_RESOURCE_DETACHED",
            entity_type=f"sites.course_catalog_{resource_type}_resource",
            entity_id=resource_id,
            before=payload,
            after={"owner_id": owner_id, "document_detached": True},
            changed_fields=("document",),
        )


def _resource_audit_payload(resource):
    return {
        "site_id": resource.site_id,
        "owner_id": resource.program_id if hasattr(resource, "program_id") else resource.course_id,
        "document_id": str(resource.document_id_snapshot) if resource.document_id_snapshot else None,
        "title": resource.title,
        "description": resource.description,
        "resource_type": resource.resource_type,
        "visibility": resource.visibility,
        "position": resource.position,
    }


def serialize_public_resources(owner, *, site_id):
    if owner.status != "PUBLISHED":
        return []
    resources = (
        owner.academic_resources.select_related("document", "document__site")
        .filter(site_id=site_id, visibility=CourseCatalogResourceVisibility.PUBLIC)
        .order_by("position", "created_at", "id")
    )
    now = timezone.now()
    results = []
    for resource in resources:
        document = resource.document
        if (
            document is None
            or not document_is_public_eligible(document, now=now)
            or not module_is_available(document.site_id, "DOCUMENTS")
        ):
            continue
        asset = _ready_asset(document)
        available = asset is not None
        file_url = (
            f"/api/v1/sites/public/{site_id}/course-catalog/resources/{resource.pk}/file/"
            if available else None
        )
        results.append({
            "id": str(resource.pk),
            "title": (resource.title or "").strip() or document.title,
            "description": resource.description or document.description,
            "resource_type": resource.resource_type,
            "visibility": "LOGIN_REQUIRED" if document.require_login_to_download else "PUBLIC",
            "position": resource.position,
            "document_version": document.version,
            "available": available,
            "unavailable_reason": "" if available else "This document file is currently unavailable.",
            "original_filename": asset.original_filename if asset else None,
            "file_type": asset.detected_mime if asset else None,
            "file_size": asset.byte_count if asset else None,
            "can_preview_inline": bool(asset and asset.detected_mime == "application/pdf"),
            "download_url": file_url,
            "preview_url": f"{file_url}?inline=1" if file_url and asset.detected_mime == "application/pdf" else None,
        })
    return results


def public_resource_by_id(site, resource_id):
    settings_payload = public_catalog_settings_payload(site)
    if settings_payload is None:
        return None
    for owner_type, (owner_model, resource_model_class, owner_field) in RESOURCE_MODELS.items():
        queryset = resource_model_class.objects.select_related(
            "document", "document__site", owner_field,
        ).filter(
            pk=resource_id,
            site_id=site.pk,
            visibility=CourseCatalogResourceVisibility.PUBLIC,
        )
        if owner_type == "programs":
            queryset = queryset.filter(
                program__status="PUBLISHED",
                program__academic_level__in=settings_payload["permitted_academic_levels"],
            )
            if not settings_payload["allow_program_without_current_curriculum"]:
                queryset = queryset.filter(
                    program__curriculum_versions__status="PUBLISHED",
                    program__curriculum_versions__is_current=True,
                )
        else:
            queryset = queryset.filter(course__status="PUBLISHED")
        resource = queryset.first()
        if resource:
            if resource.document and document_is_public_eligible(resource.document):
                return resource
            return None
    return None
