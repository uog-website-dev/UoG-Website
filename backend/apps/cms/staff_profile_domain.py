"""Validation, stewardship and lifecycle helpers for canonical Staff profiles."""
from __future__ import annotations

from typing import Any

from django.core.exceptions import PermissionDenied, ValidationError
from django.db.models import Q
from django.utils import timezone
from django.utils.text import slugify

from apps.audit.context import audit_context, current_audit_context
from apps.audit.writer import record_event
from apps.authorization.access import effective_scope_for_site, organization_ids_in_scope
from apps.authorization.services import permission_granted
from apps.cms.staff_profile_models import (
    CANONICAL_STAFF_PROFILE_FIELDS,
    StaffProfile,
    StaffProfileCategory,
    StaffProfileStatus,
)
from apps.organizations.hierarchy_lock import hierarchy_write
from apps.sites.models import Site
from apps.sites.selectors.modules import module_is_available
from apps.sites.staff import STAFF_DIRECTORY_MODULE_CODE, resolve_directory_organization_scope


class StaffProfileConflict(Exception):
    pass


class StaffProfilePreconditionRequired(Exception):
    pass


def require_staff_directory_admin(actor, site: Site) -> None:
    if (
        not actor
        or not actor.is_authenticated
        or not actor.is_active
        or not permission_granted(
            actor,
            "sites.update",
            site_id=site.pk,
            organization_id=effective_scope_for_site(site.pk),
            audit=False,
        )
    ):
        raise PermissionDenied("A Site Administrator is required to manage Staff profiles.")
    if not module_is_available(site.pk, STAFF_DIRECTORY_MODULE_CODE):
        raise PermissionDenied("Staff Directory is not enabled for this Site.")


def staff_profile_etag(profile: StaffProfile) -> str:
    return f'"site-staff-profile-{profile.home_site_id}-{profile.pk}-v{profile.version}"'


def can_edit_canonical_fields(site: Site, profile: StaffProfile) -> bool:
    """Only the stewarding home Site may change canonical profile fields."""
    return profile.home_site_id == site.pk


def profiles_visible_for_site(site: Site):
    """Profiles stewarded by this Site, plus org-scoped read visibility for affiliates."""
    scope = resolve_directory_organization_scope(site)
    org_ids = scope["organization_ids"] or []
    query = Q(home_site_id=site.pk)
    if org_ids:
        query |= Q(steward_organization_id__in=org_ids)
    return StaffProfile.objects.filter(query).select_related(
        "home_site", "steward_organization",
    )


def find_duplicate_warnings(profile: StaffProfile) -> list[dict[str, Any]]:
    """Suggest potential duplicates by name or institutional ID. Never auto-merge."""
    warnings: list[dict[str, Any]] = []
    name = (profile.full_name or "").strip()
    if name:
        rows = (
            StaffProfile.objects.filter(full_name__iexact=name)
            .exclude(pk=profile.pk)
            .order_by("full_name", "id")[:10]
        )
        for row in rows:
            warnings.append({
                "code": "same_full_name",
                "message": (
                    f'Another profile already uses the name "{row.full_name}". '
                    "Identical names are allowed; review before continuing."
                ),
                "profile_id": str(row.pk),
                "full_name": row.full_name,
                "display_name": row.display_name,
                "status": row.status,
            })
    identifier = (profile.institutional_identifier or "").strip()
    if identifier:
        row = (
            StaffProfile.objects.filter(institutional_identifier__iexact=identifier)
            .exclude(pk=profile.pk)
            .first()
        )
        if row is not None:
            warnings.append({
                "code": "same_institutional_identifier",
                "message": (
                    f'Institutional identifier "{identifier}" is already used by another profile. '
                    "Authoritative identifiers must be unique."
                ),
                "profile_id": str(row.pk),
                "full_name": row.full_name,
                "display_name": row.display_name,
                "status": row.status,
            })
    return warnings


def validate_staff_profile(profile: StaffProfile, *, require_publishable: bool = False) -> None:
    errors: dict[str, list[str]] = {}

    full_name = (profile.full_name or "").strip()
    profile.full_name = full_name
    if require_publishable and not full_name:
        errors["full_name"] = ["Enter the person's full name."]
    elif not full_name and profile.status != StaffProfileStatus.DRAFT and require_publishable is False:
        # Draft saves may be empty on create; updates that clear names after publish are blocked below.
        pass

    display_name = (profile.display_name or "").strip() or full_name
    profile.display_name = display_name
    if require_publishable and not display_name:
        errors["display_name"] = ["Enter a display name."]

    slug = (profile.slug or "").strip().lower()
    if not slug and display_name:
        slug = slugify(display_name)[:255]
    profile.slug = slug
    if require_publishable and not slug:
        errors["slug"] = ["Enter a URL slug."]
    elif slug and StaffProfile.objects.filter(slug=slug).exclude(pk=profile.pk).exists():
        errors["slug"] = ["Choose a different URL slug; this one is taken."]

    identifier = (profile.institutional_identifier or "").strip()
    profile.institutional_identifier = identifier
    if identifier and StaffProfile.objects.filter(
        institutional_identifier__iexact=identifier,
    ).exclude(pk=profile.pk).exists():
        errors["institutional_identifier"] = [
            "This institutional identifier is already assigned to another profile.",
        ]

    if profile.category not in StaffProfileCategory.values:
        errors["category"] = ["Choose a supported Staff category."]

    profile.professional_title = (profile.professional_title or "").strip()
    if require_publishable and not profile.professional_title:
        errors["professional_title"] = ["Enter a professional title."]

    if not profile.steward_organization_id:
        errors["steward_organization"] = ["Choose a steward Organization."]
    elif profile.home_site_id:
        from apps.sites.models import Site as SiteModel

        org_id = SiteModel.objects.filter(pk=profile.home_site_id).values_list(
            "organization_unit_id", flat=True,
        ).first()
        allowed = organization_ids_in_scope(org_id) if org_id else []
        if allowed and profile.steward_organization_id not in allowed:
            errors["steward_organization"] = [
                "Steward Organization must be within this Site's Organization scope.",
            ]

    if errors:
        raise ValidationError(errors)


def _snapshot(profile: StaffProfile) -> dict[str, Any]:
    return {
        "institutional_identifier": profile.institutional_identifier,
        "full_name": profile.full_name,
        "display_name": profile.display_name,
        "slug": profile.slug,
        "category": profile.category,
        "professional_title": profile.professional_title,
        "status": profile.status,
        "steward_organization": profile.steward_organization_id,
        "home_site": profile.home_site_id,
        "published_at": profile.published_at.isoformat() if profile.published_at else None,
        "archived_at": profile.archived_at.isoformat() if profile.archived_at else None,
        "version": profile.version,
    }


def _assign_fields(profile: StaffProfile, payload: dict[str, Any]) -> None:
    if "institutional_identifier" in payload:
        profile.institutional_identifier = payload.get("institutional_identifier") or ""
    if "full_name" in payload:
        profile.full_name = payload.get("full_name") or ""
    if "display_name" in payload:
        profile.display_name = payload.get("display_name") or ""
    if "slug" in payload:
        profile.slug = payload.get("slug") or ""
    if "category" in payload and payload["category"] is not None:
        profile.category = payload["category"]
    if "professional_title" in payload:
        profile.professional_title = payload.get("professional_title") or ""
    if "steward_organization" in payload and payload["steward_organization"] is not None:
        profile.steward_organization_id = payload["steward_organization"]


def create_staff_profile(site: Site, payload: dict[str, Any], *, actor) -> StaffProfile:
    require_staff_directory_admin(actor, site)
    if site.organization_unit_id is None:
        raise ValidationError({"home_site": ["This Site has no mapped Organization for stewardship."]})
    forbidden = set(payload) - set(CANONICAL_STAFF_PROFILE_FIELDS)
    # API serializer already strips unknown fields; defend in domain.
    if forbidden & {"home_site", "status", "version", "user", "account"}:
        raise ValidationError({key: ["Unknown, read-only, or immutable field."] for key in sorted(forbidden)})
    profile = StaffProfile(
        home_site=site,
        steward_organization_id=payload.get("steward_organization") or site.organization_unit_id,
        created_by=actor,
        updated_by=actor,
        status=StaffProfileStatus.DRAFT,
    )
    _assign_fields(profile, payload)
    if not profile.steward_organization_id:
        profile.steward_organization_id = site.organization_unit_id
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            profile.save()
            record_event(
                action="STAFF_PROFILE_CREATED",
                entity_type="cms.staff_profile",
                entity_id=profile.pk,
                after=_snapshot(profile),
                changed_fields=sorted(_snapshot(profile)),
            )
    return profile


def update_staff_profile(
    site: Site,
    profile: StaffProfile,
    payload: dict[str, Any],
    *,
    actor,
    expected: str | None,
) -> StaffProfile:
    require_staff_directory_admin(actor, site)
    if not can_edit_canonical_fields(site, profile):
        raise PermissionDenied(
            "Only the stewarding Site Administrator may edit canonical Staff profile fields.",
        )
    if not expected:
        raise StaffProfilePreconditionRequired()
    if expected != staff_profile_etag(profile):
        raise StaffProfileConflict()
    if profile.status == StaffProfileStatus.ARCHIVED:
        raise ValidationError({"status": ["Archived profiles cannot be edited. Restore is not available in this story."]})
    before = _snapshot(profile)
    _assign_fields(profile, payload)
    profile.updated_by = actor
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            profile.save()
            after = _snapshot(profile)
            changed = [key for key in after if before.get(key) != after[key]]
            if changed:
                record_event(
                    action="STAFF_PROFILE_UPDATED",
                    entity_type="cms.staff_profile",
                    entity_id=profile.pk,
                    before=before,
                    after=after,
                    changed_fields=changed,
                )
    return profile


def publish_staff_profile(site: Site, profile: StaffProfile, *, actor, expected: str | None) -> StaffProfile:
    require_staff_directory_admin(actor, site)
    if not can_edit_canonical_fields(site, profile):
        raise PermissionDenied(
            "Only the stewarding Site Administrator may publish this Staff profile.",
        )
    if not expected:
        raise StaffProfilePreconditionRequired()
    if expected != staff_profile_etag(profile):
        raise StaffProfileConflict()
    if profile.status == StaffProfileStatus.ARCHIVED:
        raise ValidationError({"status": ["Archived profiles cannot be published."]})
    validate_staff_profile(profile, require_publishable=True)
    before = _snapshot(profile)
    profile.status = StaffProfileStatus.PUBLISHED
    if profile.published_at is None:
        profile.published_at = timezone.now()
    profile.archived_at = None
    profile.updated_by = actor
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            profile.save()
            after = _snapshot(profile)
            record_event(
                action="STAFF_PROFILE_PUBLISHED",
                entity_type="cms.staff_profile",
                entity_id=profile.pk,
                before=before,
                after=after,
                changed_fields=["status"],
            )
    return profile


def archive_staff_profile(site: Site, profile: StaffProfile, *, actor, expected: str | None) -> StaffProfile:
    require_staff_directory_admin(actor, site)
    if not can_edit_canonical_fields(site, profile):
        raise PermissionDenied(
            "Only the stewarding Site Administrator may archive this Staff profile.",
        )
    if not expected:
        raise StaffProfilePreconditionRequired()
    if expected != staff_profile_etag(profile):
        raise StaffProfileConflict()
    before = _snapshot(profile)
    profile.status = StaffProfileStatus.ARCHIVED
    profile.archived_at = timezone.now()
    profile.updated_by = actor
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            profile.save()
            after = _snapshot(profile)
            record_event(
                action="STAFF_PROFILE_ARCHIVED",
                entity_type="cms.staff_profile",
                entity_id=profile.pk,
                before=before,
                after=after,
                changed_fields=["status"],
            )
    return profile
