"""Admin CRUD/lifecycle/attachment APIs and policy-enforced public APIs for Vacancy Follow-up Notices."""
from __future__ import annotations

from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.cms.job_notice_domain import (
    attach_notice_document,
    authorize_public_vacancy_notice_document_file,
    create_vacancy_notice,
    detach_notice_document,
    get_admin_vacancy_notice,
    notice_etag,
    publish_vacancy_notice,
    reorder_vacancy_notices,
    serialize_admin_notice_document,
    serialize_admin_vacancy_notice,
    serialize_notice_revision,
    serialize_public_vacancy_notices,
    update_vacancy_notice,
    withdraw_vacancy_notice,
)
from apps.cms.job_vacancy_access import admin_vacancy_only, load_site, public_vacancy_by_slug
from apps.cms.job_vacancy_models import (
    VacancyDocumentVersionPolicy,
    VacancyNoticeCategory,
)
from apps.cms.services.document_access import DocumentFileThrottle, document_file_response
from apps.sites.api.access import translate_domain_errors


class _StrictNoticeFields:
    def to_internal_value(self, data):
        if isinstance(data, dict):
            writable = {name for name, field in self.fields.items() if not field.read_only}
            forbidden = set(data) - writable
            if forbidden:
                raise serializers.ValidationError(
                    {key: ["Unknown or read-only field."] for key in sorted(forbidden)}
                )
        return super().to_internal_value(data)


class VacancyNoticeCreateSerializer(_StrictNoticeFields, serializers.Serializer):
    title = serializers.CharField(required=True, max_length=255)
    category = serializers.ChoiceField(
        choices=VacancyNoticeCategory.choices,
        required=False,
        default=VacancyNoticeCategory.OTHER,
    )
    body = serializers.CharField(required=False, allow_blank=True, default="")
    display_order = serializers.IntegerField(required=False, min_value=0)
    hr_approval_confirmed = serializers.BooleanField(required=False, default=False)
    document_ids = serializers.ListField(
        child=serializers.UUIDField(), required=False, default=list
    )


class VacancyNoticeUpdateSerializer(_StrictNoticeFields, serializers.Serializer):
    title = serializers.CharField(required=False, max_length=255)
    category = serializers.ChoiceField(choices=VacancyNoticeCategory.choices, required=False)
    body = serializers.CharField(required=False, allow_blank=True)
    display_order = serializers.IntegerField(required=False, min_value=0)
    hr_approval_confirmed = serializers.BooleanField(required=False)


class VacancyNoticePublishSerializer(_StrictNoticeFields, serializers.Serializer):
    hr_approval_confirmed = serializers.BooleanField(required=True)


class VacancyNoticeWithdrawSerializer(_StrictNoticeFields, serializers.Serializer):
    reason = serializers.CharField(required=False, allow_blank=True, max_length=500, default="")


class VacancyNoticeReorderSerializer(_StrictNoticeFields, serializers.Serializer):
    notice_ids = serializers.ListField(child=serializers.UUIDField(), allow_empty=True)


class VacancyNoticeDocumentAttachSerializer(_StrictNoticeFields, serializers.Serializer):
    document_id = serializers.UUIDField(required=True)
    title = serializers.CharField(required=False, allow_blank=True, max_length=255)
    version_policy = serializers.ChoiceField(
        choices=VacancyDocumentVersionPolicy.choices,
        required=False,
        default=VacancyDocumentVersionPolicy.PINNED,
    )


class _VacancyNoticeAdminView(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        return response


class SiteVacancyNotices(_VacancyNoticeAdminView):
    @extend_schema(
        operation_id="v1_sites_vacancies_notices_list",
        tags=["Site Job Vacancies"],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request, site_pk: int, vacancy_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        now = timezone.now()
        rows = list(
            vacancy.notices.select_related("vacancy", "site")
            .prefetch_related("document_attachments__document", "document_attachments__document__site")
            .order_by("display_order", "published_at", "created_at", "id")
        )
        return Response(
            {
                "results": [
                    serialize_admin_vacancy_notice(row, now=now, include_etag=True) for row in rows
                ]
            }
        )

    @extend_schema(
        operation_id="v1_sites_vacancies_notices_create",
        tags=["Site Job Vacancies"],
        request=VacancyNoticeCreateSerializer,
        responses={201: OpenApiTypes.OBJECT},
    )
    def post(self, request, site_pk: int, vacancy_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        serializer = VacancyNoticeCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            notice = create_vacancy_notice(
                vacancy, serializer.validated_data, actor=request.user, request=request
            )
        response = Response(
            serialize_admin_vacancy_notice(notice, include_etag=True), status=201
        )
        response["ETag"] = notice_etag(notice)
        return response


class SiteVacancyNoticeDetail(_VacancyNoticeAdminView):
    @extend_schema(
        operation_id="v1_sites_vacancies_notices_retrieve",
        tags=["Site Job Vacancies"],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request, site_pk: int, vacancy_id, notice_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        notice = get_admin_vacancy_notice(vacancy, notice_id)
        response = Response(serialize_admin_vacancy_notice(notice, include_etag=True))
        response["ETag"] = notice_etag(notice)
        return response

    @extend_schema(
        operation_id="v1_sites_vacancies_notices_update",
        tags=["Site Job Vacancies"],
        request=VacancyNoticeUpdateSerializer,
        responses={200: OpenApiTypes.OBJECT},
    )
    def patch(self, request, site_pk: int, vacancy_id, notice_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        serializer = VacancyNoticeUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            updated = update_vacancy_notice(
                vacancy,
                notice_id,
                serializer.validated_data,
                actor=request.user,
                request=request,
            )
        response = Response(serialize_admin_vacancy_notice(updated, include_etag=True))
        response["ETag"] = notice_etag(updated)
        return response


class SiteVacancyNoticePublish(_VacancyNoticeAdminView):
    @extend_schema(
        operation_id="v1_sites_vacancies_notices_publish",
        tags=["Site Job Vacancies"],
        request=VacancyNoticePublishSerializer,
        responses={200: OpenApiTypes.OBJECT},
    )
    def post(self, request, site_pk: int, vacancy_id, notice_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        serializer = VacancyNoticePublishSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            notice = publish_vacancy_notice(
                vacancy,
                notice_id,
                actor=request.user,
                hr_approval_confirmed=serializer.validated_data["hr_approval_confirmed"],
                request=request,
            )
        response = Response(serialize_admin_vacancy_notice(notice, include_etag=True))
        response["ETag"] = notice_etag(notice)
        return response


class SiteVacancyNoticeWithdraw(_VacancyNoticeAdminView):
    @extend_schema(
        operation_id="v1_sites_vacancies_notices_withdraw",
        tags=["Site Job Vacancies"],
        request=VacancyNoticeWithdrawSerializer,
        responses={200: OpenApiTypes.OBJECT},
    )
    def post(self, request, site_pk: int, vacancy_id, notice_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        serializer = VacancyNoticeWithdrawSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            notice = withdraw_vacancy_notice(
                vacancy,
                notice_id,
                actor=request.user,
                reason=serializer.validated_data.get("reason", ""),
                request=request,
            )
        response = Response(serialize_admin_vacancy_notice(notice, include_etag=True))
        response["ETag"] = notice_etag(notice)
        return response


class SiteVacancyNoticeReorder(_VacancyNoticeAdminView):
    @extend_schema(
        operation_id="v1_sites_vacancies_notices_reorder",
        tags=["Site Job Vacancies"],
        request=VacancyNoticeReorderSerializer,
        responses={200: OpenApiTypes.OBJECT},
    )
    def post(self, request, site_pk: int, vacancy_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        serializer = VacancyNoticeReorderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            ordered = reorder_vacancy_notices(
                vacancy,
                serializer.validated_data["notice_ids"],
                actor=request.user,
                request=request,
            )
        now = timezone.now()
        return Response(
            {
                "results": [
                    serialize_admin_vacancy_notice(row, now=now, include_etag=True) for row in ordered
                ]
            }
        )


class SiteVacancyNoticeHistory(_VacancyNoticeAdminView):
    @extend_schema(
        operation_id="v1_sites_vacancies_notices_history",
        tags=["Site Job Vacancies"],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request, site_pk: int, vacancy_id, notice_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        notice = get_admin_vacancy_notice(vacancy, notice_id)
        revisions = list(
            notice.revisions.select_related("actor").order_by("-created_at", "-version", "id")
        )
        return Response({"results": [serialize_notice_revision(rev) for rev in revisions]})


class SiteVacancyNoticeDocuments(_VacancyNoticeAdminView):
    @extend_schema(
        operation_id="v1_sites_vacancies_notices_documents_attach",
        tags=["Site Job Vacancies"],
        request=VacancyNoticeDocumentAttachSerializer,
        responses={201: OpenApiTypes.OBJECT},
    )
    def post(self, request, site_pk: int, vacancy_id, notice_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        serializer = VacancyNoticeDocumentAttachSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            attachment = attach_notice_document(
                vacancy,
                notice_id,
                serializer.validated_data,
                actor=request.user,
                request=request,
            )
        return Response(serialize_admin_notice_document(attachment), status=201)


class SiteVacancyNoticeDocumentDetail(_VacancyNoticeAdminView):
    @extend_schema(
        operation_id="v1_sites_vacancies_notices_documents_detach",
        tags=["Site Job Vacancies"],
        responses={204: None},
    )
    def delete(self, request, site_pk: int, vacancy_id, notice_id, attachment_id):
        site = load_site(site_pk)
        vacancy = admin_vacancy_only(request.user, site, vacancy_id, request=request)
        with translate_domain_errors():
            detach_notice_document(
                vacancy, notice_id, attachment_id, actor=request.user, request=request
            )
        return Response(status=204)


class PublicSiteJobNoticeFollowUps(APIView):
    """Public chronological timeline of PUBLISHED follow-up notices for a published vacancy."""

    authentication_classes = []
    permission_classes = []

    @extend_schema(
        operation_id="v1_site_context_jobs_notices_list",
        tags=["Public Job Notice Board"],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request, slug: str):
        now = timezone.now()
        vacancy = public_vacancy_by_slug(request, slug, now=now)
        response = Response({"results": serialize_public_vacancy_notices(vacancy, now=now)})
        response["Cache-Control"] = "private, no-store"
        response["Vary"] = "Host"
        return response


class PublicSiteJobNoticeFollowUpDocumentFile(APIView):
    """Policy-enforced public download/preview of an attachment on a PUBLISHED vacancy follow-up notice."""

    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = []
    throttle_classes = [DocumentFileThrottle]

    @extend_schema(
        operation_id="v1_site_context_jobs_notice_document_file",
        tags=["Public Job Notice Board"],
        parameters=[OpenApiParameter("inline", str, OpenApiParameter.QUERY)],
        responses={(200, "application/octet-stream"): {"type": "string", "format": "binary"}},
    )
    def get(self, request, slug: str, notice_id, attachment_id):
        now = timezone.now()
        vacancy = public_vacancy_by_slug(request, slug, now=now)
        document, asset, bucket, key = authorize_public_vacancy_notice_document_file(
            vacancy,
            notice_id,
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
