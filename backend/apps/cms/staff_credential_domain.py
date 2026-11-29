"""Steward-only qualification and experience lifecycle helpers."""
from __future__ import annotations

from datetime import date
from typing import Any
from uuid import UUID

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.db.models import Max
from django.utils import timezone

from apps.audit.context import audit_context, current_audit_context
from apps.audit.writer import record_event
from apps.cms.staff_credential_models import StaffExperience, StaffQualification
from apps.cms.staff_profile_domain import can_edit_canonical_fields, require_staff_directory_admin
from apps.cms.staff_profile_models import StaffProfile
from apps.organizations.hierarchy_lock import hierarchy_write
from apps.sites.models import Site


class StaffCredentialConflict(Exception):
    pass


class StaffCredentialPreconditionRequired(Exception):
    pass


def require_canonical_steward(site: Site, profile: StaffProfile, actor) -> None:
    require_staff_directory_admin(actor, site)
    if not can_edit_canonical_fields(site, profile):
        raise PermissionDenied("Only the stewarding Site may change qualifications and experience.")


def qualification_etag(row: StaffQualification) -> str:
    return f'"site-staff-qualification-{row.staff_profile_id}-{row.pk}-v{row.version}"'


def experience_etag(row: StaffExperience) -> str:
    return f'"site-staff-experience-{row.staff_profile_id}-{row.pk}-v{row.version}"'


def _year_bounds() -> tuple[int, int]:
    current = timezone.localdate().year
    return 1000, current + 1


def _validate_year(value) -> int | None:
    if value in (None, ""):
        return None
    try:
        year = int(value)
    except (TypeError, ValueError) as error:
        raise ValidationError({"year_completed": ["Enter a valid completion year."]}) from error
    low, high = _year_bounds()
    if year < low or year > high:
        raise ValidationError({"year_completed": [f"Enter a year between {low} and {high}."]})
    return year


def _validate_dates(starts_on, ends_on) -> tuple[date | None, date | None]:
    if starts_on in ("",):
        starts_on = None
    if ends_on in ("",):
        ends_on = None
    if starts_on is not None and ends_on is not None and ends_on < starts_on:
        raise ValidationError({"ends_on": ["End date must be on or after the start date."]})
    return starts_on, ends_on


def qualifications_for_profile(profile: StaffProfile):
    return StaffQualification.objects.filter(staff_profile=profile).order_by("sort_order", "id")


def experiences_for_profile(profile: StaffProfile):
    return StaffExperience.objects.filter(staff_profile=profile).order_by("sort_order", "id")


def serialize_qualification(row: StaffQualification) -> dict[str, Any]:
    return {
        "id": str(row.pk),
        "staff_profile": str(row.staff_profile_id),
        "degree": row.degree,
        "field": row.field,
        "institution": row.institution,
        "year_completed": row.year_completed,
        "verification_note": row.verification_note,
        "sort_order": row.sort_order,
        "version": row.version,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }


def serialize_experience(row: StaffExperience) -> dict[str, Any]:
    return {
        "id": str(row.pk),
        "staff_profile": str(row.staff_profile_id),
        "employer": row.employer,
        "role_title": row.role_title,
        "starts_on": row.starts_on.isoformat() if row.starts_on else None,
        "ends_on": row.ends_on.isoformat() if row.ends_on else None,
        "sort_order": row.sort_order,
        "version": row.version,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }


def serialize_public_qualification(row: StaffQualification) -> dict[str, Any]:
    return {
        "degree": row.degree,
        "field": row.field,
        "institution": row.institution,
        "year_completed": row.year_completed,
        "sort_order": row.sort_order,
    }


def serialize_public_experience(row: StaffExperience) -> dict[str, Any]:
    return {
        "employer": row.employer,
        "role_title": row.role_title,
        "starts_on": row.starts_on.isoformat() if row.starts_on else None,
        "ends_on": row.ends_on.isoformat() if row.ends_on else None,
        "sort_order": row.sort_order,
    }


def _next_order(model, profile: StaffProfile) -> int:
    current = model.objects.filter(staff_profile=profile).aggregate(Max("sort_order"))["sort_order__max"]
    return 0 if current is None else int(current) + 1


def create_qualification(site: Site, profile: StaffProfile, payload: dict, *, actor) -> StaffQualification:
    require_canonical_steward(site, profile, actor)
    degree = (payload.get("degree") or "").strip()
    if not degree:
        raise ValidationError({"degree": ["Enter a degree or credential."]})
    row = StaffQualification(
        staff_profile=profile,
        degree=degree,
        field=(payload.get("field") or "").strip(),
        institution=(payload.get("institution") or "").strip(),
        year_completed=_validate_year(payload.get("year_completed")),
        verification_note=(payload.get("verification_note") or "").strip(),
        sort_order=payload.get("sort_order") if payload.get("sort_order") is not None else _next_order(StaffQualification, profile),
        created_by=actor,
        updated_by=actor,
    )
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            row.save()
            record_event(
                action="STAFF_QUALIFICATION_CREATED",
                entity_type="cms.staff_qualification",
                entity_id=str(row.pk),
                after=serialize_qualification(row),
                changed_fields=sorted(serialize_qualification(row)),
            )
    return row


def update_qualification(
    site: Site, row: StaffQualification, payload: dict, *, actor, expected: str | None,
) -> StaffQualification:
    require_canonical_steward(site, row.staff_profile, actor)
    if not expected:
        raise StaffCredentialPreconditionRequired()
    if expected != qualification_etag(row):
        raise StaffCredentialConflict()
    before = serialize_qualification(row)
    if "degree" in payload:
        degree = (payload.get("degree") or "").strip()
        if not degree:
            raise ValidationError({"degree": ["Enter a degree or credential."]})
        row.degree = degree
    if "field" in payload:
        row.field = (payload.get("field") or "").strip()
    if "institution" in payload:
        row.institution = (payload.get("institution") or "").strip()
    if "year_completed" in payload:
        row.year_completed = _validate_year(payload.get("year_completed"))
    if "verification_note" in payload:
        row.verification_note = (payload.get("verification_note") or "").strip()
    if "sort_order" in payload and payload["sort_order"] is not None:
        row.sort_order = int(payload["sort_order"])
    row.updated_by = actor
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            row.save()
            after = serialize_qualification(row)
            changed = sorted(key for key in after if before.get(key) != after.get(key))
            record_event(
                action="STAFF_QUALIFICATION_UPDATED",
                entity_type="cms.staff_qualification",
                entity_id=str(row.pk),
                before=before,
                after=after,
                changed_fields=changed,
            )
    return row


def delete_qualification(site: Site, row: StaffQualification, *, actor, expected: str | None) -> None:
    require_canonical_steward(site, row.staff_profile, actor)
    if not expected:
        raise StaffCredentialPreconditionRequired()
    if expected != qualification_etag(row):
        raise StaffCredentialConflict()
    before = serialize_qualification(row)
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            row.delete()
            record_event(
                action="STAFF_QUALIFICATION_DELETED",
                entity_type="cms.staff_qualification",
                entity_id=before["id"],
                before=before,
                after=None,
                changed_fields=sorted(before),
            )


def reorder_qualifications(site: Site, profile: StaffProfile, order: list[UUID], *, actor) -> list[StaffQualification]:
    require_canonical_steward(site, profile, actor)
    with hierarchy_write(), transaction.atomic():
        rows = list(qualifications_for_profile(profile).select_for_update())
        by_id = {row.pk: row for row in rows}
        if set(order) != set(by_id):
            raise ValidationError({"order": ["Provide every qualification id exactly once."]})
        for index, item_id in enumerate(order):
            row = by_id[item_id]
            if row.sort_order != index:
                row.sort_order = index
                row.updated_by = actor
                row.save(update_fields=["sort_order", "updated_by", "updated_at"])
        record_event(
            action="STAFF_QUALIFICATIONS_REORDERED",
            entity_type="cms.staff_profile",
            entity_id=str(profile.pk),
            after={"count": len(order)},
            changed_fields=["sort_order"],
        )
        return list(qualifications_for_profile(profile))


def create_experience(site: Site, profile: StaffProfile, payload: dict, *, actor) -> StaffExperience:
    require_canonical_steward(site, profile, actor)
    employer = (payload.get("employer") or "").strip()
    if not employer:
        raise ValidationError({"employer": ["Enter an employer or organization name."]})
    starts_on, ends_on = _validate_dates(payload.get("starts_on"), payload.get("ends_on"))
    row = StaffExperience(
        staff_profile=profile,
        employer=employer,
        role_title=(payload.get("role_title") or "").strip(),
        starts_on=starts_on,
        ends_on=ends_on,
        sort_order=payload.get("sort_order") if payload.get("sort_order") is not None else _next_order(StaffExperience, profile),
        created_by=actor,
        updated_by=actor,
    )
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            row.save()
            record_event(
                action="STAFF_EXPERIENCE_CREATED",
                entity_type="cms.staff_experience",
                entity_id=str(row.pk),
                after=serialize_experience(row),
                changed_fields=sorted(serialize_experience(row)),
            )
    return row


def update_experience(
    site: Site, row: StaffExperience, payload: dict, *, actor, expected: str | None,
) -> StaffExperience:
    require_canonical_steward(site, row.staff_profile, actor)
    if not expected:
        raise StaffCredentialPreconditionRequired()
    if expected != experience_etag(row):
        raise StaffCredentialConflict()
    before = serialize_experience(row)
    if "employer" in payload:
        employer = (payload.get("employer") or "").strip()
        if not employer:
            raise ValidationError({"employer": ["Enter an employer or organization name."]})
        row.employer = employer
    if "role_title" in payload:
        row.role_title = (payload.get("role_title") or "").strip()
    starts = payload["starts_on"] if "starts_on" in payload else row.starts_on
    ends = payload["ends_on"] if "ends_on" in payload else row.ends_on
    row.starts_on, row.ends_on = _validate_dates(starts, ends)
    if "sort_order" in payload and payload["sort_order"] is not None:
        row.sort_order = int(payload["sort_order"])
    row.updated_by = actor
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            row.save()
            after = serialize_experience(row)
            changed = sorted(key for key in after if before.get(key) != after.get(key))
            record_event(
                action="STAFF_EXPERIENCE_UPDATED",
                entity_type="cms.staff_experience",
                entity_id=str(row.pk),
                before=before,
                after=after,
                changed_fields=changed,
            )
    return row


def delete_experience(site: Site, row: StaffExperience, *, actor, expected: str | None) -> None:
    require_canonical_steward(site, row.staff_profile, actor)
    if not expected:
        raise StaffCredentialPreconditionRequired()
    if expected != experience_etag(row):
        raise StaffCredentialConflict()
    before = serialize_experience(row)
    with hierarchy_write():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            row.delete()
            record_event(
                action="STAFF_EXPERIENCE_DELETED",
                entity_type="cms.staff_experience",
                entity_id=before["id"],
                before=before,
                after=None,
                changed_fields=sorted(before),
            )


def reorder_experiences(site: Site, profile: StaffProfile, order: list[UUID], *, actor) -> list[StaffExperience]:
    require_canonical_steward(site, profile, actor)
    with hierarchy_write(), transaction.atomic():
        rows = list(experiences_for_profile(profile).select_for_update())
        by_id = {row.pk: row for row in rows}
        if set(order) != set(by_id):
            raise ValidationError({"order": ["Provide every experience id exactly once."]})
        for index, item_id in enumerate(order):
            row = by_id[item_id]
            if row.sort_order != index:
                row.sort_order = index
                row.updated_by = actor
                row.save(update_fields=["sort_order", "updated_by", "updated_at"])
        record_event(
            action="STAFF_EXPERIENCES_REORDERED",
            entity_type="cms.staff_profile",
            entity_id=str(profile.pk),
            after={"count": len(order)},
            changed_fields=["sort_order"],
        )
        return list(experiences_for_profile(profile))
