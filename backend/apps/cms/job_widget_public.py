"""Host-scoped Job Notice Board payloads for approved Loop Grid widgets."""
from __future__ import annotations

import hashlib
import json
from datetime import datetime
from typing import Any

from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.utils import timezone
from rest_framework.exceptions import NotFound

from apps.api.models import Category
from apps.cms.api.public_jobs import (
    apply_public_vacancy_sort,
    filter_public_vacancies_by_category,
)
from apps.cms.job_vacancy_access import (
    filter_public_vacancies_by_status,
    public_vacancies_for_site,
)
from apps.cms.job_vacancy_domain import evaluate_vacancy_application
from apps.cms.job_vacancy_models import Vacancy
from apps.sites.jobs import (
    JOB_NOTICE_BOARD_MODULE_CODE,
    JOB_NOTICE_PUBLIC_CACHE_TTL,
    job_notice_widget_cache_key,
    public_job_notice_settings_payload,
)
from apps.sites.models import Site
from apps.sites.models.job_notice_settings import JobNoticeSort
from apps.sites.selectors.modules import module_is_available

WIDGET_STATUS_FILTERS = frozenset({"", "OPEN", "UPCOMING"})
WIDGET_SORTS = frozenset(JobNoticeSort.values)


def validate_jobs_widget_params(parameters: dict[str, Any]) -> dict[str, Any]:
    """Normalize Loop Grid job-widget filters; reject unsupported combinations early."""
    if parameters.get("tag"):
        raise ValidationError({"tag": ["Job Notice Board widgets do not support tag filters."]})
    if parameters.get("role"):
        raise ValidationError({"role": ["Job Notice Board widgets do not support leadership roles."]})
    if parameters.get("profile_ids"):
        raise ValidationError({"profile_ids": ["Job Notice Board widgets do not support profile_ids."]})
    if parameters.get("organization") is not None:
        raise ValidationError(
            {"organization": ["Job Notice Board widgets use Host Site scope; organization is not filterable here."]}
        )

    # WidgetQuery defaults `lifecycle=upcoming` for Events. Ignore that default for Jobs
    # unless the caller explicitly provided `status` (or a jobs-oriented lifecycle value
    # without relying on the Events default alone).
    status_raw = (parameters.get("status") or "").strip().upper()
    if not status_raw:
        status = ""
    elif status_raw in {"DIRECTORY_UPCOMING", "UPCOMING"}:
        status = "UPCOMING"
    elif status_raw in {"OPEN", "ACTIVE"}:
        status = "OPEN"
    elif status_raw in {"ALL", "WIDGET"}:
        status = ""
    elif status_raw in WIDGET_STATUS_FILTERS:
        status = status_raw
    else:
        raise ValidationError({"status": ["Choose OPEN, UPCOMING, or omit for all open/upcoming vacancies."]})

    sort_raw = (parameters.get("sort") or "").strip().upper()
    if not sort_raw:
        sort = JobNoticeSort.PUBLISHED_DESC
    elif sort_raw in WIDGET_SORTS:
        sort = sort_raw
    else:
        raise ValidationError(
            {"sort": [f"Choose one of: {', '.join(sorted(WIDGET_SORTS))}."]}
        )

    featured_raw = parameters.get("featured")
    if featured_raw is None or featured_raw == "":
        featured = False
    elif isinstance(featured_raw, bool):
        featured = featured_raw
    elif str(featured_raw).strip().lower() in {"1", "true", "yes", "on"}:
        featured = True
    elif str(featured_raw).strip().lower() in {"0", "false", "no", "off"}:
        featured = False
    else:
        raise ValidationError({"featured": ["Featured must be true or false."]})

    category = (parameters.get("category") or "").strip() or None
    limit = int(parameters.get("limit") or 12)
    limit = max(1, min(limit, 20))
    return {
        "status": status,
        "sort": sort,
        "featured": featured,
        "category": category,
        "limit": limit,
    }


def serialize_widget_vacancy(
    vacancy: Vacancy,
    *,
    site_settings,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Public Loop Grid card payload — never leaks draft/expired Apply CTAs."""
    current_now = now or timezone.now()
    app_eval = evaluate_vacancy_application(vacancy, site_settings=site_settings, now=current_now)
    accepting = bool(app_eval.get("is_accepting_applications"))
    cta = app_eval.get("cta") or {}
    # Only surface an Apply CTA when applications are actively accepted.
    safe_cta = None
    if accepting and cta.get("type") == "EXTERNAL_APPLY" and cta.get("external_url"):
        safe_cta = {
            "type": "EXTERNAL_APPLY",
            "label": cta.get("label") or "Apply",
            "external_url": cta["external_url"],
        }
    elif accepting:
        safe_cta = {
            "type": cta.get("type") or "HOW_TO_APPLY",
            "label": cta.get("label") or "How to Apply",
            "external_url": None,
        }

    raw_list_path = (
        site_settings.get("public_list_path")
        if isinstance(site_settings, dict)
        else getattr(site_settings, "public_list_path", None)
    ) or "/jobs"
    list_path = "/" + str(raw_list_path).strip("/") if str(raw_list_path).strip("/") else "/jobs"
    href = f"{list_path}/{vacancy.slug}"
    cats = [
        {"id": str(cat.pk), "code": cat.code, "name": cat.name, "slug": cat.slug}
        for cat in vacancy.categories.filter(kind=Category.Kind.JOBS).order_by("position", "name", "id")
    ]
    return {
        "id": str(vacancy.pk),
        "site": vacancy.site_id,
        "site_code": vacancy.site.code if vacancy.site_id else None,
        "organization_name": vacancy.organization.name if vacancy.organization_id else None,
        "categories": cats,
        "reference_number": vacancy.reference_number,
        "title": vacancy.title,
        "slug": vacancy.slug,
        "summary": vacancy.summary or "",
        "location": vacancy.location or "",
        "employment_type": vacancy.employment_type,
        "is_featured": bool(vacancy.is_featured),
        "opens_at": vacancy.opens_at.isoformat() if vacancy.opens_at else None,
        "closes_at": vacancy.closes_at.isoformat() if vacancy.closes_at else None,
        "application_status": app_eval.get("application_status"),
        "is_accepting_applications": accepting,
        "cta": safe_cta,
        "href": href,
        "published_at": vacancy.published_at.isoformat() if vacancy.published_at else None,
    }


def _cache_fingerprint(filters: dict[str, Any]) -> str:
    payload = json.dumps(filters, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:24]


def jobs_widget_results(site: Site, parameters: dict[str, Any]) -> dict[str, Any]:
    """Resolve published Job Notice Board widget rows within Host Site scope."""
    if not module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
        raise NotFound()

    filters = validate_jobs_widget_params(parameters)
    settings_payload = public_job_notice_settings_payload(site) or {}
    version_key = job_notice_widget_cache_key(site.pk)
    version_token = cache.get(version_key)
    if not version_token:
        # Initialize a generation token so later invalidation bumps away from this payload.
        import time

        version_token = str(time.time_ns())
        cache.set(version_key, version_token, timeout=None)
    cache_key = f"{version_key}:payload:{version_token}:{_cache_fingerprint(filters)}"
    cached = cache.get(cache_key)
    if cached is not None:
        return dict(cached)

    now = timezone.now()
    qs = (
        public_vacancies_for_site(site, view="widget", now=now)
        .select_related("site", "organization")
        .prefetch_related("categories")
    )
    if filters["featured"]:
        qs = qs.filter(is_featured=True)
    if filters["status"]:
        qs = filter_public_vacancies_by_status(qs, filters["status"], now=now, view="widget")
    if filters["category"]:
        qs = filter_public_vacancies_by_category(qs, filters["category"])

    rows = list(apply_public_vacancy_sort(qs, filters["sort"])[: filters["limit"]])
    payload = {
        "site": site.pk,
        "source": "jobs",
        "results": [
            serialize_widget_vacancy(row, site_settings=settings_payload, now=now) for row in rows
        ],
    }
    cache.set(cache_key, payload, timeout=JOB_NOTICE_PUBLIC_CACHE_TTL)
    return dict(payload)
