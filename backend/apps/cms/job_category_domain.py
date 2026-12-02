"""Site-scoped Job Vacancy Category taxonomy domain (reusing apps.api.models.Category with kind=JOBS)."""
from __future__ import annotations

import re
from typing import Any
from uuid import UUID

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Count, Q
from django.utils.text import slugify
from rest_framework.exceptions import NotFound

from apps.api.models import Category
from apps.audit.context import audit_context, current_audit_context
from apps.cms.job_vacancy_access import public_vacancies_for_site
from apps.cms.job_vacancy_domain import (
    _record_revision,
    require_job_notice_admin,
)
from apps.cms.job_vacancy_models import Vacancy, VacancyRevisionEvent, VacancyStatus
from apps.organizations.hierarchy_lock import hierarchy_write
from apps.sites.jobs import invalidate_job_notice_cache
from apps.sites.models import Site

SAFE_CATEGORY_SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")

RECOMMENDED_JOB_CATEGORIES = (
    ("Academic", "academic", "Faculty, teaching, and academic leadership roles.", 10),
    ("Administrative", "administrative", "University administration, finance, and operations.", 20),
    ("Technical", "technical", "Laboratory, ICT, engineering, and technical staff.", 30),
    ("Research", "research", "Research fellows, project investigators, and grant positions.", 40),
)


class VacancyCategoryInUse(Exception):
    def __init__(self, vacancy_count: int):
        self.vacancy_count = vacancy_count
        super().__init__(
            f"This category is referenced by {vacancy_count} vacancy record(s). "
            "Reassign those vacancies to another active category before deleting, or deactivate it instead."
        )


def _unique_code(site: Site, slug: str) -> str:
    base = ("JOB_" + re.sub(r"[^A-Z0-9]+", "_", slug.upper()).strip("_"))[:56] or "JOB_CAT"
    candidate = base
    suffix = 2
    while Category.objects.filter(site_id=site.pk, code=candidate).exists():
        tail = f"_{suffix}"
        candidate = f"{base[: 64 - len(tail)]}{tail}"
        suffix += 1
    return candidate


def _get_site_job_category(site: Site, category_id) -> Category:
    try:
        uid = category_id if isinstance(category_id, UUID) else UUID(str(category_id))
    except (TypeError, ValueError, AttributeError) as error:
        raise NotFound("Vacancy category was not found.") from error
    category = Category.objects.filter(
        pk=uid, site_id=site.pk, kind=Category.Kind.JOBS
    ).first()
    if category is None:
        raise NotFound("Vacancy category was not found.")
    return category


def serialize_vacancy_category(category: Category, *, vacancy_count: int | None = None) -> dict:
    count = (
        vacancy_count
        if vacancy_count is not None
        else getattr(category, "vacancy_count", None)
    )
    if count is None:
        count = Vacancy.objects.filter(site_id=category.site_id, categories=category).count()
    return {
        "id": str(category.pk),
        "site": category.site_id,
        "code": category.code,
        "name": category.name,
        "slug": category.slug,
        "description": category.description,
        "position": category.position,
        "is_active": category.is_active,
        "vacancy_count": int(count),
        "created_at": category.created_at.isoformat() if category.created_at else None,
        "updated_at": category.updated_at.isoformat() if category.updated_at else None,
    }


def list_vacancy_categories(
    site: Site,
    *,
    actor,
    include_inactive: bool = True,
    request=None,
) -> list[dict]:
    require_job_notice_admin(actor, site, request=request)
    qs = (
        Category.objects.filter(site_id=site.pk, kind=Category.Kind.JOBS)
        .annotate(vacancy_count=Count("vacancies", filter=Q(vacancies__site_id=site.pk), distinct=True))
        .order_by("position", "name", "id")
    )
    if not include_inactive:
        qs = qs.filter(is_active=True)
    return [serialize_vacancy_category(cat) for cat in qs]


def create_vacancy_category(
    site: Site,
    data: dict[str, Any],
    *,
    actor,
    request=None,
) -> Category:
    require_job_notice_admin(actor, site, request=request)
    errors: dict[str, list[str]] = {}

    name_raw = data.get("name")
    name = name_raw.strip() if isinstance(name_raw, str) else ""
    if not name:
        errors["name"] = ["Category name is required."]
    elif len(name) > 255:
        errors["name"] = ["Category name must be 255 characters or fewer."]

    slug_raw = data.get("slug")
    if isinstance(slug_raw, str) and slug_raw.strip():
        slug = slug_raw.strip().lower()
    else:
        slug = slugify(name)[:128] if name else ""

    if not slug:
        errors.setdefault("slug", ["Use a category name or slug containing letters or numbers."])
    elif len(slug) > 128 or not SAFE_CATEGORY_SLUG_RE.match(slug):
        errors["slug"] = ["Use lowercase letters, digits, and single hyphens only."]
    elif Category.objects.filter(
        site_id=site.pk, kind=Category.Kind.JOBS, slug=slug
    ).exists():
        errors["slug"] = ["A vacancy category with this slug already exists on this Site."]

    position = data.get("position", 0)
    if isinstance(position, bool) or not isinstance(position, int) or position < 0:
        errors["position"] = ["Display order must be a whole number 0 or greater."]

    description_raw = data.get("description", "")
    description = description_raw.strip() if isinstance(description_raw, str) else ""

    is_active = data.get("is_active", True)
    if not isinstance(is_active, bool):
        errors["is_active"] = ["Active status must be true or false."]

    if errors:
        raise ValidationError(errors)

    with hierarchy_write(), transaction.atomic():
        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            category = Category(
                site=site,
                kind=Category.Kind.JOBS,
                code=_unique_code(site, slug),
                name=name,
                slug=slug,
                description=description,
                position=position,
                is_active=is_active,
                created_by=actor,
                updated_by=actor,
            )
            category.full_clean()
            category.save()
        invalidate_job_notice_cache(site.pk, include_main=True)
        return category


def update_vacancy_category(
    site: Site,
    category_id,
    data: dict[str, Any],
    *,
    actor,
    request=None,
) -> Category:
    """Rename, reorder, toggle active status, or explicitly change slug.

    AC03: Renaming `name` keeps `slug` stable unless `slug` is explicitly provided.
    """
    require_job_notice_admin(actor, site, request=request)
    with hierarchy_write(), transaction.atomic():
        category = _get_site_job_category(site, category_id)
        errors: dict[str, list[str]] = {}

        if "name" in data:
            name_raw = data["name"]
            name = name_raw.strip() if isinstance(name_raw, str) else ""
            if not name:
                errors["name"] = ["Category name is required."]
            elif len(name) > 255:
                errors["name"] = ["Category name must be 255 characters or fewer."]
            else:
                category.name = name

        # Preserve existing slug unless caller explicitly provides a non-empty slug
        if "slug" in data and data["slug"] is not None:
            slug_raw = data["slug"]
            slug = slug_raw.strip().lower() if isinstance(slug_raw, str) else ""
            if not slug or len(slug) > 128 or not SAFE_CATEGORY_SLUG_RE.match(slug):
                errors["slug"] = ["Use lowercase letters, digits, and single hyphens only."]
            elif (
                Category.objects.filter(site_id=site.pk, kind=Category.Kind.JOBS, slug=slug)
                .exclude(pk=category.pk)
                .exists()
            ):
                errors["slug"] = ["A vacancy category with this slug already exists on this Site."]
            else:
                category.slug = slug

        if "description" in data:
            desc_raw = data["description"]
            category.description = desc_raw.strip() if isinstance(desc_raw, str) else ""

        if "position" in data:
            pos = data["position"]
            if isinstance(pos, bool) or not isinstance(pos, int) or pos < 0:
                errors["position"] = ["Display order must be a whole number 0 or greater."]
            else:
                category.position = pos

        if "is_active" in data:
            if not isinstance(data["is_active"], bool):
                errors["is_active"] = ["Active status must be true or false."]
            else:
                category.is_active = data["is_active"]

        if errors:
            raise ValidationError(errors)

        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            category.updated_by = actor
            category.full_clean()
            category.save()
        invalidate_job_notice_cache(site.pk, include_main=True)
        return category


def delete_vacancy_category(
    site: Site,
    category_id,
    *,
    actor,
    reassign_to=None,
    request=None,
) -> dict:
    """Delete an unused category, or atomically reassign referencing vacancies first (AC05)."""
    require_job_notice_admin(actor, site, request=request)
    with hierarchy_write(), transaction.atomic():
        category = _get_site_job_category(site, category_id)
        referencing = list(
            Vacancy.objects.select_for_update()
            .filter(site_id=site.pk, categories=category)
            .order_by("pk")
        )
        reassigned_count = 0
        if referencing:
            if not reassign_to:
                raise VacancyCategoryInUse(len(referencing))
            target = _get_site_job_category(site, reassign_to)
            if target.pk == category.pk:
                raise ValidationError(
                    {"reassign_to": ["Choose a different active category on this Site for reassignment."]}
                )
            if not target.is_active:
                raise ValidationError(
                    {"reassign_to": ["Reassignment target must be an active category on this Site."]}
                )
            context = current_audit_context()
            with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
                for vacancy in referencing:
                    vacancy.categories.remove(category)
                    vacancy.categories.add(target)
                    vacancy.updated_by = actor
                    vacancy.save()
                    _record_revision(
                        vacancy,
                        event_type=VacancyRevisionEvent.UPDATED,
                        actor=actor,
                        changed_fields=["categories"],
                    )
                    reassigned_count += 1

        context = current_audit_context()
        with audit_context(actor_kind="USER", actor_id=str(actor.pk), request_id=context.request_id):
            from apps.cms.services.revisions import content_revision_delete

            with content_revision_delete(using=category._state.db or "default"):
                category.delete()

        invalidate_job_notice_cache(site.pk, include_main=True)
        return {"deleted": True, "reassigned_count": reassigned_count}


def seed_recommended_vacancy_categories(site: Site, *, actor, request=None) -> list[dict]:
    """Create missing starter categories (Academic, Administrative, Technical, Research) on demand."""
    require_job_notice_admin(actor, site, request=request)
    created_any = False
    with hierarchy_write(), transaction.atomic():
        for name, slug, description, position in RECOMMENDED_JOB_CATEGORIES:
            if Category.objects.filter(
                site_id=site.pk, kind=Category.Kind.JOBS, slug=slug
            ).exists():
                continue
            category = Category(
                site=site,
                kind=Category.Kind.JOBS,
                code=_unique_code(site, slug),
                name=name,
                slug=slug,
                description=description,
                position=position,
                is_active=True,
                created_by=actor,
                updated_by=actor,
            )
            category.full_clean()
            category.save()
            created_any = True
    if created_any:
        invalidate_job_notice_cache(site.pk, include_main=True)
    return list_vacancy_categories(site, actor=actor, include_inactive=True, request=request)


def public_applicable_vacancy_categories(
    site: Site,
    *,
    view: str = "active",
    now=None,
) -> list[dict]:
    """Return ONLY active, Site-applicable categories that have eligible visible vacancies.

    When University Main aggregates multiple Sites, categories sharing a slug are merged
    with deduplicated vacancy counts so visitors see one clean filter chip per slug.
    """
    visible_qs = public_vacancies_for_site(site, view=view, now=now)
    published_ids = list(visible_qs.values_list("pk", flat=True))
    if not published_ids:
        return []
    categories = (
        Category.objects.filter(
            kind=Category.Kind.JOBS,
            is_active=True,
            vacancies__pk__in=published_ids,
        )
        .annotate(
            vacancy_count=Count(
                "vacancies",
                filter=Q(vacancies__pk__in=published_ids),
                distinct=True,
            )
        )
        .filter(vacancy_count__gt=0)
        .order_by("position", "name", "id")
    )
    if not getattr(site, "is_main", False):
        return [
            {
                "id": str(cat.pk),
                "site": cat.site_id,
                "code": cat.code,
                "name": cat.name,
                "slug": cat.slug,
                "description": cat.description,
                "position": cat.position,
                "vacancy_count": int(cat.vacancy_count),
            }
            for cat in categories
        ]

    # Deduplicate aggregated categories by slug on University Main using distinct vacancy IDs.
    pairs = (
        Vacancy.categories.through.objects.filter(
            vacancy_id__in=published_ids,
            category__kind=Category.Kind.JOBS,
            category__is_active=True,
        )
        .values_list("category__slug", "vacancy_id")
    )
    vacancy_ids_by_slug: dict[str, set] = {}
    for slug, vac_id in pairs:
        vacancy_ids_by_slug.setdefault(slug, set()).add(vac_id)

    merged: list[dict] = []
    seen_slugs: set[str] = set()
    for cat in categories:
        if cat.slug in seen_slugs:
            continue
        seen_slugs.add(cat.slug)
        merged.append(
            {
                "id": str(cat.pk),
                "site": cat.site_id,
                "code": cat.code,
                "name": cat.name,
                "slug": cat.slug,
                "description": cat.description,
                "position": cat.position,
                "vacancy_count": len(vacancy_ids_by_slug.get(cat.slug, ())),
            }
        )
    return merged
