"""Public Staff Directory search, filter, sort and facet helpers."""
from __future__ import annotations

from typing import Any

from django.db.models import Prefetch, Q

from apps.cms.staff_affiliation_domain import (
    authorized_organization_ids_for_site,
    profiles_public_for_site,
    public_active_affiliation_q,
)
from apps.cms.staff_affiliation_models import StaffAffiliation
from apps.cms.staff_profile_models import StaffProfileCategory
from apps.cms.staff_research_models import StaffProfileKeyword
from apps.organizations.models import OrganizationUnit
from apps.sites.models import Site
from apps.sites.models.staff_directory_settings import StaffDirectorySort
from apps.sites.staff import (
    DEFAULT_STAFF_DIRECTORY_SETTINGS,
    public_staff_directory_settings_payload,
    resolve_directory_organization_scope,
)

# Query keys that must never widen Host Site scope (ignored if supplied).
SCOPE_OVERRIDE_PARAMS = frozenset({
    "site", "site_id", "site_pk", "organization_ids", "organization_unit_id",
    "aggregation_site_ids", "home_site", "home_site_id",
})

COLLEGE_TYPE_CODES = frozenset({"COLLEGE", "SCHOOL"})
DEPARTMENT_TYPE_CODES = frozenset({"DEPARTMENT", "FACULTY_DEPARTMENT"})


def directory_settings_for_site(site: Site) -> dict[str, Any]:
    payload = public_staff_directory_settings_payload(site)
    return payload or dict(DEFAULT_STAFF_DIRECTORY_SETTINGS)


def _parse_org_id(raw: str | None) -> int | None:
    if raw is None or raw == "":
        return None
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return None
    return value if value > 0 else None


def org_filter_within_scope(site: Site, raw: str | None) -> int | None:
    """Return an organization id only when it is inside the Host Site scope."""
    org_id = _parse_org_id(raw)
    if org_id is None:
        return None
    allowed = authorized_organization_ids_for_site(site)
    return org_id if org_id in allowed else None


def apply_public_staff_filters(site: Site, queryset, params) -> Any:
    """Apply search/sort/filters. Scope is always Host Site; override params ignored."""
    search = (params.get("search") or params.get("q") or "").strip()
    category = (params.get("category") or "").strip()
    rank = (params.get("rank") or "").strip()
    specialization = (params.get("specialization") or params.get("keyword") or "").strip()
    college_id = org_filter_within_scope(site, params.get("college"))
    department_id = org_filter_within_scope(site, params.get("department"))
    organization_id = org_filter_within_scope(site, params.get("organization"))
    allowed = authorized_organization_ids_for_site(site)

    if category and category in StaffProfileCategory.values:
        queryset = queryset.filter(category=category)
    elif category:
        return queryset.none()

    if college_id is not None:
        college_org_ids = _descendant_ids_including_self(college_id) & allowed
        if not college_org_ids:
            return queryset.none()
        queryset = queryset.filter(affiliations__organization_id__in=college_org_ids)

    if department_id is not None:
        queryset = queryset.filter(affiliations__organization_id=department_id)

    if organization_id is not None and organization_id not in {department_id, college_id}:
        queryset = queryset.filter(affiliations__organization_id=organization_id)

    if rank:
        queryset = queryset.filter(
            affiliations__organization_id__in=allowed,
            affiliations__rank__iexact=rank,
        ).filter(public_active_affiliation_q(prefix="affiliations"))

    if specialization:
        queryset = queryset.filter(
            Q(keyword_links__keyword__label__iexact=specialization)
            | Q(keyword_links__keyword__normalized=specialization.casefold())
        )

    if search:
        queryset = queryset.filter(
            Q(full_name__icontains=search)
            | Q(display_name__icontains=search)
            | Q(professional_title__icontains=search)
            | Q(slug__icontains=search)
            | Q(
                affiliations__organization_id__in=allowed,
                affiliations__position__icontains=search,
            )
            | Q(
                affiliations__organization_id__in=allowed,
                affiliations__rank__icontains=search,
            )
            | Q(
                affiliations__organization_id__in=allowed,
                affiliations__organization__name__icontains=search,
            )
            | Q(keyword_links__keyword__label__icontains=search)
        )

    return queryset.distinct()


def _descendant_ids_including_self(org_id: int) -> set[int]:
    from apps.authorization.access import organization_ids_in_scope
    return set(organization_ids_in_scope(org_id) or [])


def apply_public_staff_sort(queryset, *, sort: str):
    if sort == StaffDirectorySort.NAME_DESC:
        return queryset.order_by("-full_name", "-id")
    if sort == StaffDirectorySort.TITLE_ASC:
        return queryset.order_by("professional_title", "full_name", "id")
    if sort == StaffDirectorySort.DEPARTMENT_ASC:
        return queryset.order_by(
            "affiliations__organization__name", "full_name", "id",
        ).distinct()
    return queryset.order_by("full_name", "id")


def prefetch_public_staff(queryset, *, site: Site):
    allowed = authorized_organization_ids_for_site(site)
    affiliation_qs = (
        StaffAffiliation.objects.filter(public_active_affiliation_q())
        .filter(organization_id__in=allowed)
        .select_related("organization")
        .order_by("-is_primary", "sort_order", "id")
    )
    keyword_qs = StaffProfileKeyword.objects.select_related("keyword").order_by("sort_order", "id")
    return queryset.select_related(
        "home_site", "steward_organization", "photo_asset",
    ).prefetch_related(
        Prefetch("affiliations", queryset=affiliation_qs),
        Prefetch("keyword_links", queryset=keyword_qs),
    )


def public_staff_directory_queryset(site: Site, params) -> Any:
    settings_values = directory_settings_for_site(site)
    sort = (params.get("sort") or "").strip() or settings_values.get("default_sort") or StaffDirectorySort.NAME_ASC
    if sort not in StaffDirectorySort.values:
        sort = StaffDirectorySort.NAME_ASC
    rows = profiles_public_for_site(site)
    rows = apply_public_staff_filters(site, rows, params)
    rows = apply_public_staff_sort(rows, sort=sort)
    return prefetch_public_staff(rows, site=site)


def public_staff_filter_facets(site: Site) -> dict[str, Any]:
    """Allowed filter choices for the Host Site scope (never client-widened)."""
    scope = resolve_directory_organization_scope(site)
    org_ids = list(scope.get("organization_ids") or [])
    orgs = (
        OrganizationUnit.objects.filter(pk__in=org_ids)
        .select_related("organization_type")
        .order_by("name", "id")
        if org_ids
        else OrganizationUnit.objects.none()
    )
    colleges = []
    departments = []
    for org in orgs:
        item = {"id": org.pk, "name": org.name, "code": org.code}
        type_code = getattr(getattr(org, "organization_type", None), "code", "") or ""
        if type_code in COLLEGE_TYPE_CODES:
            colleges.append(item)
        elif type_code in DEPARTMENT_TYPE_CODES:
            departments.append(item)
    ranks = list(
        StaffAffiliation.objects.filter(
            organization_id__in=org_ids,
        )
        .filter(public_active_affiliation_q())
        .exclude(rank="")
        .order_by("rank")
        .values_list("rank", flat=True)
        .distinct()[:100]
    ) if org_ids else []
    specializations = list(
        StaffProfileKeyword.objects.filter(
            staff_profile__status="PUBLISHED",
            staff_profile__affiliations__organization_id__in=org_ids,
        )
        .filter(public_active_affiliation_q(prefix="staff_profile__affiliations"))
        .order_by("keyword__label")
        .values_list("keyword__label", flat=True)
        .distinct()[:100]
    ) if org_ids else []
    return {
        "categories": [{"value": value, "label": label} for value, label in StaffProfileCategory.choices],
        "colleges": colleges,
        "departments": departments,
        "ranks": [{"value": rank, "label": rank} for rank in ranks],
        "specializations": [{"value": label, "label": label} for label in specializations],
        "sorts": [{"value": value, "label": label} for value, label in StaffDirectorySort.choices],
        "scope_mode": scope.get("mode"),
    }


def default_page_size_for_site(site: Site) -> int:
    settings_values = directory_settings_for_site(site)
    try:
        return int(settings_values.get("page_size") or 20)
    except (TypeError, ValueError):
        return 20
