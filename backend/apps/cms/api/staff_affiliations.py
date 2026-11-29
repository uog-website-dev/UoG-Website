"""Nested Staff affiliation CRUD under Staff profiles."""
from __future__ import annotations

from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.cms.staff_affiliation_domain import (
    StaffAffiliationConflict,
    StaffAffiliationPreconditionRequired,
    affiliations_for_profile,
    can_manage_affiliation,
    create_staff_affiliation,
    delete_staff_affiliation,
    serialize_staff_affiliation,
    staff_affiliation_etag,
    update_staff_affiliation,
)
from apps.cms.staff_affiliation_models import StaffAffiliation, StaffAffiliationType, StaffAffiliationVisibility
from apps.cms.staff_profile_access import admin_staff_profile_for_affiliation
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


class StaffAffiliationSerializer(StrictFields, serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    staff_profile = serializers.UUIDField(read_only=True)
    organization = serializers.IntegerField(required=False)
    organization_name = serializers.CharField(read_only=True, allow_null=True, required=False)
    organization_code = serializers.CharField(read_only=True, allow_null=True, required=False)
    is_primary = serializers.BooleanField(required=False)
    position = serializers.CharField(required=False, allow_blank=True, max_length=255)
    rank = serializers.CharField(required=False, allow_blank=True, max_length=128)
    affiliation_type = serializers.ChoiceField(choices=StaffAffiliationType.choices, required=False)
    starts_on = serializers.DateField(required=False, allow_null=True)
    ends_on = serializers.DateField(required=False, allow_null=True)
    visibility = serializers.ChoiceField(choices=StaffAffiliationVisibility.choices, required=False)
    sort_order = serializers.IntegerField(required=False, min_value=0)
    version = serializers.IntegerField(read_only=True)
    created_at = serializers.DateTimeField(read_only=True)
    updated_at = serializers.DateTimeField(read_only=True)
    can_manage = serializers.BooleanField(read_only=True, required=False)


class StaffAffiliationListResponse(serializers.Serializer):
    results = StaffAffiliationSerializer(many=True)


def _load_affiliation(site, profile, affiliation_id) -> StaffAffiliation:
    row = (
        StaffAffiliation.objects.select_related("organization", "staff_profile")
        .filter(pk=affiliation_id, staff_profile=profile)
        .first()
    )
    if row is None:
        raise NotFound("Staff affiliation not found.")
    return row


class SiteStaffAffiliations(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(
        operation_id="v1_sites_staff_affiliations_list",
        tags=["Staff Affiliations"],
        responses={200: StaffAffiliationListResponse},
        description="List Organization affiliations for a Staff profile visible to this Site.",
    )
    def get(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile_for_affiliation(request, site_pk, profile_id)
        rows = affiliations_for_profile(profile)
        return Response({
            "results": [
                {
                    **serialize_staff_affiliation(row),
                    "can_manage": can_manage_affiliation(site, row),
                }
                for row in rows
            ],
        })

    @extend_schema(
        operation_id="v1_sites_staff_affiliations_create",
        tags=["Staff Affiliations"],
        request=StaffAffiliationSerializer,
        responses={201: StaffAffiliationSerializer},
        description=(
            "Create an Organization affiliation within this Site's authorized scope. "
            "Does not clone the Staff profile. Unauthorized Organization IDs are rejected."
        ),
    )
    def post(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile_for_affiliation(request, site_pk, profile_id)
        serializer = StaffAffiliationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            row = create_staff_affiliation(site, profile, serializer.validated_data, actor=request.user)
        payload = serialize_staff_affiliation(row)
        payload["can_manage"] = can_manage_affiliation(site, row)
        response = Response(payload, status=201)
        response["ETag"] = staff_affiliation_etag(row)
        response["Cache-Control"] = "private, no-store"
        return response


class SiteStaffAffiliationDetail(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(
        operation_id="v1_sites_staff_affiliations_retrieve",
        tags=["Staff Affiliations"],
        responses={200: StaffAffiliationSerializer},
    )
    def get(self, request, site_pk, profile_id, affiliation_id):
        site, profile = admin_staff_profile_for_affiliation(request, site_pk, profile_id)
        row = _load_affiliation(site, profile, affiliation_id)
        payload = serialize_staff_affiliation(row)
        payload["can_manage"] = can_manage_affiliation(site, row)
        response = Response(payload)
        response["ETag"] = staff_affiliation_etag(row)
        response["Cache-Control"] = "private, no-store"
        return response

    @extend_schema(
        operation_id="v1_sites_staff_affiliations_partial_update",
        tags=["Staff Affiliations"],
        request=StaffAffiliationSerializer,
        responses={200: StaffAffiliationSerializer},
    )
    def patch(self, request, site_pk, profile_id, affiliation_id):
        site, profile = admin_staff_profile_for_affiliation(request, site_pk, profile_id)
        row = _load_affiliation(site, profile, affiliation_id)
        serializer = StaffAffiliationSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            try:
                row = update_staff_affiliation(
                    site,
                    row,
                    serializer.validated_data,
                    actor=request.user,
                    expected=request.headers.get("If-Match"),
                )
            except StaffAffiliationPreconditionRequired as error:
                raise PreconditionRequired() from error
            except StaffAffiliationConflict as error:
                raise PreconditionFailed() from error
        payload = serialize_staff_affiliation(row)
        payload["can_manage"] = can_manage_affiliation(site, row)
        response = Response(payload)
        response["ETag"] = staff_affiliation_etag(row)
        response["Cache-Control"] = "private, no-store"
        return response

    @extend_schema(
        operation_id="v1_sites_staff_affiliations_destroy",
        tags=["Staff Affiliations"],
        responses={204: None},
        description="Remove one affiliation. Does not delete the Staff profile or other affiliations.",
    )
    def delete(self, request, site_pk, profile_id, affiliation_id):
        site, profile = admin_staff_profile_for_affiliation(request, site_pk, profile_id)
        row = _load_affiliation(site, profile, affiliation_id)
        with translate_domain_errors():
            try:
                delete_staff_affiliation(
                    site,
                    row,
                    actor=request.user,
                    expected=request.headers.get("If-Match"),
                )
            except StaffAffiliationPreconditionRequired as error:
                raise PreconditionRequired() from error
            except StaffAffiliationConflict as error:
                raise PreconditionFailed() from error
        return Response(status=204)
