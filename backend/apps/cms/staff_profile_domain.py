"""Validation, stewardship and lifecycle helpers for canonical Staff profiles."""
from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlparse
from uuid import UUID

from django.core.exceptions import PermissionDenied, ValidationError
from django.core.validators import validate_email
from django.db.models import Q
from django.utils import timezone
from django.utils.text import slugify

from apps.audit.context import audit_context, current_audit_context
from apps.audit.writer import record_event
from apps.authorization.access import effective_scope_for_site, organization_ids_in_scope
from apps.authorization.services import permission_granted
from apps.cms.blocks import Rejection, check_image_ref, sanitize_rich_text
from apps.cms.menu_models import validate_external_url
from apps.cms.staff_profile_models import (
    CANONICAL_STAFF_PROFILE_FIELDS,
    DEFAULT_CONTACT_VISIBILITY,
    StaffProfile,
    StaffProfileCategory,
    StaffProfileStatus,
)
from apps.organizations.hierarchy_lock import hierarchy_write
from apps.sites.models import Site
from apps.sites.selectors.modules import module_is_available
from apps.sites.staff import STAFF_DIRECTORY_MODULE_CODE, resolve_directory_organization_scope

CONTACT_VISIBILITY_KEYS = tuple(DEFAULT_CONTACT_VISIBILITY.keys())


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
    """Profiles stewarded by this Site, plus published org-/affiliation-scoped visibility."""
    scope = resolve_directory_organization_scope(site)
    org_ids = scope["organization_ids"] or []
    query = Q(home_site_id=site.pk)
    if org_ids:
        related = Q(steward_organization_id__in=org_ids) | Q(affiliations__organization_id__in=org_ids)
        query |= Q(status=StaffProfileStatus.PUBLISHED) & related
    return StaffProfile.objects.filter(query).select_related(
        "home_site", "steward_organization", "photo_asset",
    ).distinct()


def normalize_contact_visibility(value) -> dict[str, bool]:
    result = dict(DEFAULT_CONTACT_VISIBILITY)
    if value in (None, ""):
        return result
    if not isinstance(value, dict):
        raise ValidationError({"contact_visibility": ["Provide a map of public visibility flags."]})
    for key in CONTACT_VISIBILITY_KEYS:
        if key in value:
            flag = value[key]
            if not isinstance(flag, bool):
                raise ValidationError({"contact_visibility": [f"{key} must be true or false."]})
            result[key] = flag
    unknown = set(value) - set(CONTACT_VISIBILITY_KEYS)
    if unknown:
        raise ValidationError({
            "contact_visibility": [f"Unsupported visibility keys: {', '.join(sorted(unknown))}."],
        })
    return result


def _validate_staff_photo(asset_id, *, site_id: int):
    if asset_id in (None, ""):
        return None
    try:
        asset_uuid = asset_id if isinstance(asset_id, UUID) else UUID(str(asset_id))
    except (TypeError, ValueError, AttributeError) as error:
        raise ValidationError({"photo_asset": ["Choose a Site media image."]}) from error
    from apps.media.models import MediaAsset
    from apps.media.selectors import READY_IMAGE_TYPES

    asset = MediaAsset.objects.filter(pk=asset_uuid, site_id=site_id).first()
    if asset is None:
        raise ValidationError({"photo_asset": ["Choose a media image owned by this Site."]})
    if asset.status != "READY" or asset.detected_mime not in READY_IMAGE_TYPES:
        raise ValidationError({"photo_asset": ["Only a ready image owned by this Site may be selected."]})
    if getattr(asset, "deleted_at", None) is not None:
        raise ValidationError({"photo_asset": ["Choose a media image that is still available."]})
    try:
        check_image_ref(f"sites/{site_id}/assets/{asset.pk}", site_id=site_id)
    except Rejection as error:
        raise ValidationError({"photo_asset": [str(error)]}) from error
    return asset


def _normalize_approved_links(value) -> list[dict[str, str]]:
    if value in (None, ""):
        return []
    if not isinstance(value, list):
        raise ValidationError({"approved_external_links": ["Provide a list of labelled links."]})
    links = []
    for item in value:
        if not isinstance(item, dict):
            raise ValidationError({"approved_external_links": ["Each link must include label and url."]})
        label = str(item.get("label") or "").strip()
        url = str(item.get("url") or "").strip()
        if not label or not url:
            raise ValidationError({"approved_external_links": ["Each link must include label and url."]})
        try:
            validate_external_url(url)
        except ValidationError as error:
            messages = list(getattr(error, "messages", [str(error)]))
            if getattr(error, "message_dict", None):
                messages = [msg for group in error.message_dict.values() for msg in group]
            raise ValidationError({"approved_external_links": messages or ["Enter a safe http(s) URL."]}) from error
        parsed = urlparse(url)
        if parsed.scheme not in {"http", "https"}:
            raise ValidationError({"approved_external_links": ["Approved links must use http or https."]})
        links.append({"label": label[:120], "url": url})
    return links


# Supported social platforms and the hosts their profile links may use.
SOCIAL_PLATFORM_HOSTS: dict[str, tuple[str, ...]] = {
    "LINKEDIN": ("linkedin.com",),
    "X": ("x.com", "twitter.com"),
    "FACEBOOK": ("facebook.com", "fb.com"),
    "INSTAGRAM": ("instagram.com",),
    "YOUTUBE": ("youtube.com", "youtu.be"),
    "TELEGRAM": ("t.me", "telegram.me"),
    "TIKTOK": ("tiktok.com",),
    "GITHUB": ("github.com",),
    "RESEARCHGATE": ("researchgate.net",),
    "ACADEMIA": ("academia.edu",),
}
SOCIAL_PLATFORM_LABELS = {
    "LINKEDIN": "LinkedIn",
    "X": "X (Twitter)",
    "FACEBOOK": "Facebook",
    "INSTAGRAM": "Instagram",
    "YOUTUBE": "YouTube",
    "TELEGRAM": "Telegram",
    "TIKTOK": "TikTok",
    "GITHUB": "GitHub",
    "RESEARCHGATE": "ResearchGate",
    "ACADEMIA": "Academia.edu",
}


def _host_matches(host: str, allowed: tuple[str, ...]) -> bool:
    host = host.lower().rstrip(".")
    return any(host == domain or host.endswith(f".{domain}") for domain in allowed)


def _normalize_social_links(value) -> list[dict[str, str]]:
    if value in (None, ""):
        return []
    if not isinstance(value, list):
        raise ValidationError({"social_links": ["Provide a list of social media links."]})
    links: list[dict[str, str]] = []
    seen: set[str] = set()
    for item in value:
        if not isinstance(item, dict):
            raise ValidationError({"social_links": ["Each social link needs a platform and a web address."]})
        platform = str(item.get("platform") or "").strip().upper()
        url = str(item.get("url") or "").strip()
        if not url:
            continue
        if platform not in SOCIAL_PLATFORM_HOSTS:
            raise ValidationError({"social_links": ["Choose one of the listed social media platforms."]})
        label = SOCIAL_PLATFORM_LABELS[platform]
        if platform in seen:
            raise ValidationError({"social_links": [f"Add only one {label} link."]})
        try:
            validate_external_url(url)
        except ValidationError as error:
            raise ValidationError({"social_links": [f"Enter a valid {label} web address."]}) from error
        parsed = urlparse(url)
        if parsed.scheme != "https" or not _host_matches(parsed.hostname or "", SOCIAL_PLATFORM_HOSTS[platform]):
            raise ValidationError({
                "social_links": [f"The {label} link must be an https:// address on {SOCIAL_PLATFORM_HOSTS[platform][0]}."],
            })
        seen.add(platform)
        links.append({"platform": platform, "url": url})
    return links


def _validate_website(value: str) -> str:
    url = (value or "").strip()
    if not url:
        return ""
    try:
        validate_external_url(url)
    except ValidationError as error:
        messages = list(getattr(error, "messages", [str(error)]))
        if getattr(error, "message_dict", None):
            messages = [msg for group in error.message_dict.values() for msg in group]
        raise ValidationError({"professional_website": messages or ["Enter a safe http(s) URL."]}) from error
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        raise ValidationError({"professional_website": ["Professional website must use http or https."]})
    return url


def contact_is_public(profile: StaffProfile, key: str) -> bool:
    visibility = normalize_contact_visibility(profile.contact_visibility or {})
    return bool(visibility.get(key, DEFAULT_CONTACT_VISIBILITY.get(key, False)))


ABOUT_SECTION_LIMIT = 12
ABOUT_SECTION_TITLE_MAX = 120


def normalize_about_sections(value: Any) -> list[dict[str, str]]:
    """Keep titled rich-text sections and reject untitled content."""
    if value in (None, ""):
        return []
    if not isinstance(value, list):
        raise ValidationError({"about_sections": ["Provide a list of About sections."]})
    if len(value) > ABOUT_SECTION_LIMIT:
        raise ValidationError({"about_sections": [f"Add at most {ABOUT_SECTION_LIMIT} About sections."]})
    cleaned: list[dict[str, str]] = []
    for index, row in enumerate(value, start=1):
        if not isinstance(row, dict):
            raise ValidationError({"about_sections": [f"Section {index} must include a title and body."]})
        title = re.sub(r"<[^>]+>", "", str(row.get("title") or "")).strip()
        body = sanitize_rich_text(str(row.get("body") or ""))
        if not title and not re.sub(r"<[^>]+>", "", body).strip():
            continue
        if not title:
            raise ValidationError({"about_sections": [f"Section {index} needs a title."]})
        if len(title) > ABOUT_SECTION_TITLE_MAX:
            raise ValidationError({"about_sections": [f"Section {index} title is too long."]})
        cleaned.append({"title": title, "body": body})
    return cleaned


def _sections_from_legacy(profile: StaffProfile) -> list[dict[str, str]]:
    sections: list[dict[str, str]] = []
    if (profile.teaching_interests or "").strip():
        sections.append({"title": "Teaching interests", "body": profile.teaching_interests})
    if (profile.responsibilities or "").strip():
        sections.append({"title": "Responsibilities", "body": profile.responsibilities})
    return sections


def staff_about_sections(profile: StaffProfile) -> list[dict[str, str]]:
    stored = profile.about_sections if isinstance(profile.about_sections, list) else []
    if stored:
        return [
            {"title": str(row.get("title") or ""), "body": str(row.get("body") or "")}
            for row in stored
            if isinstance(row, dict) and str(row.get("title") or "").strip()
        ]
    return _sections_from_legacy(profile)


def _sync_legacy_about_fields(profile: StaffProfile) -> None:
    sections = profile.about_sections if isinstance(profile.about_sections, list) else []
    profile.teaching_interests = next(
        (str(row.get("body") or "") for row in sections if str(row.get("title") or "").casefold() == "teaching interests"),
        "",
    )
    profile.responsibilities = next(
        (str(row.get("body") or "") for row in sections if str(row.get("title") or "").casefold() == "responsibilities"),
        "",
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
        errors["slug"] = ["Enter a web address for the profile."]
    elif slug and StaffProfile.objects.filter(slug=slug).exclude(pk=profile.pk).exists():
        errors["slug"] = ["This web address is already used by another profile. Choose a different one."]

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

    email = (profile.institutional_email or "").strip()
    profile.institutional_email = email
    if email:
        try:
            validate_email(email)
        except ValidationError as error:
            errors["institutional_email"] = list(getattr(error, "messages", ["Enter a valid email address."]))

    profile.office_phone = (profile.office_phone or "").strip()
    profile.office_location = (profile.office_location or "").strip()
    profile.photo_alt_text = (profile.photo_alt_text or "").strip()

    try:
        profile.professional_website = _validate_website(profile.professional_website)
    except ValidationError as error:
        errors.update(error.message_dict)

    try:
        profile.approved_external_links = _normalize_approved_links(profile.approved_external_links)
    except ValidationError as error:
        errors.update(error.message_dict)

    try:
        profile.social_links = _normalize_social_links(profile.social_links)
    except ValidationError as error:
        errors.update(error.message_dict)

    try:
        profile.contact_visibility = normalize_contact_visibility(profile.contact_visibility)
    except ValidationError as error:
        errors.update(error.message_dict)

    if profile.photo_asset_id:
        try:
            profile.photo_asset = _validate_staff_photo(
                profile.photo_asset_id, site_id=profile.home_site_id,
            )
        except ValidationError as error:
            errors.update(error.message_dict)
        if require_publishable and not profile.photo_alt_text:
            errors["photo_alt_text"] = ["Enter alt text for the public Staff photograph."]
    elif require_publishable:
        profile.photo_alt_text = profile.photo_alt_text or ""

    if errors:
        raise ValidationError(errors)


def require_publishable_staff_profile(profile: StaffProfile) -> None:
    from apps.cms.staff_affiliation_domain import public_active_affiliation_q

    validate_staff_profile(profile, require_publishable=True)
    if not StaffProfile.objects.filter(pk=profile.pk).filter(public_active_affiliation_q(prefix="affiliations")).exists():
        raise ValidationError({
            "status": [
                "A Staff profile needs at least one active public affiliation before it can be published.",
            ],
        })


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
        "photo_asset": str(profile.photo_asset_id) if profile.photo_asset_id else None,
        "photo_alt_text": profile.photo_alt_text,
        "institutional_email": profile.institutional_email,
        "office_phone": profile.office_phone,
        "office_location": profile.office_location,
        "professional_website": profile.professional_website,
        "approved_external_links": list(profile.approved_external_links or []),
        "contact_visibility": normalize_contact_visibility(profile.contact_visibility),
        "biography": profile.biography,
        "teaching_interests": profile.teaching_interests,
        "responsibilities": profile.responsibilities,
        "about_sections": staff_about_sections(profile),
        "orcid": profile.orcid,
        "google_scholar_url": profile.google_scholar_url,
        "research_url": profile.research_url,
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
    if "photo_alt_text" in payload:
        profile.photo_alt_text = payload.get("photo_alt_text") or ""
    if "institutional_email" in payload:
        profile.institutional_email = payload.get("institutional_email") or ""
    if "office_phone" in payload:
        profile.office_phone = payload.get("office_phone") or ""
    if "office_location" in payload:
        profile.office_location = payload.get("office_location") or ""
    if "professional_website" in payload:
        profile.professional_website = payload.get("professional_website") or ""
    if "approved_external_links" in payload:
        profile.approved_external_links = payload.get("approved_external_links") or []
    if "social_links" in payload:
        profile.social_links = payload.get("social_links") or []
    if "contact_visibility" in payload:
        profile.contact_visibility = payload.get("contact_visibility") or {}
    if "photo_asset" in payload:
        photo = payload["photo_asset"]
        if photo in ("", None):
            profile.photo_asset = None
            profile.photo_asset_id = None
        else:
            profile.photo_asset = _validate_staff_photo(photo, site_id=profile.home_site_id)
    if "biography" in payload:
        profile.biography = sanitize_rich_text(payload.get("biography") or "")
    if "teaching_interests" in payload:
        profile.teaching_interests = sanitize_rich_text(payload.get("teaching_interests") or "")
    if "responsibilities" in payload:
        profile.responsibilities = sanitize_rich_text(payload.get("responsibilities") or "")
    if "about_sections" in payload:
        profile.about_sections = normalize_about_sections(payload.get("about_sections"))
        _sync_legacy_about_fields(profile)
    elif "teaching_interests" in payload or "responsibilities" in payload:
        profile.about_sections = _sections_from_legacy(profile)
    if "orcid" in payload or "google_scholar_url" in payload or "research_url" in payload:
        from apps.cms.staff_research_domain import (
            normalize_google_scholar_url,
            normalize_http_url,
            normalize_orcid,
        )
        if "orcid" in payload:
            profile.orcid = normalize_orcid(payload.get("orcid") or "")
        if "google_scholar_url" in payload:
            profile.google_scholar_url = normalize_google_scholar_url(payload.get("google_scholar_url") or "")
        if "research_url" in payload:
            profile.research_url = normalize_http_url(payload.get("research_url") or "", field="research_url")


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
        contact_visibility=dict(DEFAULT_CONTACT_VISIBILITY),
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
        raise ValidationError({"status": ["Archived profiles can't be edited."]})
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
    require_publishable_staff_profile(profile)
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


def unpublish_staff_profile(site: Site, profile: StaffProfile, *, actor, expected: str | None) -> StaffProfile:
    require_staff_directory_admin(actor, site)
    if not can_edit_canonical_fields(site, profile):
        raise PermissionDenied(
            "Only the stewarding Site Administrator may unpublish this Staff profile.",
        )
    if not expected:
        raise StaffProfilePreconditionRequired()
    if expected != staff_profile_etag(profile):
        raise StaffProfileConflict()
    if profile.status == StaffProfileStatus.ARCHIVED:
        raise ValidationError({"status": ["Archived profiles cannot be unpublished."]})
    before = _snapshot(profile)
    profile.status = StaffProfileStatus.DRAFT
    profile.updated_by = actor
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            profile.save()
            after = _snapshot(profile)
            record_event(
                action="STAFF_PROFILE_UNPUBLISHED",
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
