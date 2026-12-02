"""Host-resolved public Job Notice Board routes enforcing module activation, scope, categories, lifecycle boundaries, and safe external links.

This module publishes read-only vacancy notices and optional external apply links.
It never exposes application submission, CV upload, or applicant record endpoints.
"""
from __future__ import annotations

from datetime import datetime
from uuid import UUID

from django.db.models import F, Q
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.api.models import Category
from apps.cms.blocks import sanitize_rich_text
from apps.cms.job_category_domain import public_applicable_vacancy_categories
from apps.cms.job_document_domain import serialize_public_vacancy_documents
from apps.cms.job_notice_domain import serialize_public_vacancy_notices
from apps.cms.job_vacancy_access import public_vacancies_for_site, public_vacancy_by_slug
from apps.cms.job_vacancy_domain import evaluate_vacancy_application
from apps.cms.job_vacancy_models import (
    Vacancy,
    VacancyEmploymentType,
    VacancySalaryDisclosure,
    VacancyWorkplaceMode,
)
from apps.sites.jobs import (
    JOB_NOTICE_BOARD_MODULE_CODE,
    public_job_notice_settings_payload,
    resolve_job_notice_organization_scope,
)
from apps.sites.models.job_notice_settings import JobNoticeSort
from apps.sites.selectors.modules import module_is_available


class PublicJobNoticeBoardResponse(serializers.Serializer):
    count = serializers.IntegerField()
    next = serializers.URLField(allow_null=True)
    previous = serializers.URLField(allow_null=True)
    results = serializers.ListField(child=serializers.DictField())
    categories = serializers.ListField(child=serializers.DictField())
    settings = serializers.DictField()
    scope_mode = serializers.CharField()
    view = serializers.CharField()


class PublicVacancyDetailResponse(serializers.Serializer):
    id = serializers.UUIDField()
    site_code = serializers.CharField(allow_null=True)
    organization_name = serializers.CharField(allow_null=True)
    categories = serializers.ListField(child=serializers.DictField())
    reference_number = serializers.CharField()
    title = serializers.CharField()
    slug = serializers.CharField()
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
    """Filter a Site-scoped public vacancy queryset by category UUID or slug (active JOBS only)."""
    ident = (category_identifier or "").strip()
    if not ident:
        return qs
    try:
        uid = UUID(ident)
        return qs.filter(
            categories__pk=uid,
            categories__kind=Category.Kind.JOBS,
            categories__is_active=True,
            categories__site_id=F("site_id"),
        ).distinct()
    except ValueError:
        return qs.filter(
            categories__slug=ident.lower(),
            categories__kind=Category.Kind.JOBS,
            categories__is_active=True,
            categories__site_id=F("site_id"),
        ).distinct()


def serialize_public_vacancy(
    vacancy: Vacancy,
    *,
    site_settings=None,
    now: datetime | None = None,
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
    documents_payload = serialize_public_vacancy_documents(vacancy, now=now)
    notices_payload = serialize_public_vacancy_notices(vacancy, now=now)
    return {
        "id": str(vacancy.pk),
        "site_code": vacancy.site.code if vacancy.site_id else None,
        "organization_name": vacancy.organization.name if vacancy.organization_id else None,
        "categories": cats,
        "reference_number": vacancy.reference_number,
        "title": vacancy.title,
        "slug": vacancy.slug,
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
        **app_eval,
        "documents": documents_payload,
        "notices": notices_payload,
        "status": vacancy.status,
        "published_at": vacancy.published_at.isoformat() if vacancy.published_at else None,
    }


class PublicSiteJobNoticeCategories(APIView):
    authentication_classes = []
    permission_classes = []

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        response["Vary"] = "Host"
        return response

    @extend_schema(
        operation_id="v1_site_context_jobs_categories_list",
        tags=["Public Job Notice Board"],
        responses={200: serializers.DictField()},
    )
    def get(self, request):
        site = getattr(request, "site", None)
        if site is None or not module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
            raise NotFound("Job Notice Board is not available for this Site.")
        return Response({"results": public_applicable_vacancy_categories(site)})


class PublicSiteJobNotices(APIView):
    authentication_classes = []
    permission_classes = []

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
            OpenApiParameter("category", str, OpenApiParameter.QUERY),
            OpenApiParameter("employment_type", str, OpenApiParameter.QUERY),
            OpenApiParameter("workplace_mode", str, OpenApiParameter.QUERY),
            OpenApiParameter("search", str, OpenApiParameter.QUERY),
        ],
        responses={200: PublicJobNoticeBoardResponse},
        description=(
            "Public Job Notice Board for the Host-resolved Site. Returns 404 when "
            "JOB_NOTICE_BOARD is disabled for the resolved Site. Evaluates deadline "
            "boundaries using a single server-side timestamp for list/detail consistency."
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
        now = timezone.now()

        raw_view = (request.query_params.get("view") or "active").strip().lower()
        view = "archive" if raw_view == "archive" else "active"

        qs = public_vacancies_for_site(site, view=view, now=now).prefetch_related("categories")

        cat_param = (request.query_params.get("category") or "").strip()
        if cat_param:
            qs = filter_public_vacancies_by_category(qs, cat_param)

        emp_type = (request.query_params.get("employment_type") or "").strip().upper()
        if emp_type and emp_type in VacancyEmploymentType.values:
            qs = qs.filter(employment_type=emp_type)

        workplace = (request.query_params.get("workplace_mode") or "").strip().upper()
        if workplace and workplace in VacancyWorkplaceMode.values:
            qs = qs.filter(workplace_mode=workplace)

        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(reference_number__icontains=search)
                | Q(title__icontains=search)
                | Q(summary__icontains=search)
                | Q(location__icontains=search)
                | Q(organization__name__icontains=search)
            )

        default_sort = settings_payload.get("default_sort") or JobNoticeSort.CLOSING_SOONEST
        if default_sort == JobNoticeSort.PUBLISHED_DESC:
            qs = qs.order_by(F("published_at").desc(nulls_last=True), "-updated_at", "id")
        elif default_sort == JobNoticeSort.TITLE_ASC:
            qs = qs.order_by("title", "id")
        elif default_sort == JobNoticeSort.DEPARTMENT_ASC:
            qs = qs.order_by("organization__name", "title", "id")
        else:
            qs = qs.order_by(F("closes_at").asc(nulls_last=True), "-published_at", "id")

        paginator = PageNumberPagination()
        paginator.page_size = int(settings_payload.get("page_size") or 20)
        paginator.page_size_query_param = "page_size"
        paginator.max_page_size = 100
        page = paginator.paginate_queryset(qs, request)
        paginated = paginator.get_paginated_response(
            [serialize_public_vacancy(item, site_settings=settings_payload, now=now) for item in page]
        )
        data = dict(paginated.data)
        data["categories"] = public_applicable_vacancy_categories(site)
        data["settings"] = {k: v for k, v in settings_payload.items() if k != "version"}
        data["scope_mode"] = scope["mode"]
        data["view"] = view
        response = Response(data)
        response["X-Job-Notice-Settings-Version"] = str(version)
        return response


class PublicSiteJobNoticeDetail(APIView):
    authentication_classes = []
    permission_classes = []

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
            serialize_public_vacancy(vacancy, site_settings=settings_payload, now=now)
        )
