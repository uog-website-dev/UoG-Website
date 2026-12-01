"""Validation, sanitization, lifecycle, duplication and history helpers for Vacancies."""
from __future__ import annotations

import re
from typing import Any

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify

from apps.audit.context import audit_context, current_audit_context
from apps.authorization.access import effective_scope_for_site, organization_ids_in_scope
from apps.authorization.services import permission_granted, record_decision
from apps.cms.blocks import sanitize_rich_text
from apps.cms.job_vacancy_models import (
    VACANCY_MATERIAL_FIELDS,
    Vacancy,
    VacancyEmploymentCategory,
    VacancyEmploymentType,
    VacancyRevision,
    VacancyRevisionEvent,
    VacancyStatus,
)
from apps.organizations.hierarchy_lock import hierarchy_write
from apps.organizations.models import OrganizationUnit
from apps.sites.jobs import (
    JOB_NOTICE_BOARD_MODULE_CODE,
    invalidate_job_notice_cache,
)
from apps.sites.models import Site
from apps.sites.selectors.modules import module_is_available

SAFE_SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


class VacancyConflict(Exception):
    pass


class VacancyPreconditionRequired(Exception):
    pass


def vacancy_etag(vacancy: Vacancy) -> str:
    return f'"site-vacancy-{vacancy.site_id}-{vacancy.pk}-v{vacancy.version}"'


def require_job_notice_admin(actor, site: Site, *, request=None) -> None:
    org_id = effective_scope_for_site(site.pk)
    permitted = bool(
        actor
        and actor.is_authenticated
        and actor.is_active
        and permission_granted(
            actor,
            "sites.update",
            site_id=site.pk,
            organization_id=org_id,
            audit=False,
        )
    )
    if not permitted:
        record_decision(
            user=actor,
            action="VACANCY_PERMISSION_CHECK",
            outcome="DENY",
            permission_code="sites.update",
            organization_id=org_id,
            site_id=site.pk,
            request=request,
        )
        raise PermissionDenied("A Site Administrator is required to manage Job Vacancies.")
    if not module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
        record_decision(
            user=actor,
            action="JOB_NOTICE_MODULE_GATE",
            outcome="DENY",
            permission_code="sites.update",
            organization_id=org_id,
            site_id=site.pk,
            request=request,
        )
        raise PermissionDenied("The JOB_NOTICE_BOARD module is not enabled for this Site.")


def allowed_organization_ids_for_vacancy_site(site: Site) -> set[int]:
    """Owning Site may only assign Organizations inside its own configured subtree."""
    if not site.organization_unit_id:
        return set()
    return set(organization_ids_in_scope(site.organization_unit_id) or [])


def _unique_slug(site: Site, base_text: str, *, exclude_pk=None) -> str:
    base = slugify(base_text or "")[:220] or "vacancy"
    candidate = base
    suffix = 2
    qs = Vacancy.objects.filter(site=site)
    if exclude_pk is not None:
        qs = qs.exclude(pk=exclude_pk)
    while qs.filter(slug=candidate).exists():
        tail = f"-{suffix}"
        candidate = f"{base[: 255 - len(tail)]}{tail}"
        suffix += 1
    return candidate


def _unique_copy_reference(site: Site, source_ref: str) -> str:
    base = (source_ref or "VAC").strip()[:64]
    candidate = f"{base}-COPY"
    suffix = 2
    while Vacancy.objects.filter(site=site, reference_number__iexact=candidate).exists():
        tail = f"-COPY-{suffix}"
        candidate = f"{base[: 80 - len(tail)]}{tail}"
        suffix += 1
    return candidate


def _snapshot_for(vacancy: Vacancy) -> dict[str, Any]:
    return {
        "site": vacancy.site_id,
        "organization": vacancy.organization_id,
        "reference_number": vacancy.reference_number,
        "title": vacancy.title,
        "slug": vacancy.slug,
        "summary": vacancy.summary,
        "description": vacancy.description,
        "duties": vacancy.duties,
        "requirements": vacancy.requirements,
        "positions_count": vacancy.positions_count,
        "location": vacancy.location,
        "employment_category": vacancy.employment_category,
        "employment_type": vacancy.employment_type,
        "opens_at": vacancy.opens_at.isoformat() if vacancy.opens_at else None,
        "closes_at": vacancy.closes_at.isoformat() if vacancy.closes_at else None,
        "status": vacancy.status,
        "published_at": vacancy.published_at.isoformat() if vacancy.published_at else None,
        "archived_at": vacancy.archived_at.isoformat() if vacancy.archived_at else None,
    }


def _record_revision(
    vacancy: Vacancy,
    *,
    event_type: str,
    actor,
    changed_fields: list[str] | None = None,
) -> VacancyRevision:
    return VacancyRevision.objects.create(
        vacancy=vacancy,
        site=vacancy.site,
        version=vacancy.version,
        event_type=event_type,
        status=vacancy.status,
        changed_fields=list(changed_fields or []),
        snapshot=_snapshot_for(vacancy),
        actor=actor if actor and getattr(actor, "is_authenticated", False) else None,
    )


def _validate_and_normalize_fields(
    site: Site,
    payload: dict[str, Any],
    *,
    existing: Vacancy | None = None,
) -> dict[str, Any]:
    errors: dict[str, list[str]] = {}
    cleaned: dict[str, Any] = {}

    def _raw(field: str, default: Any = None) -> Any:
        if field in payload:
            return payload[field]
        if existing is not None:
            return getattr(existing, field)
        return default

    # Title (required)
    title_val = _raw("title", "")
    title = title_val.strip() if isinstance(title_val, str) else ""
    if not title:
        errors["title"] = ["Vacancy title is required."]
    elif len(title) > 255:
        errors["title"] = ["Title must be 255 characters or fewer."]
    else:
        cleaned["title"] = title

    # Reference number (required, unique case-insensitively within owning Site)
    ref_val = _raw("reference_number", "")
    reference_number = ref_val.strip() if isinstance(ref_val, str) else ""
    if not reference_number:
        errors["reference_number"] = ["Reference number is required."]
    elif len(reference_number) > 80:
        errors["reference_number"] = ["Reference number must be 80 characters or fewer."]
    else:
        ref_qs = Vacancy.objects.filter(site=site, reference_number__iexact=reference_number)
        if existing is not None:
            ref_qs = ref_qs.exclude(pk=existing.pk)
        if ref_qs.exists():
            errors["reference_number"] = [
                "A vacancy with this reference number already exists on this Site."
            ]
        else:
            cleaned["reference_number"] = reference_number

    # Organization (required, inside owning Site's Organization subtree)
    org_input = payload.get("organization", existing.organization_id if existing else None)
    if org_input in (None, ""):
        errors["organization"] = ["Hiring organization is required."]
    else:
        if isinstance(org_input, OrganizationUnit):
            org_id = org_input.pk
        else:
            try:
                org_id = int(org_input)
            except (TypeError, ValueError):
                org_id = None
        allowed_orgs = allowed_organization_ids_for_vacancy_site(site)
        if org_id is None or org_id not in allowed_orgs:
            errors["organization"] = [
                "Choose an Organization unit within this Site's authorized hierarchy."
            ]
        else:
            org = OrganizationUnit.objects.filter(pk=org_id).first()
            if org is None:
                errors["organization"] = ["Selected Organization unit was not found."]
            else:
                cleaned["organization"] = org

    # Slug (safe lowercase slug; auto-generated when omitted on create)
    slug_in_payload = "slug" in payload
    slug_val = payload.get("slug") if slug_in_payload else (existing.slug if existing else "")
    slug_str = slug_val.strip().lower() if isinstance(slug_val, str) else ""
    if not slug_str:
        if existing is not None and not slug_in_payload:
            cleaned["slug"] = existing.slug
        elif "title" in cleaned:
            cleaned["slug"] = _unique_slug(
                site,
                f"{cleaned['title']}-{cleaned.get('reference_number', '')}".strip("-"),
                exclude_pk=existing.pk if existing else None,
            )
    else:
        if len(slug_str) > 255 or not SAFE_SLUG_RE.match(slug_str):
            errors["slug"] = [
                "Use lowercase letters, digits, and single hyphens only (e.g. lecturer-cs-2026)."
            ]
        else:
            slug_qs = Vacancy.objects.filter(site=site, slug=slug_str)
            if existing is not None:
                slug_qs = slug_qs.exclude(pk=existing.pk)
            if slug_qs.exists():
                errors["slug"] = ["A vacancy with this slug already exists on this Site."]
            else:
                cleaned["slug"] = slug_str

    # Summary & location
    summary_val = _raw("summary", "")
    summary = summary_val.strip() if isinstance(summary_val, str) else ""
    if len(summary) > 600:
        errors["summary"] = ["Summary must be 600 characters or fewer."]
    else:
        cleaned["summary"] = summary

    location_val = _raw("location", "")
    location = location_val.strip() if isinstance(location_val, str) else ""
    if len(location) > 255:
        errors["location"] = ["Location must be 255 characters or fewer."]
    else:
        cleaned["location"] = location

    # Rich text fields (strictly sanitized via shared platform sanitizer)
    for rich_field in ("description", "duties", "requirements"):
        raw_html = _raw(rich_field, "")
        if raw_html is None:
            cleaned[rich_field] = ""
        elif not isinstance(raw_html, str):
            errors[rich_field] = ["Must be valid rich text."]
        else:
            cleaned[rich_field] = sanitize_rich_text(raw_html)

    # Positions count (nonnegative integer)
    positions_val = _raw("positions_count", 1)
    if isinstance(positions_val, bool) or not isinstance(positions_val, int):
        errors["positions_count"] = ["Positions count must be a whole number 0 or greater."]
    elif positions_val < 0:
        errors["positions_count"] = ["Positions count cannot be negative."]
    else:
        cleaned["positions_count"] = positions_val

    # Employment category & type
    category = _raw("employment_category", VacancyEmploymentCategory.ACADEMIC)
    if category not in VacancyEmploymentCategory.values:
        errors["employment_category"] = [
            f"Choose one of: {', '.join(VacancyEmploymentCategory.values)}."
        ]
    else:
        cleaned["employment_category"] = category

    emp_type = _raw("employment_type", VacancyEmploymentType.FULL_TIME)
    if emp_type not in VacancyEmploymentType.values:
        errors["employment_type"] = [f"Choose one of: {', '.join(VacancyEmploymentType.values)}."]
    else:
        cleaned["employment_type"] = emp_type

    # Dates
    opens_at = _raw("opens_at", None)
    closes_at = _raw("closes_at", None)
    if opens_at and closes_at and closes_at < opens_at:
        errors["closes_at"] = ["Closing date must be on or after the opening date."]
    else:
        cleaned["opens_at"] = opens_at
        cleaned["closes_at"] = closes_at

    if errors:
        raise ValidationError(errors)
    return cleaned


def _verify_etag(vacancy: Vacancy, expected: str | None) -> None:
    if not expected:
        raise VacancyPreconditionRequired()
    if expected != vacancy_etag(vacancy):
        raise VacancyConflict()


def create_vacancy(site: Site, data: dict[str, Any], *, actor, request=None) -> Vacancy:
    require_job_notice_admin(actor, site, request=request)
    with hierarchy_write(), transaction.atomic():
        cleaned = _validate_and_normalize_fields(site, data, existing=None)
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            vacancy = Vacancy(
                site=site,
                status=VacancyStatus.DRAFT,
                created_by=actor,
                updated_by=actor,
                **cleaned,
            )
            vacancy.save()
            _record_revision(
                vacancy,
                event_type=VacancyRevisionEvent.CREATED,
                actor=actor,
                changed_fields=sorted(cleaned.keys()),
            )
        return vacancy


def update_vacancy(
    vacancy: Vacancy,
    data: dict[str, Any],
    *,
    actor,
    expected: str | None,
    request=None,
) -> Vacancy:
    require_job_notice_admin(actor, vacancy.site, request=request)
    with hierarchy_write(), transaction.atomic():
        locked = Vacancy.objects.select_for_update().select_related("site", "organization").get(
            pk=vacancy.pk, site_id=vacancy.site_id
        )
        _verify_etag(locked, expected)
        before = {field: getattr(locked, field) for field in VACANCY_MATERIAL_FIELDS}
        cleaned = _validate_and_normalize_fields(locked.site, data, existing=locked)
        changed = []
        for field, value in cleaned.items():
            attr = "organization_id" if field == "organization" else field
            new_val = value.pk if field == "organization" else value
            if before.get(attr) != new_val:
                changed.append(field)
        if not changed:
            return locked
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            for field, value in cleaned.items():
                setattr(locked, field, value)
            locked.updated_by = actor
            locked.save()
            _record_revision(
                locked,
                event_type=VacancyRevisionEvent.UPDATED,
                actor=actor,
                changed_fields=sorted(changed),
            )
        if locked.status == VacancyStatus.PUBLISHED:
            invalidate_job_notice_cache(locked.site_id, include_main=True)
        return locked


def duplicate_vacancy(
    vacancy: Vacancy,
    *,
    actor,
    reference_number: str | None = None,
    request=None,
) -> Vacancy:
    """Duplicate an existing Vacancy into a brand-new DRAFT with a new UUID and reference."""
    require_job_notice_admin(actor, vacancy.site, request=request)
    with hierarchy_write(), transaction.atomic():
        source = Vacancy.objects.select_related("site", "organization").get(
            pk=vacancy.pk, site_id=vacancy.site_id
        )
        new_ref = (reference_number or "").strip() or _unique_copy_reference(
            source.site, source.reference_number
        )
        copy_payload = {
            "organization": source.organization_id,
            "reference_number": new_ref,
            "title": f"{source.title} (Copy)"[:255],
            "slug": _unique_slug(source.site, f"{source.slug}-copy"),
            "summary": source.summary,
            "description": source.description,
            "duties": source.duties,
            "requirements": source.requirements,
            "positions_count": source.positions_count,
            "location": source.location,
            "employment_category": source.employment_category,
            "employment_type": source.employment_type,
            "opens_at": source.opens_at,
            "closes_at": source.closes_at,
        }
        cleaned = _validate_and_normalize_fields(source.site, copy_payload, existing=None)
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            duplicate = Vacancy(
                site=source.site,
                status=VacancyStatus.DRAFT,
                published_at=None,
                archived_at=None,
                duplicated_from=source,
                created_by=actor,
                updated_by=actor,
                **cleaned,
            )
            duplicate.save()
            _record_revision(
                duplicate,
                event_type=VacancyRevisionEvent.DUPLICATED,
                actor=actor,
                changed_fields=["duplicated_from", *sorted(cleaned.keys())],
            )
        return duplicate


def transition_vacancy(
    vacancy: Vacancy,
    action: str,
    *,
    actor,
    expected: str | None,
    request=None,
) -> Vacancy:
    """Apply publish, unpublish, archive, or restore transitions with ETag and revision history."""
    require_job_notice_admin(actor, vacancy.site, request=request)
    with hierarchy_write(), transaction.atomic():
        locked = Vacancy.objects.select_for_update().select_related("site", "organization").get(
            pk=vacancy.pk, site_id=vacancy.site_id
        )
        _verify_etag(locked, expected)
        now = timezone.now()
        if action == "publish":
            if locked.status == VacancyStatus.ARCHIVED:
                raise ValidationError({"status": ["Restore an archived vacancy before publishing."]})
            locked.status = VacancyStatus.PUBLISHED
            locked.published_at = locked.published_at or now
            locked.archived_at = None
            event_type = VacancyRevisionEvent.PUBLISHED
        elif action == "unpublish":
            if locked.status == VacancyStatus.ARCHIVED:
                raise ValidationError({"status": ["Archived vacancies cannot be unpublished directly."]})
            locked.status = VacancyStatus.DRAFT
            event_type = VacancyRevisionEvent.UNPUBLISHED
        elif action == "archive":
            locked.status = VacancyStatus.ARCHIVED
            locked.archived_at = now
            event_type = VacancyRevisionEvent.ARCHIVED
        elif action == "restore":
            if locked.status != VacancyStatus.ARCHIVED:
                raise ValidationError({"status": ["Only archived vacancies can be restored."]})
            locked.status = VacancyStatus.DRAFT
            locked.archived_at = None
            event_type = VacancyRevisionEvent.RESTORED
        else:
            raise ValidationError({"action": [f"Unsupported vacancy action '{action}'."]})

        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            locked.updated_by = actor
            locked.save()
            _record_revision(
                locked,
                event_type=event_type,
                actor=actor,
                changed_fields=["status"],
            )
        invalidate_job_notice_cache(locked.site_id, include_main=True)
        return locked
