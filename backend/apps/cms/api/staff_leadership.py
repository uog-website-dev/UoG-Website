"""Admin and public Staff leadership assignment APIs."""
from __future__ import annotations

from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.cms.staff_leadership_domain import (
    StaffLeadershipConflict,
    StaffLeadershipPreconditionRequired,
    can_manage_leadership,
    create_staff_leadership,
    delete_staff_leadership,
    leadership_for_profile,
    public_leadership_queryset,
    serialize_public_leadership,
    serialize_staff_leadership,
    staff_leadership_etag,
    update_staff_leadership,
)
from apps.cms.staff_leadership_models import StaffLeadershipAssignment, StaffLeadershipRole
from apps.cms.staff_profile_access import admin_staff_profile_for_affiliation
from apps.sites.api.access import PreconditionFailed, PreconditionRequired, translate_domain_errors
from apps.sites.selectors.modules import module_is_available
from apps.sites.staff import STAFF_DIRECTORY_MODULE_CODE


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


class StaffLeadershipSerializer(StrictFields, serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    staff_profile = serializers.UUIDField(read_only=True)
    organization = serializers.IntegerField(required=False)
    organization_name = serializers.CharField(read_only=True, allow_null=True, required=False)
    organization_code = serializers.CharField(read_only=True, allow_null=True, required=False)
    role = serializers.ChoiceField(choices=StaffLeadershipRole.choices, required=False)
    role_title = serializers.CharField(required=False, allow_blank=True, max_length=255)
    starts_on = serializers.DateField(required=False, allow_null=True)
    ends_on = serializers.DateField(required=False, allow_null=True)
    is_public = serializers.BooleanField(required=False)
    is_exclusive = serializers.BooleanField(required=False)
    sort_order = serializers.IntegerField(required=False, min_value=0)
    version = serializers.IntegerField(read_only=True)
    created_at = serializers.DateTimeField(read_only=True)
    updated_at = serializers.DateTimeField(read_only=True)
    can_manage = serializers.BooleanField(read_only=True, required=False)


class StaffLeadershipListResponse(serializers.Serializer):
    results = StaffLeadershipSerializer(many=True)


class PublicLeadershipStaffSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    slug = serializers.CharField()
    display_name = serializers.CharField()
    professional_title = serializers.CharField(allow_blank=True)
    photo_url = serializers.CharField(allow_null=True, required=False)
    photo_alt_text = serializers.CharField(allow_blank=True, required=False)
    profile_path = serializers.CharField()


class PublicLeadershipSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    role = serializers.ChoiceField(choices=StaffLeadershipRole.choices)
    role_title = serializers.CharField()
    organization = serializers.IntegerField()
    organization_name = serializers.CharField(allow_null=True, required=False)
    organization_code = serializers.CharField(allow_null=True, required=False)
    sort_order = serializers.IntegerField()
    starts_on = serializers.DateField(allow_null=True)
    ends_on = serializers.DateField(allow_null=True)
    staff_profile = PublicLeadershipStaffSerializer()


class PublicLeadershipListResponse(serializers.Serializer):
    results = PublicLeadershipSerializer(many=True)


def _load_assignment(profile, assignment_id) -> StaffLeadershipAssignment:
    row = (
        StaffLeadershipAssignment.objects.select_related("organization", "staff_profile")
        .filter(pk=assignment_id, staff_profile=profile)
        .first()
    )
    if row is None:
        raise NotFound("Staff leadership assignment not found.")
    return row


class SiteStaffLeadership(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(
        operation_id="v1_sites_staff_leadership_list",
        tags=["Staff Leadership"],
        responses={200: StaffLeadershipListResponse},
        description="List leadership assignments for a Staff profile visible to this Site.",
    )
    def get(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile_for_affiliation(request, site_pk, profile_id)
        rows = leadership_for_profile(profile)
        return Response({
            "results": [
                {
                    **serialize_staff_leadership(row),
                    "can_manage": can_manage_leadership(site, row),
                }
                for row in rows
            ],
        })

    @extend_schema(
        operation_id="v1_sites_staff_leadership_create",
        tags=["Staff Leadership"],
        request=StaffLeadershipSerializer,
        responses={201: StaffLeadershipSerializer},
        description=(
            "Assign a leadership role within this Site's authorized Organizations. "
            "Exclusive roles reject overlapping appointments for the same Organization."
        ),
    )
    def post(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile_for_affiliation(request, site_pk, profile_id)
        serializer = StaffLeadershipSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            row = create_staff_leadership(site, profile, serializer.validated_data, actor=request.user)
        payload = serialize_staff_leadership(row)
        payload["can_manage"] = can_manage_leadership(site, row)
        response = Response(payload, status=201)
        response["ETag"] = staff_leadership_etag(row)
        response["Cache-Control"] = "private, no-store"
        return response


class SiteStaffLeadershipDetail(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(
        operation_id="v1_sites_staff_leadership_retrieve",
        tags=["Staff Leadership"],
        responses={200: StaffLeadershipSerializer},
    )
    def get(self, request, site_pk, profile_id, assignment_id):
        site, profile = admin_staff_profile_for_affiliation(request, site_pk, profile_id)
        row = _load_assignment(profile, assignment_id)
        payload = serialize_staff_leadership(row)
        payload["can_manage"] = can_manage_leadership(site, row)
        response = Response(payload)
        response["ETag"] = staff_leadership_etag(row)
        response["Cache-Control"] = "private, no-store"
        return response

    @extend_schema(
        operation_id="v1_sites_staff_leadership_partial_update",
        tags=["Staff Leadership"],
        request=StaffLeadershipSerializer,
        responses={200: StaffLeadershipSerializer},
    )
    def patch(self, request, site_pk, profile_id, assignment_id):
        site, profile = admin_staff_profile_for_affiliation(request, site_pk, profile_id)
        row = _load_assignment(profile, assignment_id)
        serializer = StaffLeadershipSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            try:
                row = update_staff_leadership(
                    site,
                    row,
                    serializer.validated_data,
                    actor=request.user,
                    expected=request.headers.get("If-Match"),
                )
            except StaffLeadershipPreconditionRequired as error:
                raise PreconditionRequired() from error
            except StaffLeadershipConflict as error:
                raise PreconditionFailed() from error
        payload = serialize_staff_leadership(row)
        payload["can_manage"] = can_manage_leadership(site, row)
        response = Response(payload)
        response["ETag"] = staff_leadership_etag(row)
        response["Cache-Control"] = "private, no-store"
        return response

    @extend_schema(
        operation_id="v1_sites_staff_leadership_destroy",
        tags=["Staff Leadership"],
        responses={204: None},
        description="Remove one leadership assignment. Does not delete the Staff profile.",
    )
    def delete(self, request, site_pk, profile_id, assignment_id):
        site, profile = admin_staff_profile_for_affiliation(request, site_pk, profile_id)
        row = _load_assignment(profile, assignment_id)
        with translate_domain_errors():
            try:
                delete_staff_leadership(
                    site,
                    row,
                    actor=request.user,
                    expected=request.headers.get("If-Match"),
                )
            except StaffLeadershipPreconditionRequired as error:
                raise PreconditionRequired() from error
            except StaffLeadershipConflict as error:
                raise PreconditionFailed() from error
        return Response(status=204)


class PublicSiteLeadership(APIView):
    authentication_classes = []
    permission_classes = []

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        response["Vary"] = "Host"
        return response

    @extend_schema(
        operation_id="v1_site_context_leadership_list",
        tags=["Public Staff Directory"],
        responses={200: PublicLeadershipListResponse},
        parameters=[
            OpenApiParameter(
                "organization",
                int,
                description="Optional Organization id within Host Site scope. Out-of-scope ids yield an empty list.",
            ),
        ],
        description=(
            "Current public leadership assignments for the Host-resolved Site. "
            "Requires Staff Directory module activation, a public active assignment, "
            "published profile, and Organization within trusted Site scope. "
            "Expired or private assignments are omitted."
        ),
    )
    def get(self, request):
        site = getattr(request, "site", None)
        if site is None or not module_is_available(site.pk, STAFF_DIRECTORY_MODULE_CODE):
            raise NotFound("Staff Directory is not available for this Site.")
        organization_id = None
        raw = request.query_params.get("organization")
        if raw not in (None, ""):
            try:
                organization_id = int(raw)
            except (TypeError, ValueError):
                organization_id = -1
        rows = public_leadership_queryset(site, organization_id=organization_id)
        return Response({
            "results": [serialize_public_leadership(row, site=site) for row in rows],
        })
