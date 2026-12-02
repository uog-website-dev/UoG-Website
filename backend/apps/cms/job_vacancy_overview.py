"""Site-scoped vacancy overview aggregates and formula-safe CSV export (P0-JOB-012).

Counts and table rows are strictly limited to vacancies owned by the requesting Site.
University Main does not aggregate child-Site vacancies here — that requires existing
explicit authorization patterns elsewhere, not implied college rights.
"""
from __future__ import annotations

import csv
import io
from datetime import datetime, time, timedelta
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db.models import Count, Q, QuerySet
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.api.models import Category
from apps.cms.event_registration_domain import neutralize_csv_cell
from apps.cms.job_vacancy_domain import (
    DEFAULT_JOB_TIMEZONE,
    derive_application_status,
    evaluate_vacancy_application,
)
from apps.cms.job_vacancy_models import (
    Vacancy,
    VacancyApplicationMode,
    VacancyEmploymentCategory,
    VacancyEmploymentType,
    VacancyLifecycleOverride,
    VacancyStatus,
    VacancyWorkplaceMode,
)
from apps.sites.jobs import ensure_job_notice_settings
from apps.sites.models import Site

EXPORT_MAX_ROWS = 5000
OVERVIEW_DEFAULT_PAGE_SIZE = 20
OVERVIEW_MAX_PAGE_SIZE = 100
DEFAULT_CLOSING_WITHIN_DAYS = 7
MAX_CLOSING_WITHIN_DAYS = 90
DATE_FIELDS = frozenset({"updated_at", "published_at", "closes_at", "created_at"})

OVERVIEW_CSV_FIELDS = (
    "id",
    "reference_number",
    "title",
    "slug",
    "site_id",
    "organization_id",
    "organization_name",
    "editorial_status",
    "application_status",
    "lifecycle_override",
    "employment_category",
    "employment_type",
    "workplace_mode",
    "category_names",
    "location",
    "opens_at",
    "closes_at",
    "closes_at_display",
    "effective_timezone",
    "published_at",
    "is_featured",
    "updated_at",
)


def resolve_site_timezone(site: Site) -> tuple[str, ZoneInfo]:
    settings_obj = ensure_job_notice_settings(site)
    candidate = (settings_obj.timezone or "").strip() or DEFAULT_JOB_TIMEZONE
    try:
        return candidate, ZoneInfo(candidate)
    except ZoneInfoNotFoundError:
        return DEFAULT_JOB_TIMEZONE, ZoneInfo(DEFAULT_JOB_TIMEZONE)


def _parse_day_bound(value: str, *, end: bool, tz_info: ZoneInfo) -> datetime:
    try:
        day = datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError as error:
        field = "date_to" if end else "date_from"
        raise ValidationError({field: ["Use YYYY-MM-DD."]}) from error
    clock = time.max if end else time.min
    return timezone.make_aware(datetime.combine(day, clock), tz_info)


def _application_status_q(app_status: str, now: datetime) -> Q:
    if app_status == "CANCELLED":
        return Q(lifecycle_override=VacancyLifecycleOverride.CANCELLED) | Q(
            status=VacancyStatus.CANCELLED
        )
    if app_status == "CLOSED":
        return ~Q(lifecycle_override=VacancyLifecycleOverride.CANCELLED) & (
            Q(lifecycle_override=VacancyLifecycleOverride.CLOSED)
            | Q(status__in=[VacancyStatus.CLOSED, VacancyStatus.ARCHIVED])
            | (Q(status=VacancyStatus.PUBLISHED) & Q(closes_at__lt=now))
        )
    if app_status == "UPCOMING":
        return (
            Q(status=VacancyStatus.PUBLISHED)
            & Q(lifecycle_override=VacancyLifecycleOverride.NONE)
            & Q(opens_at__gt=now)
            & (Q(closes_at__isnull=True) | Q(closes_at__gte=now))
        )
    if app_status == "OPEN":
        return (
            Q(status=VacancyStatus.PUBLISHED)
            & Q(lifecycle_override=VacancyLifecycleOverride.NONE)
            & (Q(opens_at__isnull=True) | Q(opens_at__lte=now))
            & (Q(closes_at__isnull=True) | Q(closes_at__gte=now))
        )
    if app_status == "DRAFT":
        return Q(status=VacancyStatus.DRAFT, lifecycle_override=VacancyLifecycleOverride.NONE)
    raise ValidationError({"application_status": ["Invalid application status filter."]})


def _editorial_status_q(status_param: str, now: datetime) -> Q:
    if status_param not in VacancyStatus.values:
        raise ValidationError({"status": ["Invalid vacancy status filter."]})
    if status_param == VacancyStatus.CLOSED:
        return Q(status=VacancyStatus.CLOSED) | (
            Q(status=VacancyStatus.PUBLISHED)
            & (
                Q(lifecycle_override=VacancyLifecycleOverride.CLOSED)
                | (Q(lifecycle_override="") & Q(closes_at__lt=now))
            )
        )
    if status_param == VacancyStatus.CANCELLED:
        return Q(status=VacancyStatus.CANCELLED) | Q(
            lifecycle_override=VacancyLifecycleOverride.CANCELLED
        )
    return Q(status=status_param)


def _closing_soon_q(now: datetime, days: int) -> Q:
    window_end = now + timedelta(days=days)
    return _application_status_q("OPEN", now) & Q(closes_at__gte=now, closes_at__lte=window_end)


def base_site_vacancies(site: Site) -> QuerySet[Vacancy]:
    """Owning-Site vacancies only — never Main public aggregation of child Sites."""
    return Vacancy.objects.select_related("site", "organization").prefetch_related("categories").filter(
        site_id=site.pk
    )


def apply_vacancy_overview_filters(
    qs: QuerySet[Vacancy],
    *,
    site: Site,
    now: datetime,
    tz_info: ZoneInfo,
    params: dict[str, Any],
) -> tuple[QuerySet[Vacancy], dict[str, Any]]:
    """Apply searchable admin filters used by overview table and CSV export."""
    applied: dict[str, Any] = {}

    status_param = (params.get("status") or "").strip().upper()
    include_archived = str(params.get("include_archived") or "").strip().lower() in {
        "1",
        "true",
        "yes",
    }
    if status_param:
        qs = qs.filter(_editorial_status_q(status_param, now))
        applied["status"] = status_param
    elif not include_archived:
        qs = qs.exclude(status=VacancyStatus.ARCHIVED)
    applied["include_archived"] = include_archived

    app_status_param = (params.get("application_status") or "").strip().upper()
    if app_status_param:
        if app_status_param not in {"DRAFT", "UPCOMING", "OPEN", "CLOSED", "CANCELLED"}:
            raise ValidationError({"application_status": ["Invalid application status filter."]})
        qs = qs.filter(_application_status_q(app_status_param, now))
        applied["application_status"] = app_status_param

    org_param = (params.get("organization") or "").strip()
    if org_param:
        try:
            org_id = int(org_param)
        except ValueError as error:
            raise ValidationError({"organization": ["Invalid organization ID."]}) from error
        qs = qs.filter(organization_id=org_id)
        applied["organization"] = org_id

    cat_param = (params.get("category") or "").strip()
    if cat_param:
        try:
            cat_uuid = UUID(cat_param)
            qs = qs.filter(
                categories__pk=cat_uuid,
                categories__site_id=site.pk,
                categories__kind=Category.Kind.JOBS,
            ).distinct()
            applied["category"] = str(cat_uuid)
        except ValueError:
            qs = qs.filter(
                categories__slug=cat_param.lower(),
                categories__site_id=site.pk,
                categories__kind=Category.Kind.JOBS,
            ).distinct()
            applied["category"] = cat_param.lower()

    for field_name, allowed, param_key in (
        ("employment_category", VacancyEmploymentCategory.values, "employment_category"),
        ("employment_type", VacancyEmploymentType.values, "employment_type"),
        ("workplace_mode", VacancyWorkplaceMode.values, "workplace_mode"),
        ("application_mode", VacancyApplicationMode.values, "application_mode"),
    ):
        raw = (params.get(param_key) or "").strip().upper()
        if raw:
            if raw not in allowed:
                raise ValidationError({param_key: [f"Invalid {param_key.replace('_', ' ')}."]})
            qs = qs.filter(**{field_name: raw})
            applied[param_key] = raw

    search = (params.get("search") or "").strip()
    if search:
        qs = qs.filter(
            Q(reference_number__icontains=search)
            | Q(title__icontains=search)
            | Q(summary__icontains=search)
            | Q(location__icontains=search)
            | Q(organization__name__icontains=search)
        )
        applied["search"] = search

    date_field = (params.get("date_field") or "updated_at").strip().lower()
    if date_field not in DATE_FIELDS:
        raise ValidationError({"date_field": ["Use updated_at, published_at, closes_at, or created_at."]})
    applied["date_field"] = date_field

    date_from = (params.get("date_from") or "").strip()
    date_to = (params.get("date_to") or "").strip()
    if date_from:
        start = _parse_day_bound(date_from, end=False, tz_info=tz_info)
        qs = qs.filter(**{f"{date_field}__gte": start})
        applied["date_from"] = date_from
    if date_to:
        end = _parse_day_bound(date_to, end=True, tz_info=tz_info)
        qs = qs.filter(**{f"{date_field}__lte": end})
        applied["date_to"] = date_to

    closing_soon = str(params.get("closing_soon") or "").strip().lower()
    if closing_soon in {"1", "true", "yes"}:
        days_raw = (params.get("closing_within_days") or str(DEFAULT_CLOSING_WITHIN_DAYS)).strip()
        try:
            closing_days = int(days_raw)
        except ValueError as error:
            raise ValidationError({"closing_within_days": ["Provide an integer day count."]}) from error
        if closing_days < 1 or closing_days > MAX_CLOSING_WITHIN_DAYS:
            raise ValidationError(
                {
                    "closing_within_days": [
                        f"closing_within_days must be between 1 and {MAX_CLOSING_WITHIN_DAYS}."
                    ]
                }
            )
        qs = qs.filter(_closing_soon_q(now, closing_days))
        applied["closing_soon"] = True
        applied["closing_within_days"] = closing_days

    featured = str(params.get("featured") or "").strip().lower()
    if featured in {"1", "true", "yes"}:
        qs = qs.filter(is_featured=True)
        applied["featured"] = True
    elif featured in {"0", "false", "no"}:
        qs = qs.filter(is_featured=False)
        applied["featured"] = False

    return qs, applied


def serialize_overview_row(vacancy: Vacancy, *, now: datetime, site_settings) -> dict[str, Any]:
    cats = list(
        vacancy.categories.filter(kind=Category.Kind.JOBS).order_by("position", "name", "id")
    )
    app_eval = evaluate_vacancy_application(vacancy, now=now, site_settings=site_settings)
    return {
        "id": str(vacancy.pk),
        "reference_number": vacancy.reference_number,
        "title": vacancy.title,
        "slug": vacancy.slug,
        "organization": vacancy.organization_id,
        "organization_name": vacancy.organization.name if vacancy.organization_id else None,
        "organization_code": vacancy.organization.code if vacancy.organization_id else None,
        "categories": [str(cat.pk) for cat in cats],
        "category_items": [
            {
                "id": str(cat.pk),
                "name": cat.name,
                "slug": cat.slug,
                "position": cat.position,
            }
            for cat in cats
        ],
        "editorial_status": vacancy.status,
        "status": vacancy.status,
        "application_status": app_eval.get("application_status")
        or derive_application_status(vacancy, now=now),
        "lifecycle_override": vacancy.lifecycle_override,
        "employment_category": vacancy.employment_category,
        "employment_type": vacancy.employment_type,
        "workplace_mode": vacancy.workplace_mode,
        "location": vacancy.location,
        "is_featured": bool(vacancy.is_featured),
        "opens_at": vacancy.opens_at.isoformat() if vacancy.opens_at else None,
        "closes_at": vacancy.closes_at.isoformat() if vacancy.closes_at else None,
        "closes_at_display": app_eval.get("closes_at_display"),
        "effective_timezone": app_eval.get("effective_timezone"),
        "published_at": vacancy.published_at.isoformat() if vacancy.published_at else None,
        "updated_at": vacancy.updated_at.isoformat() if vacancy.updated_at else None,
    }


def build_vacancy_overview(
    site: Site,
    *,
    params: dict[str, Any],
    page: int = 1,
    page_size: int = OVERVIEW_DEFAULT_PAGE_SIZE,
    now: datetime | None = None,
) -> dict[str, Any]:
    current_now = now or timezone.now()
    tz_name, tz_info = resolve_site_timezone(site)
    site_settings = ensure_job_notice_settings(site)

    closing_days_raw = (params.get("closing_within_days") or "").strip()
    if closing_days_raw:
        try:
            closing_days = int(closing_days_raw)
        except ValueError as error:
            raise ValidationError({"closing_within_days": ["Provide an integer day count."]}) from error
    else:
        closing_days = DEFAULT_CLOSING_WITHIN_DAYS
    if closing_days < 1 or closing_days > MAX_CLOSING_WITHIN_DAYS:
        raise ValidationError(
            {
                "closing_within_days": [
                    f"closing_within_days must be between 1 and {MAX_CLOSING_WITHIN_DAYS}."
                ]
            }
        )

    # Counts use authorized Site records with optional date window only (not table facet filters),
    # so dashboard buckets stay stable while the searchable table narrows rows.
    count_params = {
        "date_from": params.get("date_from", ""),
        "date_to": params.get("date_to", ""),
        "date_field": params.get("date_field", "updated_at"),
        "include_archived": params.get("include_archived", ""),
    }
    count_qs, count_filters = apply_vacancy_overview_filters(
        base_site_vacancies(site),
        site=site,
        now=current_now,
        tz_info=tz_info,
        params=count_params,
    )

    editorial = {
        status: count_qs.filter(status=status).count() for status in VacancyStatus.values
    }
    application = {
        label: count_qs.filter(_application_status_q(label, current_now)).count()
        for label in ("DRAFT", "UPCOMING", "OPEN", "CLOSED", "CANCELLED")
    }
    closing_soon = count_qs.filter(_closing_soon_q(current_now, closing_days)).count()

    by_organization = list(
        count_qs.values("organization_id", "organization__name", "organization__code")
        .annotate(count=Count("id", distinct=True))
        .order_by("-count", "organization__name", "organization_id")
    )
    by_organization_payload = [
        {
            "id": row["organization_id"],
            "name": row["organization__name"],
            "code": row["organization__code"],
            "count": row["count"],
        }
        for row in by_organization
        if row["organization_id"] is not None
    ]

    by_category = list(
        count_qs.filter(categories__kind=Category.Kind.JOBS, categories__site_id=site.pk)
        .values("categories__id", "categories__name", "categories__slug")
        .annotate(count=Count("id", distinct=True))
        .order_by("-count", "categories__name", "categories__id")
    )
    by_category_payload = [
        {
            "id": str(row["categories__id"]),
            "name": row["categories__name"],
            "slug": row["categories__slug"],
            "count": row["count"],
        }
        for row in by_category
        if row["categories__id"] is not None
    ]

    table_qs, table_filters = apply_vacancy_overview_filters(
        base_site_vacancies(site),
        site=site,
        now=current_now,
        tz_info=tz_info,
        params=params,
    )

    ordering_map = {
        "-updated_at": ("-updated_at", "id"),
        "updated_at": ("updated_at", "id"),
        "closes_at": ("closes_at", "-updated_at", "id"),
        "-closes_at": ("-closes_at", "-updated_at", "id"),
        "title": ("title", "id"),
        "-title": ("-title", "id"),
        "reference_number": ("reference_number", "id"),
        "-published_at": ("-published_at", "id"),
        "published_at": ("published_at", "id"),
    }
    ordering = ordering_map.get((params.get("ordering") or "").strip(), ("-updated_at", "id"))
    table_qs = table_qs.order_by(*ordering)

    page_size = max(1, min(int(page_size or OVERVIEW_DEFAULT_PAGE_SIZE), OVERVIEW_MAX_PAGE_SIZE))
    page = max(1, int(page or 1))
    total = table_qs.count()
    offset = (page - 1) * page_size
    rows = list(table_qs[offset : offset + page_size])

    return {
        "schema_version": 1,
        "site": site.pk,
        "generated_at": current_now.isoformat(),
        "timezone": tz_name,
        "closing_within_days": closing_days,
        "counts": {
            "total": count_qs.count(),
            "editorial": editorial,
            "application": application,
            "closing_soon": closing_soon,
        },
        "by_organization": by_organization_payload,
        "by_category": by_category_payload,
        "filters": {
            **table_filters,
            "closing_within_days": closing_days,
            "count_window": count_filters,
        },
        "count": total,
        "page": page,
        "page_size": page_size,
        "results": [
            serialize_overview_row(row, now=current_now, site_settings=site_settings) for row in rows
        ],
    }


def build_vacancy_overview_csv(
    site: Site,
    *,
    params: dict[str, Any],
    now: datetime | None = None,
) -> tuple[str, bytes, int]:
    current_now = now or timezone.now()
    tz_name, tz_info = resolve_site_timezone(site)
    site_settings = ensure_job_notice_settings(site)

    qs, applied = apply_vacancy_overview_filters(
        base_site_vacancies(site),
        site=site,
        now=current_now,
        tz_info=tz_info,
        params=params,
    )
    ordering_map = {
        "-updated_at": ("-updated_at", "id"),
        "updated_at": ("updated_at", "id"),
        "closes_at": ("closes_at", "-updated_at", "id"),
        "-closes_at": ("-closes_at", "-updated_at", "id"),
        "title": ("title", "id"),
        "-title": ("-title", "id"),
        "reference_number": ("reference_number", "id"),
        "-published_at": ("-published_at", "id"),
        "published_at": ("published_at", "id"),
    }
    ordering = ordering_map.get((params.get("ordering") or "").strip(), ("-updated_at", "id"))
    qs = qs.order_by(*ordering)

    total = qs.count()
    if total > EXPORT_MAX_ROWS:
        raise ValidationError(
            {
                "export": [
                    f"Export exceeds the maximum of {EXPORT_MAX_ROWS} rows "
                    f"({total} matched). Narrow filters before exporting."
                ]
            }
        )

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(OVERVIEW_CSV_FIELDS)

    for vacancy in qs.iterator(chunk_size=200):
        row = serialize_overview_row(vacancy, now=current_now, site_settings=site_settings)
        category_names = ", ".join(item["name"] for item in row["category_items"])
        writer.writerow(
            [
                neutralize_csv_cell(row["id"]),
                neutralize_csv_cell(row["reference_number"]),
                neutralize_csv_cell(row["title"]),
                neutralize_csv_cell(row["slug"]),
                neutralize_csv_cell(site.pk),
                neutralize_csv_cell(row["organization"]),
                neutralize_csv_cell(row["organization_name"]),
                neutralize_csv_cell(row["editorial_status"]),
                neutralize_csv_cell(row["application_status"]),
                neutralize_csv_cell(row["lifecycle_override"]),
                neutralize_csv_cell(row["employment_category"]),
                neutralize_csv_cell(row["employment_type"]),
                neutralize_csv_cell(row["workplace_mode"]),
                neutralize_csv_cell(category_names),
                neutralize_csv_cell(row["location"]),
                neutralize_csv_cell(row["opens_at"]),
                neutralize_csv_cell(row["closes_at"]),
                neutralize_csv_cell(row["closes_at_display"]),
                neutralize_csv_cell(row["effective_timezone"] or tz_name),
                neutralize_csv_cell(row["published_at"]),
                neutralize_csv_cell("yes" if row["is_featured"] else "no"),
                neutralize_csv_cell(row["updated_at"]),
            ]
        )

    content = buffer.getvalue().encode("utf-8-sig")
    filename = f"site-{site.code}-vacancies.csv"
    # Silence unused applied when only used for future audit enrichment callers.
    _ = applied
    return filename, content, total
