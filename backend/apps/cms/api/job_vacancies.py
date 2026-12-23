"""Authenticated Site-scoped Job Vacancy CRUD, preview, duplicate, lifecycle transitions, and immutable audit history APIs.

No destructive delete endpoint exists: vacancies transition via publish, unpublish,
close, cancel, reopen, archive, and restore with optimistic concurrency (ETag/If-Match).
"""
from __future__ import annotations

from uuid import UUID

from django.db.models import Q
from django.http import HttpResponse
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.api.models import Category
from apps.audit.writer import record_event
from apps.cms.blocks import sanitize_rich_text
from apps.cms.job_document_domain import serialize_admin_vacancy_document
from apps.cms.job_notice_domain import serialize_admin_vacancy_notice
from apps.cms.job_vacancy_access import admin_vacancy_only, load_site
from apps.cms.job_vacancy_domain import (
    VacancyConflict,
    VacancyPreconditionRequired,
    allowed_organization_ids_for_vacancy_site,
    create_vacancy,
    duplicate_vacancy,
    evaluate_vacancy_application,
    require_job_notice_admin,
    transition_vacancy,
    update_vacancy,
    vacancy_etag,
)
from apps.cms.job_vacancy_overview import build_vacancy_overview, build_vacancy_overview_csv
from apps.cms.job_vacancy_models import (
    Vacancy,
    VacancyApplicationMode,
    VacancyEmploymentCategory,
    VacancyEmploymentType,
    VacancyExperienceLevel,
    VacancyLifecycleOverride,
    VacancyRevision,
    VacancySalaryDisclosure,
    VacancySalaryPeriod,
    VacancyStatus,
    VacancyWorkplaceMode,
)
from apps.organizations.models import OrganizationUnit
from apps.sites.api.access import PreconditionFailed, PreconditionRequired, translate_domain_errors


class StrictFields:
    def to_internal_value(self, data):
        if isinstance(data, dict):
            writable = {name for name, field in self.fields.items() if not field.read_only}
            forbidden = set(data) - writable
            if forbidden:
                raise serializers.ValidationError({
                    key: ["Unknown, read-only, or immutable field."] for key in sorted(forbidden)
                })
        return super().to_internal_value(data)


class VacancySerializer(StrictFields, serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    site = serializers.IntegerField(read_only=True)
    site_code = serializers.CharField(read_only=True, required=False)
    organization = serializers.IntegerField(required=False, allow_null=True)
    organization_name = serializers.CharField(read_only=True, required=False)
    organization_code = serializers.CharField(read_only=True, required=False)
    categories = serializers.ListField(
        child=serializers.UUIDField(), required=False, allow_empty=True
    )
    category_items = serializers.ListField(
        child=serializers.DictField(), read_only=True, required=False
    )
    reference_number = serializers.CharField(required=False, allow_blank=True, max_length=80)
    title = serializers.CharField(required=False, allow_blank=True, max_length=255)
    slug = serializers.CharField(required=False, allow_blank=True, max_length=255)
    summary = serializers.CharField(required=False, allow_blank=True, max_length=600)
    description = serializers.CharField(required=False, allow_blank=True)
    duties = serializers.CharField(required=False, allow_blank=True)
    requirements = serializers.CharField(required=False, allow_blank=True)
    is_featured = serializers.BooleanField(required=False)
    positions_count = serializers.IntegerField(required=False)
    location = serializers.CharField(required=False, allow_blank=True, max_length=255)
    workplace_mode = serializers.ChoiceField(
        choices=VacancyWorkplaceMode.choices, required=False
    )
    employment_category = serializers.ChoiceField(
        choices=VacancyEmploymentCategory.choices, required=False
    )
    employment_type = serializers.ChoiceField(
        choices=VacancyEmploymentType.choices, required=False
    )
    experience_level = serializers.ChoiceField(
        choices=VacancyExperienceLevel.choices, required=False, allow_blank=True
    )
    experience_years_min = serializers.IntegerField(required=False, allow_null=True)
    experience_years_max = serializers.IntegerField(required=False, allow_null=True)
    salary_disclosure = serializers.ChoiceField(
        choices=VacancySalaryDisclosure.choices, required=False
    )
    salary_min = serializers.DecimalField(
        max_digits=12, decimal_places=2, required=False, allow_null=True
    )
    salary_max = serializers.DecimalField(
        max_digits=12, decimal_places=2, required=False, allow_null=True
    )
    salary_currency = serializers.CharField(required=False, allow_blank=True, max_length=8)
    salary_period = serializers.ChoiceField(
        choices=VacancySalaryPeriod.choices, required=False, allow_blank=True
    )
    salary_note = serializers.CharField(required=False, allow_blank=True, max_length=160)
    application_mode = serializers.ChoiceField(
        choices=VacancyApplicationMode.choices, required=False
    )
    application_instructions = serializers.CharField(required=False, allow_blank=True)
    application_contact = serializers.CharField(required=False, allow_blank=True, max_length=400)
    external_apply_url = serializers.CharField(required=False, allow_blank=True, max_length=2048)
    external_apply_label = serializers.CharField(required=False, allow_blank=True, max_length=120)
    application_timezone = serializers.CharField(required=False, allow_blank=True, max_length=64)
    external_apply_domain = serializers.CharField(read_only=True, allow_null=True, required=False)
    effective_timezone = serializers.CharField(read_only=True, required=False)
    opens_at = serializers.DateTimeField(required=False, allow_null=True)
    closes_at = serializers.DateTimeField(required=False, allow_null=True)
    original_closes_at = serializers.DateTimeField(read_only=True, allow_null=True)
    original_closes_at_display = serializers.CharField(read_only=True, allow_null=True, required=False)
    deadline_amended_count = serializers.IntegerField(read_only=True, required=False)
    amendment_reason = serializers.CharField(
        required=False, allow_blank=True, max_length=500, write_only=True
    )
    scheduled_publish_at = serializers.DateTimeField(required=False, allow_null=True)
    is_scheduled_pending = serializers.BooleanField(read_only=True, required=False)
    opens_at_local = serializers.CharField(read_only=True, allow_null=True, required=False)
    closes_at_local = serializers.CharField(read_only=True, allow_null=True, required=False)
    opens_at_display = serializers.CharField(read_only=True, allow_null=True, required=False)
    closes_at_display = serializers.CharField(read_only=True, allow_null=True, required=False)
    status = serializers.ChoiceField(choices=VacancyStatus.choices, read_only=True)
    editorial_status = serializers.CharField(read_only=True, required=False)
    application_status = serializers.CharField(read_only=True, required=False)
    application_state = serializers.CharField(read_only=True, required=False)
    lifecycle_override = serializers.ChoiceField(
        choices=VacancyLifecycleOverride.choices, read_only=True
    )
    lifecycle_reason = serializers.CharField(read_only=True, required=False)
    closed_at = serializers.DateTimeField(read_only=True, allow_null=True)
    cancelled_at = serializers.DateTimeField(read_only=True, allow_null=True)
    is_accepting_applications = serializers.BooleanField(read_only=True, required=False)
    cta = serializers.DictField(read_only=True, required=False)
    documents = serializers.ListField(child=serializers.DictField(), read_only=True, required=False)
    notices = serializers.ListField(child=serializers.DictField(), read_only=True, required=False)
    published_at = serializers.DateTimeField(read_only=True, allow_null=True)
    archived_at = serializers.DateTimeField(read_only=True, allow_null=True)
    duplicated_from = serializers.UUIDField(read_only=True, allow_null=True)
    version = serializers.IntegerField(read_only=True)
    created_by = serializers.IntegerField(read_only=True, allow_null=True)
    updated_by = serializers.IntegerField(read_only=True, allow_null=True)
    created_at = serializers.DateTimeField(read_only=True)
    updated_at = serializers.DateTimeField(read_only=True)


class VacancyDuplicateSerializer(StrictFields, serializers.Serializer):
    reference_number = serializers.CharField(required=False, allow_blank=True, max_length=80)


class VacancyActionSerializer(StrictFields, serializers.Serializer):
    reason = serializers.CharField(required=False, allow_blank=True, max_length=500)


class VacancyRevisionSerializer(serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    vacancy = serializers.UUIDField(read_only=True)
    site = serializers.IntegerField(read_only=True)
    version = serializers.IntegerField(read_only=True)
    event_type = serializers.CharField(read_only=True)
    status = serializers.CharField(read_only=True)
    reason = serializers.CharField(read_only=True)
    changed_fields = serializers.ListField(child=serializers.CharField(), read_only=True)
    snapshot = serializers.DictField(read_only=True)
    actor = serializers.IntegerField(read_only=True, allow_null=True)
    actor_email = serializers.CharField(read_only=True, allow_null=True)
    created_at = serializers.DateTimeField(read_only=True)


class VacancyPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


def serialize_vacancy(vacancy: Vacancy, *, include_etag: bool = False, now=None) -> dict:
    cats = list(
        vacancy.categories.filter(kind=Category.Kind.JOBS).order_by("position", "name", "id")
    )
    app_eval = evaluate_vacancy_application(vacancy, now=now)
    doc_rows = list(
        vacancy.document_attachments.select_related("document", "document__site").order_by(
            "position", "created_at", "id"
        )
    )
    documents_payload = [serialize_admin_vacancy_document(row, now=now) for row in doc_rows]
    notice_rows = list(
        vacancy.notices.select_related("vacancy", "site")
        .prefetch_related("document_attachments__document", "document_attachments__document__site")
        .order_by("display_order", "published_at", "created_at", "id")
    )
    notices_payload = [serialize_admin_vacancy_notice(row, now=now) for row in notice_rows]
    payload = {
        "id": str(vacancy.pk),
        "site": vacancy.site_id,
        "site_code": vacancy.site.code if vacancy.site_id else None,
        "organization": vacancy.organization_id,
        "organization_name": vacancy.organization.name if vacancy.organization_id else None,
        "organization_code": vacancy.organization.code if vacancy.organization_id else None,
        "categories": [str(cat.pk) for cat in cats],
        "category_items": [
            {
                "id": str(cat.pk),
                "code": cat.code,
                "name": cat.name,
                "slug": cat.slug,
                "position": cat.position,
                "is_active": cat.is_active,
            }
            for cat in cats
        ],
        "reference_number": vacancy.reference_number,
        "title": vacancy.title,
        "slug": vacancy.slug,
        "summary": vacancy.summary,
        "description": sanitize_rich_text(vacancy.description),
        "duties": sanitize_rich_text(vacancy.duties),
        "requirements": sanitize_rich_text(vacancy.requirements),
        "is_featured": bool(vacancy.is_featured),
        "positions_count": vacancy.positions_count,
        "location": vacancy.location,
        "workplace_mode": vacancy.workplace_mode,
        "employment_category": vacancy.employment_category,
        "employment_type": vacancy.employment_type,
        "experience_level": vacancy.experience_level,
        "experience_years_min": vacancy.experience_years_min,
        "experience_years_max": vacancy.experience_years_max,
        "salary_disclosure": vacancy.salary_disclosure,
        "salary_min": str(vacancy.salary_min) if vacancy.salary_min is not None else None,
        "salary_max": str(vacancy.salary_max) if vacancy.salary_max is not None else None,
        "salary_currency": vacancy.salary_currency,
        "salary_period": vacancy.salary_period,
        "salary_note": vacancy.salary_note,
        "application_mode": vacancy.application_mode,
        "application_instructions": sanitize_rich_text(vacancy.application_instructions),
        "application_contact": vacancy.application_contact,
        "external_apply_url": vacancy.external_apply_url,
        "external_apply_label": vacancy.external_apply_label,
        "application_timezone": vacancy.application_timezone,
        "opens_at": vacancy.opens_at.isoformat() if vacancy.opens_at else None,
        "closes_at": vacancy.closes_at.isoformat() if vacancy.closes_at else None,
        "scheduled_publish_at": (
            vacancy.scheduled_publish_at.isoformat() if vacancy.scheduled_publish_at else None
        ),
        "closed_at": vacancy.closed_at.isoformat() if vacancy.closed_at else None,
        "cancelled_at": vacancy.cancelled_at.isoformat() if vacancy.cancelled_at else None,
        **app_eval,
        "documents": documents_payload,
        "notices": notices_payload,
        "status": vacancy.status,
        "published_at": vacancy.published_at.isoformat() if vacancy.published_at else None,
        "archived_at": vacancy.archived_at.isoformat() if vacancy.archived_at else None,
        "duplicated_from": str(vacancy.duplicated_from_id) if vacancy.duplicated_from_id else None,
        "version": vacancy.version,
        "created_by": vacancy.created_by_id,
        "updated_by": vacancy.updated_by_id,
        "created_at": vacancy.created_at.isoformat() if vacancy.created_at else None,
        "updated_at": vacancy.updated_at.isoformat() if vacancy.updated_at else None,
    }
    if include_etag:
        payload["etag"] = vacancy_etag(vacancy)
    return payload


def serialize_revision(rev: VacancyRevision) -> dict:
    return {
        "id": str(rev.pk),
        "vacancy": str(rev.vacancy_id),
        "site": rev.site_id,
        "version": rev.version,
        "event_type": rev.event_type,
        "status": rev.status,
        "reason": rev.reason,
        "changed_fields": list(rev.changed_fields or []),
        "snapshot": dict(rev.snapshot or {}),
        "actor": rev.actor_id,
        "actor_email": getattr(rev.actor, "email", None) if rev.actor_id else None,
        "created_at": rev.created_at.isoformat() if rev.created_at else None,
    }


def _expected_etag(request) -> str | None:
    raw = request.META.get("HTTP_IF_MATCH")
    return raw.strip() if raw else None


class _VacancyAdminAPIView(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        return response


class SiteVacancyOrganizations(_VacancyAdminAPIView):
    @extend_schema(
        operation_id="v1_sites_vacancies_organizations_list",
        tags=["Site Job Vacancies"],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request, site_pk: int):
        site = load_site(site_pk)
        require_job_notice_admin(request.user, site, request=request)
        org_ids = allowed_organization_ids_for_vacancy_site(site)
        units = [
            {
                "id": unit.pk,
                "code": unit.code,
                "name": unit.name,
                "unit_type": unit.organization_type.code if unit.organization_type_id else "",
            }
            for unit in OrganizationUnit.objects.select_related("organization_type")
            .filter(pk__in=org_ids)
            .order_by("name", "id")
        ]
        return Response({"results": units})


class SiteVacancyOverview(_VacancyAdminAPIView):
    @extend_schema(
        operation_id="v1_sites_vacancies_overview",
        tags=["Site Job Vacancies"],
        parameters=[
            OpenApiParameter("search", str, OpenApiParameter.QUERY),
            OpenApiParameter("status", str, OpenApiParameter.QUERY),
            OpenApiParameter("application_status", str, OpenApiParameter.QUERY),
            OpenApiParameter("include_archived", bool, OpenApiParameter.QUERY),
            OpenApiParameter("organization", int, OpenApiParameter.QUERY),
            OpenApiParameter("category", str, OpenApiParameter.QUERY),
            OpenApiParameter("employment_category", str, OpenApiParameter.QUERY),
            OpenApiParameter("employment_type", str, OpenApiParameter.QUERY),
            OpenApiParameter("workplace_mode", str, OpenApiParameter.QUERY),
            OpenApiParameter("application_mode", str, OpenApiParameter.QUERY),
            OpenApiParameter("date_from", str, OpenApiParameter.QUERY),
            OpenApiParameter("date_to", str, OpenApiParameter.QUERY),
            OpenApiParameter("date_field", str, OpenApiParameter.QUERY),
            OpenApiParameter("closing_within_days", int, OpenApiParameter.QUERY),
            OpenApiParameter("closing_soon", bool, OpenApiParameter.QUERY),
            OpenApiParameter("featured", bool, OpenApiParameter.QUERY),
            OpenApiParameter("ordering", str, OpenApiParameter.QUERY),
            OpenApiParameter("page", int, OpenApiParameter.QUERY),
            OpenApiParameter("page_size", int, OpenApiParameter.QUERY),
        ],
        responses={200: OpenApiTypes.OBJECT},
        description=(
            "Site-scoped vacancy dashboard counts by editorial status, application status, "
            "category, organization, and closing-soon window, plus a searchable metadata table. "
            "Does not expose or infer applicant volumes."
        ),
    )
    def get(self, request, site_pk: int):
        site = load_site(site_pk)
        require_job_notice_admin(request.user, site, request=request)
        try:
            page = int(request.query_params.get("page") or 1)
        except ValueError as error:
            raise serializers.ValidationError({"page": ["Invalid page."]}) from error
        try:
            page_size = int(request.query_params.get("page_size") or 20)
        except ValueError as error:
            raise serializers.ValidationError({"page_size": ["Invalid page_size."]}) from error
        payload = build_vacancy_overview(
            site,
            params=request.query_params.dict(),
            page=page,
            page_size=page_size,
        )
        return Response(payload)


class SiteVacancyExport(_VacancyAdminAPIView):
    @extend_schema(
        operation_id="v1_sites_vacancies_export",
        tags=["Site Job Vacancies"],
        parameters=[
            OpenApiParameter("search", str, OpenApiParameter.QUERY),
            OpenApiParameter("status", str, OpenApiParameter.QUERY),
            OpenApiParameter("application_status", str, OpenApiParameter.QUERY),
            OpenApiParameter("include_archived", bool, OpenApiParameter.QUERY),
            OpenApiParameter("organization", int, OpenApiParameter.QUERY),
            OpenApiParameter("category", str, OpenApiParameter.QUERY),
            OpenApiParameter("employment_category", str, OpenApiParameter.QUERY),
            OpenApiParameter("employment_type", str, OpenApiParameter.QUERY),
            OpenApiParameter("workplace_mode", str, OpenApiParameter.QUERY),
            OpenApiParameter("application_mode", str, OpenApiParameter.QUERY),
            OpenApiParameter("date_from", str, OpenApiParameter.QUERY),
            OpenApiParameter("date_to", str, OpenApiParameter.QUERY),
            OpenApiParameter("date_field", str, OpenApiParameter.QUERY),
            OpenApiParameter("closing_soon", bool, OpenApiParameter.QUERY),
            OpenApiParameter("closing_within_days", int, OpenApiParameter.QUERY),
            OpenApiParameter("featured", bool, OpenApiParameter.QUERY),
            OpenApiParameter("ordering", str, OpenApiParameter.QUERY),
        ],
        responses={200: {"description": "text/csv attachment"}},
        description=(
            "CSV export of non-sensitive vacancy metadata for the owning Site. "
            "Spreadsheet formula injection is neutralized; exports are audited."
        ),
    )
    def get(self, request, site_pk: int):
        site = load_site(site_pk)
        require_job_notice_admin(request.user, site, request=request)
        filename, content, row_count = build_vacancy_overview_csv(
            site,
            params=request.query_params.dict(),
        )
        record_event(
            action="VACANCY_OVERVIEW_CSV_EXPORTED",
            entity_type="sites.site",
            entity_id=site.pk,
            after={
                "filename": filename,
                "bytes": len(content),
                "site": site.pk,
                "row_count": row_count,
                "filters": {
                    key: value
                    for key, value in request.query_params.items()
                    if value not in (None, "")
                },
            },
            changed_fields=[],
        )
        response = HttpResponse(content, content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        response["Cache-Control"] = "private, no-store"
        return response


class SiteVacancies(_VacancyAdminAPIView):
    @extend_schema(
        operation_id="v1_sites_vacancies_list",
        tags=["Site Job Vacancies"],
        parameters=[
            OpenApiParameter("search", str, OpenApiParameter.QUERY),
            OpenApiParameter("status", str, OpenApiParameter.QUERY),
            OpenApiParameter("application_status", str, OpenApiParameter.QUERY),
            OpenApiParameter("include_archived", bool, OpenApiParameter.QUERY),
            OpenApiParameter("organization", int, OpenApiParameter.QUERY),
            OpenApiParameter("category", str, OpenApiParameter.QUERY),
            OpenApiParameter("employment_category", str, OpenApiParameter.QUERY),
            OpenApiParameter("employment_type", str, OpenApiParameter.QUERY),
            OpenApiParameter("workplace_mode", str, OpenApiParameter.QUERY),
            OpenApiParameter("application_mode", str, OpenApiParameter.QUERY),
            OpenApiParameter("ordering", str, OpenApiParameter.QUERY),
            OpenApiParameter("page", int, OpenApiParameter.QUERY),
            OpenApiParameter("page_size", int, OpenApiParameter.QUERY),
        ],
        responses={200: VacancySerializer(many=True)},
    )
    def get(self, request, site_pk: int):
        site = load_site(site_pk)
        require_job_notice_admin(request.user, site, request=request)
        now = timezone.now()

        qs = (
            Vacancy.objects.select_related("site", "organization")
            .prefetch_related("categories")
            .filter(site_id=site.pk)
        )

        status_param = (request.query_params.get("status") or "").strip().upper()
        include_archived = (request.query_params.get("include_archived") or "").strip().lower() in {
            "1",
            "true",
            "yes",
        }
        if status_param:
            if status_param not in VacancyStatus.values:
                raise serializers.ValidationError({"status": ["Invalid vacancy status filter."]})
            if status_param == VacancyStatus.CLOSED:
                qs = qs.filter(
                    Q(status=VacancyStatus.CLOSED)
                    | (
                        Q(status=VacancyStatus.PUBLISHED)
                        & (
                            Q(lifecycle_override=VacancyLifecycleOverride.CLOSED)
                            | (Q(lifecycle_override="") & Q(closes_at__lt=now))
                        )
                    )
                )
            elif status_param == VacancyStatus.CANCELLED:
                qs = qs.filter(
                    Q(status=VacancyStatus.CANCELLED)
                    | Q(lifecycle_override=VacancyLifecycleOverride.CANCELLED)
                )
            else:
                qs = qs.filter(status=status_param)
        elif not include_archived:
            qs = qs.exclude(status=VacancyStatus.ARCHIVED)

        app_status_param = (request.query_params.get("application_status") or "").strip().upper()
        if app_status_param:
            if app_status_param not in {"DRAFT", "UPCOMING", "OPEN", "CLOSED", "CANCELLED"}:
                raise serializers.ValidationError(
                    {"application_status": ["Invalid application status filter."]}
                )
            if app_status_param == "CANCELLED":
                qs = qs.filter(
                    Q(lifecycle_override=VacancyLifecycleOverride.CANCELLED)
                    | Q(status=VacancyStatus.CANCELLED)
                )
            elif app_status_param == "CLOSED":
                qs = qs.exclude(lifecycle_override=VacancyLifecycleOverride.CANCELLED).filter(
                    Q(lifecycle_override=VacancyLifecycleOverride.CLOSED)
                    | Q(status__in=[VacancyStatus.CLOSED, VacancyStatus.ARCHIVED])
                    | (Q(status=VacancyStatus.PUBLISHED) & Q(closes_at__lt=now))
                )
            elif app_status_param == "UPCOMING":
                qs = qs.filter(
                    status=VacancyStatus.PUBLISHED,
                    lifecycle_override=VacancyLifecycleOverride.NONE,
                    opens_at__gt=now,
                ).filter(Q(closes_at__isnull=True) | Q(closes_at__gte=now))
            elif app_status_param == "OPEN":
                qs = qs.filter(
                    status=VacancyStatus.PUBLISHED,
                    lifecycle_override=VacancyLifecycleOverride.NONE,
                ).filter(Q(opens_at__isnull=True) | Q(opens_at__lte=now)).filter(
                    Q(closes_at__isnull=True) | Q(closes_at__gte=now)
                )
            elif app_status_param == "DRAFT":
                qs = qs.filter(status=VacancyStatus.DRAFT, lifecycle_override=VacancyLifecycleOverride.NONE)

        org_param = (request.query_params.get("organization") or "").strip()
        if org_param:
            try:
                qs = qs.filter(organization_id=int(org_param))
            except ValueError as error:
                raise serializers.ValidationError({"organization": ["Invalid organization ID."]}) from error

        cat_param = (request.query_params.get("category") or "").strip()
        if cat_param:
            try:
                cat_uuid = UUID(cat_param)
                qs = qs.filter(
                    categories__pk=cat_uuid,
                    categories__site_id=site.pk,
                    categories__kind=Category.Kind.JOBS,
                ).distinct()
            except ValueError:
                qs = qs.filter(
                    categories__slug=cat_param.lower(),
                    categories__site_id=site.pk,
                    categories__kind=Category.Kind.JOBS,
                ).distinct()

        category = (request.query_params.get("employment_category") or "").strip().upper()
        if category:
            if category not in VacancyEmploymentCategory.values:
                raise serializers.ValidationError({"employment_category": ["Invalid employment category."]})
            qs = qs.filter(employment_category=category)

        emp_type = (request.query_params.get("employment_type") or "").strip().upper()
        if emp_type:
            if emp_type not in VacancyEmploymentType.values:
                raise serializers.ValidationError({"employment_type": ["Invalid employment type."]})
            qs = qs.filter(employment_type=emp_type)

        workplace = (request.query_params.get("workplace_mode") or "").strip().upper()
        if workplace:
            if workplace not in VacancyWorkplaceMode.values:
                raise serializers.ValidationError({"workplace_mode": ["Invalid workplace mode."]})
            qs = qs.filter(workplace_mode=workplace)

        app_mode = (request.query_params.get("application_mode") or "").strip().upper()
        if app_mode:
            if app_mode not in VacancyApplicationMode.values:
                raise serializers.ValidationError({"application_mode": ["Invalid application mode."]})
            qs = qs.filter(application_mode=app_mode)

        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(reference_number__icontains=search)
                | Q(title__icontains=search)
                | Q(summary__icontains=search)
                | Q(location__icontains=search)
                | Q(organization__name__icontains=search)
            )

        ordering_map = {
            "-updated_at": ("-updated_at", "id"),
            "updated_at": ("updated_at", "id"),
            "closes_at": ("closes_at", "-updated_at", "id"),
            "-closes_at": ("-closes_at", "-updated_at", "id"),
            "title": ("title", "id"),
            "-title": ("-title", "id"),
            "reference_number": ("reference_number", "id"),
        }
        ordering = ordering_map.get(
            (request.query_params.get("ordering") or "").strip(), ("-updated_at", "id")
        )
        qs = qs.order_by(*ordering)

        paginator = VacancyPagination()
        page = paginator.paginate_queryset(qs, request)
        return paginator.get_paginated_response(
            [serialize_vacancy(item, include_etag=True, now=now) for item in page]
        )

    @extend_schema(
        operation_id="v1_sites_vacancies_create",
        tags=["Site Job Vacancies"],
        request=VacancySerializer,
        responses={201: VacancySerializer},
    )
    def post(self, request, site_pk: int):
        site = load_site(site_pk)
        require_job_notice_admin(request.user, site, request=request)
        serializer = VacancySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            vacancy = create_vacancy(site, serializer.validated_data, actor=request.user, request=request)
        response = Response(serialize_vacancy(vacancy, include_etag=True), status=201)
        response["ETag"] = vacancy_etag(vacancy)
        return response


class SiteVacancyDetail(_VacancyAdminAPIView):
    @extend_schema(
        operation_id="v1_sites_vacancies_retrieve",
        tags=["Site Job Vacancies"],
        responses={200: VacancySerializer},
    )
    def get(self, request, site_pk: int, vacancy_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        response = Response(serialize_vacancy(vacancy, include_etag=True))
        response["ETag"] = vacancy_etag(vacancy)
        return response

    @extend_schema(
        operation_id="v1_sites_vacancies_partial_update",
        tags=["Site Job Vacancies"],
        request=VacancySerializer,
        responses={200: VacancySerializer},
    )
    def patch(self, request, site_pk: int, vacancy_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        serializer = VacancySerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        try:
            with translate_domain_errors():
                updated = update_vacancy(
                    vacancy,
                    serializer.validated_data,
                    actor=request.user,
                    expected=_expected_etag(request),
                    request=request,
                )
        except VacancyPreconditionRequired as error:
            raise PreconditionRequired() from error
        except VacancyConflict as error:
            raise PreconditionFailed() from error
        response = Response(serialize_vacancy(updated, include_etag=True))
        response["ETag"] = vacancy_etag(updated)
        return response


class SiteVacancyPreview(_VacancyAdminAPIView):
    @extend_schema(
        operation_id="v1_sites_vacancies_preview",
        tags=["Site Job Vacancies"],
        responses={200: VacancySerializer},
    )
    def get(self, request, site_pk: int, vacancy_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        payload = serialize_vacancy(vacancy, include_etag=True)
        payload["preview"] = True
        response = Response(payload)
        response["ETag"] = vacancy_etag(vacancy)
        return response


class SiteVacancyHistory(_VacancyAdminAPIView):
    @extend_schema(
        operation_id="v1_sites_vacancies_history",
        tags=["Site Job Vacancies"],
        responses={200: VacancyRevisionSerializer(many=True)},
    )
    def get(self, request, site_pk: int, vacancy_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        revisions = (
            VacancyRevision.objects.select_related("actor")
            .filter(vacancy_id=vacancy.pk, site_id=site.pk)
            .order_by("-version", "-created_at")
        )
        return Response({"results": [serialize_revision(r) for r in revisions]})


class SiteVacancyDuplicate(_VacancyAdminAPIView):
    @extend_schema(
        operation_id="v1_sites_vacancies_duplicate",
        tags=["Site Job Vacancies"],
        request=VacancyDuplicateSerializer,
        responses={201: VacancySerializer},
    )
    def post(self, request, site_pk: int, vacancy_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        serializer = VacancyDuplicateSerializer(data=request.data or {})
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            copy = duplicate_vacancy(
                vacancy,
                actor=request.user,
                reference_number=serializer.validated_data.get("reference_number"),
                request=request,
            )
        response = Response(serialize_vacancy(copy, include_etag=True), status=201)
        response["ETag"] = vacancy_etag(copy)
        return response


class SiteVacancyAction(_VacancyAdminAPIView):
    ALLOWED_ACTIONS = {"publish", "unpublish", "close", "cancel", "reopen", "archive", "restore"}

    @extend_schema(
        operation_id="v1_sites_vacancies_action",
        tags=["Site Job Vacancies"],
        request=VacancyActionSerializer,
        responses={200: VacancySerializer},
    )
    def post(self, request, site_pk: int, vacancy_id, action: str):
        if action not in self.ALLOWED_ACTIONS:
            raise NotFound("Vacancy action was not found.")
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        serializer = VacancyActionSerializer(data=request.data or {})
        serializer.is_valid(raise_exception=True)
        try:
            with translate_domain_errors():
                updated = transition_vacancy(
                    vacancy,
                    action,
                    actor=request.user,
                    expected=_expected_etag(request),
                    reason=serializer.validated_data.get("reason", ""),
                    request=request,
                )
        except VacancyPreconditionRequired as error:
            raise PreconditionRequired() from error
        except VacancyConflict as error:
            raise PreconditionFailed() from error
        response = Response(serialize_vacancy(updated, include_etag=True))
        response["ETag"] = vacancy_etag(updated)
        return response
