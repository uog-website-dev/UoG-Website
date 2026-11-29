"""Research keywords, publications and research-link helpers for Staff profiles."""
from __future__ import annotations

import re
from typing import Any
from uuid import UUID
from urllib.parse import urlparse

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.db.models import Max, Q
from django.utils import timezone
from django.utils.text import slugify

from apps.audit.context import audit_context, current_audit_context
from apps.audit.writer import record_event
from apps.cms.blocks import sanitize_rich_text
from apps.cms.menu_models import validate_external_url
from apps.cms.staff_profile_domain import can_edit_canonical_fields, require_staff_directory_admin
from apps.cms.staff_profile_models import StaffProfile
from apps.cms.staff_research_models import (
    StaffProfileKeyword,
    StaffPublication,
    StaffPublicationAssociation,
    StaffPublicationType,
    StaffResearchKeyword,
)
from apps.organizations.hierarchy_lock import hierarchy_write
from apps.sites.models import Site

ORCID_RE = re.compile(r"\A(?:https?://orcid\.org/)?(\d{4}-\d{4}-\d{4}-\d{3}[\dX])\Z", re.I)
DOI_RE = re.compile(r"\A(?:https?://(?:dx\.)?doi\.org/)?(10\.\d{4,9}/[-._;()/:A-Z0-9]+)\Z", re.I)


class StaffResearchConflict(Exception):
    pass


class StaffResearchPreconditionRequired(Exception):
    pass


def require_canonical_steward(site: Site, profile: StaffProfile, actor) -> None:
    require_staff_directory_admin(actor, site)
    if not can_edit_canonical_fields(site, profile):
        raise PermissionDenied("Only the stewarding Site may change canonical research details.")


def normalize_keyword_label(value: str) -> tuple[str, str]:
    label = " ".join((value or "").split()).strip()
    if not label:
        raise ValidationError({"label": ["Enter a research keyword."]})
    if len(label) > 120:
        raise ValidationError({"label": ["Keep keywords to 120 characters or fewer."]})
    normalized = slugify(label).replace("-", " ").strip() or label.casefold()
    return label, normalized.casefold()


def normalize_orcid(value: str) -> str:
    raw = (value or "").strip()
    if not raw:
        return ""
    match = ORCID_RE.fullmatch(raw)
    if not match:
        raise ValidationError({"orcid": ["Enter a valid ORCID iD (0000-0000-0000-0000)."]})
    return match.group(1)


def normalize_doi(value: str) -> tuple[str, str]:
    raw = (value or "").strip()
    if not raw:
        return "", ""
    match = DOI_RE.fullmatch(raw)
    if not match:
        raise ValidationError({"doi": ["Enter a valid DOI (10.xxxx/…)."]})
    doi = match.group(1)
    return doi, doi.casefold()


def normalize_http_url(value: str, *, field: str) -> str:
    raw = (value or "").strip()
    if not raw:
        return ""
    try:
        validate_external_url(raw)
    except ValidationError as error:
        messages = []
        if hasattr(error, "message_dict"):
            for items in error.message_dict.values():
                messages.extend(items if isinstance(items, list) else [items])
        else:
            messages = list(getattr(error, "messages", [str(error)]))
        raise ValidationError({field: messages or ["Enter a safe http(s) URL."]}) from error
    return raw


def normalize_google_scholar_url(value: str) -> str:
    url = normalize_http_url(value, field="google_scholar_url")
    if not url:
        return ""
    host = (urlparse(url).hostname or "").lower()
    if "scholar.google." not in host and host != "scholar.google.com":
        raise ValidationError({"google_scholar_url": ["Use a Google Scholar profile URL."]})
    return url


def publication_etag(row: StaffPublication) -> str:
    return f'"site-staff-publication-{row.home_site_id}-{row.pk}-v{row.version}"'


def association_etag(row: StaffPublicationAssociation) -> str:
    return f'"site-staff-pub-assoc-{row.staff_profile_id}-{row.pk}-v{row.version}"'


def _year_ok(value) -> int | None:
    if value in (None, ""):
        return None
    try:
        year = int(value)
    except (TypeError, ValueError) as error:
        raise ValidationError({"year": ["Enter a valid publication year."]}) from error
    high = timezone.localdate().year + 1
    if year < 1000 or year > high:
        raise ValidationError({"year": [f"Enter a year between 1000 and {high}."]})
    return year


def find_publication_duplicate_warnings(*, doi_normalized: str, title: str, year: int | None) -> list[dict]:
    warnings: list[dict] = []
    if doi_normalized:
        for row in StaffPublication.objects.filter(doi_normalized=doi_normalized).order_by("created_at")[:5]:
            warnings.append({
                "code": "duplicate_doi",
                "message": "A publication with this DOI already exists. Associate it instead of merging.",
                "publication_id": str(row.pk),
                "title": row.title,
            })
    title_norm = " ".join((title or "").casefold().split())
    if title_norm and not warnings:
        query = Q(title__iexact=title.strip())
        if year is not None:
            query &= Q(year=year)
        for row in StaffPublication.objects.filter(query).order_by("created_at")[:5]:
            warnings.append({
                "code": "duplicate_metadata",
                "message": "A publication with matching title/year already exists. No automatic merge was applied.",
                "publication_id": str(row.pk),
                "title": row.title,
            })
    return warnings


def serialize_keyword_link(row: StaffProfileKeyword) -> dict[str, Any]:
    return {
        "id": str(row.pk),
        "keyword": str(row.keyword_id),
        "label": row.keyword.label,
        "normalized": row.keyword.normalized,
        "sort_order": row.sort_order,
    }


def serialize_publication(row: StaffPublication, *, include_warnings: bool = False) -> dict[str, Any]:
    payload = {
        "id": str(row.pk),
        "home_site": row.home_site_id,
        "title": row.title,
        "authors": row.authors,
        "year": row.year,
        "venue": row.venue,
        "doi": row.doi,
        "url": row.url,
        "publication_type": row.publication_type,
        "description": row.description,
        "version": row.version,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }
    if include_warnings:
        payload["duplicate_warnings"] = find_publication_duplicate_warnings(
            doi_normalized=row.doi_normalized, title=row.title, year=row.year,
        )
    return payload


def serialize_public_publication(row: StaffPublication) -> dict[str, Any]:
    payload = {
        "title": row.title,
        "authors": row.authors,
        "year": row.year,
        "venue": row.venue,
        "publication_type": row.publication_type,
        "sort_order": 0,
    }
    if row.doi:
        payload["doi"] = row.doi
        payload["doi_url"] = f"https://doi.org/{row.doi}"
    if row.url:
        payload["url"] = row.url
    if (row.description or "").strip():
        payload["description"] = row.description
    return payload


def serialize_association(row: StaffPublicationAssociation) -> dict[str, Any]:
    return {
        "id": str(row.pk),
        "staff_profile": str(row.staff_profile_id),
        "publication": str(row.publication_id),
        "sort_order": row.sort_order,
        "version": row.version,
        "publication_detail": serialize_publication(row.publication),
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }


def keywords_for_profile(profile: StaffProfile):
    return StaffProfileKeyword.objects.filter(staff_profile=profile).select_related("keyword").order_by(
        "sort_order", "id",
    )


def associations_for_profile(profile: StaffProfile):
    return (
        StaffPublicationAssociation.objects.filter(staff_profile=profile)
        .select_related("publication")
        .order_by("sort_order", "id")
    )


def set_profile_keywords(site: Site, profile: StaffProfile, labels: list[str], *, actor) -> list[StaffProfileKeyword]:
    require_canonical_steward(site, profile, actor)
    cleaned: list[tuple[str, str]] = []
    seen = set()
    for raw in labels or []:
        label, normalized = normalize_keyword_label(str(raw))
        if normalized in seen:
            continue
        seen.add(normalized)
        cleaned.append((label, normalized))
    with hierarchy_write(), transaction.atomic():
        StaffProfileKeyword.objects.filter(staff_profile=profile).delete()
        rows = []
        for index, (label, normalized) in enumerate(cleaned):
            keyword, _ = StaffResearchKeyword.objects.get_or_create(
                normalized=normalized, defaults={"label": label},
            )
            if keyword.label != label and not keyword.label:
                keyword.label = label
                keyword.save(update_fields=["label"])
            rows.append(StaffProfileKeyword(staff_profile=profile, keyword=keyword, sort_order=index))
        StaffProfileKeyword.objects.bulk_create(rows)
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            record_event(
                action="STAFF_RESEARCH_KEYWORDS_UPDATED",
                entity_type="cms.staff_profile",
                entity_id=str(profile.pk),
                after={"keywords": [label for label, _ in cleaned]},
                changed_fields=["research_keywords"],
            )
        return list(keywords_for_profile(profile))


def create_publication(site: Site, payload: dict, *, actor) -> tuple[StaffPublication, list[dict]]:
    require_staff_directory_admin(actor, site)
    title = (payload.get("title") or "").strip()
    if not title:
        raise ValidationError({"title": ["Enter a publication title."]})
    doi, doi_normalized = normalize_doi(payload.get("doi") or "")
    year = _year_ok(payload.get("year"))
    warnings = find_publication_duplicate_warnings(doi_normalized=doi_normalized, title=title, year=year)
    pub_type = payload.get("publication_type") or StaffPublicationType.OTHER
    if pub_type not in StaffPublicationType.values:
        raise ValidationError({"publication_type": ["Unsupported publication type."]})
    row = StaffPublication(
        home_site=site,
        title=title,
        authors=(payload.get("authors") or "").strip(),
        year=year,
        venue=(payload.get("venue") or "").strip(),
        doi=doi,
        doi_normalized=doi_normalized,
        url=normalize_http_url(payload.get("url") or "", field="url"),
        publication_type=pub_type,
        description=sanitize_rich_text(payload.get("description") or ""),
        created_by=actor,
        updated_by=actor,
    )
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            row.save()
            record_event(
                action="STAFF_PUBLICATION_CREATED",
                entity_type="cms.staff_publication",
                entity_id=str(row.pk),
                after=serialize_publication(row),
                changed_fields=sorted(serialize_publication(row)),
            )
    return row, warnings


def update_publication(
    site: Site, row: StaffPublication, payload: dict, *, actor, expected: str | None,
) -> StaffPublication:
    require_staff_directory_admin(actor, site)
    if row.home_site_id != site.pk:
        raise PermissionDenied("Only the creating Site may edit this publication record.")
    if not expected:
        raise StaffResearchPreconditionRequired()
    if expected != publication_etag(row):
        raise StaffResearchConflict()
    before = serialize_publication(row)
    if "title" in payload:
        title = (payload.get("title") or "").strip()
        if not title:
            raise ValidationError({"title": ["Enter a publication title."]})
        row.title = title
    if "authors" in payload:
        row.authors = (payload.get("authors") or "").strip()
    if "year" in payload:
        row.year = _year_ok(payload.get("year"))
    if "venue" in payload:
        row.venue = (payload.get("venue") or "").strip()
    if "doi" in payload:
        row.doi, row.doi_normalized = normalize_doi(payload.get("doi") or "")
    if "url" in payload:
        row.url = normalize_http_url(payload.get("url") or "", field="url")
    if "publication_type" in payload:
        pub_type = payload.get("publication_type") or StaffPublicationType.OTHER
        if pub_type not in StaffPublicationType.values:
            raise ValidationError({"publication_type": ["Unsupported publication type."]})
        row.publication_type = pub_type
    if "description" in payload:
        row.description = sanitize_rich_text(payload.get("description") or "")
    row.updated_by = actor
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            row.save()
            after = serialize_publication(row)
            changed = sorted(key for key in after if before.get(key) != after.get(key))
            record_event(
                action="STAFF_PUBLICATION_UPDATED",
                entity_type="cms.staff_publication",
                entity_id=str(row.pk),
                before=before,
                after=after,
                changed_fields=changed,
            )
    return row


def associate_publication(
    site: Site, profile: StaffProfile, publication_id, *, actor, sort_order: int | None = None,
) -> StaffPublicationAssociation:
    require_canonical_steward(site, profile, actor)
    try:
        pub_uuid = publication_id if isinstance(publication_id, UUID) else UUID(str(publication_id))
    except (TypeError, ValueError, AttributeError) as error:
        raise ValidationError({"publication": ["Choose a publication."]}) from error
    publication = StaffPublication.objects.filter(pk=pub_uuid).first()
    if publication is None:
        raise ValidationError({"publication": ["Publication not found."]})
    if StaffPublicationAssociation.objects.filter(staff_profile=profile, publication=publication).exists():
        raise ValidationError({"publication": ["This publication is already associated with this Staff profile."]})
    order = sort_order
    if order is None:
        current = StaffPublicationAssociation.objects.filter(staff_profile=profile).aggregate(Max("sort_order"))
        order = 0 if current["sort_order__max"] is None else int(current["sort_order__max"]) + 1
    row = StaffPublicationAssociation(
        staff_profile=profile,
        publication=publication,
        sort_order=order,
        created_by=actor,
        updated_by=actor,
    )
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            row.save()
            record_event(
                action="STAFF_PUBLICATION_ASSOCIATED",
                entity_type="cms.staff_publication_association",
                entity_id=str(row.pk),
                after=serialize_association(row),
                changed_fields=["publication", "sort_order"],
            )
    return row


def create_and_associate_publication(
    site: Site, profile: StaffProfile, payload: dict, *, actor,
) -> tuple[StaffPublicationAssociation, list[dict]]:
    # Steward check first so non-home Site Admins never leave orphan publication rows.
    require_canonical_steward(site, profile, actor)
    publication, warnings = create_publication(site, payload, actor=actor)
    association = associate_publication(site, profile, publication.pk, actor=actor)
    return association, warnings


def delete_association(site: Site, row: StaffPublicationAssociation, *, actor, expected: str | None) -> None:
    require_canonical_steward(site, row.staff_profile, actor)
    if not expected:
        raise StaffResearchPreconditionRequired()
    if expected != association_etag(row):
        raise StaffResearchConflict()
    before = serialize_association(row)
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            row.delete()
            record_event(
                action="STAFF_PUBLICATION_DISASSOCIATED",
                entity_type="cms.staff_publication_association",
                entity_id=before["id"],
                before=before,
                after=None,
                changed_fields=sorted(before),
            )


def reorder_associations(site: Site, profile: StaffProfile, order: list[UUID], *, actor) -> list[StaffPublicationAssociation]:
    require_canonical_steward(site, profile, actor)
    with hierarchy_write(), transaction.atomic():
        rows = list(associations_for_profile(profile).select_for_update())
        by_id = {row.pk: row for row in rows}
        if set(order) != set(by_id):
            raise ValidationError({"order": ["Provide every publication association id exactly once."]})
        for index, item_id in enumerate(order):
            row = by_id[item_id]
            if row.sort_order != index:
                row.sort_order = index
                row.updated_by = actor
                row.save(update_fields=["sort_order", "updated_by", "updated_at"])
        record_event(
            action="STAFF_PUBLICATIONS_REORDERED",
            entity_type="cms.staff_profile",
            entity_id=str(profile.pk),
            after={"count": len(order)},
            changed_fields=["sort_order"],
        )
        return list(associations_for_profile(profile))
