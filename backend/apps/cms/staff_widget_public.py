"""Host-scoped staff and leadership payloads for approved Loop Grid widgets."""
from __future__ import annotations

from typing import Any
from uuid import UUID

from django.core.exceptions import ValidationError
from rest_framework.exceptions import NotFound

from apps.cms.api.staff_profiles import serialize_public_staff_profile
from apps.cms.staff_directory_public import (
    org_filter_within_scope,
    public_staff_directory_queryset,
)
from apps.cms.staff_leadership_domain import (
    public_leadership_queryset,
    serialize_public_leadership,
)
from apps.cms.staff_leadership_models import StaffLeadershipRole
from apps.cms.staff_profile_models import StaffProfileCategory
from apps.sites.models import Site
from apps.sites.models.staff_directory_settings import StaffDirectorySort
from apps.sites.selectors.modules import module_is_available
from apps.sites.staff import STAFF_DIRECTORY_MODULE_CODE


def _parse_profile_ids(raw: str | None) -> list[UUID]:
    if not raw:
        return []
    values: list[UUID] = []
    seen: set[UUID] = set()
    for part in str(raw).split(","):
        token = part.strip()
        if not token:
            continue
        try:
            identifier = UUID(token)
        except (TypeError, ValueError, AttributeError) as error:
            raise ValidationError({"profile_ids": ["Use valid Staff profile UUIDs."]}) from error
        if identifier in seen:
            continue
        seen.add(identifier)
        values.append(identifier)
        if len(values) > 20:
            raise ValidationError({"profile_ids": ["Select at most 20 Staff profiles."]})
    return values


def validate_staff_widget_params(parameters: dict[str, Any]) -> dict[str, Any]:
    category = (parameters.get("category") or "").strip()
    if category and category not in StaffProfileCategory.values:
        raise ValidationError({"category": ["Choose a supported Staff category."]})
    role = (parameters.get("role") or "").strip()
    if role and role not in StaffLeadershipRole.values:
        raise ValidationError({"role": ["Choose a supported leadership role."]})
    sort = (parameters.get("sort") or "").strip()
    if sort and sort not in StaffDirectorySort.values:
        raise ValidationError({"sort": ["Choose a supported Staff sort order."]})
    organization = parameters.get("organization")
    if organization not in (None, ""):
        try:
            organization = int(organization)
        except (TypeError, ValueError) as error:
            raise ValidationError({"organization": ["Organization must be a positive integer."]}) from error
        if organization < 1:
            raise ValidationError({"organization": ["Organization must be a positive integer."]})
    else:
        organization = None
    profile_ids = _parse_profile_ids(parameters.get("profile_ids"))
    return {
        "category": category or None,
        "role": role or None,
        "sort": sort or None,
        "organization": organization,
        "profile_ids": profile_ids,
    }


def staff_widget_results(site: Site, parameters: dict[str, Any]) -> dict[str, Any]:
    if not module_is_available(site.pk, STAFF_DIRECTORY_MODULE_CODE):
        raise NotFound()
    filters = validate_staff_widget_params(parameters)
    limit = min(int(parameters.get("limit") or 12), 20)
    query = {
        "category": filters["category"] or "",
        "organization": str(filters["organization"]) if filters["organization"] else "",
        "sort": filters["sort"] or "",
    }
    # Reject out-of-scope organization ids with an empty result (no widening).
    if filters["organization"] is not None:
        scoped = org_filter_within_scope(site, str(filters["organization"]))
        if scoped is None:
            return {"site": site.pk, "source": "staff", "results": []}
        query["organization"] = str(scoped)

    rows = public_staff_directory_queryset(site, query, apply_letter=False)
    if filters["profile_ids"]:
        rows = rows.filter(pk__in=filters["profile_ids"])
        order = {str(pk): index for index, pk in enumerate(filters["profile_ids"])}
        selected = list(rows[:20])
        selected.sort(key=lambda row: order.get(str(row.pk), 10_000))
        rows = selected[:limit]
    else:
        rows = list(rows[:limit])

    results = []
    for profile in rows:
        payload = serialize_public_staff_profile(profile, site=site)
        results.append({
            "id": str(payload["id"]),
            "site": site.pk,
            "slug": payload["slug"],
            "display_name": payload.get("display_name") or payload.get("full_name"),
            "professional_title": payload.get("professional_title") or "",
            "photo_url": payload.get("photo_url"),
            "photo_alt_text": payload.get("photo_alt_text") or "",
            "href": f"/staff/{payload['slug']}",
            "affiliations": payload.get("affiliations") or [],
        })
    return {"site": site.pk, "source": "staff", "results": results}


def leadership_widget_results(site: Site, parameters: dict[str, Any]) -> dict[str, Any]:
    if not module_is_available(site.pk, STAFF_DIRECTORY_MODULE_CODE):
        raise NotFound()
    filters = validate_staff_widget_params(parameters)
    limit = min(int(parameters.get("limit") or 12), 20)
    organization_id = None
    if filters["organization"] is not None:
        organization_id = org_filter_within_scope(site, str(filters["organization"]))
        if organization_id is None:
            return {"site": site.pk, "source": "leadership", "results": []}
    rows = public_leadership_queryset(site, organization_id=organization_id)
    if filters["role"]:
        rows = rows.filter(role=filters["role"])
    if filters["profile_ids"]:
        rows = rows.filter(staff_profile_id__in=filters["profile_ids"])
    cleaned = []
    for row in rows[:limit]:
        payload = serialize_public_leadership(row, site=site)
        person = payload["staff_profile"]
        cleaned.append({
            "id": str(payload["id"]),
            "site": site.pk,
            "role": payload["role"],
            "role_title": payload["role_title"],
            "organization": payload["organization"],
            "organization_name": payload.get("organization_name"),
            "display_name": person["display_name"],
            "professional_title": person.get("professional_title") or "",
            "photo_url": person.get("photo_url"),
            "photo_alt_text": person.get("photo_alt_text") or "",
            "slug": person["slug"],
            "href": person["profile_path"],
        })
    return {"site": site.pk, "source": "leadership", "results": cleaned}
