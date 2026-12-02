"""Object-level authorization and consistent boundary visibility helpers for Job Vacancies."""
from __future__ import annotations

from datetime import datetime
from uuid import UUID

from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import NotFound

from apps.cms.job_vacancy_domain import require_job_notice_admin
from apps.cms.job_vacancy_models import Vacancy, VacancyLifecycleOverride, VacancyStatus
from apps.sites.jobs import (
    JOB_NOTICE_BOARD_MODULE_CODE,
    resolve_job_notice_organization_scope,
)
from apps.sites.models import Site
from apps.sites.models.job_notice_settings import JobNoticeArchiveVisibility, SiteJobNoticeSettings
from apps.sites.selectors.modules import module_is_available


def load_site(site_pk: int) -> Site:
    site = Site.objects.select_related("organization_unit").filter(pk=site_pk).first()
    if site is None:
        raise NotFound("Site was not found.")
    return site


def admin_vacancy_only(actor, site: Site, vacancy_id, *, request=None) -> Vacancy:
    """Authorize Site Admin + JOB_NOTICE_BOARD and load a Vacancy strictly owned by `site`."""
    require_job_notice_admin(actor, site, request=request)
    try:
        uid = vacancy_id if isinstance(vacancy_id, UUID) else UUID(str(vacancy_id))
    except (TypeError, ValueError, AttributeError) as error:
        raise NotFound("Vacancy was not found.") from error
    vacancy = (
        Vacancy.objects.select_related("site", "organization", "created_by", "updated_by")
        .filter(pk=uid, site_id=site.pk)
        .first()
    )
    if vacancy is None:
        raise NotFound("Vacancy was not found.")
    return vacancy


def _site_archive_visibility(site: Site) -> str:
    return (
        SiteJobNoticeSettings.objects.filter(site_id=site.pk)
        .values_list("archive_visibility", flat=True)
        .first()
        or JobNoticeArchiveVisibility.SHOW_CLOSED
    )


def _public_base_queryset(site: Site):
    if not module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
        return Vacancy.objects.none()
    scope = resolve_job_notice_organization_scope(site)
    site_ids = [site.pk, *scope.get("aggregation_site_ids", [])]
    org_ids = list(scope.get("organization_ids") or [])
    if not org_ids:
        return Vacancy.objects.none()
    return Vacancy.objects.select_related("site", "organization").filter(
        site_id__in=site_ids,
        organization_id__in=org_ids,
    )


def _scheduled_visible_q(current_now: datetime) -> Q:
    return Q(scheduled_publish_at__isnull=True) | Q(scheduled_publish_at__lte=current_now)


def _open_or_upcoming_q(current_now: datetime) -> Q:
    """Published notices without a CLOSED/CANCELLED override and within/before their inclusive deadline."""
    return (
        Q(status=VacancyStatus.PUBLISHED)
        & Q(lifecycle_override=VacancyLifecycleOverride.NONE)
        & _scheduled_visible_q(current_now)
        & (Q(closes_at__isnull=True) | Q(closes_at__gte=current_now))
    )


def _closed_or_cancelled_published_q(current_now: datetime) -> Q:
    """Published notices whose inclusive deadline passed or that were manually closed/cancelled."""
    return (
        Q(status__in=[VacancyStatus.PUBLISHED, VacancyStatus.CLOSED, VacancyStatus.CANCELLED])
        & Q(published_at__isnull=False)
        & _scheduled_visible_q(current_now)
        & (
            Q(lifecycle_override__in=[VacancyLifecycleOverride.CLOSED, VacancyLifecycleOverride.CANCELLED])
            | Q(status__in=[VacancyStatus.CLOSED, VacancyStatus.CANCELLED])
            | Q(closes_at__lt=current_now)
        )
    )


def public_vacancies_for_site(
    site: Site,
    *,
    view: str = "active",
    now: datetime | None = None,
    include_closed_history: bool = False,
):
    """Vacancies visible on the resolved public Host Site with consistent boundary semantics.

    - DRAFT and future-scheduled notices are NEVER visible publicly (AC01).
    - ARCHIVED vacancies are ALWAYS absent from active lists and widgets (AC05).
    - ``view="active"`` (default board view):
        * ``SHOW_CLOSED``: published active + published closed/cancelled notices (never ARCHIVED).
        * ``ARCHIVE_TAB``: only open/upcoming published notices (closed/cancelled & archived move to ``view="archive"``).
        * ``HIDE_CLOSED``: only open/upcoming published notices.
    - ``view="archive"``:
        * ``HIDE_CLOSED``: empty queryset.
        * ``SHOW_CLOSED`` / ``ARCHIVE_TAB``: closed/cancelled published notices plus previously published ARCHIVED notices.
    - ``view="widget"``:
        * Active, non-archived, non-closed/non-cancelled published notices only.
    """
    current_now = now or timezone.now()
    base = _public_base_queryset(site)
    visibility = _site_archive_visibility(site)

    if include_closed_history:
        allowed = (
            (Q(status=VacancyStatus.PUBLISHED) & _scheduled_visible_q(current_now))
            | (
                Q(status__in=[VacancyStatus.CLOSED, VacancyStatus.CANCELLED])
                & Q(published_at__isnull=False)
                & _scheduled_visible_q(current_now)
            )
        )
        if visibility == JobNoticeArchiveVisibility.ARCHIVE_TAB:
            allowed = allowed | (Q(status=VacancyStatus.ARCHIVED) & Q(published_at__isnull=False))
        return base.filter(allowed)

    if view == "widget":
        return base.filter(_open_or_upcoming_q(current_now))

    if view == "archive":
        if visibility == JobNoticeArchiveVisibility.HIDE_CLOSED:
            return Vacancy.objects.none()
        archive_q = _closed_or_cancelled_published_q(current_now)
        if visibility == JobNoticeArchiveVisibility.ARCHIVE_TAB:
            archive_q = archive_q | (Q(status=VacancyStatus.ARCHIVED) & Q(published_at__isnull=False))
        return base.filter(archive_q)

    # Default active listing (ARCHIVED is ALWAYS absent — AC05)
    if visibility in (JobNoticeArchiveVisibility.HIDE_CLOSED, JobNoticeArchiveVisibility.ARCHIVE_TAB):
        return base.filter(_open_or_upcoming_q(current_now))

    # SHOW_CLOSED: show published (including closed/cancelled published), excluding ARCHIVED & future-scheduled
    return base.filter(
        Q(status__in=[VacancyStatus.PUBLISHED, VacancyStatus.CLOSED, VacancyStatus.CANCELLED])
        & _scheduled_visible_q(current_now)
    )


def public_vacancy_by_slug(request, slug: str, *, now: datetime | None = None) -> Vacancy:
    """Resolve a public vacancy detail page by slug, respecting DRAFT/scheduled/archive policy."""
    site = getattr(request, "site", None)
    if site is None or not module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
        raise NotFound("Job Notice Board is not available for this Site.")
    vacancy = (
        public_vacancies_for_site(site, now=now, include_closed_history=True)
        .filter(slug=slug)
        .first()
    )
    if vacancy is None:
        raise NotFound("Vacancy was not found.")
    return vacancy
