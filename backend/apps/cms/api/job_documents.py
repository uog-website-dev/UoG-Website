"""Admin attach/reorder/detach APIs and policy-enforced public download/preview API for Vacancy Documents."""
from __future__ import annotations

from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.cms.job_document_domain import (
    attach_vacancy_document,
    authorize_public_vacancy_document_file,
    detach_vacancy_document,
    list_available_documents_for_vacancy_site,
    reorder_vacancy_documents,
    serialize_admin_vacancy_document,
    update_vacancy_document,
)
from apps.cms.job_vacancy_access import admin_vacancy_only, load_site, public_vacancy_by_slug
from apps.cms.job_vacancy_models import (
    VacancyDocumentType,
    VacancyDocumentVersionPolicy,
)
from apps.cms.services.document_access import DocumentFileThrottle, document_file_response
from apps.sites.api.access import translate_domain_errors


class _StrictDocumentFields:
    def to_internal_value(self, data):
        if isinstance(data, dict):
            writable = {name for name, field in self.fields.items() if not field.read_only}
            forbidden = set(data) - writable
            if forbidden:
                raise serializers.ValidationError(
                    {key: ["Unknown or read-only field."] for key in sorted(forbidden)}
                )
        return super().to_internal_value(data)


class VacancyDocumentAttachSerializer(_StrictDocumentFields, serializers.Serializer):
    document_id = serializers.UUIDField(required=True)
    title = serializers.CharField(required=False, allow_blank=True, max_length=255)
    document_type = serializers.ChoiceField(
        choices=VacancyDocumentType.choices,
        required=False,
        default=VacancyDocumentType.OFFICIAL_NOTICE,
    )
    position = serializers.IntegerField(required=False, min_value=0)
    version_policy = serializers.ChoiceField(
        choices=VacancyDocumentVersionPolicy.choices,
        required=False,
        default=VacancyDocumentVersionPolicy.PINNED,
    )


class VacancyDocumentUpdateSerializer(_StrictDocumentFields, serializers.Serializer):
    title = serializers.CharField(required=False, allow_blank=True, max_length=255)
    document_type = serializers.ChoiceField(choices=VacancyDocumentType.choices, required=False)
    position = serializers.IntegerField(required=False, min_value=0)
    version_policy = serializers.ChoiceField(
        choices=VacancyDocumentVersionPolicy.choices, required=False
    )
    sync_to_latest = serializers.BooleanField(required=False, default=False)


class VacancyDocumentReorderSerializer(_StrictDocumentFields, serializers.Serializer):
    attachment_ids = serializers.ListField(child=serializers.UUIDField(), allow_empty=True)


class _VacancyDocAdminView(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        return response


class SiteVacancyAvailableDocuments(_VacancyDocAdminView):
    @extend_schema(
        operation_id="v1_sites_vacancies_available_documents_list",
        tags=["Site Job Vacancies"],
        parameters=[OpenApiParameter("search", str, OpenApiParameter.QUERY)],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request, site_pk: int):
        site = load_site(site_pk)
        search = (request.query_params.get("search") or "").strip()
        items = list_available_documents_for_vacancy_site(
            site, actor=request.user, search=search, request=request
        )
        return Response({"results": items})


class SiteVacancyDocuments(_VacancyDocAdminView):
    @extend_schema(
        operation_id="v1_sites_vacancies_documents_list",
        tags=["Site Job Vacancies"],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request, site_pk: int, vacancy_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        now = timezone.now()
        rows = list(
            vacancy.document_attachments.select_related("document", "document__site").order_by(
                "position", "created_at", "id"
            )
        )
        return Response(
            {"results": [serialize_admin_vacancy_document(row, now=now) for row in rows]}
        )

    @extend_schema(
        operation_id="v1_sites_vacancies_documents_attach",
        tags=["Site Job Vacancies"],
        request=VacancyDocumentAttachSerializer,
        responses={201: OpenApiTypes.OBJECT},
    )
    def post(self, request, site_pk: int, vacancy_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        serializer = VacancyDocumentAttachSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            attachment = attach_vacancy_document(
                vacancy, serializer.validated_data, actor=request.user, request=request
            )
        return Response(serialize_admin_vacancy_document(attachment), status=201)


class SiteVacancyDocumentReorder(_VacancyDocAdminView):
    @extend_schema(
        operation_id="v1_sites_vacancies_documents_reorder",
        tags=["Site Job Vacancies"],
        request=VacancyDocumentReorderSerializer,
        responses={200: OpenApiTypes.OBJECT},
    )
    def post(self, request, site_pk: int, vacancy_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        serializer = VacancyDocumentReorderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            ordered = reorder_vacancy_documents(
                vacancy,
                serializer.validated_data["attachment_ids"],
                actor=request.user,
                request=request,
            )
        now = timezone.now()
        return Response(
            {"results": [serialize_admin_vacancy_document(row, now=now) for row in ordered]}
        )


class SiteVacancyDocumentDetail(_VacancyDocAdminView):
    @extend_schema(
        operation_id="v1_sites_vacancies_documents_update",
        tags=["Site Job Vacancies"],
        request=VacancyDocumentUpdateSerializer,
        responses={200: OpenApiTypes.OBJECT},
    )
    def patch(self, request, site_pk: int, vacancy_id, attachment_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        serializer = VacancyDocumentUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            updated = update_vacancy_document(
                vacancy,
                attachment_id,
                serializer.validated_data,
                actor=request.user,
                request=request,
            )
        return Response(serialize_admin_vacancy_document(updated))

    @extend_schema(
        operation_id="v1_sites_vacancies_documents_detach",
        tags=["Site Job Vacancies"],
        responses={204: None},
    )
    def delete(self, request, site_pk: int, vacancy_id, attachment_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        with translate_domain_errors():
            detach_vacancy_document(vacancy, attachment_id, actor=request.user, request=request)
        return Response(status=204)


class PublicSiteJobNoticeDocumentFile(APIView):
    """Policy-enforced public download/preview of an approved document attached to a published vacancy."""

    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = []
    throttle_classes = [DocumentFileThrottle]

    @extend_schema(
        operation_id="v1_site_context_jobs_document_file",
        tags=["Public Job Notice Board"],
        parameters=[OpenApiParameter("inline", str, OpenApiParameter.QUERY)],
        responses={(200, "application/octet-stream"): {"type": "string", "format": "binary"}},
    )
    def get(self, request, slug: str, attachment_id):
        now = timezone.now()
        vacancy = public_vacancy_by_slug(request, slug, now=now)
        document, asset, bucket, key = authorize_public_vacancy_document_file(
            vacancy,
            attachment_id,
            user=request.user,
            request=request,
            now=now,
        )
        return document_file_response(
            request=request,
            document=document,
            asset=asset,
            bucket=bucket,
            key=key,
        )
