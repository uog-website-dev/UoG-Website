"""Site-scoped academic resource association APIs."""
from django.core.exceptions import PermissionDenied
from django.db.models import QuerySet
from django.http import Http404
from django.shortcuts import get_object_or_404
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.cms.services.document_access import (
    DocumentFileThrottle,
    authorize_document_file,
    document_file_response,
)
from apps.sites.course_catalog_resources import (
    attach_resource,
    detach_resource,
    list_available_documents,
    public_resource_by_id,
    reorder_resources,
    resource_model,
    serialize_admin_resource,
    update_resource,
)
from apps.sites.models import Site
from apps.sites.course_catalog import resolve_catalog_scope
from apps.sites.models.course_catalog import CourseCatalogResourceType, CourseCatalogResourceVisibility

from .course_catalog import _authorized_program_org_ids, _catalog_site
from .serializers import StrictFields


class CourseCatalogResourceCreateSerializer(StrictFields, serializers.Serializer):
    document_id = serializers.UUIDField()
    title = serializers.CharField(required=False, allow_blank=True, max_length=255, default="")
    description = serializers.CharField(required=False, allow_blank=True, max_length=4000, default="")
    resource_type = serializers.ChoiceField(
        choices=CourseCatalogResourceType.choices,
        default=CourseCatalogResourceType.ACADEMIC_RESOURCE,
    )
    visibility = serializers.ChoiceField(
        choices=CourseCatalogResourceVisibility.choices,
        default=CourseCatalogResourceVisibility.RESTRICTED,
    )
    position = serializers.IntegerField(required=False, min_value=0)


class CourseCatalogResourceUpdateSerializer(StrictFields, serializers.Serializer):
    title = serializers.CharField(required=False, allow_blank=True, max_length=255)
    description = serializers.CharField(required=False, allow_blank=True, max_length=4000)
    resource_type = serializers.ChoiceField(choices=CourseCatalogResourceType.choices, required=False)
    visibility = serializers.ChoiceField(choices=CourseCatalogResourceVisibility.choices, required=False)


class CourseCatalogResourceReorderSerializer(StrictFields, serializers.Serializer):
    resource_ids = serializers.ListField(child=serializers.UUIDField(), allow_empty=True)


def _authorized_owner(request, site_pk, owner_type, owner_id):
    site = _catalog_site(request, site_pk)
    owner_model, resource_model_class, owner_field = resource_model(owner_type)
    owner = get_object_or_404(owner_model, pk=owner_id, site=site)
    if owner.organization_unit_id not in _authorized_program_org_ids(request, site):
        raise PermissionDenied("The catalog record is outside your Organization scope.")
    return site, owner, resource_model_class, owner_field


def _resource_queryset(site, owner, resource_model_class, owner_field) -> QuerySet:
    return resource_model_class.objects.select_related("document", "document__site").filter(
        site=site,
        **{owner_field: owner},
    ).order_by("position", "created_at", "id")


_RESOURCE_LIST = inline_serializer("CourseCatalogResourceList", {"results": serializers.ListField(child=serializers.JSONField())})


class CourseCatalogAvailableDocuments(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(tags=["Course Catalog"], parameters=[OpenApiParameter("search", str)], responses={200: inline_serializer("CourseCatalogAvailableDocumentList", {"results": serializers.ListField(child=serializers.JSONField())})})
    def get(self, request, site_pk):
        site = _catalog_site(request, site_pk)
        search = (request.query_params.get("search") or "").strip()
        if len(search) > 128:
            raise serializers.ValidationError({"search": ["Search text must be 128 characters or fewer."]})
        return Response({
            "results": list_available_documents(site, actor=request.user, search=search),
        }, headers={"Cache-Control": "private, no-store"})


class CourseCatalogResources(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(operation_id="v1_sites_course_catalog_resources_list", tags=["Course Catalog"], responses={200: _RESOURCE_LIST})
    def get(self, request, site_pk, owner_type, owner_id):
        site, owner, resource_model_class, owner_field = _authorized_owner(
            request, site_pk, owner_type, owner_id,
        )
        rows = _resource_queryset(site, owner, resource_model_class, owner_field)
        return Response({
            "results": [
                serialize_admin_resource(row, actor=request.user)
                for row in rows
            ],
        }, headers={"Cache-Control": "private, no-store"})

    @extend_schema(operation_id="v1_sites_course_catalog_resources_create", tags=["Course Catalog"], request=CourseCatalogResourceCreateSerializer, responses={201: OpenApiTypes.OBJECT})
    def post(self, request, site_pk, owner_type, owner_id):
        _site, owner, _resource_model_class, _owner_field = _authorized_owner(
            request, site_pk, owner_type, owner_id,
        )
        serializer = CourseCatalogResourceCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        resource = attach_resource(
            owner=owner,
            owner_type=owner_type,
            data=serializer.validated_data,
            actor=request.user,
            request=request,
        )
        return Response(
            serialize_admin_resource(resource, actor=request.user),
            status=201,
            headers={"Cache-Control": "private, no-store"},
        )


class CourseCatalogResourceReorder(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(tags=["Course Catalog"], request=CourseCatalogResourceReorderSerializer, responses={200: _RESOURCE_LIST})
    def post(self, request, site_pk, owner_type, owner_id):
        _site, owner, _resource_model_class, _owner_field = _authorized_owner(
            request, site_pk, owner_type, owner_id,
        )
        serializer = CourseCatalogResourceReorderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        rows = reorder_resources(
            owner=owner,
            owner_type=owner_type,
            resource_ids=serializer.validated_data["resource_ids"],
            actor=request.user,
        )
        return Response({
            "results": [serialize_admin_resource(row, actor=request.user) for row in rows],
        }, headers={"Cache-Control": "private, no-store"})


class CourseCatalogResourceDetail(APIView):
    permission_classes = (IsAuthenticated,)

    def _get_resource(self, request, site_pk, owner_type, owner_id, resource_id):
        site, owner, resource_model_class, owner_field = _authorized_owner(
            request, site_pk, owner_type, owner_id,
        )
        queryset = _resource_queryset(site, owner, resource_model_class, owner_field)
        resource = get_object_or_404(queryset, pk=resource_id)
        return resource

    @extend_schema(tags=["Course Catalog"], request=CourseCatalogResourceUpdateSerializer, responses={200: OpenApiTypes.OBJECT})
    def patch(self, request, site_pk, owner_type, owner_id, resource_id):
        serializer = CourseCatalogResourceUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        resource = self._get_resource(request, site_pk, owner_type, owner_id, resource_id)
        updated = update_resource(resource, serializer.validated_data, actor=request.user)
        return Response(
            serialize_admin_resource(updated, actor=request.user),
            headers={"Cache-Control": "private, no-store"},
        )

    @extend_schema(tags=["Course Catalog"], responses={204: None})
    def delete(self, request, site_pk, owner_type, owner_id, resource_id):
        resource = self._get_resource(request, site_pk, owner_type, owner_id, resource_id)
        detach_resource(resource, actor=request.user)
        return Response(status=204, headers={"Cache-Control": "private, no-store"})


class PublicCourseCatalogResourceFile(APIView):
    authentication_classes = (KeycloakBearerAuthentication,)
    permission_classes = (AllowAny,)
    throttle_classes = (DocumentFileThrottle,)

    @extend_schema(tags=["Public Course Catalog"], description="Download a public academic resource file.", responses={(200, "application/octet-stream"): OpenApiTypes.BINARY, 302: None})
    def get(self, request, site_pk, resource_id):
        site = get_object_or_404(Site, pk=site_pk)
        resolved_site = getattr(request, "site", None)
        if resolved_site is not None:
            resolved_scope = resolve_catalog_scope(resolved_site)
            if site.pk not in {resolved_site.pk, *resolved_scope["aggregation_site_ids"]}:
                raise Http404("Academic resource is unavailable.")
        resource = public_resource_by_id(site, resource_id)
        if resource is None or resource.document is None:
            raise Http404("Academic resource is unavailable.")
        if resolved_site is not None:
            source_scope = resolve_catalog_scope(site)
            owner = getattr(resource, "program", None) or getattr(resource, "course", None)
            if owner is None or owner.organization_unit_id not in set(source_scope["organization_ids"]):
                raise Http404("Academic resource is unavailable.")
        document_site = get_object_or_404(Site, pk=resource.document.site_id)
        document, asset, bucket, key = authorize_document_file(
            document_id=resource.document_id,
            site=document_site,
            user=request.user,
            request=request,
        )
        return document_file_response(
            request=request,
            document=document,
            asset=asset,
            bucket=bucket,
            key=key,
        )


class PublicSiteCourseCatalogResourceFile(PublicCourseCatalogResourceFile):
    """Resource download constrained to the Site resolved from the Host."""

    @extend_schema(tags=["Public Course Catalog"], description="Download a public academic resource file for the Site resolved from the Host.", responses={(200, "application/octet-stream"): OpenApiTypes.BINARY, 302: None})
    def get(self, request, resource_id):
        resolved_site = getattr(request, "site", None)
        if resolved_site is None:
            raise Http404("Academic resource is unavailable.")
        scope = resolve_catalog_scope(resolved_site)
        allowed_site_ids = {resolved_site.pk, *scope["aggregation_site_ids"]}
        for source_site in Site.objects.filter(pk__in=allowed_site_ids, status=Site.Status.ACTIVE):
            resource = public_resource_by_id(source_site, resource_id)
            if resource is None or resource.document is None:
                continue
            owner = getattr(resource, "program", None) or getattr(resource, "course", None)
            source_scope = resolve_catalog_scope(source_site)
            if owner is None or owner.organization_unit_id not in set(source_scope["organization_ids"]):
                continue
            document_site = get_object_or_404(Site, pk=resource.document.site_id)
            document, asset, bucket, key = authorize_document_file(
                document_id=resource.document_id,
                site=document_site,
                user=request.user,
                request=request,
            )
            return document_file_response(
                request=request,
                document=document,
                asset=asset,
                bucket=bucket,
                key=key,
            )
        raise Http404("Academic resource is unavailable.")

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store, max-age=0"
        response["Vary"] = "Authorization, Cookie, Host"
        return response
