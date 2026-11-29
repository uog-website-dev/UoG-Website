"""Site-scoped authorization for Staff Directory profiles."""
from __future__ import annotations

from django.shortcuts import get_object_or_404
from uuid import UUID
from rest_framework.exceptions import NotFound, PermissionDenied

from apps.cms.staff_profile_domain import profiles_visible_for_site, require_staff_directory_admin
from apps.cms.staff_profile_models import StaffProfile, StaffProfileStatus
from apps.sites.models import Site
from apps.sites.selectors.modules import module_is_available
from apps.sites.staff import STAFF_DIRECTORY_MODULE_CODE


def require_staff_directory_module(site: Site) -> None:
    if not module_is_available(site.pk, STAFF_DIRECTORY_MODULE_CODE):
        raise PermissionDenied("Staff Directory is not enabled for this Site.")


def load_site(site_pk: int) -> Site:
    site = get_object_or_404(Site, pk=site_pk)
    require_staff_directory_module(site)
    return site


def admin_staff_profile(request, site_pk, profile_id) -> tuple[Site, StaffProfile]:
    """Authorize Site Admin + STAFF_DIRECTORY and load a visible profile."""
    site = load_site(site_pk)
    require_staff_directory_admin(request.user, site)
    profile = profiles_visible_for_site(site).filter(pk=profile_id).first()
    if profile is None:
        raise NotFound("Staff profile not found.")
    return site, profile


def admin_staff_profile_for_affiliation(request, site_pk, profile_id) -> tuple[Site, StaffProfile]:
    """Load a profile for affiliation management.

    Prefer Site-scoped visibility. Published profiles may be referenced for
    cross-Site research-center affiliations without granting canonical edit.
    """
    site = load_site(site_pk)
    require_staff_directory_admin(request.user, site)
    profile = profiles_visible_for_site(site).filter(pk=profile_id).first()
    if profile is not None:
        return site, profile
    profile = (
        StaffProfile.objects.select_related("home_site", "steward_organization", "photo_asset")
        .exclude(status=StaffProfileStatus.ARCHIVED)
        .filter(pk=profile_id, status=StaffProfileStatus.PUBLISHED)
        .first()
    )
    if profile is None:
        raise NotFound("Staff profile not found.")
    return site, profile


def admin_staff_profile_only(request, site_pk, profile_id) -> StaffProfile:
    return admin_staff_profile(request, site_pk, profile_id)[1]


def public_staff_profile(request, slug: str) -> StaffProfile:
    site = getattr(request, "site", None)
    if site is None or not module_is_available(site.pk, STAFF_DIRECTORY_MODULE_CODE):
        raise NotFound("Staff Directory is not available for this Site.")
    from apps.cms.staff_affiliation_domain import profiles_public_for_site

    rows = profiles_public_for_site(site)
    profile = rows.filter(slug=slug).first()
    if profile is None:
        candidate = slug.strip()
        profile_id = None
        if len(candidate) >= 36:
            try:
                profile_id = UUID(candidate[:36])
            except (ValueError, AttributeError, TypeError):
                profile_id = None
        if profile_id is not None:
            profile = rows.filter(pk=profile_id).first()
    if profile is None:
        raise NotFound("Staff profile not found.")
    return profile
