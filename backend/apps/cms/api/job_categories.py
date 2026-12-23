"""Authenticated Site-scoped Job Vacancy Category CRUD and safe reassignment APIs."""
from __future__ import annotations

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.cms.job_category_domain import (
    VacancyCategoryInUse,
    create_vacancy_category,
    delete_vacancy_category,
    list_vacancy_categories,
    seed_recommended_vacancy_categories,
    serialize_vacancy_category,
    update_vacancy_category,
)
from apps.cms.job_vacancy_access import load_site
from apps.sites.api.access import translate_domain_errors


class StrictCategoryFields:
    def to_internal_value(self, data):
        if isinstance(data, dict):
            writable = {name for name, field in self.fields.items() if not field.read_only}
            forbidden = set(data) - writable
            if forbidden:
                raise serializers.ValidationError({
                    key: ["Unknown, read-only, or immutable field."] for key in sorted(forbidden)
                })
        return super().to_internal_value(data)


class VacancyCategorySerializer(StrictCategoryFields, serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    site = serializers.IntegerField(read_only=True)
    code = serializers.CharField(read_only=True)
    name = serializers.CharField(required=False, allow_blank=True, max_length=255)
    slug = serializers.CharField(required=False, allow_blank=True, max_length=128)
    description = serializers.CharField(required=False, allow_blank=True)
    position = serializers.IntegerField(required=False)
    is_active = serializers.BooleanField(required=False)
    vacancy_count = serializers.IntegerField(read_only=True)
    created_at = serializers.DateTimeField(read_only=True)
    updated_at = serializers.DateTimeField(read_only=True)


class VacancyCategoryDeleteSerializer(StrictCategoryFields, serializers.Serializer):
    reassign_to = serializers.UUIDField(required=False, allow_null=True)


class _CategoryAdminView(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        return response


class SiteVacancyCategories(_CategoryAdminView):
    @extend_schema(
        operation_id="v1_sites_vacancy_categories_list",
        tags=["Site Job Vacancy Categories"],
        parameters=[OpenApiParameter("include_inactive", bool, OpenApiParameter.QUERY)],
        responses={200: VacancyCategorySerializer(many=True)},
    )
    def get(self, request, site_pk: int):
        site = load_site(site_pk)
        raw_inc = (request.query_params.get("include_inactive") or "true").strip().lower()
        include_inactive = raw_inc not in {"0", "false", "no"}
        results = list_vacancy_categories(
            site,
            actor=request.user,
            include_inactive=include_inactive,
            request=request,
        )
        return Response({"results": results})

    @extend_schema(
        operation_id="v1_sites_vacancy_categories_create",
        tags=["Site Job Vacancy Categories"],
        request=VacancyCategorySerializer,
        responses={201: VacancyCategorySerializer},
    )
    def post(self, request, site_pk: int):
        site = load_site(site_pk)
        serializer = VacancyCategorySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            category = create_vacancy_category(
                site,
                serializer.validated_data,
                actor=request.user,
                request=request,
            )
        return Response(serialize_vacancy_category(category, vacancy_count=0), status=201)


class SiteVacancyCategorySeedDefaults(_CategoryAdminView):
    @extend_schema(
        operation_id="v1_sites_vacancy_categories_seed_defaults",
        tags=["Site Job Vacancy Categories"],
        request=None,
        responses={
            200: inline_serializer(
                "VacancyCategorySeedResult",
                {"results": VacancyCategorySerializer(many=True)},
            )
        },
    )
    def post(self, request, site_pk: int):
        site = load_site(site_pk)
        with translate_domain_errors():
            results = seed_recommended_vacancy_categories(
                site, actor=request.user, request=request
            )
        return Response({"results": results})


class SiteVacancyCategoryDetail(_CategoryAdminView):
    @extend_schema(
        operation_id="v1_sites_vacancy_categories_partial_update",
        tags=["Site Job Vacancy Categories"],
        request=VacancyCategorySerializer,
        responses={200: VacancyCategorySerializer},
    )
    def patch(self, request, site_pk: int, category_id):
        site = load_site(site_pk)
        serializer = VacancyCategorySerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            category = update_vacancy_category(
                site,
                category_id,
                serializer.validated_data,
                actor=request.user,
                request=request,
            )
        return Response(serialize_vacancy_category(category))

    @extend_schema(
        operation_id="v1_sites_vacancy_categories_delete",
        tags=["Site Job Vacancy Categories"],
        parameters=[OpenApiParameter("reassign_to", str, OpenApiParameter.QUERY)],
        request=VacancyCategoryDeleteSerializer,
        responses={200: OpenApiTypes.OBJECT, 204: None},
    )
    def delete(self, request, site_pk: int, category_id):
        site = load_site(site_pk)
        body = request.data if isinstance(request.data, dict) else {}
        serializer = VacancyCategoryDeleteSerializer(data=body)
        serializer.is_valid(raise_exception=True)
        reassign_to = serializer.validated_data.get("reassign_to") or (
            request.query_params.get("reassign_to") or None
        )
        try:
            with translate_domain_errors():
                outcome = delete_vacancy_category(
                    site,
                    category_id,
                    actor=request.user,
                    reassign_to=reassign_to,
                    request=request,
                )
        except VacancyCategoryInUse as error:
            return Response(
                {
                    "error": {
                        "code": "category_in_use",
                        "message": str(error),
                        "details": {
                            "category": [str(error)],
                            "vacancy_count": error.vacancy_count,
                        },
                    }
                },
                status=409,
            )
        if outcome.get("reassigned_count"):
            return Response(outcome, status=200)
        return Response(status=204)
