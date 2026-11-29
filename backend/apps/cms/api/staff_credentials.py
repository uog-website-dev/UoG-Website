"""Nested Staff qualification and experience APIs (steward Site only)."""
from __future__ import annotations

from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.cms.staff_credential_domain import (
    StaffCredentialConflict,
    StaffCredentialPreconditionRequired,
    create_experience,
    create_qualification,
    delete_experience,
    delete_qualification,
    experience_etag,
    experiences_for_profile,
    qualification_etag,
    qualifications_for_profile,
    reorder_experiences,
    reorder_qualifications,
    serialize_experience,
    serialize_qualification,
    update_experience,
    update_qualification,
)
from apps.cms.staff_credential_models import StaffExperience, StaffQualification
from apps.cms.staff_profile_access import admin_staff_profile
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


class StaffQualificationSerializer(StrictFields, serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    staff_profile = serializers.UUIDField(read_only=True)
    degree = serializers.CharField(required=False, allow_blank=True, max_length=255)
    field = serializers.CharField(required=False, allow_blank=True, max_length=255)
    institution = serializers.CharField(required=False, allow_blank=True, max_length=255)
    year_completed = serializers.IntegerField(required=False, allow_null=True)
    verification_note = serializers.CharField(required=False, allow_blank=True, max_length=255)
    sort_order = serializers.IntegerField(required=False, min_value=0)
    version = serializers.IntegerField(read_only=True)
    created_at = serializers.DateTimeField(read_only=True)
    updated_at = serializers.DateTimeField(read_only=True)


class StaffExperienceSerializer(StrictFields, serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    staff_profile = serializers.UUIDField(read_only=True)
    employer = serializers.CharField(required=False, allow_blank=True, max_length=255)
    role_title = serializers.CharField(required=False, allow_blank=True, max_length=255)
    starts_on = serializers.DateField(required=False, allow_null=True)
    ends_on = serializers.DateField(required=False, allow_null=True)
    sort_order = serializers.IntegerField(required=False, min_value=0)
    version = serializers.IntegerField(read_only=True)
    created_at = serializers.DateTimeField(read_only=True)
    updated_at = serializers.DateTimeField(read_only=True)


class CredentialReorderSerializer(StrictFields, serializers.Serializer):
    order = serializers.ListField(child=serializers.UUIDField(), allow_empty=True)


class StaffQualificationListResponse(serializers.Serializer):
    results = StaffQualificationSerializer(many=True)


class StaffExperienceListResponse(serializers.Serializer):
    results = StaffExperienceSerializer(many=True)


def _load_qualification(profile, qualification_id) -> StaffQualification:
    row = StaffQualification.objects.filter(pk=qualification_id, staff_profile=profile).first()
    if row is None:
        raise NotFound("Staff qualification not found.")
    return row


def _load_experience(profile, experience_id) -> StaffExperience:
    row = StaffExperience.objects.filter(pk=experience_id, staff_profile=profile).first()
    if row is None:
        raise NotFound("Staff experience not found.")
    return row


class SiteStaffQualifications(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(operation_id="v1_sites_staff_qualifications_list", tags=["Staff Credentials"], responses={200: StaffQualificationListResponse})
    def get(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        return Response({"results": [serialize_qualification(row) for row in qualifications_for_profile(profile)]})

    @extend_schema(operation_id="v1_sites_staff_qualifications_create", tags=["Staff Credentials"], request=StaffQualificationSerializer, responses={201: StaffQualificationSerializer})
    def post(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        serializer = StaffQualificationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            row = create_qualification(site, profile, serializer.validated_data, actor=request.user)
        response = Response(serialize_qualification(row), status=201)
        response["ETag"] = qualification_etag(row)
        response["Cache-Control"] = "private, no-store"
        return response


class SiteStaffQualificationDetail(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(operation_id="v1_sites_staff_qualifications_retrieve", tags=["Staff Credentials"], responses={200: StaffQualificationSerializer})
    def get(self, request, site_pk, profile_id, qualification_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        row = _load_qualification(profile, qualification_id)
        response = Response(serialize_qualification(row))
        response["ETag"] = qualification_etag(row)
        response["Cache-Control"] = "private, no-store"
        return response

    @extend_schema(operation_id="v1_sites_staff_qualifications_partial_update", tags=["Staff Credentials"], request=StaffQualificationSerializer, responses={200: StaffQualificationSerializer})
    def patch(self, request, site_pk, profile_id, qualification_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        row = _load_qualification(profile, qualification_id)
        serializer = StaffQualificationSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            try:
                row = update_qualification(site, row, serializer.validated_data, actor=request.user, expected=request.headers.get("If-Match"))
            except StaffCredentialPreconditionRequired as error:
                raise PreconditionRequired() from error
            except StaffCredentialConflict as error:
                raise PreconditionFailed() from error
        response = Response(serialize_qualification(row))
        response["ETag"] = qualification_etag(row)
        response["Cache-Control"] = "private, no-store"
        return response

    @extend_schema(operation_id="v1_sites_staff_qualifications_destroy", tags=["Staff Credentials"], responses={204: None})
    def delete(self, request, site_pk, profile_id, qualification_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        row = _load_qualification(profile, qualification_id)
        with translate_domain_errors():
            try:
                delete_qualification(site, row, actor=request.user, expected=request.headers.get("If-Match"))
            except StaffCredentialPreconditionRequired as error:
                raise PreconditionRequired() from error
            except StaffCredentialConflict as error:
                raise PreconditionFailed() from error
        return Response(status=204)


class SiteStaffQualificationsReorder(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]
    http_method_names = ["post", "head", "options"]

    @extend_schema(operation_id="v1_sites_staff_qualifications_reorder", tags=["Staff Credentials"], request=CredentialReorderSerializer, responses={200: StaffQualificationListResponse})
    def post(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        serializer = CredentialReorderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            rows = reorder_qualifications(site, profile, serializer.validated_data["order"], actor=request.user)
        return Response({"results": [serialize_qualification(row) for row in rows]})


class SiteStaffExperiences(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(operation_id="v1_sites_staff_experiences_list", tags=["Staff Credentials"], responses={200: StaffExperienceListResponse})
    def get(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        return Response({"results": [serialize_experience(row) for row in experiences_for_profile(profile)]})

    @extend_schema(operation_id="v1_sites_staff_experiences_create", tags=["Staff Credentials"], request=StaffExperienceSerializer, responses={201: StaffExperienceSerializer})
    def post(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        serializer = StaffExperienceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            row = create_experience(site, profile, serializer.validated_data, actor=request.user)
        response = Response(serialize_experience(row), status=201)
        response["ETag"] = experience_etag(row)
        response["Cache-Control"] = "private, no-store"
        return response


class SiteStaffExperienceDetail(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(operation_id="v1_sites_staff_experiences_retrieve", tags=["Staff Credentials"], responses={200: StaffExperienceSerializer})
    def get(self, request, site_pk, profile_id, experience_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        row = _load_experience(profile, experience_id)
        response = Response(serialize_experience(row))
        response["ETag"] = experience_etag(row)
        response["Cache-Control"] = "private, no-store"
        return response

    @extend_schema(operation_id="v1_sites_staff_experiences_partial_update", tags=["Staff Credentials"], request=StaffExperienceSerializer, responses={200: StaffExperienceSerializer})
    def patch(self, request, site_pk, profile_id, experience_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        row = _load_experience(profile, experience_id)
        serializer = StaffExperienceSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            try:
                row = update_experience(site, row, serializer.validated_data, actor=request.user, expected=request.headers.get("If-Match"))
            except StaffCredentialPreconditionRequired as error:
                raise PreconditionRequired() from error
            except StaffCredentialConflict as error:
                raise PreconditionFailed() from error
        response = Response(serialize_experience(row))
        response["ETag"] = experience_etag(row)
        response["Cache-Control"] = "private, no-store"
        return response

    @extend_schema(operation_id="v1_sites_staff_experiences_destroy", tags=["Staff Credentials"], responses={204: None})
    def delete(self, request, site_pk, profile_id, experience_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        row = _load_experience(profile, experience_id)
        with translate_domain_errors():
            try:
                delete_experience(site, row, actor=request.user, expected=request.headers.get("If-Match"))
            except StaffCredentialPreconditionRequired as error:
                raise PreconditionRequired() from error
            except StaffCredentialConflict as error:
                raise PreconditionFailed() from error
        return Response(status=204)


class SiteStaffExperiencesReorder(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]
    http_method_names = ["post", "head", "options"]

    @extend_schema(operation_id="v1_sites_staff_experiences_reorder", tags=["Staff Credentials"], request=CredentialReorderSerializer, responses={200: StaffExperienceListResponse})
    def post(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        serializer = CredentialReorderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            rows = reorder_experiences(site, profile, serializer.validated_data["order"], actor=request.user)
        return Response({"results": [serialize_experience(row) for row in rows]})
