"""Host-scoped public Program directory and detail endpoints."""
from __future__ import annotations

import hashlib
import json

from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils.text import capfirst
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.organizations.models import OrganizationUnit
from apps.cms.services.publication_cache import get_public_cache, set_public_cache
from apps.sites.api.course_catalog import PublicCourseCatalogProgramSerializer
from apps.sites.course_catalog import public_catalog_settings_payload, resolve_catalog_scope
from apps.sites.models import Site
from apps.sites.models.course_catalog import (
    CatalogRecordStatus, CourseCatalogCourse, CourseCatalogCurriculumVersion,
    CourseCatalogProgram,
)


DIRECTORY_SORTS = {
    "TITLE_ASC": ("title", "stable_id"),
    "TITLE_DESC": ("-title", "stable_id"),
    "CODE_ASC": ("code", "stable_id"),
    "CODE_DESC": ("-code", "stable_id"),
    "ORGANIZATION_ASC": ("organization_unit__name", "title", "stable_id"),
}


class PublicProgramDirectorySerializer(serializers.ModelSerializer):
    stable_id = serializers.UUIDField()
    organization = serializers.SerializerMethodField()

    def get_organization(self, program):
        organization = program.organization_unit
        return {
            "id": organization.pk,
            "code": organization.code,
            "name": organization.name,
            "type": organization.organization_type.code,
        }

    class Meta:
        model = CourseCatalogProgram
        fields = (
            "stable_id", "slug", "code", "title", "summary", "academic_level",
            "degree_award", "duration_unit", "duration_value", "study_modes",
            "organization",
        )


def _public_site_and_settings(request):
    site = getattr(request, "site", None)
    if site is None:
        raise NotFound("Academic Programs are not available for this Site.")
    settings_payload = public_catalog_settings_payload(site)
    if settings_payload is None:
        raise NotFound("Academic Programs are not available for this Site.")
    return site, settings_payload


def _public_program_queryset(site: Site, site_settings: dict):
    scope = resolve_catalog_scope(site)
    candidate_site_ids = [site.pk, *scope["aggregation_site_ids"]]
    source_sites = Site.objects.filter(
        pk__in=candidate_site_ids,
        status=Site.Status.ACTIVE,
    ).select_related("organization_unit")
    main_levels = set(site_settings["permitted_academic_levels"])
    conditions = Q(pk__in=[])
    scoped_organization_ids = set()

    for source in source_sites:
        source_settings = site_settings if source.pk == site.pk else public_catalog_settings_payload(source)
        if source_settings is None:
            continue
        source_scope = resolve_catalog_scope(source)
        organization_ids = source_scope["organization_ids"]
        scoped_organization_ids.update(organization_ids)
        levels = set(source_settings["permitted_academic_levels"])
        if site.is_main:
            levels &= main_levels
        if not levels:
            continue

        source_condition = Q(
            site_id=source.pk,
            organization_unit_id__in=organization_ids,
            organization_unit__status=OrganizationUnit.Status.ACTIVE,
            status=CatalogRecordStatus.PUBLISHED,
            academic_level__in=levels,
        )
        if not source_settings["allow_program_without_current_curriculum"]:
            source_condition &= Q(
                curriculum_versions__status=CatalogRecordStatus.PUBLISHED,
                curriculum_versions__is_current=True,
            )
        conditions |= source_condition

    queryset = (
        CourseCatalogProgram.objects
        .filter(conditions)
        .select_related("organization_unit", "organization_unit__organization_type")
        .distinct()
    )
    return queryset, scoped_organization_ids


def _organization_facets(queryset, scoped_organization_ids):
    owners = set(queryset.values_list("organization_unit_id", flat=True).distinct())
    organizations = {
        row.pk: row
        for row in OrganizationUnit.objects.filter(
            pk__in=scoped_organization_ids,
            status=OrganizationUnit.Status.ACTIVE,
        ).select_related("organization_type")
    }

    colleges = set()
    departments = set()
    for owner_id in owners:
        current_id = owner_id
        seen = set()
        while current_id in organizations and current_id not in seen:
            seen.add(current_id)
            organization = organizations[current_id]
            organization_type = organization.organization_type.code
            if organization_type == "COLLEGE":
                colleges.add(organization.pk)
            elif organization_type == "DEPARTMENT":
                departments.add(organization.pk)
            current_id = organization.parent_id

    def payload(identifiers):
        return [
            {"id": organization.pk, "code": organization.code, "name": organization.name}
            for organization in sorted(
                (organizations[identifier] for identifier in identifiers),
                key=lambda row: (row.name.casefold(), row.code),
            )
        ]

    return payload(colleges), payload(departments), organizations


def _organization_subtree(root_id, organizations):
    children = {}
    for organization in organizations.values():
        children.setdefault(organization.parent_id, []).append(organization.pk)
    descendants = {root_id}
    pending = [root_id]
    while pending:
        current = pending.pop()
        for child_id in children.get(current, ()):
            if child_id not in descendants:
                descendants.add(child_id)
                pending.append(child_id)
    return descendants


def _positive_integer(params, key, *, default, maximum=None):
    raw = params.get(key)
    if raw is None:
        return default
    try:
        value = int(raw)
    except (TypeError, ValueError):
        raise serializers.ValidationError({key: ["Enter a positive integer."]})
    if value < 1 or (maximum is not None and value > maximum):
        raise serializers.ValidationError({key: ["Value is outside the permitted range."]})
    return value


class PublicSiteCourseCatalog(APIView):
    authentication_classes = ()
    permission_classes = ()

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "public, max-age=0, must-revalidate"
        response["Vary"] = "Host"
        return response

    @extend_schema(
        operation_id="v1_site_context_course_catalog_programs",
        tags=["Public Course Catalog"],
        parameters=[
            OpenApiParameter("search", str, description="Search Program title, summary, or code."),
            OpenApiParameter("q", str, description="Alias for search."),
            OpenApiParameter("college", int),
            OpenApiParameter("department", int),
            OpenApiParameter("degree_level", str),
            OpenApiParameter("study_mode", str),
            OpenApiParameter("sort", str, enum=list(DIRECTORY_SORTS)),
            OpenApiParameter("page", int),
            OpenApiParameter("page_size", int),
        ],
        responses={200: serializers.DictField()},
        description=(
            "Host-resolved public Program directory. College scope is the mapped "
            "Organization subtree; University Main includes only opted-in public "
            "Catalog Sites. Draft, archived, disallowed-level, and policy-ineligible "
            "Programs are excluded before all query filters."
        ),
    )
    def get(self, request):
        site, settings_payload = _public_site_and_settings(request)
        queryset, scoped_organization_ids = _public_program_queryset(site, settings_payload)
        colleges, departments, organizations = _organization_facets(queryset, scoped_organization_ids)
        available_levels = sorted(set(queryset.values_list("academic_level", flat=True).distinct()))
        mode_values = set()
        for modes in queryset.values_list("study_modes", flat=True):
            if isinstance(modes, list):
                mode_values.update(
                    mode.strip() for mode in modes
                    if isinstance(mode, str) and mode.strip()
                )

        params = request.query_params
        search = (params.get("search") or params.get("q") or "").strip()
        if len(search) > 128:
            raise serializers.ValidationError({"search": ["Search text must be 128 characters or fewer."]})
        if search:
            queryset = queryset.filter(
                Q(title__icontains=search)
                | Q(code__icontains=search)
                | Q(summary__icontains=search)
            )

        college_id = _positive_integer(params, "college", default=None) if params.get("college") else None
        if college_id is not None:
            available_colleges = {row["id"] for row in colleges}
            if college_id not in available_colleges:
                raise serializers.ValidationError({"college": ["Choose a College in this public directory."]})
            queryset = queryset.filter(
                organization_unit_id__in=_organization_subtree(college_id, organizations),
            )

        department_id = _positive_integer(params, "department", default=None) if params.get("department") else None
        if department_id is not None:
            available_departments = {row["id"] for row in departments}
            if department_id not in available_departments:
                raise serializers.ValidationError({"department": ["Choose a Department in this public directory."]})
            queryset = queryset.filter(
                organization_unit_id__in=_organization_subtree(department_id, organizations),
            )

        degree_level = (params.get("degree_level") or "").strip().upper()
        if degree_level:
            if degree_level not in available_levels:
                raise serializers.ValidationError({"degree_level": ["Choose a degree level in this public directory."]})
            queryset = queryset.filter(academic_level=degree_level)

        study_mode = (params.get("study_mode") or "").strip()
        if study_mode:
            matching_mode = next(
                (value for value in mode_values if value.casefold() == study_mode.casefold()),
                None,
            )
            if matching_mode is None:
                raise serializers.ValidationError({"study_mode": ["Choose a study mode in this public directory."]})
            queryset = queryset.filter(study_modes__contains=[matching_mode])

        sort = (params.get("sort") or "TITLE_ASC").strip().upper()
        if sort not in DIRECTORY_SORTS:
            raise serializers.ValidationError({"sort": ["Choose a supported sort order."]})
        queryset = queryset.order_by(*DIRECTORY_SORTS[sort])

        page = _positive_integer(params, "page", default=1)
        page_size = _positive_integer(
            params,
            "page_size",
            default=settings_payload["page_size"],
            maximum=100,
        )
        # Use the platform cache under this resolved Site's cache namespace.
        # Include the full normalized query in the resource key so filters and
        # pages cannot collide, even when two Sites receive identical requests.
        query = json.dumps(
            {key: values for key, values in sorted(params.lists())},
            sort_keys=True,
            separators=(",", ":"),
        )
        cache_key = f"course-catalog:directory:{hashlib.sha256(query.encode()).hexdigest()}"
        cached = get_public_cache(site.pk, cache_key)
        if cached is not None:
            return Response(cached)
        count = queryset.count()
        start = (page - 1) * page_size
        results = queryset[start:start + page_size]
        payload = {
            "count": count,
            "page": page,
            "page_size": page_size,
            "next": page + 1 if start + page_size < count else None,
            "previous": page - 1 if page > 1 else None,
            "results": PublicProgramDirectorySerializer(results, many=True).data,
            "filters": {
                "colleges": colleges,
                "departments": departments,
                "degree_levels": [
                    {"value": value, "label": capfirst(value.replace("_", " ").lower())}
                    for value in available_levels
                ],
                "study_modes": [
                    {"value": value, "label": value.replace("_", " ").title()}
                    for value in sorted(mode_values, key=str.casefold)
                ],
                "sorts": [
                    {"value": value, "label": value.replace("_", " ").title()}
                    for value in DIRECTORY_SORTS
                ],
            },
            "settings": {
                "page_size": settings_payload["page_size"],
                "public_list_path": settings_payload["public_list_path"],
                "public_detail_path": settings_payload["public_detail_path"],
            },
        }
        set_public_cache(site.pk, cache_key, payload)
        return Response(payload)


class PublicSiteCourseCatalogProgram(APIView):
    authentication_classes = ()
    permission_classes = ()

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "public, max-age=0, must-revalidate"
        response["Vary"] = "Host"
        return response

    @extend_schema(
        operation_id="v1_site_context_course_catalog_program",
        tags=["Public Course Catalog"],
        responses={200: PublicCourseCatalogProgramSerializer},
        description="Published, Host-scoped Program identified by its stable UUID.",
    )
    def get(self, request, stable_id):
        site, settings_payload = _public_site_and_settings(request)
        programs, _ = _public_program_queryset(site, settings_payload)
        program = get_object_or_404(programs, stable_id=stable_id)
        cache_key = f"course-catalog:program:{stable_id}"
        cached = get_public_cache(site.pk, cache_key)
        if cached is not None:
            return Response(cached)
        payload = PublicCourseCatalogProgramSerializer(program).data
        organization = program.organization_unit
        payload["organization"] = {
            "id": organization.pk,
            "code": organization.code,
            "name": organization.name,
            "type": organization.organization_type.code,
        }
        set_public_cache(site.pk, cache_key, payload)
        return Response(payload)


class PublicSiteCourseCatalogCurricula(APIView):
    """Published curriculum history for a Program visible on the resolved Site."""
    authentication_classes = ()
    permission_classes = ()

    def get(self, request, stable_id, version_id=None):
        site, settings_payload = _public_site_and_settings(request)
        programs, _ = _public_program_queryset(site, settings_payload)
        program = get_object_or_404(programs, stable_id=stable_id)
        versions = program.curriculum_versions.filter(
            status=CatalogRecordStatus.PUBLISHED,
        ).order_by("-number", "stable_id")
        program_settings = public_catalog_settings_payload(program.site)
        if program_settings is None:
            raise NotFound("Course Catalog is disabled or private.")
        if not program_settings["allow_program_without_current_curriculum"] and not versions.filter(is_current=True).exists():
            raise NotFound("Published Program or current curriculum was not found.")
        if version_id:
            version = get_object_or_404(versions, stable_id=version_id)
            payload = PublicCourseCatalogProgramSerializer(
                program, context={"curriculum_version": version},
            ).data["curriculum"]
            return Response(payload)
        return Response({
            "program": str(program.stable_id),
            "current_version": str(versions.filter(is_current=True).values_list("stable_id", flat=True).first() or ""),
            "results": [
                PublicCourseCatalogProgramSerializer(
                    program, context={"curriculum_version": version},
                ).data["curriculum"]
                for version in versions
            ],
        })


class PublicSiteCourseCatalogCourse(APIView):
    """Course detail constrained to the resolved Site's catalog scope."""
    authentication_classes = ()
    permission_classes = ()

    def get(self, request, slug):
        site, settings_payload = _public_site_and_settings(request)
        scope = resolve_catalog_scope(site)
        candidate_site_ids = [site.pk, *scope["aggregation_site_ids"]]
        course = (
            CourseCatalogCourse.objects.select_related("organization_unit").filter(
                site_id__in=candidate_site_ids,
                site__status=Site.Status.ACTIVE,
                organization_unit__status=OrganizationUnit.Status.ACTIVE,
                status=CatalogRecordStatus.PUBLISHED,
                slug=slug,
                organization_unit_id__in=set().union(*(
                    set(resolve_catalog_scope(source).get("organization_ids", []))
                    for source in Site.objects.filter(pk__in=candidate_site_ids, status=Site.Status.ACTIVE)
                )),
            ).order_by("site_id", "code", "stable_id").first()
        )
        if course is None:
            raise NotFound("Published Course was not found.")
        return Response({
            "stable_id": str(course.stable_id), "code": course.code,
            "slug": course.slug, "title": course.title,
            "description": course.description, "syllabus": course.syllabus,
            "learning_outcomes": course.learning_outcomes,
            "contact_hours": course.contact_hours,
            "canonical_url": course.canonical_url or f"/academics/courses/{course.slug}",
        })
