"""Host-resolved public Job Notice Board routes enforcing module activation, scope and sanitization."""
from __future__ import annotations

from django.db.models import F, Q
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.cms.blocks import sanitize_rich_text
from apps.cms.job_vacancy_access import public_vacancies_for_site, public_vacancy_by_slug
from apps.cms.job_vacancy_models import Vacancy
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
    settings = serializers.DictField()
    scope_mode = serializers.CharField()


class PublicVacancyDetailResponse(serializers.Serializer):
    id = serializers.UUIDField()
    site_code = serializers.CharField(allow_null=True)
    organization_name = serializers.CharField(allow_null=True)
    reference_number = serializers.CharField()
    title = serializers.CharField()
    slug = serializers.CharField()
    summary = serializers.CharField()
    description = serializers.CharField()
    duties = serializers.CharField()
    requirements = serializers.CharField()
    positions_count = serializers.IntegerField()
    location = serializers.CharField()
    employment_category = serializers.CharField()
    employment_type = serializers.CharField()
    opens_at = serializers.DateTimeField(allow_null=True)
    closes_at = serializers.DateTimeField(allow_null=True)
    published_at = serializers.DateTimeField(allow_null=True)


def serialize_public_vacancy(vacancy: Vacancy) -> dict:
    return {
        "id": str(vacancy.pk),
        "site_code": vacancy.site.code if vacancy.site_id else None,
        "organization_name": vacancy.organization.name if vacancy.organization_id else None,
        "reference_number": vacancy.reference_number,
        "title": vacancy.title,
        "slug": vacancy.slug,
        "summary": vacancy.summary,
        "description": sanitize_rich_text(vacancy.description),
        "duties": sanitize_rich_text(vacancy.duties),
        "requirements": sanitize_rich_text(vacancy.requirements),
        "positions_count": vacancy.positions_count,
        "location": vacancy.location,
        "employment_category": vacancy.employment_category,
        "employment_type": vacancy.employment_type,
        "opens_at": vacancy.opens_at.isoformat() if vacancy.opens_at else None,
        "closes_at": vacancy.closes_at.isoformat() if vacancy.closes_at else None,
        "published_at": vacancy.published_at.isoformat() if vacancy.published_at else None,
    }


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
        responses={200: PublicJobNoticeBoardResponse},
        description=(
            "Public Job Notice Board for the Host-resolved Site. Returns 404 when "
            "JOB_NOTICE_BOARD is disabled for the resolved Site. Scope is determined "
            "server-side from the Site's Organization subtree (plus read-only University "
            "Main aggregation for eligible Sites)."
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

        qs = public_vacancies_for_site(site)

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
            [serialize_public_vacancy(item) for item in page]
        )
        data = dict(paginated.data)
        data["settings"] = {k: v for k, v in settings_payload.items() if k != "version"}
        data["scope_mode"] = scope["mode"]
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
        vacancy = public_vacancy_by_slug(request, slug)
        return Response(serialize_public_vacancy(vacancy))
