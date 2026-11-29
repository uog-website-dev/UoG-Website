"""Staff research keywords, publications and associations APIs."""
from __future__ import annotations

from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.cms.staff_profile_access import admin_staff_profile, load_site
from apps.cms.staff_profile_domain import require_staff_directory_admin
from apps.cms.staff_research_domain import (
    StaffResearchConflict,
    StaffResearchPreconditionRequired,
    associate_publication,
    association_etag,
    associations_for_profile,
    create_and_associate_publication,
    create_publication,
    delete_association,
    keywords_for_profile,
    publication_etag,
    reorder_associations,
    serialize_association,
    serialize_keyword_link,
    serialize_publication,
    set_profile_keywords,
    update_publication,
)
from apps.cms.staff_research_models import StaffPublication, StaffPublicationAssociation, StaffPublicationType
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


class StaffPublicationSerializer(StrictFields, serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    home_site = serializers.IntegerField(read_only=True)
    title = serializers.CharField(required=False, allow_blank=True, max_length=500)
    authors = serializers.CharField(required=False, allow_blank=True, max_length=1000)
    year = serializers.IntegerField(required=False, allow_null=True)
    venue = serializers.CharField(required=False, allow_blank=True, max_length=500)
    doi = serializers.CharField(required=False, allow_blank=True, max_length=255)
    url = serializers.CharField(required=False, allow_blank=True, max_length=2048)
    publication_type = serializers.ChoiceField(choices=StaffPublicationType.choices, required=False)
    description = serializers.CharField(required=False, allow_blank=True)
    version = serializers.IntegerField(read_only=True)
    duplicate_warnings = serializers.ListField(child=serializers.DictField(), read_only=True, required=False)
    created_at = serializers.DateTimeField(read_only=True)
    updated_at = serializers.DateTimeField(read_only=True)


class StaffPublicationAssociationSerializer(StrictFields, serializers.Serializer):
    id = serializers.UUIDField(read_only=True)
    staff_profile = serializers.UUIDField(read_only=True)
    publication = serializers.UUIDField(required=False)
    sort_order = serializers.IntegerField(required=False, min_value=0)
    version = serializers.IntegerField(read_only=True)
    publication_detail = StaffPublicationSerializer(read_only=True, required=False)
    # Inline create fields (optional when associating an existing publication).
    title = serializers.CharField(required=False, allow_blank=True, max_length=500)
    authors = serializers.CharField(required=False, allow_blank=True, max_length=1000)
    year = serializers.IntegerField(required=False, allow_null=True)
    venue = serializers.CharField(required=False, allow_blank=True, max_length=500)
    doi = serializers.CharField(required=False, allow_blank=True, max_length=255)
    url = serializers.CharField(required=False, allow_blank=True, max_length=2048)
    publication_type = serializers.ChoiceField(choices=StaffPublicationType.choices, required=False)
    description = serializers.CharField(required=False, allow_blank=True)
    duplicate_warnings = serializers.ListField(child=serializers.DictField(), read_only=True, required=False)


class StaffKeywordReplaceSerializer(StrictFields, serializers.Serializer):
    keywords = serializers.ListField(child=serializers.CharField(max_length=120), allow_empty=True)


class StaffKeywordSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    keyword = serializers.UUIDField()
    label = serializers.CharField()
    normalized = serializers.CharField()
    sort_order = serializers.IntegerField()


class ReorderSerializer(StrictFields, serializers.Serializer):
    order = serializers.ListField(child=serializers.UUIDField(), allow_empty=True)


class SiteStaffPublications(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(operation_id="v1_sites_staff_publications_list", tags=["Staff Research"], responses={200: StaffPublicationSerializer(many=True)})
    def get(self, request, site_pk):
        site = load_site(site_pk)
        require_staff_directory_admin(request.user, site)
        rows = StaffPublication.objects.filter(home_site=site).order_by("-year", "title", "id")
        return Response({"results": [serialize_publication(row) for row in rows]})

    @extend_schema(operation_id="v1_sites_staff_publications_create", tags=["Staff Research"], request=StaffPublicationSerializer, responses={201: StaffPublicationSerializer})
    def post(self, request, site_pk):
        site = load_site(site_pk)
        serializer = StaffPublicationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            row, warnings = create_publication(site, serializer.validated_data, actor=request.user)
        payload = serialize_publication(row)
        payload["duplicate_warnings"] = warnings
        response = Response(payload, status=201)
        response["ETag"] = publication_etag(row)
        response["Cache-Control"] = "private, no-store"
        return response


class SiteStaffPublicationDetail(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    def _load(self, site_pk, publication_id):
        site = load_site(site_pk)
        require_staff_directory_admin(self.request.user, site)
        row = StaffPublication.objects.filter(pk=publication_id, home_site=site).first()
        if row is None:
            raise NotFound("Publication not found.")
        return site, row

    @extend_schema(operation_id="v1_sites_staff_publications_retrieve", tags=["Staff Research"], responses={200: StaffPublicationSerializer})
    def get(self, request, site_pk, publication_id):
        site, row = self._load(site_pk, publication_id)
        response = Response(serialize_publication(row, include_warnings=True))
        response["ETag"] = publication_etag(row)
        response["Cache-Control"] = "private, no-store"
        return response

    @extend_schema(operation_id="v1_sites_staff_publications_partial_update", tags=["Staff Research"], request=StaffPublicationSerializer, responses={200: StaffPublicationSerializer})
    def patch(self, request, site_pk, publication_id):
        site, row = self._load(site_pk, publication_id)
        serializer = StaffPublicationSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            try:
                row = update_publication(site, row, serializer.validated_data, actor=request.user, expected=request.headers.get("If-Match"))
            except StaffResearchPreconditionRequired as error:
                raise PreconditionRequired() from error
            except StaffResearchConflict as error:
                raise PreconditionFailed() from error
        response = Response(serialize_publication(row, include_warnings=True))
        response["ETag"] = publication_etag(row)
        response["Cache-Control"] = "private, no-store"
        return response


class SiteStaffProfileKeywords(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(operation_id="v1_sites_staff_keywords_list", tags=["Staff Research"], responses={200: StaffKeywordSerializer(many=True)})
    def get(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        return Response({"results": [serialize_keyword_link(row) for row in keywords_for_profile(profile)]})

    @extend_schema(operation_id="v1_sites_staff_keywords_replace", tags=["Staff Research"], request=StaffKeywordReplaceSerializer, responses={200: StaffKeywordSerializer(many=True)})
    def put(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        serializer = StaffKeywordReplaceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            rows = set_profile_keywords(site, profile, serializer.validated_data["keywords"], actor=request.user)
        return Response({"results": [serialize_keyword_link(row) for row in rows]})


class SiteStaffProfilePublications(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    @extend_schema(operation_id="v1_sites_staff_profile_publications_list", tags=["Staff Research"], responses={200: StaffPublicationAssociationSerializer(many=True)})
    def get(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        return Response({"results": [serialize_association(row) for row in associations_for_profile(profile)]})

    @extend_schema(operation_id="v1_sites_staff_profile_publications_create", tags=["Staff Research"], request=StaffPublicationAssociationSerializer, responses={201: StaffPublicationAssociationSerializer})
    def post(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        serializer = StaffPublicationAssociationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        with translate_domain_errors():
            if data.get("publication"):
                row = associate_publication(
                    site, profile, data["publication"], actor=request.user, sort_order=data.get("sort_order"),
                )
                warnings = []
            else:
                row, warnings = create_and_associate_publication(site, profile, data, actor=request.user)
        payload = serialize_association(row)
        payload["duplicate_warnings"] = warnings
        response = Response(payload, status=201)
        response["ETag"] = association_etag(row)
        response["Cache-Control"] = "private, no-store"
        return response


class SiteStaffProfilePublicationDetail(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]

    def _load(self, request, site_pk, profile_id, association_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        row = (
            StaffPublicationAssociation.objects.select_related("publication")
            .filter(pk=association_id, staff_profile=profile)
            .first()
        )
        if row is None:
            raise NotFound("Publication association not found.")
        return site, row

    @extend_schema(operation_id="v1_sites_staff_profile_publications_destroy", tags=["Staff Research"], responses={204: None})
    def delete(self, request, site_pk, profile_id, association_id):
        site, row = self._load(request, site_pk, profile_id, association_id)
        with translate_domain_errors():
            try:
                delete_association(site, row, actor=request.user, expected=request.headers.get("If-Match"))
            except StaffResearchPreconditionRequired as error:
                raise PreconditionRequired() from error
            except StaffResearchConflict as error:
                raise PreconditionFailed() from error
        return Response(status=204)


class SiteStaffProfilePublicationsReorder(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]
    http_method_names = ["post", "head", "options"]

    @extend_schema(operation_id="v1_sites_staff_profile_publications_reorder", tags=["Staff Research"], request=ReorderSerializer, responses={200: StaffPublicationAssociationSerializer(many=True)})
    def post(self, request, site_pk, profile_id):
        site, profile = admin_staff_profile(request, site_pk, profile_id)
        serializer = ReorderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with translate_domain_errors():
            rows = reorder_associations(site, profile, serializer.validated_data["order"], actor=request.user)
        return Response({"results": [serialize_association(row) for row in rows]})
