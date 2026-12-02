"""Validation, sanitization, URL safety, deadline/timezone rules, lifecycle transitions, duplication and audit history for Vacancies."""
from __future__ import annotations

from datetime import datetime
from decimal import Decimal, InvalidOperation
import re
from typing import Any
from urllib.parse import urlsplit
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.conf import settings as django_settings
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
    VacancyApplicationMode,
    VacancyEmploymentCategory,
    VacancyEmploymentType,
    VacancyExperienceLevel,
    VacancyLifecycleOverride,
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
from apps.sites.models.job_notice_settings import SiteJobNoticeSettings
from apps.sites.selectors.modules import module_is_available

SAFE_SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
CURRENCY_RE = re.compile(r"^[A-Z]{3,8}$")
DNS_LABEL_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
CONTROL_OR_SPACE_RE = re.compile(r"[\x00-\x20\x7f]")
DEFAULT_JOB_TIMEZONE = "Africa/Addis_Ababa"
SAFE_EXTERNAL_LINK_REL = "noopener noreferrer nofollow"


class VacancyConflict(Exception):
    pass


class VacancyPreconditionRequired(Exception):
    pass


def vacancy_etag(vacancy: Vacancy) -> str:
    return f'"site-vacancy-{vacancy.site_id}-{vacancy.pk}-v{vacancy.version}"'


def editorial_status_for(vacancy: Vacancy) -> str:
    """Return strictly separated editorial status: DRAFT, PUBLISHED, or ARCHIVED."""
    if vacancy.status == VacancyStatus.DRAFT:
        return VacancyStatus.DRAFT
    if vacancy.status == VacancyStatus.ARCHIVED:
        return VacancyStatus.ARCHIVED
    return VacancyStatus.PUBLISHED


def derive_application_status(vacancy: Vacancy, *, now: datetime | None = None) -> str:
    """Derive server-side application status independently of editorial publication status.

    Precedence:
    1. Explicit CANCELLED override -> CANCELLED (overrides any open/future/past dates).
    2. Manual CLOSED override -> CLOSED (prevents Apply CTA even when closes_at is in the future).
    3. Editorial DRAFT -> DRAFT.
    4. Editorial ARCHIVED -> CLOSED.
    5. Inclusive deadline: now > closes_at -> CLOSED.
    6. Pre-opening window: opens_at is set and now < opens_at -> UPCOMING.
    7. Otherwise -> OPEN.
    """
    current_now = now or timezone.now()
    if (
        vacancy.lifecycle_override == VacancyLifecycleOverride.CANCELLED
        or vacancy.status == VacancyStatus.CANCELLED
    ):
        return "CANCELLED"
    if (
        vacancy.lifecycle_override == VacancyLifecycleOverride.CLOSED
        or vacancy.status == VacancyStatus.CLOSED
    ):
        return "CLOSED"
    if vacancy.status == VacancyStatus.DRAFT:
        return "DRAFT"
    if vacancy.status == VacancyStatus.ARCHIVED:
        return "CLOSED"
    if vacancy.closes_at is not None and current_now > vacancy.closes_at:
        return "CLOSED"
    if vacancy.opens_at is not None and current_now < vacancy.opens_at:
        return "UPCOMING"
    return "OPEN"


def _allowed_http_hosts() -> set[str]:
    raw = getattr(django_settings, "JOB_NOTICE_ALLOWED_HTTP_HOSTS", ()) or ()
    return {str(host).strip().lower() for host in raw if str(host).strip()}


def validate_external_apply_url(raw_url: Any) -> tuple[str, str | None, str | None]:
    """Strictly validate an external apply URL.

    - Requires https:// by default.
    - Allows http:// ONLY when the destination host is listed in settings.JOB_NOTICE_ALLOWED_HTTP_HOSTS.
    - Rejects javascript:, data:, vbscript:, file:, mailto:, relative paths, embedded credentials,
      control characters, whitespace, and malformed hostnames or ports.
    """
    if raw_url is None:
        return "", None, None
    if not isinstance(raw_url, str):
        return "", None, "External apply URL must be a valid HTTPS web address."
    cleaned = raw_url.strip()
    if not cleaned:
        return "", None, None
    if len(cleaned) > 2048:
        return "", None, "External apply URL must be 2048 characters or fewer."
    if CONTROL_OR_SPACE_RE.search(cleaned):
        return "", None, "External apply URL must not contain spaces or control characters."

    try:
        parsed = urlsplit(cleaned)
    except ValueError:
        return "", None, "Enter a valid HTTPS URL (for example https://careers.uog.edu.et/apply)."

    scheme = (parsed.scheme or "").lower()
    if scheme not in {"https", "http"}:
        return (
            "",
            None,
            "Unsafe or unsupported URL scheme. Use an https:// URL (javascript:, data:, and other schemes are not allowed).",
        )

    if parsed.username is not None or parsed.password is not None:
        return "", None, "External apply URL must not embed credentials."

    try:
        port = parsed.port
    except ValueError:
        return "", None, "External apply URL contains an invalid port number."
    if port is not None and not (1 <= port <= 65535):
        return "", None, "External apply URL contains an invalid port number."

    hostname = (parsed.hostname or "").strip().lower().rstrip(".")
    if not hostname or len(hostname) > 253:
        return "", None, "External apply URL must include a valid destination domain."

    allowed_http = _allowed_http_hosts()
    if scheme == "http" and hostname not in allowed_http:
        return (
            "",
            None,
            "External apply URLs must use https:// (http:// is only allowed for explicitly approved hosts).",
        )

    try:
        ascii_host = hostname.encode("idna").decode("ascii").lower()
    except UnicodeError:
        return "", None, "External apply URL contains an invalid domain name."

    labels = ascii_host.split(".")
    if (len(labels) < 2 and hostname not in allowed_http) or any(
        not DNS_LABEL_RE.match(label) for label in labels
    ):
        return "", None, "External apply URL must include a valid destination domain (e.g. careers.uog.edu.et)."

    return cleaned, hostname, None


def extract_external_apply_domain(raw_url: str | None) -> str | None:
    if not raw_url:
        return None
    cleaned, domain, error = validate_external_apply_url(raw_url)
    if error or not cleaned:
        return None
    return domain


def resolve_vacancy_timezone(
    vacancy: Vacancy,
    *,
    site_settings: SiteJobNoticeSettings | dict[str, Any] | None = None,
) -> tuple[str, ZoneInfo]:
    """Resolve effective IANA timezone for a vacancy (vacancy override -> Site settings -> default)."""
    candidates: list[str] = []
    if getattr(vacancy, "application_timezone", ""):
        candidates.append(vacancy.application_timezone.strip())
    if isinstance(site_settings, dict):
        tz_val = site_settings.get("timezone")
        if tz_val:
            candidates.append(str(tz_val).strip())
    elif site_settings is not None and getattr(site_settings, "timezone", ""):
        candidates.append(str(site_settings.timezone).strip())
    elif vacancy.site_id:
        tz_db = (
            SiteJobNoticeSettings.objects.filter(site_id=vacancy.site_id)
            .values_list("timezone", flat=True)
            .first()
        )
        if tz_db:
            candidates.append(str(tz_db).strip())
    candidates.append(DEFAULT_JOB_TIMEZONE)

    for candidate in candidates:
        try:
            return candidate, ZoneInfo(candidate)
        except ZoneInfoNotFoundError:
            continue
    return "UTC", ZoneInfo("UTC")


def format_local_datetime(dt: datetime | None, tz_info: ZoneInfo, tz_name: str) -> str | None:
    """Format a timezone-aware instant in the configured Site timezone with date, time and zone."""
    if dt is None:
        return None
    local_dt = dt.astimezone(tz_info)
    tz_abbr = local_dt.tzname() or tz_name
    if tz_abbr and tz_abbr != tz_name:
        return f"{local_dt.strftime('%b %d, %Y, %H:%M')} {tz_abbr} ({tz_name})"
    return f"{local_dt.strftime('%b %d, %Y, %H:%M')} ({tz_name})"


def evaluate_vacancy_application(
    vacancy: Vacancy,
    *,
    site_settings: SiteJobNoticeSettings | dict[str, Any] | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Compute separated editorial/application status, timezone display, and safe public CTA contract."""
    current_now = now or timezone.now()
    tz_name, tz_info = resolve_vacancy_timezone(vacancy, site_settings=site_settings)

    opens_at_local = vacancy.opens_at.astimezone(tz_info).isoformat() if vacancy.opens_at else None
    closes_at_local = vacancy.closes_at.astimezone(tz_info).isoformat() if vacancy.closes_at else None
    opens_at_display = format_local_datetime(vacancy.opens_at, tz_info, tz_name)
    closes_at_display = format_local_datetime(vacancy.closes_at, tz_info, tz_name)
    original_closes_at_display = format_local_datetime(
        vacancy.original_closes_at, tz_info, tz_name
    )

    ed_status = editorial_status_for(vacancy)
    application_status = derive_application_status(vacancy, now=current_now)
    is_scheduled_future = bool(
        ed_status == VacancyStatus.PUBLISHED
        and vacancy.scheduled_publish_at is not None
        and current_now < vacancy.scheduled_publish_at
    )
    is_accepting_applications = bool(
        application_status == "OPEN"
        and ed_status == VacancyStatus.PUBLISHED
        and not is_scheduled_future
    )

    mode = vacancy.application_mode or VacancyApplicationMode.INSTRUCTIONS_ONLY
    allows_external = mode in (
        VacancyApplicationMode.EXTERNAL_LINK_ONLY,
        VacancyApplicationMode.BOTH,
    )
    cleaned_url, domain, url_err = (
        validate_external_apply_url(vacancy.external_apply_url) if allows_external else ("", None, None)
    )
    has_valid_external_url = bool(allows_external and cleaned_url and not url_err and domain)
    apply_enabled = bool(is_accepting_applications and has_valid_external_url)

    custom_label = (vacancy.external_apply_label or "").strip()
    if application_status == "CANCELLED":
        cta_type = "CLOSED"
        cta_label = "Vacancy Cancelled"
        cta_url = None
        external_notice = None
    elif application_status == "CLOSED":
        cta_type = "CLOSED"
        cta_label = "Applications Closed"
        cta_url = None
        external_notice = None
    elif application_status == "UPCOMING":
        cta_type = "HOW_TO_APPLY"
        cta_label = "Applications Open Soon"
        cta_url = None
        external_notice = None
    elif apply_enabled:
        cta_type = "EXTERNAL_APPLY"
        cta_label = custom_label or "Apply on External Website"
        cta_url = cleaned_url
        external_notice = f"Applies on external website ({domain})"
    else:
        cta_type = "HOW_TO_APPLY"
        cta_label = "How to Apply"
        cta_url = None
        external_notice = None

    return {
        "editorial_status": ed_status,
        "application_status": application_status,
        "application_state": application_status,
        "lifecycle_override": vacancy.lifecycle_override,
        "lifecycle_reason": vacancy.lifecycle_reason,
        "is_scheduled_pending": is_scheduled_future,
        "effective_timezone": tz_name,
        "opens_at_local": opens_at_local,
        "closes_at_local": closes_at_local,
        "opens_at_display": opens_at_display,
        "closes_at_display": closes_at_display,
        "original_closes_at": (
            vacancy.original_closes_at.isoformat() if vacancy.original_closes_at else None
        ),
        "original_closes_at_display": original_closes_at_display,
        "deadline_amended_count": vacancy.deadline_amended_count,
        "is_accepting_applications": is_accepting_applications,
        "external_apply_domain": domain if has_valid_external_url else None,
        "cta": {
            "type": cta_type,
            "label": cta_label,
            "apply_enabled": apply_enabled,
            "is_external": apply_enabled,
            "external_url": cta_url,
            "destination_domain": domain if has_valid_external_url else None,
            "external_notice": external_notice,
            "rel": SAFE_EXTERNAL_LINK_REL,
        },
    }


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


def _snapshot_for(vacancy: Vacancy, *, extra: dict[str, Any] | None = None) -> dict[str, Any]:
    category_ids = (
        sorted(str(pk) for pk in vacancy.categories.values_list("pk", flat=True))
        if vacancy.pk
        else []
    )
    snap = {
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
        "is_featured": bool(vacancy.is_featured),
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
        "application_mode": vacancy.application_mode,
        "application_instructions": vacancy.application_instructions,
        "application_contact": vacancy.application_contact,
        "external_apply_url": vacancy.external_apply_url,
        "external_apply_label": vacancy.external_apply_label,
        "application_timezone": vacancy.application_timezone,
        "opens_at": vacancy.opens_at.isoformat() if vacancy.opens_at else None,
        "closes_at": vacancy.closes_at.isoformat() if vacancy.closes_at else None,
        "original_closes_at": (
            vacancy.original_closes_at.isoformat() if vacancy.original_closes_at else None
        ),
        "deadline_amended_count": vacancy.deadline_amended_count,
        "scheduled_publish_at": (
            vacancy.scheduled_publish_at.isoformat() if vacancy.scheduled_publish_at else None
        ),
        "status": vacancy.status,
        "editorial_status": editorial_status_for(vacancy),
        "lifecycle_override": vacancy.lifecycle_override,
        "lifecycle_reason": vacancy.lifecycle_reason,
        "closed_at": vacancy.closed_at.isoformat() if vacancy.closed_at else None,
        "cancelled_at": vacancy.cancelled_at.isoformat() if vacancy.cancelled_at else None,
        "published_at": vacancy.published_at.isoformat() if vacancy.published_at else None,
        "archived_at": vacancy.archived_at.isoformat() if vacancy.archived_at else None,
    }
    if extra:
        snap.update(extra)
    return snap


def _record_revision(
    vacancy: Vacancy,
    *,
    event_type: str,
    actor,
    changed_fields: list[str] | None = None,
    reason: str = "",
    snapshot_extra: dict[str, Any] | None = None,
) -> VacancyRevision:
    return VacancyRevision.objects.create(
        vacancy=vacancy,
        site=vacancy.site,
        version=vacancy.version,
        event_type=event_type,
        status=vacancy.status,
        reason=(reason or "").strip()[:500],
        changed_fields=list(changed_fields or []),
        snapshot=_snapshot_for(vacancy, extra=snapshot_extra),
        actor=actor if actor and getattr(actor, "is_authenticated", False) else None,
    )


def _validate_categories(
    site: Site,
    raw_categories: Any,
    *,
    existing: Vacancy | None = None,
) -> tuple[list[Category] | None, list[str] | None]:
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

    # Rich text fields (strictly sanitized via shared platform sanitizer; anchors receive safe rel)
    for rich_field in ("description", "duties", "requirements", "application_instructions"):
        raw_html = _raw(rich_field, "")
        if raw_html is None:
            cleaned[rich_field] = ""
        elif not isinstance(raw_html, str):
            errors[rich_field] = ["Must be valid rich text."]
        else:
            cleaned[rich_field] = sanitize_rich_text(raw_html)

    # Featured flag for Loop Grid / Featured Jobs widgets
    if "is_featured" in payload or existing is None:
        featured_val = _raw("is_featured", False)
        if not isinstance(featured_val, bool):
            errors["is_featured"] = ["Featured must be true or false."]
        else:
            cleaned["is_featured"] = featured_val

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

    # Application mode, office/contact instructions, and external apply URL
    app_mode = _raw("application_mode", VacancyApplicationMode.INSTRUCTIONS_ONLY)
    if app_mode not in VacancyApplicationMode.values:
        errors["application_mode"] = [
            f"Choose one of: {', '.join(VacancyApplicationMode.values)}."
        ]
    else:
        cleaned["application_mode"] = app_mode

    app_contact_raw = _raw("application_contact", "")
    app_contact = app_contact_raw.strip() if isinstance(app_contact_raw, str) else ""
    if len(app_contact) > 400:
        errors["application_contact"] = ["Contact / office instructions must be 400 characters or fewer."]
    else:
        cleaned["application_contact"] = app_contact

    ext_url_raw = _raw("external_apply_url", "")
    ext_label_raw = _raw("external_apply_label", "")
    ext_label = ext_label_raw.strip() if isinstance(ext_label_raw, str) else ""
    if len(ext_label) > 120:
        errors["external_apply_label"] = ["External link label must be 120 characters or fewer."]
    else:
        cleaned["external_apply_label"] = ext_label

    if "application_mode" not in errors:
        if app_mode == VacancyApplicationMode.INSTRUCTIONS_ONLY:
            if isinstance(ext_url_raw, str) and ext_url_raw.strip():
                if "external_apply_url" in payload:
                    errors["external_apply_url"] = [
                        "Remove the external apply URL or select External link only / Both."
                    ]
                else:
                    cleaned["external_apply_url"] = ""
                    cleaned["external_apply_label"] = ""
            else:
                cleaned["external_apply_url"] = ""
                cleaned["external_apply_label"] = ""
        else:
            if not isinstance(ext_url_raw, str) or not ext_url_raw.strip():
                errors["external_apply_url"] = [
                    "An external HTTPS apply URL is required when external link application mode is selected."
                ]
            else:
                cleaned_url, _domain, url_err = validate_external_apply_url(ext_url_raw)
                if url_err:
                    errors["external_apply_url"] = [url_err]
                else:
                    cleaned["external_apply_url"] = cleaned_url

    # Optional IANA timezone override
    tz_raw = _raw("application_timezone", "")
    tz_str = tz_raw.strip() if isinstance(tz_raw, str) else ""
    if tz_str:
        try:
            ZoneInfo(tz_str)
            cleaned["application_timezone"] = tz_str
        except ZoneInfoNotFoundError:
            errors["application_timezone"] = [
                f"Unknown IANA timezone '{tz_str}' (for example Africa/Addis_Ababa)."
            ]
    else:
        cleaned["application_timezone"] = ""

    # Dates & timezone-aware application window + scheduled visibility
    opens_at = _raw("opens_at", None)
    closes_at = _raw("closes_at", None)
    scheduled_publish_at = _raw("scheduled_publish_at", None)

    if opens_at and closes_at and closes_at <= opens_at:
        errors["closes_at"] = ["Closing deadline must be strictly after the opening date and time."]
    elif existing is not None and editorial_status_for(existing) == VacancyStatus.PUBLISHED and closes_at is None:
        errors["closes_at"] = ["A closing deadline is required for published job notices."]
    else:
        cleaned["opens_at"] = opens_at
        cleaned["closes_at"] = closes_at

    if scheduled_publish_at and closes_at and scheduled_publish_at >= closes_at:
        errors["scheduled_publish_at"] = [
            "Scheduled publish date must be strictly before the closing deadline."
        ]
    else:
        cleaned["scheduled_publish_at"] = scheduled_publish_at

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
    write_data = {k: v for k, v in data.items() if k != "amendment_reason"}
    with hierarchy_write(), transaction.atomic():
        cleaned, categories = _validate_and_normalize_fields(site, write_data, existing=None)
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
    amendment_reason = (data.get("amendment_reason") or "").strip()[:500]
    write_data = {k: v for k, v in data.items() if k != "amendment_reason"}
    with hierarchy_write(), transaction.atomic():
        locked = Vacancy.objects.select_for_update().select_related("site", "organization").get(
            pk=vacancy.pk, site_id=vacancy.site_id
        )
        _verify_etag(locked, expected)
        before = {field: getattr(locked, field) for field in VACANCY_MATERIAL_FIELDS}
        before_categories = set(locked.categories.values_list("pk", flat=True))
        cleaned, categories = _validate_and_normalize_fields(locked.site, write_data, existing=locked)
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

        previous_closes_at = before.get("closes_at")
        deadline_amended = (
            "closes_at" in changed
            and locked.published_at is not None
            and previous_closes_at != cleaned.get("closes_at")
        )
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            for field, value in cleaned.items():
                setattr(locked, field, value)
            if deadline_amended:
                if locked.original_closes_at is None and previous_closes_at is not None:
                    locked.original_closes_at = previous_closes_at
                locked.deadline_amended_count = (locked.deadline_amended_count or 0) + 1
            locked.updated_by = actor
            locked.save()
            if categories is not None:
                locked.categories.set(categories)
            _record_revision(
                locked,
                event_type=(
                    VacancyRevisionEvent.DEADLINE_AMENDED
                    if deadline_amended
                    else VacancyRevisionEvent.UPDATED
                ),
                actor=actor,
                changed_fields=sorted(changed),
                reason=amendment_reason,
                snapshot_extra=(
                    {
                        "previous_closes_at": (
                            previous_closes_at.isoformat() if previous_closes_at else None
                        ),
                    }
                    if deadline_amended
                    else None
                ),
            )
        if editorial_status_for(locked) == VacancyStatus.PUBLISHED or deadline_amended:
            invalidate_job_notice_cache(locked.site_id, include_main=True)
        return locked


def duplicate_vacancy(
    vacancy: Vacancy,
    *,
    actor,
    reference_number: str | None = None,
    request=None,
) -> Vacancy:
    """Duplicate an existing Vacancy into a brand-new DRAFT with clean lifecycle & new reference."""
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
            "is_featured": False,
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
            "application_mode": source.application_mode,
            "application_instructions": source.application_instructions,
            "application_contact": source.application_contact,
            "external_apply_url": source.external_apply_url,
            "external_apply_label": source.external_apply_label,
            "application_timezone": source.application_timezone,
            "opens_at": source.opens_at,
            "closes_at": source.closes_at,
        }
        cleaned, categories = _validate_and_normalize_fields(source.site, copy_payload, existing=None)
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            duplicate = Vacancy(
                site=source.site,
                status=VacancyStatus.DRAFT,
                lifecycle_override=VacancyLifecycleOverride.NONE,
                lifecycle_reason="",
                published_at=None,
                archived_at=None,
                original_closes_at=None,
                deadline_amended_count=0,
                closed_at=None,
                cancelled_at=None,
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


def _validate_publish_readiness(locked: Vacancy) -> None:
    """Prevent publishing invalid or incomplete vacancy records."""
    errors: dict[str, list[str]] = {}
    if locked.status == VacancyStatus.ARCHIVED:
        errors["status"] = ["Restore an archived vacancy before publishing."]
    if not (locked.title or "").strip():
        errors["title"] = ["Vacancy title is required before publishing."]
    if not (locked.reference_number or "").strip():
        errors["reference_number"] = ["Reference number is required before publishing."]
    if locked.organization_id not in allowed_organization_ids_for_vacancy_site(locked.site):
        errors["organization"] = [
            "Hiring organization must belong to this Site's authorized hierarchy before publishing."
        ]
    if locked.closes_at is None:
        errors["closes_at"] = ["A closing deadline is required before publishing a job notice."]
    elif locked.opens_at and locked.closes_at <= locked.opens_at:
        errors["closes_at"] = ["Closing deadline must be strictly after the opening date and time."]
    if locked.scheduled_publish_at and locked.closes_at and locked.scheduled_publish_at >= locked.closes_at:
        errors["scheduled_publish_at"] = [
            "Scheduled publish date must be strictly before the closing deadline."
        ]
    if locked.application_mode in (
        VacancyApplicationMode.EXTERNAL_LINK_ONLY,
        VacancyApplicationMode.BOTH,
    ):
        cleaned_url, _domain, url_err = validate_external_apply_url(locked.external_apply_url)
        if url_err or not cleaned_url:
            errors["external_apply_url"] = [
                url_err or "A valid external HTTPS apply URL is required before publishing."
            ]
    if errors:
        raise ValidationError(errors)


def transition_vacancy(
    vacancy: Vacancy,
    action: str,
    *,
    actor,
    expected: str | None,
    reason: str = "",
    request=None,
) -> Vacancy:
    """Apply editorial & application lifecycle transitions with ETag lock, reason audit & cache invalidation."""
    require_job_notice_admin(actor, vacancy.site, request=request)
    cleaned_reason = (reason or "").strip()
    if len(cleaned_reason) > 500:
        raise ValidationError({"reason": ["Lifecycle reason must be 500 characters or fewer."]})

    with hierarchy_write(), transaction.atomic():
        locked = Vacancy.objects.select_for_update().select_related("site", "organization").get(
            pk=vacancy.pk, site_id=vacancy.site_id
        )
        _verify_etag(locked, expected)
        now = timezone.now()
        changed_fields: list[str] = []

        if action == "publish":
            _validate_publish_readiness(locked)
            locked.status = VacancyStatus.PUBLISHED
            if locked.published_at is None:
                locked.published_at = now
            if locked.original_closes_at is None and locked.closes_at is not None:
                locked.original_closes_at = locked.closes_at
            locked.archived_at = None
            event_type = VacancyRevisionEvent.PUBLISHED
            changed_fields = ["status", "published_at"]
        elif action == "unpublish":
            if locked.status == VacancyStatus.ARCHIVED:
                raise ValidationError({"status": ["Archived vacancies cannot be unpublished directly."]})
            locked.status = VacancyStatus.DRAFT
            event_type = VacancyRevisionEvent.UNPUBLISHED
            changed_fields = ["status"]
        elif action == "close":
            if locked.status == VacancyStatus.ARCHIVED:
                raise ValidationError({"status": ["Archived vacancies cannot be closed directly."]})
            if editorial_status_for(locked) != VacancyStatus.PUBLISHED:
                raise ValidationError({"status": ["Publish a vacancy before manually closing applications."]})
            if not cleaned_reason:
                raise ValidationError({"reason": ["Provide a reason when manually closing a vacancy."]})
            locked.status = VacancyStatus.PUBLISHED
            locked.lifecycle_override = VacancyLifecycleOverride.CLOSED
            locked.lifecycle_reason = cleaned_reason
            locked.closed_at = now
            event_type = VacancyRevisionEvent.CLOSED
            changed_fields = ["lifecycle_override", "lifecycle_reason", "closed_at"]
        elif action == "cancel":
            if locked.status == VacancyStatus.ARCHIVED:
                raise ValidationError({"status": ["Archived vacancies cannot be cancelled directly."]})
            if not cleaned_reason:
                raise ValidationError({"reason": ["Provide a reason when cancelling a vacancy."]})
            if locked.status != VacancyStatus.DRAFT:
                locked.status = VacancyStatus.PUBLISHED
            locked.lifecycle_override = VacancyLifecycleOverride.CANCELLED
            locked.lifecycle_reason = cleaned_reason
            locked.cancelled_at = now
            event_type = VacancyRevisionEvent.CANCELLED
            changed_fields = ["lifecycle_override", "lifecycle_reason", "cancelled_at"]
        elif action == "reopen":
            if locked.status == VacancyStatus.ARCHIVED:
                raise ValidationError({"status": ["Restore an archived vacancy before reopening."]})
            if locked.lifecycle_override not in (
                VacancyLifecycleOverride.CLOSED,
                VacancyLifecycleOverride.CANCELLED,
            ):
                raise ValidationError(
                    {"lifecycle_override": ["Only manually closed or cancelled vacancies can be reopened."]}
                )
            locked.lifecycle_override = VacancyLifecycleOverride.NONE
            locked.lifecycle_reason = cleaned_reason
            locked.closed_at = None
            locked.cancelled_at = None
            event_type = VacancyRevisionEvent.REOPENED
            changed_fields = ["lifecycle_override", "lifecycle_reason"]
        elif action == "archive":
            locked.status = VacancyStatus.ARCHIVED
            locked.archived_at = now
            if cleaned_reason:
                locked.lifecycle_reason = cleaned_reason
            event_type = VacancyRevisionEvent.ARCHIVED
            changed_fields = ["status", "archived_at"]
        elif action == "restore":
            if locked.status != VacancyStatus.ARCHIVED:
                raise ValidationError({"status": ["Only archived vacancies can be restored."]})
            locked.status = VacancyStatus.DRAFT
            locked.archived_at = None
            event_type = VacancyRevisionEvent.RESTORED
            changed_fields = ["status", "archived_at"]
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
                changed_fields=changed_fields,
                reason=cleaned_reason,
            )
        invalidate_job_notice_cache(locked.site_id, include_main=True)
        return locked
