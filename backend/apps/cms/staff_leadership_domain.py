"""Validation and lifecycle for Staff leadership assignments."""
from __future__ import annotations

from datetime import date
from typing import Any
from uuid import UUID

from django.core.exceptions import PermissionDenied, ValidationError
from django.db.models import Q
from django.utils import timezone

from apps.audit.context import audit_context, current_audit_context
from apps.audit.writer import record_event
from apps.cms.staff_affiliation_domain import (
    authorized_organization_ids_for_site,
    require_organization_in_site_scope,
)
from apps.cms.staff_leadership_models import (
    DEFAULT_EXCLUSIVE_LEADERSHIP_ROLES,
    StaffLeadershipAssignment,
    StaffLeadershipRole,
)
from apps.cms.staff_profile_domain import require_staff_directory_admin
from apps.cms.staff_profile_models import StaffProfile, StaffProfileStatus
from apps.organizations.hierarchy_lock import hierarchy_write
from apps.sites.models import Site
from apps.sites.staff import resolve_directory_organization_scope


class StaffLeadershipConflict(Exception):
    pass


class StaffLeadershipPreconditionRequired(Exception):
    pass


def staff_leadership_etag(row: StaffLeadershipAssignment) -> str:
    return f'"site-staff-leadership-{row.staff_profile_id}-{row.pk}-v{row.version}"'


def role_label(role: str) -> str:
    try:
        return StaffLeadershipRole(role).label
    except ValueError:
        return role


def default_is_exclusive(role: str) -> bool:
    return role in DEFAULT_EXCLUSIVE_LEADERSHIP_ROLES


def assignment_is_active(row: StaffLeadershipAssignment, *, on: date | None = None) -> bool:
    day = on or timezone.localdate()
    if row.starts_on and row.starts_on > day:
        return False
    if row.ends_on and row.ends_on < day:
        return False
    return True


def active_leadership_q(*, on: date | None = None, prefix: str = "") -> Q:
    day = on or timezone.localdate()
    p = f"{prefix}__" if prefix else ""
    return (
        (Q(**{f"{p}starts_on__isnull": True}) | Q(**{f"{p}starts_on__lte": day}))
        & (Q(**{f"{p}ends_on__isnull": True}) | Q(**{f"{p}ends_on__gte": day}))
    )


def public_active_leadership_q(*, on: date | None = None, prefix: str = "") -> Q:
    p = f"{prefix}__" if prefix else ""
    return Q(**{f"{p}is_public": True}) & active_leadership_q(on=on, prefix=prefix)


def can_manage_leadership(site: Site, row: StaffLeadershipAssignment) -> bool:
    return row.organization_id in authorized_organization_ids_for_site(site)


def _validate_dates(starts_on, ends_on) -> tuple:
    if starts_on in ("",):
        starts_on = None
    if ends_on in ("",):
        ends_on = None
    if starts_on is not None and ends_on is not None and ends_on < starts_on:
        raise ValidationError({"ends_on": ["End date must be on or after the start date."]})
    return starts_on, ends_on


def _range_bounds(starts_on: date | None, ends_on: date | None) -> tuple[date, date]:
    return starts_on or date.min, ends_on or date.max


def date_ranges_overlap(
    a_start: date | None,
    a_end: date | None,
    b_start: date | None,
    b_end: date | None,
) -> bool:
    a0, a1 = _range_bounds(a_start, a_end)
    b0, b1 = _range_bounds(b_start, b_end)
    return a0 <= b1 and b0 <= a1


def _enforce_exclusive(row: StaffLeadershipAssignment) -> None:
    if not row.is_exclusive:
        return
    if row.organization_id is None or not row.role:
        return
    candidates = (
        StaffLeadershipAssignment.objects.filter(
            organization_id=row.organization_id,
            role=row.role,
            is_exclusive=True,
        )
        .exclude(pk=row.pk)
        .only("id", "starts_on", "ends_on", "staff_profile_id")
    )
    for other in candidates:
        if date_ranges_overlap(row.starts_on, row.ends_on, other.starts_on, other.ends_on):
            raise ValidationError({
                "role": [
                    "This exclusive leadership role already has an overlapping assignment "
                    "for the selected Organization.",
                ],
            })


def validate_staff_leadership(row: StaffLeadershipAssignment, *, site: Site | None = None) -> None:
    row.role_title = (row.role_title or "").strip()
    row.starts_on, row.ends_on = _validate_dates(row.starts_on, row.ends_on)
    if row.role not in StaffLeadershipRole.values:
        raise ValidationError({"role": ["Unsupported leadership role."]})
    if not row.role_title:
        row.role_title = role_label(row.role)
    if row.organization_id is None:
        raise ValidationError({"organization": ["Organization is required."]})
    if site is not None:
        require_organization_in_site_scope(site, row.organization_id)
    _enforce_exclusive(row)


def _snapshot(row: StaffLeadershipAssignment) -> dict[str, Any]:
    return {
        "id": str(row.pk),
        "staff_profile": str(row.staff_profile_id),
        "organization": row.organization_id,
        "role": row.role,
        "role_title": row.role_title,
        "starts_on": row.starts_on.isoformat() if row.starts_on else None,
        "ends_on": row.ends_on.isoformat() if row.ends_on else None,
        "is_public": row.is_public,
        "is_exclusive": row.is_exclusive,
        "sort_order": row.sort_order,
        "version": row.version,
    }


def _assign(row: StaffLeadershipAssignment, payload: dict, *, site: Site) -> None:
    if "organization" in payload:
        org_id = payload["organization"]
        if org_id in (None, ""):
            raise ValidationError({"organization": ["Organization is required."]})
        require_organization_in_site_scope(site, int(org_id))
        row.organization_id = int(org_id)
    if "role" in payload:
        row.role = payload["role"] or StaffLeadershipRole.OTHER
        if "is_exclusive" not in payload and row._state.adding:
            row.is_exclusive = default_is_exclusive(row.role)
    if "role_title" in payload:
        row.role_title = payload.get("role_title") or ""
    if "starts_on" in payload:
        row.starts_on = payload["starts_on"]
    if "ends_on" in payload:
        row.ends_on = payload["ends_on"]
    if "is_public" in payload:
        row.is_public = bool(payload["is_public"])
    if "is_exclusive" in payload:
        row.is_exclusive = bool(payload["is_exclusive"])
    if "sort_order" in payload and payload["sort_order"] is not None:
        row.sort_order = int(payload["sort_order"])


def serialize_staff_leadership(row: StaffLeadershipAssignment, *, public: bool = False) -> dict[str, Any]:
    payload = {
        "id": row.pk,
        "staff_profile": row.staff_profile_id,
        "organization": row.organization_id,
        "organization_name": getattr(row.organization, "name", None),
        "organization_code": getattr(row.organization, "code", None),
        "role": row.role,
        "role_title": row.role_title or role_label(row.role),
        "starts_on": row.starts_on,
        "ends_on": row.ends_on,
        "is_public": row.is_public,
        "is_exclusive": row.is_exclusive,
        "sort_order": row.sort_order,
    }
    if not public:
        payload.update({
            "version": row.version,
            "created_at": row.created_at,
            "updated_at": row.updated_at,
            "can_manage": True,
        })
    return payload


def leadership_for_profile(profile: StaffProfile):
    return (
        StaffLeadershipAssignment.objects.filter(staff_profile=profile)
        .select_related("organization")
        .order_by("sort_order", "role", "id")
    )


def create_staff_leadership(site: Site, profile: StaffProfile, payload: dict, *, actor) -> StaffLeadershipAssignment:
    require_staff_directory_admin(actor, site)
    with hierarchy_write():
        row = StaffLeadershipAssignment(staff_profile=profile, created_by=actor, updated_by=actor)
        if "is_exclusive" not in payload and "role" in payload:
            row.is_exclusive = default_is_exclusive(payload.get("role") or StaffLeadershipRole.OTHER)
        elif "is_exclusive" not in payload:
            row.is_exclusive = default_is_exclusive(StaffLeadershipRole.OTHER)
        _assign(row, payload, site=site)
        if row.organization_id is None:
            raise ValidationError({"organization": ["Organization is required."]})
        validate_staff_leadership(row, site=site)
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            row.save()
            record_event(
                action="STAFF_LEADERSHIP_CREATED",
                entity_type="cms.staff_leadership_assignment",
                entity_id=str(row.pk),
                before=None,
                after=_snapshot(row),
                changed_fields=sorted(_snapshot(row)),
            )
        return row


def update_staff_leadership(
    site: Site,
    row: StaffLeadershipAssignment,
    payload: dict,
    *,
    actor,
    expected: str | None,
) -> StaffLeadershipAssignment:
    require_staff_directory_admin(actor, site)
    if not can_manage_leadership(site, row):
        raise PermissionDenied("This leadership assignment is outside the Site's Organization scope.")
    if not expected:
        raise StaffLeadershipPreconditionRequired()
    if expected != staff_leadership_etag(row):
        raise StaffLeadershipConflict()
    before = _snapshot(row)
    with hierarchy_write():
        _assign(row, payload, site=site)
        row.updated_by = actor
        validate_staff_leadership(row, site=site)
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            row.save()
            after = _snapshot(row)
            changed = sorted(key for key in after if before.get(key) != after.get(key))
            record_event(
                action="STAFF_LEADERSHIP_UPDATED",
                entity_type="cms.staff_leadership_assignment",
                entity_id=str(row.pk),
                before=before,
                after=after,
                changed_fields=changed,
            )
        return row


def delete_staff_leadership(
    site: Site,
    row: StaffLeadershipAssignment,
    *,
    actor,
    expected: str | None,
) -> None:
    require_staff_directory_admin(actor, site)
    if not can_manage_leadership(site, row):
        raise PermissionDenied("This leadership assignment is outside the Site's Organization scope.")
    if not expected:
        raise StaffLeadershipPreconditionRequired()
    if expected != staff_leadership_etag(row):
        raise StaffLeadershipConflict()
    before = _snapshot(row)
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            row.delete()
            record_event(
                action="STAFF_LEADERSHIP_DELETED",
                entity_type="cms.staff_leadership_assignment",
                entity_id=before["id"],
                before=before,
                after=None,
                changed_fields=sorted(before),
            )


def parse_leadership_id(value) -> UUID:
    try:
        return value if isinstance(value, UUID) else UUID(str(value))
    except (TypeError, ValueError, AttributeError) as error:
        raise ValidationError({"id": ["Invalid leadership assignment id."]}) from error


def public_leadership_queryset(site: Site, *, organization_id: int | None = None, on: date | None = None):
    """Eligible public leadership for the Host Site.

    Requires: module activation (caller), public active assignment, published profile,
    Organization in Site scope, and a publicly eligible canonical profile (affiliation).
    """
    from apps.cms.staff_affiliation_domain import profiles_public_for_site

    scope = resolve_directory_organization_scope(site)
    org_ids = list(scope.get("organization_ids") or [])
    if not org_ids:
        return StaffLeadershipAssignment.objects.none()
    if organization_id is not None:
        if organization_id not in org_ids:
            return StaffLeadershipAssignment.objects.none()
        org_ids = [organization_id]

    eligible_profile_ids = profiles_public_for_site(site).values_list("pk", flat=True)
    return (
        StaffLeadershipAssignment.objects.filter(
            organization_id__in=org_ids,
            staff_profile_id__in=eligible_profile_ids,
            staff_profile__status=StaffProfileStatus.PUBLISHED,
        )
        .filter(public_active_leadership_q(on=on))
        .select_related("organization", "staff_profile", "staff_profile__photo_asset", "staff_profile__home_site")
        .order_by("sort_order", "role", "id")
    )


def serialize_public_leadership(row: StaffLeadershipAssignment, *, site: Site) -> dict[str, Any]:
    from apps.cms.api.staff_profiles import _photo_url
    from apps.cms.staff_profile_domain import contact_is_public

    profile = row.staff_profile
    photo_url = None
    if contact_is_public(profile, "photo") and profile.photo_asset_id:
        photo_url = _photo_url(profile, public=True)
    return {
        "id": row.pk,
        "role": row.role,
        "role_title": row.role_title or role_label(row.role),
        "organization": row.organization_id,
        "organization_name": getattr(row.organization, "name", None),
        "organization_code": getattr(row.organization, "code", None),
        "sort_order": row.sort_order,
        "starts_on": row.starts_on,
        "ends_on": row.ends_on,
        "staff_profile": {
            "id": profile.pk,
            "slug": profile.slug,
            "display_name": profile.display_name or profile.full_name,
            "professional_title": profile.professional_title,
            "photo_url": photo_url,
            "photo_alt_text": profile.photo_alt_text if photo_url else "",
            "profile_path": f"/staff/{profile.slug}",
        },
    }
