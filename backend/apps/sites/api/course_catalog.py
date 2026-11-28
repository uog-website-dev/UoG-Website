from rest_framework import serializers
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .serializers import StrictFields
from ..models.course_catalog_settings import (
    CourseCatalogAcademicLevel,
    CourseCatalogDirectory,
    CourseCatalogVisibility,
)
from ..course_catalog import (
    catalog_settings_values,
    get_catalog_settings_payload,
    resolve_catalog_scope,
)
from ..selectors.modules import available_module_codes
from ..models.course_catalog import CourseCatalogCourse, CourseCatalogProgram, CatalogRecordStatus
from ..models.course_catalog_settings import CourseCatalogAcademicLevel
from ..models.site import Site
from apps.authorization.access import effective_scope_for_site
from apps.authorization.services import permission_granted
from apps.sites.course_catalog import (
    public_catalog_settings_payload,
    require_course_catalog_module,
    resolve_catalog_scope,
)


class CourseCatalogSettingsSerializer(StrictFields, serializers.Serializer):
    page_size = serializers.IntegerField(required=False, min_value=5, max_value=100)
    directory_default = serializers.ChoiceField(choices=CourseCatalogDirectory.choices, required=False)
    public_visibility = serializers.ChoiceField(choices=CourseCatalogVisibility.choices, required=False)
    public_list_path = serializers.CharField(max_length=2048, required=False)
    public_detail_path = serializers.CharField(max_length=2048, required=False)
    permitted_academic_levels = serializers.ListField(
        child=serializers.ChoiceField(choices=CourseCatalogAcademicLevel.choices),
        required=False,
        allow_empty=False,
    )
    main_aggregate_enabled = serializers.BooleanField(required=False)
    public_aggregation_eligible = serializers.BooleanField(required=False)


class CourseCatalogScopeSerializer(serializers.Serializer):
    organization_unit_id = serializers.IntegerField(allow_null=True)
    organization_ids = serializers.ListField(child=serializers.IntegerField())
    mode = serializers.CharField()
    aggregation_site_ids = serializers.ListField(child=serializers.IntegerField())


class CourseCatalogSettingsEnvelopeSerializer(serializers.Serializer):
    site = serializers.IntegerField()
    version = serializers.IntegerField()
    settings = CourseCatalogSettingsSerializer()
    scope = CourseCatalogScopeSerializer()
    updated_at = serializers.CharField(allow_null=True)
    modules = serializers.ListField(child=serializers.CharField())
    aggregation_write_access = serializers.BooleanField()


def course_catalog_settings_envelope(site, row) -> dict:
    payload = get_catalog_settings_payload(row)
    return {
        "site": site.pk,
        "version": payload["version"],
        "settings": catalog_settings_values(row),
        "scope": resolve_catalog_scope(site),
        "updated_at": payload["updated_at"],
        "modules": sorted(available_module_codes(site.pk)),
        "aggregation_write_access": False,
    }


class CourseCatalogProgramSerializer(StrictFields, serializers.ModelSerializer):
    academic_level = serializers.ChoiceField(choices=CourseCatalogAcademicLevel.choices)
    status = serializers.ChoiceField(choices=CatalogRecordStatus.choices)

    class Meta:
        model = CourseCatalogProgram
        fields = ("id", "code", "title", "description", "academic_level", "locale", "status", "version", "created_at", "updated_at")
        read_only_fields = ("id", "version", "created_at", "updated_at")


class CourseCatalogCourseSerializer(StrictFields, serializers.ModelSerializer):
    academic_level = serializers.ChoiceField(choices=CourseCatalogAcademicLevel.choices)
    status = serializers.ChoiceField(choices=CatalogRecordStatus.choices)

    class Meta:
        model = CourseCatalogCourse
        fields = ("id", "program", "code", "title", "description", "academic_level", "credits", "locale", "status", "version", "created_at", "updated_at")
        read_only_fields = ("id", "version", "created_at", "updated_at")


def _catalog_site(request, site_pk):
    site = get_object_or_404(Site, pk=site_pk)
    if not permission_granted(
        request.user, "sites.update", site_id=site.pk,
        organization_id=effective_scope_for_site(site.pk), audit=False,
    ):
        raise PermissionDenied("Course Catalog administration requires sites.update.")
    require_course_catalog_module(site)
    return site


class CourseCatalogPrograms(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, site_pk):
        site = _catalog_site(request, site_pk)
        page = request.query_params.get("page", "1")
        page_size = request.query_params.get("page_size")
        queryset = CourseCatalogProgram.objects.filter(site=site).order_by("code")
        try:
            size = int(page_size or 20)
            number = int(page)
        except (TypeError, ValueError):
            raise serializers.ValidationError({"page": ["Page and page_size must be integers."]})
        if size < 5 or size > 100 or number < 1:
            raise serializers.ValidationError({"pagination": ["Use page >= 1 and page_size from 5 to 100."]})
        start = (number - 1) * size
        rows = queryset[start:start + size]
        return Response({"count": queryset.count(), "next": number + 1 if queryset.count() > start + size else None, "previous": number - 1 if number > 1 else None, "results": CourseCatalogProgramSerializer(rows, many=True).data})

    def post(self, request, site_pk):
        site = _catalog_site(request, site_pk)
        serializer = CourseCatalogProgramSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        row = CourseCatalogProgram(
            site=site, organization_unit_id=site.organization_unit_id,
            created_by=request.user, updated_by=request.user,
            **serializer.validated_data,
        )
        row.full_clean()
        row.save()
        return Response(CourseCatalogProgramSerializer(row).data, status=201)


class CourseCatalogProgramDetail(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, site_pk, program_id):
        site = _catalog_site(request, site_pk)
        row = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        return Response(CourseCatalogProgramSerializer(row).data)

    def patch(self, request, site_pk, program_id):
        site = _catalog_site(request, site_pk)
        row = get_object_or_404(CourseCatalogProgram, pk=program_id, site=site)
        serializer = CourseCatalogProgramSerializer(row, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        for field, value in serializer.validated_data.items():
            setattr(row, field, value)
        row.updated_by = request.user
        row.full_clean()
        row.save()
        return Response(CourseCatalogProgramSerializer(row).data)


class CourseCatalogCourses(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request, site_pk):
        site = _catalog_site(request, site_pk)
        queryset = CourseCatalogCourse.objects.filter(site=site).order_by("code")
        return Response(CourseCatalogCourseSerializer(queryset, many=True).data)

    def post(self, request, site_pk):
        site = _catalog_site(request, site_pk)
        serializer = CourseCatalogCourseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        program = get_object_or_404(CourseCatalogProgram, pk=serializer.validated_data["program"].pk, site=site)
        row = CourseCatalogCourse(
            site=site, organization_unit_id=site.organization_unit_id,
            program=program, created_by=request.user, updated_by=request.user,
            **{key: value for key, value in serializer.validated_data.items() if key != "program"},
        )
        row.full_clean()
        row.save()
        return Response(CourseCatalogCourseSerializer(row).data, status=201)


class PublicCourseCatalog(APIView):
    authentication_classes = ()
    permission_classes = ()

    def get(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        settings_payload = public_catalog_settings_payload(site)
        if settings_payload is None:
            raise serializers.ValidationError({"course_catalog": ["Course Catalog is disabled or private."]})
        levels = set(settings_payload["permitted_academic_levels"])
        if not getattr(site, "is_main", False):
            scope = resolve_catalog_scope(site)
            site_ids = [site.pk]
            organization_ids = scope["organization_ids"]
            programs = CourseCatalogProgram.objects.filter(
                site_id=site.pk,
                organization_unit_id__in=organization_ids,
                status=CatalogRecordStatus.PUBLISHED,
                academic_level__in=levels,
            ).order_by("code")
        else:
            scope = resolve_catalog_scope(site)
            site_ids = [site.pk, *scope["aggregation_site_ids"]]
            levels = set(settings_payload["permitted_academic_levels"])
            programs = CourseCatalogProgram.objects.filter(
                site_id__in=site_ids,
                status=CatalogRecordStatus.PUBLISHED,
                academic_level__in=levels,
            ).order_by("code")
        size = settings_payload["page_size"]
        try:
            number = int(request.query_params.get("page", "1"))
        except (TypeError, ValueError):
            raise serializers.ValidationError({"page": ["Page must be a positive integer."]})
        if number < 1:
            raise serializers.ValidationError({"page": ["Page must be a positive integer."]})
        start = (number - 1) * size
        return Response({
            "count": programs.count(),
            "next": number + 1 if programs.count() > start + size else None,
            "previous": number - 1 if number > 1 else None,
            "results": CourseCatalogProgramSerializer(programs[start:start + size], many=True).data,
        })
