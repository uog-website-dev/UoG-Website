"""Object-level authorization and consistent boundary visibility helpers for Job Vacancies."""
from __future__ import annotations

from datetime import datetime
from uuid import UUID

from django.db.models import Case, IntegerField, Q, Value, When
from django.utils import timezone
from rest_framework.exceptions import NotFound

from apps.authorization.access import organization_ids_in_scope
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


def _site_scope_clauses(site: Site) -> tuple[Q | None, set[int]]:
    """Build strict per-Site (site_id, organization_id__in=subtree) query clauses.

    - College/non-main Site: strictly its own Site + its mapped Organization subtree.
    - University Main Site: its own Site + its mapped Organization subtree OR each
      eligible child Site (JOB_NOTICE_BOARD enabled & public_aggregation_eligible=True)
      scoped to that child Site's mapped Organization subtree.
    """
    scope = resolve_job_notice_organization_scope(site)
    clauses = Q()
    has_clause = False
    allowed_org_ids: set[int] = set()

    if site.organization_unit_id:
        own_org_ids = list(organization_ids_in_scope(site.organization_unit_id))
        if own_org_ids:
            clauses |= Q(site_id=site.pk, organization_id__in=own_org_ids)
            allowed_org_ids.update(own_org_ids)
            has_clause = True

    agg_site_ids = list(scope.get("aggregation_site_ids") or [])
    if agg_site_ids:
        agg_sites = Site.objects.filter(pk__in=agg_site_ids).only("id", "organization_unit_id")
        for child_site in agg_sites:
            if not child_site.organization_unit_id:
                continue
            child_org_ids = list(organization_ids_in_scope(child_site.organization_unit_id))
            if child_org_ids:
                clauses |= Q(site_id=child_site.pk, organization_id__in=child_org_ids)
                allowed_org_ids.update(child_org_ids)
                has_clause = True

    return (clauses if has_clause else None), allowed_org_ids


def public_allowed_organization_ids(site: Site) -> set[int]:
    """Return the complete set of OrganizationUnit IDs allowed in `site`'s public scope."""
    if not module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
        return set()
    _, allowed_org_ids = _site_scope_clauses(site)
    return allowed_org_ids


def _public_base_queryset(site: Site):
    if not module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
        return Vacancy.objects.none()
    clauses, _ = _site_scope_clauses(site)
    if clauses is None:
        return Vacancy.objects.none()
    return Vacancy.objects.select_related("site", "organization").filter(clauses)


def _scheduled_visible_q(current_now: datetime) -> Q:
    return Q(scheduled_publish_at__isnull=True) | Q(scheduled_publish_at__lte=current_now)


def _open_q(current_now: datetime) -> Q:
    """Published notices currently open for applications (inclusive opens_at/closes_at)."""
    return (
        Q(status=VacancyStatus.PUBLISHED)
        & Q(lifecycle_override=VacancyLifecycleOverride.NONE)
        & _scheduled_visible_q(current_now)
        & (Q(opens_at__isnull=True) | Q(opens_at__lte=current_now))
        & (Q(closes_at__isnull=True) | Q(closes_at__gte=current_now))
    )


def _upcoming_q(current_now: datetime) -> Q:
    """Published notices whose application window has not opened yet."""
    return (
        Q(status=VacancyStatus.PUBLISHED)
        & Q(lifecycle_override=VacancyLifecycleOverride.NONE)
        & _scheduled_visible_q(current_now)
        & Q(opens_at__gt=current_now)
        & (Q(closes_at__isnull=True) | Q(closes_at__gte=current_now))
    )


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


def filter_public_vacancies_by_status(
    qs,
    status_code: str,
    *,
    now: datetime,
    view: str = "active",
    archive_visibility: str = JobNoticeArchiveVisibility.SHOW_CLOSED,
):
    """Apply a public application status filter (OPEN/UPCOMING/CLOSED) safely on an already-scoped queryset."""
    code = (status_code or "").strip().upper()
    if not code or code == "ALL":
        return qs
    if code == "OPEN":
        return qs.filter(_open_q(now))
    if code == "UPCOMING":
        return qs.filter(_upcoming_q(now))
    if code == "CLOSED":
        if archive_visibility == JobNoticeArchiveVisibility.HIDE_CLOSED:
            return qs.none()
        closed_q = _closed_or_cancelled_published_q(now)
        if view == "archive" and archive_visibility == JobNoticeArchiveVisibility.ARCHIVE_TAB:
            closed_q = closed_q | (Q(status=VacancyStatus.ARCHIVED) & Q(published_at__isnull=False))
        return qs.filter(closed_q)
    # Reject/empty unknown or non-public statuses (e.g. DRAFT, ARCHIVED) so private records never leak.
    return qs.none()


def public_vacancies_for_site(
    site: Site,
    *,
    view: str = "active",
    now: datetime | None = None,
    include_closed_history: bool = False,
):
    """Vacancies visible on the resolved public Host Site with consistent boundary semantics.

    - DRAFT and future-scheduled notices are NEVER visible publicly (AC01).
    - ARCHIVED vacancies are ALWAYS absent from active lists and widgets (AC05/AC08).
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

    # Default active listing (ARCHIVED is ALWAYS absent — AC08)
    if visibility in (JobNoticeArchiveVisibility.HIDE_CLOSED, JobNoticeArchiveVisibility.ARCHIVE_TAB):
        return base.filter(_open_or_upcoming_q(current_now))

    # SHOW_CLOSED: show published (including closed/cancelled published), excluding ARCHIVED & future-scheduled
    return base.filter(
        Q(status__in=[VacancyStatus.PUBLISHED, VacancyStatus.CLOSED, VacancyStatus.CANCELLED])
        & _scheduled_visible_q(current_now)
    )


def public_vacancy_by_slug(request, slug: str, *, now: datetime | None = None) -> Vacancy:
    """Resolve a public vacancy detail record by canonical slug or UUID strictly within Site scope.

    - Enforces JOB_NOTICE_BOARD module activation and Site/Organization eligibility.
    - Returns safe 404 for drafts, future-scheduled, archived (when policy hides them),
      ineligible child-Site records, foreign-Site records, or malformed identifiers.
    """
    site = getattr(request, "site", None)
    if site is None or not module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
        raise NotFound("Job Notice Board is not available for this Site.")
    ident = (slug or "").strip()
    if not ident:
        raise NotFound("Vacancy was not found.")

    eligible_qs = public_vacancies_for_site(site, now=now, include_closed_history=True).annotate(
        _site_priority=Case(
            When(site_id=site.pk, then=Value(0)),
            default=Value(1),
            output_field=IntegerField(),
        )
    )

    vacancy = eligible_qs.filter(slug=ident.lower()).order_by("_site_priority", "id").first()
    if vacancy is None:
        try:
            uid = UUID(ident)
        except (TypeError, ValueError, AttributeError):
            uid = None
        if uid is not None:
            vacancy = eligible_qs.filter(pk=uid).first()

    if vacancy is None:
        raise NotFound("Vacancy was not found.")
    return vacancy
