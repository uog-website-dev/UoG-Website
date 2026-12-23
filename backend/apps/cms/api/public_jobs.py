"""Host-resolved public Job Notice Board routes enforcing module activation, scope, categories, search, filters, sorting, pagination, lifecycle boundaries, and safe external links.

This module publishes read-only vacancy notices and optional external apply links.
It never exposes application submission, CV upload, or applicant record endpoints.
"""
from __future__ import annotations

import hashlib
import ipaddress
import math
import re
import time
from datetime import datetime
from uuid import UUID

from django.db.models import Count, Exists, F, OuterRef, Q
from django.db.models.functions import Lower
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView

from apps.api.models import Category
from apps.authorization.access import organization_ids_in_scope
from apps.cms.blocks import sanitize_rich_text
from apps.cms.job_category_domain import public_applicable_vacancy_categories
from apps.cms.job_document_domain import serialize_public_vacancy_documents
from apps.cms.job_notice_domain import serialize_public_vacancy_notices
from apps.cms.job_vacancy_alphabet import (
    LATIN_ALPHABET,
    OTHER_LETTER,
    parse_vacancy_letter,
)
from apps.cms.job_vacancy_access import (
    _closed_or_cancelled_published_q,
    _open_q,
    _upcoming_q,
    filter_public_vacancies_by_status,
    public_allowed_organization_ids,
    public_vacancies_for_site,
    public_vacancy_by_slug,
)
from apps.cms.job_vacancy_domain import evaluate_vacancy_application
from apps.cms.job_vacancy_models import (
    Vacancy,
    VacancyEmploymentType,
    VacancySalaryDisclosure,
    VacancyStatus,
    VacancyWorkplaceMode,
)
from apps.organizations.models import OrganizationUnit
from apps.sites.jobs import (
    JOB_NOTICE_BOARD_MODULE_CODE,
    public_job_notice_settings_payload,
    resolve_job_notice_organization_scope,
)
from apps.sites.models.job_notice_settings import JobNoticeArchiveVisibility, JobNoticeSort
from apps.sites.selectors.modules import module_is_available


class JobNoticePublicThrottle(SimpleRateThrottle):
    """Bound anonymous Job Notice Board reads per Host Site and visitor IP."""

    scope = "job_notice_public"
    rate = "120/min"

    def get_cache_key(self, request, view):
        site = getattr(request, "site", None)
        peer = request.META.get("REMOTE_ADDR", "")
        try:
            from apps.cms.api.widget_runtime import nginx_addresses

            forwarded = request.META.get("HTTP_X_REAL_IP", peer)
            address = forwarded if peer in nginx_addresses(int(time.monotonic() // 60)) else peer
            address = str(ipaddress.ip_address(address))
        except (ValueError, OSError):
            address = peer
        visitor = hashlib.sha256(address.encode()).hexdigest()
        return f"cms:job-notice-public:{site.pk if site else 'none'}:{visitor}"


class PublicJobNoticeBoardResponse(serializers.Serializer):
    count = serializers.IntegerField()
    next = serializers.URLField(allow_null=True)
    previous = serializers.URLField(allow_null=True)
    page = serializers.IntegerField()
    page_size = serializers.IntegerField()
    total_pages = serializers.IntegerField()
    results = serializers.ListField(child=serializers.DictField())
    categories = serializers.ListField(child=serializers.DictField())
    organizations = serializers.ListField(child=serializers.DictField())
    status_counts = serializers.DictField()
    letter_counts = serializers.ListField(child=serializers.DictField())
    letter = serializers.CharField(allow_null=True)
    archive_count = serializers.IntegerField()
    sort = serializers.CharField()
    status = serializers.CharField()
    timezone = serializers.CharField()
    settings = serializers.DictField()
    scope_mode = serializers.CharField()
    view = serializers.CharField()


class PublicVacancyDetailResponse(serializers.Serializer):
    id = serializers.UUIDField()
    site_code = serializers.CharField(allow_null=True)
    site_name = serializers.CharField(allow_null=True)
    organization_id = serializers.IntegerField(allow_null=True)
    organization_name = serializers.CharField(allow_null=True)
    categories = serializers.ListField(child=serializers.DictField())
    reference_number = serializers.CharField()
    title = serializers.CharField()
    slug = serializers.CharField()
    canonical_path = serializers.CharField()
    seo = serializers.DictField()
    breadcrumbs = serializers.ListField(child=serializers.DictField())
    summary = serializers.CharField()
    description = serializers.CharField()
    duties = serializers.CharField()
    requirements = serializers.CharField()
    positions_count = serializers.IntegerField()
    location = serializers.CharField()
    workplace_mode = serializers.CharField()
    employment_category = serializers.CharField()
    employment_type = serializers.CharField()
    experience_level = serializers.CharField()
    experience_years_min = serializers.IntegerField(allow_null=True)
    experience_years_max = serializers.IntegerField(allow_null=True)
    salary_disclosure = serializers.CharField()
    salary_min = serializers.CharField(allow_null=True)
    salary_max = serializers.CharField(allow_null=True)
    salary_currency = serializers.CharField(allow_null=True)
    salary_period = serializers.CharField(allow_null=True)
    salary_note = serializers.CharField()
    application_mode = serializers.CharField()
    application_instructions = serializers.CharField()
    application_contact = serializers.CharField()
    external_apply_label = serializers.CharField()
    external_apply_domain = serializers.CharField(allow_null=True)
    effective_timezone = serializers.CharField()
    opens_at = serializers.DateTimeField(allow_null=True)
    closes_at = serializers.DateTimeField(allow_null=True)
    original_closes_at = serializers.DateTimeField(allow_null=True)
    original_closes_at_display = serializers.CharField(allow_null=True)
    deadline_amended_count = serializers.IntegerField()
    opens_at_local = serializers.CharField(allow_null=True)
    closes_at_local = serializers.CharField(allow_null=True)
    opens_at_display = serializers.CharField(allow_null=True)
    closes_at_display = serializers.CharField(allow_null=True)
    editorial_status = serializers.CharField()
    application_status = serializers.CharField()
    application_state = serializers.CharField()
    lifecycle_override = serializers.CharField()
    lifecycle_reason = serializers.CharField()
    is_accepting_applications = serializers.BooleanField()
    cta = serializers.DictField()
    documents = serializers.ListField(child=serializers.DictField())
    notices = serializers.ListField(child=serializers.DictField())
    status = serializers.CharField()
    published_at = serializers.DateTimeField(allow_null=True)


def filter_public_vacancies_by_category(qs, category_identifier: str):
    """Filter a Site-scoped public vacancy queryset by category UUID or slug without M2M row duplication."""
    ident = (category_identifier or "").strip()
    if not ident:
        return qs
    try:
        uid = UUID(ident)
        subq = Category.objects.filter(
            vacancies=OuterRef("pk"),
            pk=uid,
            kind=Category.Kind.JOBS,
            is_active=True,
            site_id=OuterRef("site_id"),
        )
    except ValueError:
        subq = Category.objects.filter(
            vacancies=OuterRef("pk"),
            slug=ident.lower(),
            kind=Category.Kind.JOBS,
            is_active=True,
            site_id=OuterRef("site_id"),
        )
    return qs.filter(Exists(subq))


def filter_public_vacancies_by_organization(qs, site, organization_identifier: str):
    """Filter strictly within the resolved Site's allowed Organization subtree (never bypasses Site scope)."""
    ident = (organization_identifier or "").strip()
    if not ident:
        return qs
    allowed_org_ids = public_allowed_organization_ids(site)
    if not allowed_org_ids:
        return qs.none()

    requested_org = None
    if ident.isdigit():
        requested_org = OrganizationUnit.objects.filter(pk=int(ident)).only("id").first()
    else:
        requested_org = OrganizationUnit.objects.filter(code__iexact=ident).only("id").first()
    if requested_org is None:
        return qs.none()

    # Selecting a parent org filters to its subtree intersected with this Site's allowed scope.
    requested_subtree = set(organization_ids_in_scope(requested_org.pk))
    effective_ids = allowed_org_ids & requested_subtree
    if not effective_ids:
        return qs.none()
    return qs.filter(organization_id__in=effective_ids)


def filter_public_vacancies_by_search(qs, raw_search: str):
    """Search published public fields by title, reference number, or keyword without leaking private data."""
    term = (raw_search or "").strip()
    if not term:
        return qs
    cat_match = Category.objects.filter(
        vacancies=OuterRef("pk"),
        kind=Category.Kind.JOBS,
        is_active=True,
        site_id=OuterRef("site_id"),
        name__icontains=term,
    )
    return qs.filter(
        Q(reference_number__icontains=term)
        | Q(title__icontains=term)
        | Q(summary__icontains=term)
        | Q(description__icontains=term)
        | Q(duties__icontains=term)
        | Q(requirements__icontains=term)
        | Q(location__icontains=term)
        | Q(organization__name__icontains=term)
        | Q(organization__code__icontains=term)
        | Exists(cat_match)
    )


def filter_public_vacancies_by_letter(qs, letter: str | None):
    """Restrict to Latin A–Z initial or Other grouping. ``None`` means All."""
    if letter is None:
        return qs
    if letter == OTHER_LETTER:
        return qs.filter(title_letter="")
    return qs.filter(title_letter=letter)


def apply_letter_and_search(qs, *, letter: str | None, search: str):
    """Combine alphabetical letter browsing with keyword/reference search.

    AC02: letter combines with all other filters (search applied here).
    AC05: Other grouping uses blank ``title_letter``.
    AC06: Reference-number matches remain discoverable regardless of selected letter.
    """
    term = (search or "").strip()
    if letter is None and not term:
        return qs
    if letter is None:
        return filter_public_vacancies_by_search(qs, term)
    if not term:
        return filter_public_vacancies_by_letter(qs, letter)

    letter_qs = filter_public_vacancies_by_letter(qs, letter)
    letter_matched = filter_public_vacancies_by_search(letter_qs, term)
    # Reference-number hits bypass the title-letter restriction (AC06).
    reference_matched = qs.filter(reference_number__icontains=term)
    return qs.filter(Q(pk__in=letter_matched.values("pk")) | Q(pk__in=reference_matched.values("pk")))


def public_vacancy_letter_facets(qs) -> list[dict]:
    """Return A–Z + Other letter availability/counts for the current filtered queryset (before letter)."""
    rows = (
        qs.values("title_letter")
        .annotate(vacancy_count=Count("id", distinct=True))
    )
    counts: dict[str, int] = {}
    other_count = 0
    for row in rows:
        letter = (row["title_letter"] or "").upper()
        total = int(row["vacancy_count"] or 0)
        if letter in LATIN_ALPHABET:
            counts[letter] = counts.get(letter, 0) + total
        else:
            other_count += total
    facets = [
        {
            "value": letter,
            "label": letter,
            "available": counts.get(letter, 0) > 0,
            "count": int(counts.get(letter, 0)),
        }
        for letter in LATIN_ALPHABET
    ]
    facets.append(
        {
            "value": OTHER_LETTER,
            "label": "Other",
            "available": other_count > 0,
            "count": other_count,
        }
    )
    return facets


def public_applicable_vacancy_organizations(base_qs) -> list[dict]:
    """Return in-scope Organizations represented in the current public listing queryset."""
    rows = (
        base_qs.values(
            "organization_id",
            "organization__code",
            "organization__name",
            "organization__organization_type__code",
        )
        .annotate(vacancy_count=Count("id", distinct=True))
        .filter(organization_id__isnull=False, vacancy_count__gt=0)
        .order_by(Lower("organization__name"), "organization_id")
    )
    return [
        {
            "id": row["organization_id"],
            "code": row["organization__code"] or "",
            "name": row["organization__name"] or "",
            "unit_type": row["organization__organization_type__code"] or "",
            "vacancy_count": int(row["vacancy_count"]),
        }
        for row in rows
    ]


def apply_public_vacancy_sort(qs, sort_key: str):
    """Apply deterministic sorting with UUID `id` as the final tie-breaker."""
    if sort_key == JobNoticeSort.PUBLISHED_DESC:
        return qs.order_by(F("published_at").desc(nulls_last=True), "-updated_at", "id")
    if sort_key == JobNoticeSort.TITLE_ASC:
        return qs.order_by("title_sort_key", "title", "id")
    if sort_key == JobNoticeSort.DEPARTMENT_ASC:
        return qs.order_by(Lower("organization__name"), "title_sort_key", "id")
    return qs.order_by(F("closes_at").asc(nulls_last=True), F("published_at").desc(nulls_last=True), "id")


_HTML_TAG_RE = re.compile(r"<[^>]+>")


def _plain_seo_text(raw: str, max_len: int) -> str:
    cleaned = re.sub(r"\s+", " ", _HTML_TAG_RE.sub(" ", raw or "")).strip()
    if len(cleaned) <= max_len:
        return cleaned
    return cleaned[: max_len - 1].rstrip() + "…"


def serialize_public_vacancy(
    vacancy: Vacancy,
    *,
    site_settings=None,
    current_site=None,
    now: datetime | None = None,
    include_attachments: bool = True,
) -> dict:
    disclosed = vacancy.salary_disclosure != VacancySalaryDisclosure.NOT_DISCLOSED
    cats = [
        {
            "id": str(cat.pk),
            "code": cat.code,
            "name": cat.name,
            "slug": cat.slug,
        }
        for cat in vacancy.categories.filter(kind=Category.Kind.JOBS).order_by(
            "position", "name", "id"
        )
    ]
    app_eval = evaluate_vacancy_application(vacancy, site_settings=site_settings, now=now)
    # Strip internal editorial scheduling flag from public responses (AC06).
    public_app_eval = {k: v for k, v in app_eval.items() if k != "is_scheduled_pending"}
    documents_payload = serialize_public_vacancy_documents(vacancy, now=now) if include_attachments else []
    notices_payload = serialize_public_vacancy_notices(vacancy, now=now) if include_attachments else []

    raw_list_path = (
        site_settings.get("public_list_path")
        if isinstance(site_settings, dict)
        else getattr(site_settings, "public_list_path", None)
    ) or "/jobs"
    list_path = "/" + str(raw_list_path).strip("/") if str(raw_list_path).strip("/") else "/jobs"
    canonical_path = f"{list_path}/{vacancy.slug}"
    site_display_name = (
        (current_site.name if current_site is not None else None)
        or (vacancy.site.name if vacancy.site_id else None)
        or "University of Gondar"
    )
    meta_title = _plain_seo_text(
        f"{vacancy.title} ({vacancy.reference_number}) | {site_display_name}", 120
    )
    desc_source = vacancy.summary or vacancy.description or f"Vacancy announcement from {site_display_name}"
    meta_description = _plain_seo_text(desc_source, 300)
    robots = "noindex, follow" if vacancy.status == VacancyStatus.ARCHIVED else "index, follow"

    return {
        "id": str(vacancy.pk),
        "site_code": vacancy.site.code if vacancy.site_id else None,
        "site_name": vacancy.site.name if vacancy.site_id else None,
        "organization_id": vacancy.organization_id,
        "organization_name": vacancy.organization.name if vacancy.organization_id else None,
        "categories": cats,
        "reference_number": vacancy.reference_number,
        "title": vacancy.title,
        "slug": vacancy.slug,
        "canonical_path": canonical_path,
        "seo": {
            "meta_title": meta_title,
            "meta_description": meta_description,
            "canonical_path": canonical_path,
            "robots": robots,
        },
        "breadcrumbs": [
            {"label": "Home", "href": "/"},
            {"label": "Job Notice Board", "href": list_path},
            {"label": vacancy.title, "href": canonical_path},
        ],
        "summary": vacancy.summary,
        "description": sanitize_rich_text(vacancy.description),
        "duties": sanitize_rich_text(vacancy.duties),
        "requirements": sanitize_rich_text(vacancy.requirements),
        "positions_count": vacancy.positions_count,
        "location": vacancy.location,
        "workplace_mode": vacancy.workplace_mode,
        "employment_category": vacancy.employment_category,
        "employment_type": vacancy.employment_type,
        "experience_level": vacancy.experience_level,
        "experience_years_min": vacancy.experience_years_min,
        "experience_years_max": vacancy.experience_years_max,
        "salary_disclosure": vacancy.salary_disclosure,
        "salary_min": str(vacancy.salary_min) if (disclosed and vacancy.salary_min is not None) else None,
        "salary_max": str(vacancy.salary_max) if (disclosed and vacancy.salary_max is not None) else None,
        "salary_currency": vacancy.salary_currency if disclosed else None,
        "salary_period": vacancy.salary_period if disclosed else None,
        "salary_note": vacancy.salary_note if disclosed else "",
        "application_mode": vacancy.application_mode,
        "application_instructions": sanitize_rich_text(vacancy.application_instructions),
        "application_contact": vacancy.application_contact,
        "external_apply_label": vacancy.external_apply_label,
        "opens_at": vacancy.opens_at.isoformat() if vacancy.opens_at else None,
        "closes_at": vacancy.closes_at.isoformat() if vacancy.closes_at else None,
        **public_app_eval,
        "documents": documents_payload,
        "notices": notices_payload,
        "status": vacancy.status,
        "published_at": vacancy.published_at.isoformat() if vacancy.published_at else None,
    }


class PublicSiteJobNoticeCategories(APIView):
    authentication_classes = []
    permission_classes = []
    throttle_classes = [JobNoticePublicThrottle]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        response["Vary"] = "Host"
        return response

    @extend_schema(
        operation_id="v1_site_context_jobs_categories_list",
        tags=["Public Job Notice Board"],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request):
        site = getattr(request, "site", None)
        if site is None or not module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
            raise NotFound("Job Notice Board is not available for this Site.")
        return Response({"results": public_applicable_vacancy_categories(site)})


class PublicSiteJobNotices(APIView):
    authentication_classes = []
    permission_classes = []
    throttle_classes = [JobNoticePublicThrottle]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        response["Vary"] = "Host"
        return response

    @extend_schema(
        operation_id="v1_site_context_jobs_list",
        tags=["Public Job Notice Board"],
        parameters=[
            OpenApiParameter("view", str, OpenApiParameter.QUERY),
            OpenApiParameter("status", str, OpenApiParameter.QUERY),
            OpenApiParameter("category", str, OpenApiParameter.QUERY),
            OpenApiParameter("organization", str, OpenApiParameter.QUERY),
            OpenApiParameter("employment_type", str, OpenApiParameter.QUERY),
            OpenApiParameter("workplace_mode", str, OpenApiParameter.QUERY),
            OpenApiParameter("search", str, OpenApiParameter.QUERY),
            OpenApiParameter("q", str, OpenApiParameter.QUERY),
            OpenApiParameter("letter", str, OpenApiParameter.QUERY),
            OpenApiParameter("sort", str, OpenApiParameter.QUERY),
            OpenApiParameter("page", int, OpenApiParameter.QUERY),
            OpenApiParameter("page_size", int, OpenApiParameter.QUERY),
        ],
        responses={200: PublicJobNoticeBoardResponse},
        description=(
            "Public Job Notice Board for the Host-resolved Site. Enforces strict Site-to-Organization "
            "subtree tenancy, University Main read-only eligible aggregation without duplicates, "
            "server-side search, All/A–Z/Other alphabetical browsing, combined filters, deterministic "
            "sorting, and pagination."
        ),
    )
    def get(self, request):
        site = getattr(request, "site", None)
        if site is None or not module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
            raise NotFound("Job Notice Board is not available for this Site.")
        settings_payload = public_job_notice_settings_payload(site)
        if settings_payload is None:
            raise NotFound("Job Notice Board is not available for this Site.")
        scope = resolve_job_notice_organization_scope(site)
        version = settings_payload.get("version", 0)
        archive_visibility = (
            settings_payload.get("archive_visibility") or JobNoticeArchiveVisibility.SHOW_CLOSED
        )
        now = timezone.now()

        raw_view = (request.query_params.get("view") or "active").strip().lower()
        view = "archive" if raw_view == "archive" else "active"

        # Strict query-layer Site & Organization subtree scope (client site/site_id params are ignored).
        base_qs = public_vacancies_for_site(site, view=view, now=now)
        organizations_payload = public_applicable_vacancy_organizations(base_qs)

        qs = base_qs

        cat_param = (request.query_params.get("category") or "").strip()
        if cat_param:
            qs = filter_public_vacancies_by_category(qs, cat_param)

        org_param = (request.query_params.get("organization") or "").strip()
        if org_param:
            qs = filter_public_vacancies_by_organization(qs, site, org_param)

        emp_type = (request.query_params.get("employment_type") or "").strip().upper()
        if emp_type:
            if emp_type in VacancyEmploymentType.values:
                qs = qs.filter(employment_type=emp_type)
            else:
                qs = qs.none()

        workplace = (request.query_params.get("workplace_mode") or "").strip().upper()
        if workplace:
            if workplace in VacancyWorkplaceMode.values:
                qs = qs.filter(workplace_mode=workplace)
            else:
                qs = qs.none()

        search = (request.query_params.get("search") or request.query_params.get("q") or "").strip()
        active_letter = parse_vacancy_letter(request.query_params.get("letter"))

        # Letter facets are computed before applying the letter restriction so All/A–Z/Other
        # counts remain accurate while combined with every other active filter (AC02).
        letter_pre_qs = qs
        if search:
            # Facet counts should reflect keyword filtering while still showing all letters.
            letter_pre_qs = filter_public_vacancies_by_search(qs, search)
        letter_counts = public_vacancy_letter_facets(letter_pre_qs)

        qs = apply_letter_and_search(qs, letter=active_letter, search=search)

        # Compute status counts before applying the status tab filter using the same server `now`.
        closed_count_q = _closed_or_cancelled_published_q(now)
        if view == "archive" and archive_visibility == JobNoticeArchiveVisibility.ARCHIVE_TAB:
            closed_count_q = closed_count_q | (
                Q(status=VacancyStatus.ARCHIVED) & Q(published_at__isnull=False)
            )
        status_counts = {
            "all": qs.count(),
            "open": qs.filter(_open_q(now)).count(),
            "upcoming": qs.filter(_upcoming_q(now)).count(),
            "closed": (
                0
                if archive_visibility == JobNoticeArchiveVisibility.HIDE_CLOSED
                else qs.filter(closed_count_q).count()
            ),
        }

        status_param = (request.query_params.get("status") or "").strip().upper()
        active_status = ""
        if status_param and status_param != "ALL":
            active_status = status_param
            qs = filter_public_vacancies_by_status(
                qs,
                status_param,
                now=now,
                view=view,
                archive_visibility=archive_visibility,
            )

        requested_sort = (request.query_params.get("sort") or "").strip().upper()
        default_sort = settings_payload.get("default_sort") or JobNoticeSort.CLOSING_SOONEST
        # Alphabetical letter browsing defaults to title sort for predictable A–Z reading order.
        if active_letter is not None and not requested_sort:
            active_sort = JobNoticeSort.TITLE_ASC
        else:
            active_sort = requested_sort if requested_sort in JobNoticeSort.values else default_sort
        qs = apply_public_vacancy_sort(qs, active_sort).prefetch_related("categories")

        paginator = PageNumberPagination()
        paginator.page_size = int(settings_payload.get("page_size") or 20)
        paginator.page_size_query_param = "page_size"
        paginator.max_page_size = 100
        page = paginator.paginate_queryset(qs, request)

        # Defense-in-depth deduplication by vacancy UUID while preserving deterministic sort order.
        seen_ids: set[UUID] = set()
        serialized_results: list[dict] = []
        for item in page or []:
            if item.pk in seen_ids:
                continue
            seen_ids.add(item.pk)
            serialized_results.append(
                serialize_public_vacancy(
                    item,
                    site_settings=settings_payload,
                    current_site=site,
                    now=now,
                    include_attachments=False,
                )
            )

        paginated = paginator.get_paginated_response(serialized_results)
        data = dict(paginated.data)
        effective_page_size = paginator.get_page_size(request) or paginator.page_size
        total_count = int(data.get("count") or 0)
        current_page_num = paginator.page.number if getattr(paginator, "page", None) else 1
        total_pages = math.ceil(total_count / effective_page_size) if total_count > 0 else 0

        archive_count = (
            public_vacancies_for_site(site, view="archive", now=now).count()
            if archive_visibility == JobNoticeArchiveVisibility.ARCHIVE_TAB
            else 0
        )

        data["page"] = current_page_num
        data["page_size"] = effective_page_size
        data["total_pages"] = total_pages
        data["categories"] = public_applicable_vacancy_categories(site, view=view, now=now)
        data["organizations"] = organizations_payload
        data["status_counts"] = status_counts
        data["letter_counts"] = letter_counts
        data["letter"] = active_letter
        data["archive_count"] = archive_count
        data["sort"] = active_sort
        data["status"] = active_status
        data["timezone"] = settings_payload.get("timezone") or "Africa/Addis_Ababa"
        data["settings"] = {k: v for k, v in settings_payload.items() if k != "version"}
        data["scope_mode"] = scope["mode"]
        data["view"] = view
        response = Response(data)
        response["X-Job-Notice-Settings-Version"] = str(version)
        return response


class PublicSiteJobNoticeDetail(APIView):
    authentication_classes = []
    permission_classes = []
    throttle_classes = [JobNoticePublicThrottle]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        response["Vary"] = "Host"
        return response

    @extend_schema(
        operation_id="v1_site_context_jobs_detail",
        tags=["Public Job Notice Board"],
        responses={200: PublicVacancyDetailResponse},
    )
    def get(self, request, slug: str):
        now = timezone.now()
        vacancy = public_vacancy_by_slug(request, slug, now=now)
        site = getattr(request, "site", None)
        settings_payload = public_job_notice_settings_payload(site) if site is not None else None
        return Response(
            serialize_public_vacancy(
                vacancy,
                site_settings=settings_payload,
                current_site=site,
                now=now,
            )
        )
