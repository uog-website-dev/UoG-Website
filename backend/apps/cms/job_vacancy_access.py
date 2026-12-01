"""Object-level authorization and loading helpers for Job Vacancies."""
from __future__ import annotations

from uuid import UUID

from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import NotFound

from apps.cms.job_vacancy_domain import require_job_notice_admin
from apps.cms.job_vacancy_models import Vacancy, VacancyStatus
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


def _public_visible_statuses_queryset(site: Site):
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


def public_vacancies_for_site(site: Site, *, include_closed_history: bool = False):
    """Vacancies visible on the resolved public Host Site.

    - Drafts and ARCHIVED vacancies are NEVER publicly visible.
    - Published vacancies (including past-deadline) and previously published CLOSED/CANCELLED
      vacancies retain public detail access for history/instructions (AC07).
    - On the public board listing (include_closed_history=False), SiteJobNoticeSettings.archive_visibility
      governs whether closed/cancelled/past-deadline notices are listed or hidden.
    """
    base = _public_visible_statuses_queryset(site)
    public_history_filter = Q(status=VacancyStatus.PUBLISHED) | (
        Q(status__in=[VacancyStatus.CLOSED, VacancyStatus.CANCELLED])
        & Q(published_at__isnull=False)
    )
    qs = base.filter(public_history_filter)
    if include_closed_history:
        return qs

    visibility = (
        SiteJobNoticeSettings.objects.filter(site_id=site.pk)
        .values_list("archive_visibility", flat=True)
        .first()
        or JobNoticeArchiveVisibility.SHOW_CLOSED
    )
    if visibility == JobNoticeArchiveVisibility.HIDE_CLOSED:
        now = timezone.now()
        qs = qs.filter(status=VacancyStatus.PUBLISHED).filter(
            Q(closes_at__isnull=True) | Q(closes_at__gte=now)
        )
    return qs


def public_vacancy_by_slug(request, slug: str) -> Vacancy:
    """Resolve a public vacancy detail page by slug, retaining instructions/history after closing (AC07)."""
    site = getattr(request, "site", None)
    if site is None or not module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
        raise NotFound("Job Notice Board is not available for this Site.")
    vacancy = public_vacancies_for_site(site, include_closed_history=True).filter(slug=slug).first()
    if vacancy is None:
        raise NotFound("Vacancy was not found.")
    return vacancy
