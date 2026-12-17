from __future__ import annotations

from typing import Any

from django.core.exceptions import PermissionDenied, ValidationError

from apps.audit.context import audit_context, current_audit_context
from apps.authorization.access import effective_scope_for_site, organization_ids_in_scope
from apps.authorization.services import permission_granted
from apps.cms.menu_models import CUSTOM_PATH
from apps.organizations.hierarchy_lock import hierarchy_write
from apps.sites.models.course_catalog_settings import (
    COURSE_CATALOG_SETTINGS_FIELDS,
    CourseCatalogAcademicLevel,
    CourseCatalogDirectory,
    CourseCatalogVisibility,
    SiteCourseCatalogSettings,
)
from apps.sites.models.site import Site
from apps.sites.selectors.modules import module_is_available

COURSE_CATALOG_MODULE_CODE = "COURSE_CATALOG"

DEFAULT_COURSE_CATALOG_SETTINGS: dict[str, Any] = {
    "page_size": 20,
    "directory_default": CourseCatalogDirectory.PROGRAMS,
    "public_visibility": CourseCatalogVisibility.PUBLIC,
    "public_list_path": "/academics",
    "public_detail_path": "/academics",
    "permitted_academic_levels": [CourseCatalogAcademicLevel.UNDERGRADUATE, CourseCatalogAcademicLevel.POSTGRADUATE],
    "main_aggregate_enabled": False,
    "public_aggregation_eligible": False,
    "allow_program_without_current_curriculum": False,
}
PAGE_SIZE_MIN = 5
PAGE_SIZE_MAX = 100


def catalog_settings_values(row: SiteCourseCatalogSettings | None) -> dict[str, Any]:
    if row is None:
        return dict(DEFAULT_COURSE_CATALOG_SETTINGS)
    return {field: getattr(row, field) for field in COURSE_CATALOG_SETTINGS_FIELDS}


def get_catalog_settings_payload(row: SiteCourseCatalogSettings | None) -> dict[str, Any]:
    values = catalog_settings_values(row)
    return {
        **values,
        "version": row.version if row else 0,
        "updated_at": row.updated_at.isoformat() if row and row.updated_at else None,
    }


def public_catalog_settings_payload(site: Site) -> dict[str, Any] | None:
    if not module_is_available(site.pk, COURSE_CATALOG_MODULE_CODE):
        return None
    row = getattr(site, "course_catalog_settings", None)
    if row is None:
        try:
            row = SiteCourseCatalogSettings.objects.get(site=site)
        except SiteCourseCatalogSettings.DoesNotExist:
            row = None
    values = catalog_settings_values(row)
    return values if values["public_visibility"] == CourseCatalogVisibility.PUBLIC else None


def normalize_catalog_path(value: str) -> str:
    path = (value or "").strip()
    if not path.startswith("/"):
        path = f"/{path}"
    return path.rstrip("/") or "/"


def validate_course_catalog_settings(payload: dict[str, Any]) -> dict[str, Any]:
    errors: dict[str, list[str]] = {}
    cleaned: dict[str, Any] = {}
    page_size = payload.get("page_size", 20)
    if isinstance(page_size, bool) or not isinstance(page_size, int) or not PAGE_SIZE_MIN <= page_size <= PAGE_SIZE_MAX:
        errors["page_size"] = [f"Must be an integer between {PAGE_SIZE_MIN} and {PAGE_SIZE_MAX}."]
    else:
        cleaned["page_size"] = page_size

    directory = payload.get("directory_default", CourseCatalogDirectory.PROGRAMS)
    if directory not in CourseCatalogDirectory.values:
        errors["directory_default"] = ["Choose PROGRAMS or COURSES."]
    else:
        cleaned["directory_default"] = directory

    visibility = payload.get("public_visibility", CourseCatalogVisibility.PUBLIC)
    if visibility not in CourseCatalogVisibility.values:
        errors["public_visibility"] = ["Choose PUBLIC or PRIVATE."]
    else:
        cleaned["public_visibility"] = visibility

    for field in ("public_list_path", "public_detail_path"):
        raw = payload.get(field, DEFAULT_COURSE_CATALOG_SETTINGS[field])
        if not isinstance(raw, str) or not raw.strip() or not raw.strip().startswith("/"):
            errors[field] = ["Use a lowercase same-site path such as /academics."]
        else:
            path = normalize_catalog_path(raw)
            if path == "/" or not CUSTOM_PATH.match(path):
                errors[field] = ["Use a lowercase same-site path such as /academics."]
            else:
                cleaned[field] = path

    levels = payload.get("permitted_academic_levels", DEFAULT_COURSE_CATALOG_SETTINGS["permitted_academic_levels"])
    if not isinstance(levels, list) or not levels:
        errors["permitted_academic_levels"] = ["Provide at least one permitted academic level."]
    else:
        unknown = sorted(set(levels) - set(CourseCatalogAcademicLevel.values))
        if unknown:
            errors["permitted_academic_levels"] = [f"Unknown academic level(s): {', '.join(str(v) for v in unknown)}."]
        else:
            cleaned["permitted_academic_levels"] = list(dict.fromkeys(levels))

    for field in (
        "main_aggregate_enabled", "public_aggregation_eligible",
        "allow_program_without_current_curriculum",
    ):
        value = payload.get(field, DEFAULT_COURSE_CATALOG_SETTINGS[field])
        if not isinstance(value, bool):
            errors[field] = ["Must be true or false."]
        else:
            cleaned[field] = value
    if errors:
        raise ValidationError(errors)
    return cleaned


def catalog_settings_etag(site_id: int, row: SiteCourseCatalogSettings | None) -> str:
    return f'"site-course-catalog-{site_id}-v{row.version if row else 0}"'


class CatalogSettingsPreconditionRequired(Exception):
    pass


class CatalogSettingsConflict(Exception):
    pass


def _require_site_admin(actor, site: Site) -> None:
    if not actor or not actor.is_authenticated or not actor.is_active or not permission_granted(
        actor, "sites.update", site_id=site.pk,
        organization_id=effective_scope_for_site(site.pk), audit=False,
    ):
        raise PermissionDenied("Site settings permission is required.")


def require_course_catalog_module(site: Site) -> None:
    if not module_is_available(site.pk, COURSE_CATALOG_MODULE_CODE):
        raise PermissionDenied("Course Catalog is not enabled for this Site.")


def resolve_catalog_scope(site: Site) -> dict[str, Any]:
    org_id = site.organization_unit_id
    ids = organization_ids_in_scope(org_id) if org_id else []
    result = {
        "organization_unit_id": org_id,
        "organization_ids": ids,
        "mode": "mapped_organization",
        "aggregation_site_ids": [],
    }
    if not getattr(site, "is_main", False):
        return result
    row = getattr(site, "course_catalog_settings", None)
    if row is None:
        try:
            row = SiteCourseCatalogSettings.objects.get(site=site)
        except SiteCourseCatalogSettings.DoesNotExist:
            row = None
    if not row or not row.main_aggregate_enabled:
        return result
    eligible = SiteCourseCatalogSettings.objects.filter(
        public_aggregation_eligible=True,
        public_visibility=CourseCatalogVisibility.PUBLIC,
    ).exclude(site_id=site.pk).values_list("site_id", flat=True)
    result["mode"] = "main_with_eligible_aggregation"
    result["aggregation_site_ids"] = [
        sid for sid in eligible
        if module_is_available(sid, COURSE_CATALOG_MODULE_CODE)
    ]
    return result


def save_course_catalog_settings(site_id: int, changes: dict[str, Any], *, actor, expected: str | None):
    unsupported = set(changes) - set(COURSE_CATALOG_SETTINGS_FIELDS)
    if unsupported:
        raise ValidationError({"fields": "Unsupported Course Catalog settings fields."})
    with hierarchy_write():
        site = Site.objects.select_for_update().get(pk=site_id)
        _require_site_admin(actor, site)
        require_course_catalog_module(site)
        row = SiteCourseCatalogSettings.objects.select_for_update().filter(site=site).first()
        if not expected:
            raise CatalogSettingsPreconditionRequired()
        if expected != catalog_settings_etag(site.pk, row):
            raise CatalogSettingsConflict()
        cleaned = validate_course_catalog_settings({**catalog_settings_values(row), **changes})
        if row and cleaned == catalog_settings_values(row):
            return row
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            if row is None:
                row = SiteCourseCatalogSettings(site=site, created_by=actor)
            for field, value in cleaned.items():
                setattr(row, field, value)
            row.updated_by = actor
            row.save()
        return row
