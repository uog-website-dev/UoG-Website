"""Host-resolved public Staff Directory list and detail."""
from __future__ import annotations

from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.cms.api.staff_profiles import (
    PublicStaffProfileSerializer,
    serialize_public_staff_profile,
)
from apps.cms.staff_directory_public import (
    SCOPE_OVERRIDE_PARAMS,
    default_page_size_for_site,
    directory_settings_for_site,
    prefetch_public_staff,
    public_staff_directory_base_queryset,
    public_staff_filter_facets,
)
from apps.cms.staff_directory_names import parse_directory_letter
from apps.cms.staff_profile_access import public_staff_profile
from apps.cms.staff_profile_models import StaffProfileCategory
from apps.sites.models.staff_directory_settings import StaffDirectorySort
from apps.sites.selectors.modules import module_is_available
from apps.sites.staff import STAFF_DIRECTORY_MODULE_CODE, resolve_directory_organization_scope


class PublicStaffProfileListResponse(serializers.Serializer):
    count = serializers.IntegerField()
    next = serializers.URLField(allow_null=True)
    previous = serializers.URLField(allow_null=True)
    results = PublicStaffProfileSerializer(many=True)
    filters = serializers.DictField(required=False)
    settings = serializers.DictField(required=False)


class PublicStaffPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100

    def __init__(self, *, default_size: int = 20):
        super().__init__()
        self.page_size = max(5, min(100, int(default_size or 20)))


class PublicSiteStaffProfiles(APIView):
    authentication_classes = []
    permission_classes = []

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        response["Vary"] = "Host"
        return response

    @extend_schema(
        operation_id="v1_site_context_staff_list",
        tags=["Public Staff Directory"],
        responses={200: PublicStaffProfileListResponse},
        parameters=[
            OpenApiParameter("search", str, description="Keyword search across name, title, affiliation and specialization."),
            OpenApiParameter("q", str, description="Alias for search."),
            OpenApiParameter("category", str, enum=StaffProfileCategory.values),
            OpenApiParameter("college", int, description="Organization id within Host Site scope (college)."),
            OpenApiParameter("department", int, description="Organization id within Host Site scope (department)."),
            OpenApiParameter("organization", int, description="Organization id within Host Site scope."),
            OpenApiParameter("rank", str),
            OpenApiParameter("specialization", str, description="Research keyword / specialization label."),
            OpenApiParameter(
                "letter",
                str,
                description=(
                    "Latin A–Z initial of the normalized public display name. "
                    "Omit or use 'all' for the full eligible directory."
                ),
            ),
            OpenApiParameter("sort", str, enum=StaffDirectorySort.values),
            OpenApiParameter("page", int),
            OpenApiParameter("page_size", int),
        ],
        description=(
            "Published Staff profiles for the Host-resolved Site. Scope is determined only from "
            "the trusted hostname and mapped Organizations (plus approved University Main "
            "aggregation). Client Site/Organization override query parameters are ignored. "
            "Results are deduplicated by canonical Staff profile id before pagination. "
            "Alphabetical browsing uses normalized display names (honorifics stripped); "
            "non-Latin initials appear under All only."
        ),
    )
    def get(self, request):
        site = getattr(request, "site", None)
        if site is None or not module_is_available(site.pk, STAFF_DIRECTORY_MODULE_CODE):
            raise NotFound("Staff Directory is not available for this Site.")
        # Explicitly ignore any attempt to widen Site/Organization scope via query params.
        params = request.query_params.copy()
        for key in SCOPE_OVERRIDE_PARAMS:
            params.pop(key, None)
        # Normalize invalid letter values to All before querying.
        letter = parse_directory_letter(params.get("letter"))
        if "letter" in params and letter is None:
            params.pop("letter", None)

        # Resolve Site directory scope and settings once per request.
        settings_values = directory_settings_for_site(site)
        scope = resolve_directory_organization_scope(site)
        allowed = set(scope.get("organization_ids") or [])

        # Letter availability/counts use the same eligible filters without the letter itself.
        facet_rows = public_staff_directory_base_queryset(
            site,
            params,
            apply_letter=False,
            settings_values=settings_values,
            scope=scope,
        )
        rows = facet_rows.filter(directory_letter=letter) if letter is not None else facet_rows
        rows = prefetch_public_staff(rows, site=site, allowed=allowed)

        paginator = PublicStaffPagination(
            default_size=default_page_size_for_site(site, settings_values=settings_values)
        )
        page = paginator.paginate_queryset(rows, request, view=self)
        payload = paginator.get_paginated_response([
            serialize_public_staff_profile(row, site=site) for row in page
        ])
        data = payload.data
        data["filters"] = public_staff_filter_facets(site, letter_queryset=facet_rows, scope=scope)
        data["settings"] = settings_values
        data["letter"] = letter
        return Response(data)


class PublicSiteStaffProfileDetail(APIView):
    authentication_classes = []
    permission_classes = []

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        response["Vary"] = "Host"
        return response

    @extend_schema(
        operation_id="v1_site_context_staff_retrieve",
        tags=["Public Staff Directory"],
        responses={200: PublicStaffProfileSerializer},
        description=(
            "Published Staff profile for the Host-resolved Site. Hidden contact fields are "
            "absent from the JSON body."
        ),
    )
    def get(self, request, slug):
        site = getattr(request, "site", None)
        profile = public_staff_profile(request, slug)
        return Response(serialize_public_staff_profile(profile, site=site))
