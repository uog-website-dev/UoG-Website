"""Host-resolved public Staff Directory list and detail."""
from __future__ import annotations

from django.db.models import Q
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


class PublicStaffProfileListResponse(serializers.Serializer):
    count = serializers.IntegerField()
    next = serializers.URLField(allow_null=True)
    previous = serializers.URLField(allow_null=True)
    results = PublicStaffProfileSerializer(many=True)
from apps.cms.staff_affiliation_domain import profiles_public_for_site
from apps.cms.staff_profile_access import public_staff_profile
from apps.cms.staff_profile_models import StaffProfileCategory
from apps.sites.selectors.modules import module_is_available
from apps.sites.staff import STAFF_DIRECTORY_MODULE_CODE


class PublicStaffPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


class PublicSiteStaffProfiles(APIView):
    authentication_classes = []
    permission_classes = []

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        # Never cache public staff payloads that may omit private contact fields.
        response["Cache-Control"] = "private, no-store"
        response["Vary"] = "Host"
        return response

    @extend_schema(
        operation_id="v1_site_context_staff_list",
        tags=["Public Staff Directory"],
        responses={200: PublicStaffProfileListResponse},
        parameters=[
            OpenApiParameter("search", str),
            OpenApiParameter("category", str, enum=StaffProfileCategory.values),
            OpenApiParameter("page", int),
            OpenApiParameter("page_size", int),
        ],
        description=(
            "Published Staff profiles for the Host-resolved Site. Only explicitly public "
            "photo/contact fields are included. Private values are omitted from the payload."
        ),
    )
    def get(self, request):
        site = getattr(request, "site", None)
        if site is None or not module_is_available(site.pk, STAFF_DIRECTORY_MODULE_CODE):
            raise NotFound("Staff Directory is not available for this Site.")
        rows = profiles_public_for_site(site)
        search = request.query_params.get("search", "").strip()
        category = request.query_params.get("category", "").strip()
        if search:
            rows = rows.filter(
                Q(full_name__icontains=search)
                | Q(display_name__icontains=search)
                | Q(professional_title__icontains=search)
                | Q(slug__icontains=search)
            )
        if category:
            rows = rows.filter(category=category)
        # Distinct already applied; order after for stable Main dedupe by profile id.
        rows = rows.order_by("full_name", "id")
        paginator = PublicStaffPagination()
        page = paginator.paginate_queryset(rows, request, view=self)
        return paginator.get_paginated_response([
            serialize_public_staff_profile(row, site=site) for row in page
        ])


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
