"""Host-scoped public Program directory and detail endpoints."""
from __future__ import annotations

import hashlib
import json
import unicodedata

from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils.text import capfirst
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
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
    CatalogRecordStatus, CourseCatalogCourse, CourseCatalogCurriculumAssignment,
    CourseCatalogCourseRelationship, CourseCatalogCurriculumVersion,
    CourseCatalogProgram,
)
from apps.sites.course_catalog_resources import serialize_public_resources


DIRECTORY_SORTS = {
    "TITLE_ASC": ("title", "stable_id"),
    "TITLE_DESC": ("-title", "stable_id"),
    "CODE_ASC": ("code", "stable_id"),
    "CODE_DESC": ("-code", "stable_id"),
    "ORGANIZATION_ASC": ("organization_unit__name", "title", "stable_id"),
}


def normalize_public_text(value):
    """Casefold and remove diacritics for stable public title collation."""
    decomposed = unicodedata.normalize("NFKD", str(value or "")).casefold()
    return "".join(char for char in decomposed if not unicodedata.combining(char))


def public_initial_letter(value):
    """Return an A-Z bucket; accented Latin letters fold to their base letter."""
    for char in normalize_public_text(value):
        if char.isalpha():
            return char.upper() if char.isascii() and char.isalpha() else None
        if char.isdigit():
            return None
        if unicodedata.category(char)[0] not in {"P", "S", "Z"}:
            return None
    return None


def requested_letter(params):
    value = (params.get("letter") or "").strip().upper()
    if value in {"", "ALL"}:
        return None
    if len(value) != 1 or value not in "ABCDEFGHIJKLMNOPQRSTUVWXYZ":
        raise serializers.ValidationError({"letter": ["Choose All or one letter from A to Z."]})
    return value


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
            OpenApiParameter("letter", str, description="First normalized public title letter, A-Z, or ALL."),
            OpenApiParameter("sort", str, enum=list(DIRECTORY_SORTS)),
            OpenApiParameter("page", int),
            OpenApiParameter("page_size", int),
        ],
        responses={200: OpenApiTypes.OBJECT},
        description=(
            "Host-resolved public Program directory. College scope is the mapped "
            "Organization subtree; University Main includes only opted-in public "
            "Catalog Sites. Draft, archived, disallowed-level, and policy-ineligible "
            "Programs are excluded before all query filters. Titles use Unicode NFKD "
            "normalization and diacritics are folded for A-Z browsing."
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
        letter = requested_letter(params)
        if letter:
            matching_ids = [
                program_id for program_id, title in queryset.values_list("pk", "title")
                if public_initial_letter(title) == letter
            ]
            queryset = queryset.filter(pk__in=matching_ids)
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
        program_rows = list(queryset.select_related("organization_unit", "organization_unit__organization_type"))
        if sort == "TITLE_DESC":
            program_rows.sort(key=lambda row: (normalize_public_text(row.title), str(row.stable_id)), reverse=True)
        elif sort == "CODE_ASC":
            program_rows.sort(key=lambda row: (normalize_public_text(row.code), str(row.stable_id)))
        elif sort == "CODE_DESC":
            program_rows.sort(key=lambda row: (normalize_public_text(row.code), str(row.stable_id)), reverse=True)
        elif sort == "ORGANIZATION_ASC":
            program_rows.sort(key=lambda row: (
                normalize_public_text(row.organization_unit.name),
                normalize_public_text(row.title), str(row.stable_id),
            ))
        else:
            program_rows.sort(key=lambda row: (normalize_public_text(row.title), str(row.stable_id)))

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
        count = len(program_rows)
        start = (page - 1) * page_size
        results = program_rows[start:start + page_size]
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

    @extend_schema(
        operation_id="v1_site_context_course_catalog_programs_curricula_list",
        tags=["Public Course Catalog"],
        auth=[],
        responses={200: inline_serializer("PublicSiteCurriculumList", {
            "program": serializers.CharField(),
            "current_version": serializers.CharField(),
            "results": serializers.ListField(child=serializers.JSONField()),
        })},
    )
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



class PublicSiteCourseCatalogCurriculum(PublicSiteCourseCatalogCurricula):
    """One published curriculum version of a Program visible on the resolved Site."""

    @extend_schema(tags=["Public Course Catalog"], auth=[], responses={200: OpenApiTypes.OBJECT})
    def get(self, request, stable_id, version_id):
        return super().get(request, stable_id, version_id)


class PublicSiteCourseCatalogCourse(APIView):
    """Course detail constrained to the resolved Site's catalog scope."""
    authentication_classes = ()
    permission_classes = ()

    @extend_schema(tags=["Public Course Catalog"], auth=[], responses={200: OpenApiTypes.OBJECT})
    def get(self, request, slug):
        site, settings_payload = _public_site_and_settings(request)
        courses, _programs, associations, _owned_ids, _owners = _public_course_directory_data(
            site, settings_payload, include_history=True,
        )
        course = next((row for row in sorted(courses, key=lambda item: (item.site_id, item.code, str(item.stable_id))) if row.slug == slug), None)
        if course is None:
            raise NotFound("Published Course was not found.")
        visible_keys = {_canonical_course_key(row) for row in courses}
        relationships = []
        for relationship in CourseCatalogCourseRelationship.objects.filter(
            course=course,
        ).select_related("related_course", "related_course__organization_unit", "related_course__organization_unit__organization_type"):
            related = relationship.related_course
            if related.status != CatalogRecordStatus.PUBLISHED or _canonical_course_key(related) not in visible_keys:
                continue
            relationships.append({
                "kind": relationship.kind,
                "course": {
                    "stable_id": str(related.stable_id), "code": related.code,
                    "title": related.title, "slug": related.slug,
                    "canonical_url": related.canonical_url or f"/academics/courses/{related.slug}",
                },
            })
        program_associations = []
        for assignment in associations.get(course.pk, []):
            version = getattr(assignment, "_public_curriculum", None)
            if version is None:
                continue
            program = assignment.program
            term = assignment.term
            program_associations.append({
                "program": {
                    "stable_id": str(program.stable_id), "code": program.code,
                    "title": program.title, "slug": program.slug,
                    "canonical_url": f"/academics/programs/{program.stable_id}",
                    "organization": program.organization_unit.name,
                },
                "curriculum": {
                    "stable_id": str(version.stable_id), "version": version.number,
                    "label": version.label,
                    "effective_academic_year": version.effective_academic_year,
                    "current": version.is_current,
                },
                "ects": str(assignment.ects) if assignment.ects is not None else None,
                "classification": assignment.classification,
                "term": term.title if term else "",
                "year": term.year.title if term else "",
            })
        return Response({
            "stable_id": str(course.stable_id), "code": course.code,
            "slug": course.slug, "title": course.title,
            "description": course.description, "syllabus": course.syllabus,
            "learning_outcomes": course.learning_outcomes,
            "contact_hours": course.contact_hours,
            "relationships": relationships,
            "program_associations": program_associations,
            "resources": serialize_public_resources(course, site_id=course.site_id),
            "owner": {
                "id": course.organization_unit_id,
                "code": course.organization_unit.code,
                "name": course.organization_unit.name,
                "type": course.organization_unit.organization_type.code,
            },
            "programs": [
                {"stable_id": str(row.program.stable_id), "code": row.program.code, "title": row.program.title, "canonical_url": row.program.canonical_url or f"/academics/programs/{row.program.stable_id}"}
                for row in associations.get(course.pk, [])
            ],
            "canonical_url": course.canonical_url or f"/academics/courses/{course.slug}",
        })


COURSE_DIRECTORY_SORTS = {
    "CODE_ASC": ("code", "stable_id"),
    "CODE_DESC": ("-code", "stable_id"),
    "TITLE_ASC": ("title", "stable_id"),
    "TITLE_DESC": ("-title", "stable_id"),
    "OWNER_ASC": ("organization_unit__name", "code", "stable_id"),
}


def _canonical_course_key(course):
    if course.canonical_url:
        return ("URL", course.canonical_url.rstrip("/").casefold())
    if course.stewardship == CourseCatalogCourse.Stewardship.CANONICAL:
        return ("CANONICAL", course.organization_unit_id, course.code.casefold(), course.locale.casefold())
    return ("LOCAL", str(course.stable_id))


def _public_course_directory_data(site, settings_payload, *, include_history=False):
    programs, _ = _public_program_queryset(site, settings_payload)
    program_rows = list(programs.select_related("organization_unit", "organization_unit__organization_type"))
    program_by_id = {row.pk: row for row in program_rows}
    version_query = CourseCatalogCurriculumVersion.objects.filter(
            program_id__in=program_by_id,
            status=CatalogRecordStatus.PUBLISHED,
        )
    if not include_history:
        version_query = version_query.filter(is_current=True)
    version_rows = list(version_query)
    version_by_program_number = {
        (row.program_id, row.number): row for row in version_rows
    }
    assignment_scope = Q(pk__in=[])
    for program_id, version_number in version_by_program_number:
        assignment_scope |= Q(program_id=program_id, curriculum_version=version_number)
    assignments = list(
        CourseCatalogCurriculumAssignment.objects.filter(
            assignment_scope,
            status=CatalogRecordStatus.PUBLISHED,
        ).select_related(
            "course", "course__site", "course__organization_unit", "course__organization_unit__organization_type",
            "program", "program__organization_unit", "program__organization_unit__organization_type",
            "term", "term__year",
        ).order_by("course__code", "program__title", "position", "pk")
    )
    associations = {}
    for assignment in assignments:
        course = assignment.course
        if course.status != CatalogRecordStatus.PUBLISHED or course.site.status != Site.Status.ACTIVE:
            continue
        assignment._public_curriculum = version_by_program_number.get(
            (assignment.program_id, assignment.curriculum_version),
        )
        associations.setdefault(course.pk, []).append(assignment)

    site_scope = resolve_catalog_scope(site)
    source_site_ids = [site.pk, *site_scope["aggregation_site_ids"]]
    ownership_scope = Q(pk__in=[])
    owner_organization_ids = set()
    for source in Site.objects.filter(pk__in=source_site_ids, status=Site.Status.ACTIVE):
        source_scope = resolve_catalog_scope(source)
        ids = set(source_scope["organization_ids"])
        owner_organization_ids.update(ids)
        ownership_scope |= Q(site_id=source.pk, organization_unit_id__in=ids)

    owned_ids = set(CourseCatalogCourse.objects.filter(
        ownership_scope,
        status=CatalogRecordStatus.PUBLISHED,
        site__status=Site.Status.ACTIVE,
        organization_unit__status=OrganizationUnit.Status.ACTIVE,
    ).values_list("pk", flat=True))
    visible_course_ids = owned_ids | set(associations)
    courses = list(
        CourseCatalogCourse.objects.filter(
            pk__in=visible_course_ids,
            status=CatalogRecordStatus.PUBLISHED,
            site__status=Site.Status.ACTIVE,
            organization_unit__status=OrganizationUnit.Status.ACTIVE,
        ).select_related("organization_unit", "organization_unit__organization_type")
    )
    grouped = {}
    for course in courses:
        grouped.setdefault(_canonical_course_key(course), []).append(course)
    representatives = []
    canonical_associations = {}
    canonical_owned_ids = set()
    for group in grouped.values():
        group.sort(key=lambda row: (
            row.stewardship != CourseCatalogCourse.Stewardship.CANONICAL,
            row.site_id,
            str(row.stable_id),
        ))
        representative = group[0]
        representatives.append(representative)
        group_ids = {row.pk for row in group}
        canonical_associations[representative.pk] = [
            assignment for course_id in group_ids for assignment in associations.get(course_id, [])
        ]
        if group_ids & owned_ids:
            canonical_owned_ids.add(representative.pk)
    return representatives, program_by_id, canonical_associations, canonical_owned_ids, owner_organization_ids


class PublicSiteCourseCatalogCourses(APIView):
    """Host-scoped public Courses owned by or used within eligible Programs."""
    authentication_classes = ()
    permission_classes = ()

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "public, max-age=0, must-revalidate"
        response["Vary"] = "Host"
        return response

    @extend_schema(
        operation_id="v1_site_context_course_catalog_courses",
        tags=["Public Course Catalog"],
        parameters=[
            OpenApiParameter("search", str, description="Search public Course titles."),
            OpenApiParameter("code", str, description="Exact or prefix Course code search."),
            OpenApiParameter("q", str), OpenApiParameter("letter", str, description="First normalized title letter, A-Z, or ALL."),
            OpenApiParameter("department", int), OpenApiParameter("program", str),
            OpenApiParameter("classification", str, enum=["CORE", "ELECTIVE"]),
            OpenApiParameter("sort", str, enum=list(COURSE_DIRECTORY_SORTS)),
            OpenApiParameter("page", int), OpenApiParameter("page_size", int),
        ],
        responses={200: OpenApiTypes.OBJECT},
        description=(
            "Host-resolved Course directory. Courses must be published and either "
            "owned within the visible Organization scope or assigned in an eligible "
            "published current Program curriculum. Standalone canonical Courses are "
            "public only after the Course itself is published. Draft-only associations "
            "do not expose Courses. A-Z title browsing uses Unicode NFKD normalization "
            "and folds diacritics; punctuation is skipped, while non-Latin and digit-led "
            "titles remain in All without an A-Z bucket."
        ),
    )
    def get(self, request):
        site, settings_payload = _public_site_and_settings(request)
        params = request.query_params
        query = json.dumps({key: values for key, values in sorted(params.lists())}, sort_keys=True, separators=(",", ":"))
        cache_key = f"course-catalog:courses:{hashlib.sha256(query.encode()).hexdigest()}"
        cached = get_public_cache(site.pk, cache_key)
        if cached is not None:
            return Response(cached)
        courses, program_by_id, associations, owned_ids, owner_org_ids = _public_course_directory_data(site, settings_payload)
        organization_ids = owner_org_ids | {
            row.organization_unit_id for row in program_by_id.values()
        } | {
            row.program.organization_unit_id for rows in associations.values() for row in rows
        } | {
            row.course.organization_unit_id for rows in associations.values() for row in rows
        }
        organizations = {
            row.pk: row for row in OrganizationUnit.objects.filter(
                pk__in=organization_ids,
                status=OrganizationUnit.Status.ACTIVE,
            ).select_related("organization_type")
        }

        department_ids = set()
        for course in courses:
            owner = organizations.get(course.organization_unit_id)
            if owner and owner.organization_type.code == "DEPARTMENT":
                department_ids.add(owner.pk)
            for assignment in associations.get(course.pk, []):
                organization = organizations.get(assignment.program.organization_unit_id)
                if organization and organization.organization_type.code == "DEPARTMENT":
                    department_ids.add(organization.pk)

        search = (params.get("search") or params.get("q") or "").strip()
        if len(search) > 128:
            raise serializers.ValidationError({"search": ["Search text must be 128 characters or fewer."]})
        code_search = (params.get("code") or "").strip().upper()
        if len(code_search) > 64:
            raise serializers.ValidationError({"code": ["Course code search must be 64 characters or fewer."]})
        letter = requested_letter(params)
        department_id = _positive_integer(params, "department", default=None) if params.get("department") else None
        program_id = (params.get("program") or "").strip()
        classification = (params.get("classification") or "").strip().upper()
        if classification and classification not in {"CORE", "ELECTIVE"}:
            raise serializers.ValidationError({"classification": ["Choose CORE or ELECTIVE."]})
        if department_id is not None and department_id not in department_ids:
            raise serializers.ValidationError({"department": ["Choose a Department in this public directory."]})
        if program_id and not any(str(row.stable_id) == program_id for row in program_by_id.values()):
            raise serializers.ValidationError({"program": ["Choose a Program in this public directory."]})

        query_program = next((row for row in program_by_id.values() if str(row.stable_id) == program_id), None) if program_id else None
        filtered = []
        for course in courses:
            rows = associations.get(course.pk, [])
            if query_program:
                rows = [row for row in rows if row.program_id == query_program.pk]
                if not rows:
                    continue
            if classification:
                rows = [row for row in rows if row.classification == classification]
                if not rows:
                    continue
            if department_id is not None:
                owner_department = course.organization_unit_id in _organization_subtree(department_id, organizations)
                program_department = any(
                    assignment.program.organization_unit_id in _organization_subtree(department_id, organizations)
                    for assignment in rows
                )
                if not owner_department and not program_department:
                    continue
            if letter and public_initial_letter(course.title) != letter:
                continue
            if search and normalize_public_text(search) not in normalize_public_text(course.title):
                continue
            if code_search and not course.code.upper().startswith(code_search):
                continue
            filtered.append(course)

        sort = (params.get("sort") or "CODE_ASC").strip().upper()
        if sort not in COURSE_DIRECTORY_SORTS:
            raise serializers.ValidationError({"sort": ["Choose a supported sort order."]})
        def sort_value(row, field):
            value = getattr(row, field) if "__" not in field else getattr(getattr(row, field.split("__")[0]), field.split("__")[1])
            return normalize_public_text(value) if isinstance(value, str) else str(value)

        sort_fields = COURSE_DIRECTORY_SORTS[sort]
        if sort in {"CODE_DESC", "TITLE_DESC"}:
            primary = sort_fields[0].lstrip("-")
            filtered.sort(key=lambda row: (sort_value(row, primary), str(row.stable_id)), reverse=True)
        else:
            filtered.sort(key=lambda row: tuple(sort_value(row, field) for field in sort_fields))

        page = _positive_integer(params, "page", default=1)
        page_size = _positive_integer(params, "page_size", default=settings_payload["page_size"], maximum=100)
        def serialize(course):
            owner = course.organization_unit
            associated_programs = {}
            for assignment in associations.get(course.pk, []):
                if query_program and assignment.program_id != query_program.pk:
                    continue
                if classification and assignment.classification != classification:
                    continue
                program = assignment.program
                associated_programs.setdefault(program.pk, {
                    "stable_id": str(program.stable_id), "code": program.code,
                    "title": program.title, "slug": program.slug,
                    "canonical_url": f"/academics/programs/{program.stable_id}",
                    "department": program.organization_unit.name,
                    "classifications": set(),
                })["classifications"].add(assignment.classification)
            return {
                "stable_id": str(course.stable_id), "code": course.code,
                "title": course.title, "summary": course.description,
                "slug": course.slug,
                "canonical_url": course.canonical_url or f"/academics/courses/{course.slug}",
                "owner": {"id": owner.pk, "code": owner.code, "name": owner.name, "type": owner.organization_type.code},
                "is_owned": course.pk in owned_ids,
                "is_used_in_published_program": bool(associations.get(course.pk)),
                "visibility_reason": (
                    "OWNED_AND_USED" if course.pk in owned_ids and associations.get(course.pk)
                    else "OWNED" if course.pk in owned_ids
                    else "USED_IN_PROGRAM"
                ),
                "programs": [
                    {**program, "classifications": sorted(program["classifications"])}
                    for program in sorted(associated_programs.values(), key=lambda item: (item["title"].casefold(), item["code"]))
                ],
            }

        count = len(filtered)
        start = (page - 1) * page_size
        results = [serialize(course) for course in filtered[start:start + page_size]]
        payload = {
            "count": count, "page": page, "page_size": page_size,
            "next": page + 1 if start + page_size < count else None,
            "previous": page - 1 if page > 1 else None,
            "results": results,
            "filters": {
                "departments": [
                    {"id": row.pk, "code": row.code, "name": row.name}
                    for row in sorted((organizations[pk] for pk in department_ids if pk in organizations), key=lambda row: (row.name.casefold(), row.code))
                ],
                "programs": [
                    {"stable_id": str(row.stable_id), "code": row.code, "title": row.title}
                    for row in sorted(program_by_id.values(), key=lambda row: (row.title.casefold(), row.code))
                ],
                "classifications": [{"value": value, "label": value.title()} for value in ("CORE", "ELECTIVE")],
                "sorts": [{"value": key, "label": key.replace("_", " ").title()} for key in COURSE_DIRECTORY_SORTS],
            },
            "settings": {"page_size": settings_payload["page_size"]},
        }
        set_public_cache(site.pk, cache_key, payload)
        return Response(payload)
