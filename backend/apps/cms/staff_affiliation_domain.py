"""Validation and lifecycle for Staff Organization affiliations."""
from __future__ import annotations

from datetime import date
from typing import Any
from uuid import UUID

from django.core.exceptions import PermissionDenied, ValidationError
from django.db.models import Q
from django.utils import timezone

from apps.audit.context import audit_context, current_audit_context
from apps.audit.writer import record_event
from apps.cms.staff_affiliation_models import (
    StaffAffiliation,
    StaffAffiliationType,
    StaffAffiliationVisibility,
)
from apps.cms.staff_profile_domain import require_staff_directory_admin
from apps.cms.staff_profile_models import StaffProfile, StaffProfileStatus
from apps.organizations.hierarchy_lock import hierarchy_write
from apps.organizations.models import OrganizationUnit
from apps.sites.models import Site
from apps.sites.staff import resolve_directory_organization_scope


class StaffAffiliationConflict(Exception):
    pass


class StaffAffiliationPreconditionRequired(Exception):
    pass


def staff_affiliation_etag(row: StaffAffiliation) -> str:
    return f'"site-staff-affiliation-{row.staff_profile_id}-{row.pk}-v{row.version}"'


def affiliation_is_active(row: StaffAffiliation, *, on: date | None = None) -> bool:
    day = on or timezone.localdate()
    if row.starts_on and row.starts_on > day:
        return False
    if row.ends_on and row.ends_on < day:
        return False
    return True


def affiliation_is_publicly_active(row: StaffAffiliation, *, on: date | None = None) -> bool:
    return (
        row.visibility == StaffAffiliationVisibility.PUBLIC
        and affiliation_is_active(row, on=on)
    )


def active_affiliation_q(*, on: date | None = None, prefix: str = "") -> Q:
    day = on or timezone.localdate()
    p = f"{prefix}__" if prefix else ""
    return (
        (Q(**{f"{p}starts_on__isnull": True}) | Q(**{f"{p}starts_on__lte": day}))
        & (Q(**{f"{p}ends_on__isnull": True}) | Q(**{f"{p}ends_on__gte": day}))
    )


def public_active_affiliation_q(*, on: date | None = None, prefix: str = "") -> Q:
    p = f"{prefix}__" if prefix else ""
    return Q(**{f"{p}visibility": StaffAffiliationVisibility.PUBLIC}) & active_affiliation_q(
        on=on, prefix=prefix,
    )


def authorized_organization_ids_for_site(site: Site) -> set[int]:
    scope = resolve_directory_organization_scope(site)
    return set(scope.get("organization_ids") or [])


def require_organization_in_site_scope(site: Site, organization_id: int) -> OrganizationUnit:
    allowed = authorized_organization_ids_for_site(site)
    if organization_id not in allowed:
        raise ValidationError({
            "organization": ["Choose an Organization within this Site's authorized scope."],
        })
    org = OrganizationUnit.objects.filter(pk=organization_id).first()
    if org is None:
        raise ValidationError({"organization": ["Organization not found."]})
    if org.status == OrganizationUnit.Status.ARCHIVED:
        raise ValidationError({"organization": ["Archived Organizations cannot receive affiliations."]})
    return org


def can_manage_affiliation(site: Site, row: StaffAffiliation) -> bool:
    """Site Admin may manage affiliations whose Organization is in Site scope."""
    return row.organization_id in authorized_organization_ids_for_site(site)


def _validate_dates(starts_on, ends_on) -> tuple:
    if starts_on in ("",):
        starts_on = None
    if ends_on in ("",):
        ends_on = None
    if starts_on is not None and ends_on is not None and ends_on < starts_on:
        raise ValidationError({"ends_on": ["End date must be on or after the start date."]})
    return starts_on, ends_on


def _enforce_primary(profile: StaffProfile, row: StaffAffiliation) -> None:
    if not row.is_primary:
        return
    if not affiliation_is_active(row):
        raise ValidationError({
            "is_primary": ["Only an active affiliation may be marked primary."],
        })
    conflict = (
        StaffAffiliation.objects.filter(staff_profile=profile, is_primary=True)
        .exclude(pk=row.pk)
        .filter(active_affiliation_q())
        .first()
    )
    if conflict is not None:
        raise ValidationError({
            "is_primary": [
                "Only one active primary affiliation is allowed per Staff profile.",
            ],
        })


def validate_staff_affiliation(row: StaffAffiliation, *, site: Site | None = None) -> None:
    row.position = (row.position or "").strip()
    row.rank = (row.rank or "").strip()
    row.starts_on, row.ends_on = _validate_dates(row.starts_on, row.ends_on)
    if row.affiliation_type not in StaffAffiliationType.values:
        raise ValidationError({"affiliation_type": ["Unsupported affiliation type."]})
    if row.visibility not in StaffAffiliationVisibility.values:
        raise ValidationError({"visibility": ["Unsupported affiliation visibility."]})
    if row.organization_id is None:
        raise ValidationError({"organization": ["Organization is required."]})
    if site is not None:
        require_organization_in_site_scope(site, row.organization_id)
    _enforce_primary(row.staff_profile, row)


def _snapshot(row: StaffAffiliation) -> dict[str, Any]:
    return {
        "id": str(row.pk),
        "staff_profile": str(row.staff_profile_id),
        "organization": row.organization_id,
        "is_primary": row.is_primary,
        "position": row.position,
        "rank": row.rank,
        "affiliation_type": row.affiliation_type,
        "starts_on": row.starts_on.isoformat() if row.starts_on else None,
        "ends_on": row.ends_on.isoformat() if row.ends_on else None,
        "visibility": row.visibility,
        "sort_order": row.sort_order,
        "version": row.version,
    }


def _assign(row: StaffAffiliation, payload: dict, *, site: Site) -> None:
    if "organization" in payload:
        org_id = payload["organization"]
        if org_id in (None, ""):
            raise ValidationError({"organization": ["Organization is required."]})
        require_organization_in_site_scope(site, int(org_id))
        row.organization_id = int(org_id)
    if "is_primary" in payload:
        row.is_primary = bool(payload["is_primary"])
    if "position" in payload:
        row.position = payload.get("position") or ""
    if "rank" in payload:
        row.rank = payload.get("rank") or ""
    if "affiliation_type" in payload:
        row.affiliation_type = payload["affiliation_type"] or StaffAffiliationType.OTHER
    if "starts_on" in payload:
        row.starts_on = payload["starts_on"]
    if "ends_on" in payload:
        row.ends_on = payload["ends_on"]
    if "visibility" in payload:
        row.visibility = payload["visibility"] or StaffAffiliationVisibility.PUBLIC
    if "sort_order" in payload and payload["sort_order"] is not None:
        row.sort_order = int(payload["sort_order"])


def serialize_staff_affiliation(row: StaffAffiliation, *, public: bool = False) -> dict[str, Any]:
    payload = {
        "id": row.pk,
        "staff_profile": row.staff_profile_id,
        "organization": row.organization_id,
        "organization_name": getattr(row.organization, "name", None),
        "organization_code": getattr(row.organization, "code", None),
        "is_primary": row.is_primary,
        "position": row.position,
        "rank": row.rank,
        "affiliation_type": row.affiliation_type,
        "starts_on": row.starts_on,
        "ends_on": row.ends_on,
        "visibility": row.visibility,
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


def affiliations_for_profile(profile: StaffProfile):
    return StaffAffiliation.objects.filter(staff_profile=profile).select_related("organization").order_by(
        "-is_primary", "sort_order", "id",
    )


def public_affiliations_for_profile(profile: StaffProfile, *, site: Site | None = None):
    rows = affiliations_for_profile(profile).filter(public_active_affiliation_q())
    if site is not None:
        allowed = authorized_organization_ids_for_site(site)
        rows = rows.filter(organization_id__in=allowed)
    return rows


def profiles_public_for_site(site: Site):
    """Published profiles with an active public affiliation in Site organization scope.

    Deduplicates by StaffProfile primary key (University Main multi-affiliation safe).
    """
    scope = resolve_directory_organization_scope(site)
    org_ids = list(scope.get("organization_ids") or [])
    if not org_ids:
        return StaffProfile.objects.none()
    return (
        StaffProfile.objects.filter(status=StaffProfileStatus.PUBLISHED)
        .filter(affiliations__organization_id__in=org_ids)
        .filter(public_active_affiliation_q(prefix="affiliations"))
        .select_related("home_site", "steward_organization", "photo_asset")
        .distinct()
    )


def create_staff_affiliation(site: Site, profile: StaffProfile, payload: dict, *, actor) -> StaffAffiliation:
    require_staff_directory_admin(actor, site)
    with hierarchy_write():
        row = StaffAffiliation(staff_profile=profile, created_by=actor, updated_by=actor)
        _assign(row, payload, site=site)
        if row.organization_id is None:
            raise ValidationError({"organization": ["Organization is required."]})
        # Duplicate assignment (same profile + org)
        if StaffAffiliation.objects.filter(
            staff_profile=profile, organization_id=row.organization_id,
        ).exists():
            raise ValidationError({
                "organization": ["This Staff profile already has an affiliation with that Organization."],
            })
        validate_staff_affiliation(row, site=site)
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            row.save()
            record_event(
                action="STAFF_AFFILIATION_CREATED",
                entity_type="cms.staff_affiliation",
                entity_id=str(row.pk),
                before=None,
                after=_snapshot(row),
                changed_fields=sorted(_snapshot(row)),
            )
        return row


def update_staff_affiliation(
    site: Site,
    row: StaffAffiliation,
    payload: dict,
    *,
    actor,
    expected: str | None,
) -> StaffAffiliation:
    require_staff_directory_admin(actor, site)
    if not can_manage_affiliation(site, row):
        raise PermissionDenied("This affiliation is outside the Site's Organization scope.")
    if not expected:
        raise StaffAffiliationPreconditionRequired()
    if expected != staff_affiliation_etag(row):
        raise StaffAffiliationConflict()
    # Organization reassignment must stay in scope and not collide.
    target_org = payload.get("organization", row.organization_id)
    if target_org not in (None, "") and int(target_org) != row.organization_id:
        if StaffAffiliation.objects.filter(
            staff_profile_id=row.staff_profile_id, organization_id=int(target_org),
        ).exclude(pk=row.pk).exists():
            raise ValidationError({
                "organization": ["This Staff profile already has an affiliation with that Organization."],
            })
    before = _snapshot(row)
    with hierarchy_write():
        _assign(row, payload, site=site)
        row.updated_by = actor
        validate_staff_affiliation(row, site=site)
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            row.save()
            after = _snapshot(row)
            changed = sorted(key for key in after if before.get(key) != after.get(key))
            record_event(
                action="STAFF_AFFILIATION_UPDATED",
                entity_type="cms.staff_affiliation",
                entity_id=str(row.pk),
                before=before,
                after=after,
                changed_fields=changed,
            )
        return row


def end_staff_affiliation(
    site: Site,
    row: StaffAffiliation,
    *,
    actor,
    expected: str | None,
    ends_on: date | None = None,
) -> StaffAffiliation:
    """End an affiliation without deleting the Staff profile or other affiliations."""
    require_staff_directory_admin(actor, site)
    if not can_manage_affiliation(site, row):
        raise PermissionDenied("This affiliation is outside the Site's Organization scope.")
    if not expected:
        raise StaffAffiliationPreconditionRequired()
    if expected != staff_affiliation_etag(row):
        raise StaffAffiliationConflict()
    day = ends_on or timezone.localdate()
    return update_staff_affiliation(
        site,
        row,
        {"ends_on": day, "is_primary": False},
        actor=actor,
        expected=expected,
    )


def delete_staff_affiliation(
    site: Site,
    row: StaffAffiliation,
    *,
    actor,
    expected: str | None,
) -> None:
    """Remove an affiliation row. Does not delete the Staff profile or siblings."""
    require_staff_directory_admin(actor, site)
    if not can_manage_affiliation(site, row):
        raise PermissionDenied("This affiliation is outside the Site's Organization scope.")
    if not expected:
        raise StaffAffiliationPreconditionRequired()
    if expected != staff_affiliation_etag(row):
        raise StaffAffiliationConflict()
    before = _snapshot(row)
    profile_id = row.staff_profile_id
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            row.delete()
            record_event(
                action="STAFF_AFFILIATION_DELETED",
                entity_type="cms.staff_affiliation",
                entity_id=before["id"],
                before=before,
                after=None,
                changed_fields=sorted(before),
            )
    # Ensure profile still exists (AC08).
    if not StaffProfile.objects.filter(pk=profile_id).exists():
        raise ValidationError({"staff_profile": ["Staff profile was unexpectedly removed."]})


def parse_affiliation_id(value) -> UUID:
    try:
        return value if isinstance(value, UUID) else UUID(str(value))
    except (TypeError, ValueError, AttributeError) as error:
        raise ValidationError({"id": ["Invalid affiliation id."]}) from error
