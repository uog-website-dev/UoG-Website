"""Domain helpers for Site Job Notice Board settings, scope, and cache invalidation."""
from __future__ import annotations

import zoneinfo
from typing import Any

from django.core.cache import cache
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import DEFAULT_DB_ALIAS

from apps.audit.context import audit_context, current_audit_context
from apps.authorization.access import effective_scope_for_site, organization_ids_in_scope
from apps.authorization.services import permission_granted
from apps.cms.menu_models import CUSTOM_PATH
from apps.organizations.hierarchy_lock import hierarchy_write
from apps.sites.models.job_notice_settings import (
    JOB_NOTICE_SETTINGS_FIELDS,
    JobNoticeArchiveVisibility,
    JobNoticeSort,
    SiteJobNoticeSettings,
)
from apps.sites.models.site import Site
from apps.sites.selectors.modules import available_module_codes, module_is_available

JOB_NOTICE_BOARD_MODULE_CODE = "JOB_NOTICE_BOARD"

DEFAULT_JOB_NOTICE_SETTINGS: dict[str, Any] = {
    "page_size": 20,
    "default_sort": JobNoticeSort.CLOSING_SOONEST,
    "archive_visibility": JobNoticeArchiveVisibility.SHOW_CLOSED,
    "timezone": "Africa/Addis_Ababa",
    "public_list_path": "/jobs",
    "public_aggregation_eligible": False,
}

PAGE_SIZE_MIN = 5
PAGE_SIZE_MAX = 100
JOB_NOTICE_PUBLIC_CACHE_TTL = 300


def job_notice_public_cache_key(site_id: int) -> str:
    return f"uog:site:{site_id}:job_notice_board:public_context"


def job_notice_widget_cache_key(site_id: int) -> str:
    return f"uog:site:{site_id}:job_notice_board:widgets"


def job_notice_search_cache_key(site_id: int) -> str:
    return f"uog:site:{site_id}:job_notice_board:search"


def bump_job_notice_widget_cache(site_id: int) -> None:
    """Bump the Site widget cache generation so Loop Grid job payloads miss after updates."""
    import time

    cache.set(job_notice_widget_cache_key(site_id), str(time.time_ns()), timeout=None)


def invalidate_job_notice_cache(site_id: int, *, include_main: bool = True, using: str = DEFAULT_DB_ALIAS) -> None:
    """Invalidate cached public Job Notice Board settings, widget and search keys (and Main when eligible)."""
    keys = [
        job_notice_public_cache_key(site_id),
        job_notice_search_cache_key(site_id),
    ]
    bump_job_notice_widget_cache(site_id)
    if include_main:
        for main_id in Site.objects.using(using).filter(is_main=True).values_list("pk", flat=True):
            keys.extend([
                job_notice_public_cache_key(main_id),
                job_notice_search_cache_key(main_id),
            ])
            bump_job_notice_widget_cache(main_id)
    cache.delete_many(keys)


def ensure_job_notice_settings(site: Site) -> SiteJobNoticeSettings:
    settings_obj, _ = SiteJobNoticeSettings.objects.get_or_create(site=site)
    return settings_obj


def job_notice_settings_values(row: SiteJobNoticeSettings | None) -> dict[str, Any]:
    if row is None:
        return dict(DEFAULT_JOB_NOTICE_SETTINGS)
    return {field: getattr(row, field) for field in JOB_NOTICE_SETTINGS_FIELDS}


def get_job_notice_settings_payload(settings_obj: SiteJobNoticeSettings | None) -> dict[str, Any]:
    values = job_notice_settings_values(settings_obj)
    return {
        **values,
        "version": settings_obj.version if settings_obj else 0,
        "updated_at": (
            settings_obj.updated_at.isoformat()
            if settings_obj and settings_obj.updated_at
            else None
        ),
    }


def public_job_notice_settings_payload(site: Site) -> dict[str, Any] | None:
    """Cached public Job Notice Board settings subset when JOB_NOTICE_BOARD is enabled; else None."""
    if not module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
        return None
    cache_key = job_notice_public_cache_key(site.pk)
    cached = cache.get(cache_key)
    if cached is not None:
        return dict(cached)
    settings_obj = getattr(site, "job_notice_settings", None)
    if settings_obj is None:
        try:
            settings_obj = SiteJobNoticeSettings.objects.get(site=site)
        except SiteJobNoticeSettings.DoesNotExist:
            settings_obj = None
    payload = {
        **job_notice_settings_values(settings_obj),
        "version": settings_obj.version if settings_obj else 0,
    }
    cache.set(cache_key, payload, timeout=JOB_NOTICE_PUBLIC_CACHE_TTL)
    return dict(payload)


def normalize_public_list_path(value: str) -> str:
    path = (value or "").strip()
    if not path.startswith("/"):
        path = f"/{path}"
    path = path.rstrip("/") or "/"
    if path != "/" and path.endswith("/"):
        path = path[:-1]
    return path


def validate_job_notice_settings(payload: dict[str, Any]) -> dict[str, Any]:
    errors: dict[str, list[str]] = {}
    cleaned: dict[str, Any] = {}

    page_size = payload.get("page_size", DEFAULT_JOB_NOTICE_SETTINGS["page_size"])
    if isinstance(page_size, bool) or not isinstance(page_size, int):
        errors["page_size"] = ["Page size must be a whole number between 5 and 100."]
    elif page_size < PAGE_SIZE_MIN or page_size > PAGE_SIZE_MAX:
        errors["page_size"] = [f"Page size must be between {PAGE_SIZE_MIN} and {PAGE_SIZE_MAX}."]
    else:
        cleaned["page_size"] = page_size

    sort = payload.get("default_sort", DEFAULT_JOB_NOTICE_SETTINGS["default_sort"])
    if not isinstance(sort, str) or sort not in JobNoticeSort.values:
        errors["default_sort"] = [f"Choose one of: {', '.join(JobNoticeSort.values)}."]
    else:
        cleaned["default_sort"] = sort

    archive_visibility = payload.get(
        "archive_visibility", DEFAULT_JOB_NOTICE_SETTINGS["archive_visibility"]
    )
    if (
        not isinstance(archive_visibility, str)
        or archive_visibility not in JobNoticeArchiveVisibility.values
    ):
        errors["archive_visibility"] = [
            f"Choose one of: {', '.join(JobNoticeArchiveVisibility.values)}."
        ]
    else:
        cleaned["archive_visibility"] = archive_visibility

    timezone_raw = payload.get("timezone", DEFAULT_JOB_NOTICE_SETTINGS["timezone"])
    if not isinstance(timezone_raw, str) or not timezone_raw.strip():
        errors["timezone"] = ["Timezone is required."]
    else:
        tz_name = timezone_raw.strip()
        try:
            zoneinfo.ZoneInfo(tz_name)
        except (zoneinfo.ZoneInfoNotFoundError, KeyError, ValueError):
            errors["timezone"] = [
                f"Unknown timezone '{tz_name}'. Use an IANA name such as Africa/Addis_Ababa.",
            ]
        else:
            cleaned["timezone"] = tz_name

    path_raw = payload.get("public_list_path", DEFAULT_JOB_NOTICE_SETTINGS["public_list_path"])
    if not isinstance(path_raw, str) or not path_raw.strip():
        errors["public_list_path"] = ["Public job board route is required."]
    elif not path_raw.strip().startswith("/"):
        errors["public_list_path"] = [
            "Use a lowercase same-site path such as /jobs or /careers/vacancies.",
        ]
    else:
        path = normalize_public_list_path(path_raw)
        if path == "/":
            errors["public_list_path"] = [
                "Choose a dedicated public job board path such as /jobs.",
            ]
        elif not CUSTOM_PATH.match(path):
            errors["public_list_path"] = [
                "Use a lowercase same-site path such as /jobs or /careers/vacancies.",
            ]
        else:
            cleaned["public_list_path"] = path

    eligible = payload.get(
        "public_aggregation_eligible",
        DEFAULT_JOB_NOTICE_SETTINGS["public_aggregation_eligible"],
    )
    if not isinstance(eligible, bool):
        errors["public_aggregation_eligible"] = ["Must be true or false."]
    else:
        cleaned["public_aggregation_eligible"] = eligible

    if errors:
        raise ValidationError(errors)
    return cleaned


def job_notice_settings_etag(site_id: int, row: SiteJobNoticeSettings | None) -> str:
    return f'"site-job-notice-settings:{site_id}:{row.version if row else 0}"'


class JobNoticeSettingsConflict(Exception):
    pass


class JobNoticeSettingsPreconditionRequired(Exception):
    pass


def _require_site_admin(user, site: Site) -> None:
    if not permission_granted(
        user,
        "sites.update",
        organization_id=effective_scope_for_site(site.pk),
        site_id=site.pk,
    ):
        raise PermissionDenied("Only a Site Administrator for this Site may manage Job Notice Board settings.")


def require_job_notice_module(site: Site, *, user=None, request=None) -> None:
    if not module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
        if user is not None:
            from apps.authorization.services import record_decision

            record_decision(
                user=user,
                action="JOB_NOTICE_MODULE_GATE",
                outcome="DENY",
                permission_code="sites.update",
                organization_id=site.organization_unit_id,
                site_id=site.pk,
                request=request,
            )
        raise PermissionDenied("The JOB_NOTICE_BOARD module is not enabled for this Site.")


def resolve_job_notice_organization_scope(site: Site) -> dict[str, Any]:
    """Resolve owning Site and allowed Organization subtree using the existing hierarchy.

    - College/non-main Site: its mapped Organization unit and descendants only.
    - University Main: its own mapped Organization unit plus mapped subtrees of
      child Sites that have JOB_NOTICE_BOARD enabled and public_aggregation_eligible=True.
      Aggregation is strictly read-only for child-Site vacancies.
    """
    org_id = site.organization_unit_id
    organization_ids = organization_ids_in_scope(org_id) if org_id else []
    payload: dict[str, Any] = {
        "organization_unit_id": org_id,
        "organization_ids": organization_ids,
        "mode": "mapped_organization",
        "aggregation_site_ids": [],
        "aggregation_write_access": False,
    }
    if not getattr(site, "is_main", False):
        return payload

    eligible_rows = list(
        SiteJobNoticeSettings.objects.filter(public_aggregation_eligible=True)
        .exclude(site_id=site.pk)
        .select_related("site")
    )
    aggregation_site_ids = [
        row.site_id
        for row in eligible_rows
        if JOB_NOTICE_BOARD_MODULE_CODE in available_module_codes(row.site_id)
    ]
    payload["aggregation_site_ids"] = aggregation_site_ids
    if not aggregation_site_ids:
        return payload

    approved: list[int] = []
    seen: set[int] = set()
    if org_id and org_id not in seen:
        approved.append(org_id)
        seen.add(org_id)
    for row in eligible_rows:
        if row.site_id not in aggregation_site_ids:
            continue
        mapped = getattr(row.site, "organization_unit_id", None)
        if not mapped:
            continue
        for item in organization_ids_in_scope(mapped):
            if item not in seen:
                approved.append(item)
                seen.add(item)
    payload["organization_ids"] = approved
    payload["mode"] = "main_with_eligible_aggregation"
    return payload


def save_job_notice_settings(
    site_id: int,
    changes: dict[str, Any],
    *,
    actor,
    expected: str | None,
) -> SiteJobNoticeSettings:
    if set(changes) - set(JOB_NOTICE_SETTINGS_FIELDS):
        raise ValidationError({"fields": "Unsupported Job Notice Board settings fields."})
    with hierarchy_write():
        site = Site.objects.select_for_update().get(pk=site_id)
        _require_site_admin(actor, site)
        require_job_notice_module(site)
        row = SiteJobNoticeSettings.objects.select_for_update().filter(site=site).first()
        if not expected:
            raise JobNoticeSettingsPreconditionRequired()
        if expected != job_notice_settings_etag(site.pk, row):
            raise JobNoticeSettingsConflict()
        values = {**job_notice_settings_values(row), **changes}
        cleaned = validate_job_notice_settings(values)
        before = job_notice_settings_values(row) if row else None
        if row and cleaned == before:
            return row
        path_changed = before is None or before.get("public_list_path") != cleaned.get("public_list_path")
        eligibility_changed = (
            before is None
            or before.get("public_aggregation_eligible") != cleaned.get("public_aggregation_eligible")
        )
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            if row is None:
                row = SiteJobNoticeSettings(site=site, created_by=actor)
            for field, value in cleaned.items():
                setattr(row, field, value)
            row.updated_by = actor
            row.save()
        invalidate_job_notice_cache(site.pk, include_main=eligibility_changed)
        if path_changed:
            from apps.cms.menu_cache import invalidate_site_menus

            invalidate_site_menus(site.pk)
        return row
