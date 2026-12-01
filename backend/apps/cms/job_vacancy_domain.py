"""Validation, sanitization, lifecycle, duplication, taxonomy and history helpers for Vacancies."""
from __future__ import annotations

from decimal import Decimal, InvalidOperation
import re
from typing import Any
from uuid import UUID

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify

from apps.api.models import Category
from apps.audit.context import audit_context, current_audit_context
from apps.authorization.access import effective_scope_for_site, organization_ids_in_scope
from apps.authorization.services import permission_granted, record_decision
from apps.cms.blocks import sanitize_rich_text
from apps.cms.job_vacancy_models import (
    VACANCY_MATERIAL_FIELDS,
    Vacancy,
    VacancyEmploymentCategory,
    VacancyEmploymentType,
    VacancyExperienceLevel,
    VacancyRevision,
    VacancyRevisionEvent,
    VacancySalaryDisclosure,
    VacancySalaryPeriod,
    VacancyStatus,
    VacancyWorkplaceMode,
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
CURRENCY_RE = re.compile(r"^[A-Z]{3,8}$")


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
    category_ids = (
        sorted(str(pk) for pk in vacancy.categories.values_list("pk", flat=True))
        if vacancy.pk
        else []
    )
    return {
        "site": vacancy.site_id,
        "organization": vacancy.organization_id,
        "categories": category_ids,
        "reference_number": vacancy.reference_number,
        "title": vacancy.title,
        "slug": vacancy.slug,
        "summary": vacancy.summary,
        "description": vacancy.description,
        "duties": vacancy.duties,
        "requirements": vacancy.requirements,
        "positions_count": vacancy.positions_count,
        "location": vacancy.location,
        "workplace_mode": vacancy.workplace_mode,
        "employment_category": vacancy.employment_category,
        "employment_type": vacancy.employment_type,
        "experience_level": vacancy.experience_level,
        "experience_years_min": vacancy.experience_years_min,
        "experience_years_max": vacancy.experience_years_max,
        "salary_disclosure": vacancy.salary_disclosure,
        "salary_min": str(vacancy.salary_min) if vacancy.salary_min is not None else None,
        "salary_max": str(vacancy.salary_max) if vacancy.salary_max is not None else None,
        "salary_currency": vacancy.salary_currency,
        "salary_period": vacancy.salary_period,
        "salary_note": vacancy.salary_note,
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


def _validate_categories(
    site: Site,
    raw_categories: Any,
    *,
    existing: Vacancy | None = None,
) -> tuple[list[Category] | None, list[str] | None]:
    """Validate Site-scoped Job Categories (AC02, AC04, AC06).

    - Rejects cross-Site or non-JOBS categories.
    - Rejects inactive categories on create and newly-added inactive categories on edit,
      while preserving already-assigned inactive categories on existing vacancies.
    """
    if raw_categories is None:
        return None, None
    if not isinstance(raw_categories, list):
        return None, ["Categories must be a list of category IDs."]

    requested_ids: list[UUID] = []
    seen: set[UUID] = set()
    for item in raw_categories:
        try:
            uid = item if isinstance(item, UUID) else UUID(str(item))
        except (TypeError, ValueError, AttributeError):
            return None, ["Every category must be a valid category ID belonging to this Site."]
        if uid not in seen:
            seen.add(uid)
            requested_ids.append(uid)

    if not requested_ids:
        return [], None

    rows = list(
        Category.objects.filter(
            pk__in=requested_ids,
            site_id=site.pk,
            kind=Category.Kind.JOBS,
        )
    )
    if len(rows) != len(requested_ids):
        return None, ["Select only vacancy categories belonging to this Site."]

    existing_ids = (
        set(existing.categories.values_list("pk", flat=True))
        if existing is not None
        else set()
    )
    by_id = {row.pk: row for row in rows}
    ordered: list[Category] = []
    for uid in requested_ids:
        row = by_id[uid]
        if not row.is_active and uid not in existing_ids:
            return None, [
                f"Category '{row.name}' is inactive and cannot be assigned to new or updated vacancies."
            ]
        ordered.append(row)
    return ordered, None


def _parse_decimal_or_error(value: Any, field_label: str) -> tuple[Decimal | None, str | None]:
    if value in (None, ""):
        return None, None
    try:
        dec = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        return None, f"{field_label} must be a valid number."
    if dec < 0:
        return None, f"{field_label} cannot be negative."
    return dec, None


def _validate_and_normalize_fields(
    site: Site,
    payload: dict[str, Any],
    *,
    existing: Vacancy | None = None,
) -> tuple[dict[str, Any], list[Category] | None]:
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

    # Site-scoped Categories M2M (optional list of UUIDs)
    validated_categories: list[Category] | None = None
    if "categories" in payload:
        validated_categories, cat_err = _validate_categories(
            site, payload["categories"], existing=existing
        )
        if cat_err:
            errors["categories"] = cat_err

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

    # Workplace mode
    workplace_mode = _raw("workplace_mode", VacancyWorkplaceMode.ON_SITE)
    if workplace_mode not in VacancyWorkplaceMode.values:
        errors["workplace_mode"] = [
            f"Choose one of: {', '.join(VacancyWorkplaceMode.values)}."
        ]
    else:
        cleaned["workplace_mode"] = workplace_mode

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

    # Experience attributes
    exp_level = _raw("experience_level", "")
    if exp_level is None:
        exp_level = ""
    if exp_level not in VacancyExperienceLevel.values:
        errors["experience_level"] = ["Choose a valid experience level."]
    else:
        cleaned["experience_level"] = exp_level

    exp_min = _raw("experience_years_min", None)
    exp_max = _raw("experience_years_max", None)
    for field_name, val in (("experience_years_min", exp_min), ("experience_years_max", exp_max)):
        if val is not None:
            if isinstance(val, bool) or not isinstance(val, int) or val < 0:
                errors[field_name] = ["Experience years must be a whole number 0 or greater."]
    if (
        "experience_years_min" not in errors
        and "experience_years_max" not in errors
        and exp_min is not None
        and exp_max is not None
        and exp_max < exp_min
    ):
        errors["experience_years_max"] = [
            "Maximum experience years must be greater than or equal to minimum years."
        ]
    else:
        if "experience_years_min" not in errors:
            cleaned["experience_years_min"] = exp_min
        if "experience_years_max" not in errors:
            cleaned["experience_years_max"] = exp_max

    # Optional salary disclosure
    salary_disclosure = _raw("salary_disclosure", VacancySalaryDisclosure.NOT_DISCLOSED)
    if salary_disclosure not in VacancySalaryDisclosure.values:
        errors["salary_disclosure"] = ["Choose a valid salary disclosure option."]
    else:
        cleaned["salary_disclosure"] = salary_disclosure

    sal_min, sal_min_err = _parse_decimal_or_error(_raw("salary_min", None), "Minimum salary")
    sal_max, sal_max_err = _parse_decimal_or_error(_raw("salary_max", None), "Maximum salary")
    if sal_min_err:
        errors["salary_min"] = [sal_min_err]
    if sal_max_err:
        errors["salary_max"] = [sal_max_err]
    if not sal_min_err and not sal_max_err and sal_min is not None and sal_max is not None and sal_max < sal_min:
        errors["salary_max"] = ["Maximum salary must be greater than or equal to minimum salary."]
    elif not sal_min_err and not sal_max_err:
        if salary_disclosure == VacancySalaryDisclosure.RANGE and sal_min is None and sal_max is None:
            errors["salary_min"] = ["Provide a minimum or maximum amount for a salary range."]
        elif salary_disclosure == VacancySalaryDisclosure.FIXED and sal_min is None:
            errors["salary_min"] = ["Provide the fixed salary amount."]
        else:
            cleaned["salary_min"] = sal_min
            cleaned["salary_max"] = sal_max

    sal_currency_raw = _raw("salary_currency", "ETB") or "ETB"
    sal_currency = sal_currency_raw.strip().upper() if isinstance(sal_currency_raw, str) else ""
    if not CURRENCY_RE.match(sal_currency):
        errors["salary_currency"] = ["Use a 3-to-8 letter uppercase currency code (e.g. ETB, USD)."]
    else:
        cleaned["salary_currency"] = sal_currency

    sal_period = _raw("salary_period", VacancySalaryPeriod.MONTHLY) or VacancySalaryPeriod.MONTHLY
    if sal_period not in VacancySalaryPeriod.values:
        errors["salary_period"] = ["Choose a valid salary period."]
    else:
        cleaned["salary_period"] = sal_period

    sal_note_raw = _raw("salary_note", "")
    sal_note = sal_note_raw.strip() if isinstance(sal_note_raw, str) else ""
    if len(sal_note) > 160:
        errors["salary_note"] = ["Salary note must be 160 characters or fewer."]
    else:
        cleaned["salary_note"] = sal_note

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
    return cleaned, validated_categories


def _verify_etag(vacancy: Vacancy, expected: str | None) -> None:
    if not expected:
        raise VacancyPreconditionRequired()
    if expected != vacancy_etag(vacancy):
        raise VacancyConflict()


def create_vacancy(site: Site, data: dict[str, Any], *, actor, request=None) -> Vacancy:
    require_job_notice_admin(actor, site, request=request)
    with hierarchy_write(), transaction.atomic():
        cleaned, categories = _validate_and_normalize_fields(site, data, existing=None)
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
            if categories is not None:
                vacancy.categories.set(categories)
            changed = sorted([*cleaned.keys(), *(["categories"] if categories else [])])
            _record_revision(
                vacancy,
                event_type=VacancyRevisionEvent.CREATED,
                actor=actor,
                changed_fields=changed,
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
        before_categories = set(locked.categories.values_list("pk", flat=True))
        cleaned, categories = _validate_and_normalize_fields(locked.site, data, existing=locked)
        changed = []
        for field, value in cleaned.items():
            attr = "organization_id" if field == "organization" else field
            new_val = value.pk if field == "organization" else value
            if before.get(attr) != new_val:
                changed.append(field)
        categories_changed = categories is not None and {c.pk for c in categories} != before_categories
        if categories_changed:
            changed.append("categories")
        if not changed:
            return locked
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            for field, value in cleaned.items():
                setattr(locked, field, value)
            locked.updated_by = actor
            locked.save()
            if categories is not None:
                locked.categories.set(categories)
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
    """Duplicate an existing Vacancy into a brand-new DRAFT with a new UUID and reference.

    Copies only active Site categories so inactive categories are never assigned to new drafts (AC04).
    """
    require_job_notice_admin(actor, vacancy.site, request=request)
    with hierarchy_write(), transaction.atomic():
        source = Vacancy.objects.select_related("site", "organization").get(
            pk=vacancy.pk, site_id=vacancy.site_id
        )
        active_cat_ids = list(
            source.categories.filter(
                site_id=source.site_id, kind=Category.Kind.JOBS, is_active=True
            ).values_list("pk", flat=True)
        )
        new_ref = (reference_number or "").strip() or _unique_copy_reference(
            source.site, source.reference_number
        )
        copy_payload = {
            "organization": source.organization_id,
            "categories": active_cat_ids,
            "reference_number": new_ref,
            "title": f"{source.title} (Copy)"[:255],
            "slug": _unique_slug(source.site, f"{source.slug}-copy"),
            "summary": source.summary,
            "description": source.description,
            "duties": source.duties,
            "requirements": source.requirements,
            "positions_count": source.positions_count,
            "location": source.location,
            "workplace_mode": source.workplace_mode,
            "employment_category": source.employment_category,
            "employment_type": source.employment_type,
            "experience_level": source.experience_level,
            "experience_years_min": source.experience_years_min,
            "experience_years_max": source.experience_years_max,
            "salary_disclosure": source.salary_disclosure,
            "salary_min": source.salary_min,
            "salary_max": source.salary_max,
            "salary_currency": source.salary_currency,
            "salary_period": source.salary_period,
            "salary_note": source.salary_note,
            "opens_at": source.opens_at,
            "closes_at": source.closes_at,
        }
        cleaned, categories = _validate_and_normalize_fields(source.site, copy_payload, existing=None)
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
            if categories is not None:
                duplicate.categories.set(categories)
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
