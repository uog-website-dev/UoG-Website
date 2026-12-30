"""Restricted Site administration API. Production writes await scoped IAM/RBAC."""
from django.shortcuts import get_object_or_404
from django.urls import reverse
from django.db.models import Exists, OuterRef, Prefetch, Q
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.authorization.access import authorized_site_ids, authorized_organization_ids
from apps.authorization.permissions import ManagementPermission
from apps.organizations.hierarchy_lock import hierarchy_write

from ..models import Module, Site, SiteDomain, SiteModule, SiteTemplate
from ..services.configuration import apply_site_configuration
from ..services.domains import activate_domain, deactivate_domain, designate_primary, domain_write
from ..services.lifecycle import transition_site
from ..services.module_bulk import activation_summary
from ..services.modules import disable_module_for_site, enable_module_for_site
from ..services.registry import registry_write
from .access import PreconditionFailed,PreconditionRequired,AdministrationViewSet, Conflict, reject_idempotency, translate_domain_errors
from .footer import FooterSettingsSerializer,FooterEnvelopeSerializer,footer_envelope
from ..footer import save_footer,publish_footer,restore_previous_footer,footer_etag,FooterConflict,FooterPreconditionRequired
from .header import HeaderSettingsSerializer,HeaderEnvelopeSerializer,header_envelope
from ..header import save_header,publish_header,restore_previous_header,header_etag,HeaderConflict,HeaderPreconditionRequired
from .events import EventSettingsSerializer,EventSettingsEnvelopeSerializer,event_settings_envelope
from ..events import (
    save_event_settings,event_settings_etag,EventSettingsConflict,EventSettingsPreconditionRequired,
    require_events_module,
)
from .staff import StaffDirectorySettingsSerializer,StaffDirectorySettingsEnvelopeSerializer,staff_directory_settings_envelope
from ..staff import (
    save_staff_directory_settings,staff_directory_settings_etag,StaffDirectorySettingsConflict,
    StaffDirectorySettingsPreconditionRequired,require_staff_directory_module,
)
from .jobs import (
    JobNoticeSettingsSerializer,
    JobNoticeSettingsEnvelopeSerializer,
    job_notice_settings_envelope,
)
from ..jobs import (
    save_job_notice_settings,
    job_notice_settings_etag,
    JobNoticeSettingsConflict,
    JobNoticeSettingsPreconditionRequired,
    require_job_notice_module,
)
from ..models import SiteFooter, SiteHeader
from ..models.event_settings import SiteEventSettings
from ..models.staff_directory_settings import SiteStaffDirectorySettings
from ..models.job_notice_settings import SiteJobNoticeSettings
from .course_catalog import (
    CourseCatalogSettingsSerializer,
    CourseCatalogSettingsEnvelopeSerializer,
    course_catalog_settings_envelope,
)
from ..course_catalog import (
    save_course_catalog_settings,
    catalog_settings_etag,
    CatalogSettingsConflict,
    CatalogSettingsPreconditionRequired,
    require_course_catalog_module,
)
from ..models.course_catalog_settings import SiteCourseCatalogSettings
from .module_management import ActivationSummarySerializer
from .query import (
    LIST_PARAMETERS, DomainQuerySerializer, ModuleQuerySerializer, SiteModuleQuerySerializer,
    SiteQuerySerializer, TemplateQuerySerializer, apply_filters,
)
from .serializers import (
    DomainDeactivateSerializer, EmptyObjectSerializer, ModuleSerializer, ModuleUpdateSerializer, SiteCreateSerializer,
    SiteDomainSerializer, SiteDomainUpdateSerializer, SiteModuleSerializer, SiteSerializer,
    SiteTemplateSerializer, SiteTemplateUpdateSerializer, SiteUpdateSerializer,
)

IF_MATCH = OpenApiParameter("If-Match", str, OpenApiParameter.HEADER, required=True, description="Exact strong ETag from GET detail.")
EMPTY = {"application/json": {"type": "object", "additionalProperties": False, "maxProperties": 0}}


def _list(view, serializer, specs, default):
    payload = serializer(data=view.request.query_params, context={"ordering_fields": specs[0]})
    payload.is_valid(raise_exception=True)
    queryset = apply_filters(view.filter_queryset(view.get_queryset()), payload.validated_data, specs[1], default)
    page = view.paginate_queryset(queryset)
    if page is not None:
        return view.get_paginated_response(view.get_serializer(page, many=True).data)
    return Response(view.get_serializer(queryset, many=True).data)


@extend_schema(tags=["Sites"])
@extend_schema_view(
    list=extend_schema(parameters=[*LIST_PARAMETERS, OpenApiParameter("status", str, enum=Site.Status.values), OpenApiParameter("organization_unit", int)], description="Requires sites.view and returns only authorized site scopes. Page size 20, ordered by code."),
    retrieve=extend_schema(description="Requires sites.view in this Site scope. Returns a strong ETag."),
    create=extend_schema(description="Requires sites.create in the target organization scope and the existing development-only write gate."),
    partial_update=extend_schema(parameters=[IF_MATCH], description="Requires sites.update in this Site scope and the existing development-only write gate."),
)
class SiteViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, AdministrationViewSet):
    permission_by_action={
        **AdministrationViewSet.permission_by_action,
        "footer":"sites.update","header":"sites.update",
        "footer_publish":"sites.update","footer_restore_previous":"sites.update",
        "header_publish":"sites.update","header_restore_previous":"sites.update",
        "event_settings":"sites.update",
        "staff_directory_settings":"sites.update",
        "job_notice_settings":"sites.update",
        "course_catalog_settings":"sites.update",
    }
    queryset = Site.objects.select_related("organization_unit", "template").prefetch_related(
        Prefetch("domains", queryset=SiteDomain.objects.filter(is_primary=True), to_attr="primary_domain_rows"),
    ).annotate(has_domain=Exists(SiteDomain.objects.filter(site_id=OuterRef("pk")))).order_by("code")
    serializer_class = SiteSerializer

    def get_queryset(self):
        queryset = super().get_queryset()
        if self.action == "create":
            return queryset
        code = self.permission_by_action.get(self.action, "sites.view")
        allowed = authorized_site_ids(self.request.user, code)
        if allowed is None:
            return queryset
        org_ids = authorized_organization_ids(self.request.user, code) or []
        return queryset.filter(Q(pk__in=allowed) | Q(organization_unit_id__in=org_ids))


    def get_serializer_class(self):
        if self.action == "create":
            return SiteCreateSerializer
        if self.action == "partial_update":
            return SiteUpdateSerializer
        return SiteSerializer

    def list(self, request, *args, **kwargs):
        return _list(self, SiteQuerySerializer, (("code", "name", "status", "created_at", "updated_at"), (("code", "code"), ("status", "status"), ("organization_unit", "organization_unit_id"))), "code")

    def retrieve(self, request, *args, **kwargs):
        return self.respond(self.get_object(), serializer_class=SiteSerializer)

    def create(self, request, *args, **kwargs):
        reject_idempotency(request)
        with translate_domain_errors(), hierarchy_write():
            serializer = self.get_serializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            site = serializer.save()
        return self.respond(site, serializer_class=SiteSerializer, status=201, location=reverse("sites:site-detail", args=[site.pk]))

    def partial_update(self, request, *args, **kwargs):
        with translate_domain_errors(), hierarchy_write():
            site = self.lock(request, self.get_queryset(), SiteSerializer)
            serializer = self.get_serializer(site, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            site = serializer.save()
            return self.respond(site, serializer_class=SiteSerializer)

    def _lifecycle(self, request, status):
        with translate_domain_errors(), hierarchy_write():
            site = self.lock(request, self.get_queryset(), SiteSerializer)
            EmptyObjectSerializer(data=request.data).is_valid(raise_exception=True)
            site = transition_site(site.pk, status=status)
            return self.respond(site, serializer_class=SiteSerializer)

    @extend_schema(parameters=[IF_MATCH], request=EMPTY, responses=SiteSerializer)
    @action(detail=True, methods=["post"])
    def activate(self, request, pk=None):
        return self._lifecycle(request, Site.Status.ACTIVE)

    @extend_schema(parameters=[IF_MATCH], request=EMPTY, responses=SiteSerializer)
    @action(detail=True, methods=["post"])
    def suspend(self, request, pk=None):
        return self._lifecycle(request, Site.Status.SUSPENDED)

    @extend_schema(parameters=[IF_MATCH], request=EMPTY, responses=SiteSerializer)
    @action(detail=True, methods=["post"])
    def archive(self, request, pk=None):
        return self._lifecycle(request, Site.Status.ARCHIVED)

    @extend_schema(parameters=[IF_MATCH], responses=SiteSerializer, description="Merge an allowlisted configuration change into this Site only.")
    @action(detail=True, methods=["patch"])
    def configuration(self, request, pk=None):
        with translate_domain_errors(), hierarchy_write():
            site = self.lock(request, self.get_queryset(), SiteSerializer)
            site = apply_site_configuration(site.pk, request.data)
            return self.respond(site, serializer_class=SiteSerializer)

    @extend_schema(methods=["GET"],responses=FooterEnvelopeSerializer,description="Read Site-owned footer settings and the currently published Footer menu. Requires sites.update; no row is created by a read.")
    @extend_schema(methods=["PATCH"],parameters=[IF_MATCH],request=FooterSettingsSerializer,responses=FooterEnvelopeSerializer,description="Save only this Site's footer draft using its strong footer ETag. Nothing becomes public until the publish action; menu snapshots and assignments follow their existing workflow. Unknown ownership/version fields are rejected.")
    @action(detail=True,methods=["get","patch"],url_path="footer")
    def footer(self,request,pk=None):
        site=self.get_object()
        with translate_domain_errors():
            if request.method=="PATCH":
                serializer=FooterSettingsSerializer(data=request.data);serializer.is_valid(raise_exception=True)
                try:row=save_footer(site.pk,serializer.validated_data,actor=request.user,expected=request.headers.get("If-Match"))
                except FooterPreconditionRequired:raise PreconditionRequired()
                except FooterConflict:raise PreconditionFailed()
            else:row=SiteFooter.objects.filter(site=site).first()
            return Response(footer_envelope(site,row),headers={"ETag":footer_etag(site.pk,row),"Cache-Control":"private, no-store"})

    @extend_schema(parameters=[IF_MATCH],request=EMPTY,responses=FooterEnvelopeSerializer,description="Publish the saved footer draft after validation and the pre-publish copy lint. Placeholder, QA/review and design-reference wording blocks publication; duplicate column headings are returned as warnings. The previous publication is retained for restore.")
    @action(detail=True,methods=["post"],url_path="footer/publish")
    def footer_publish(self,request,pk=None):
        site=self.get_object()
        with translate_domain_errors():
            try:row,warnings=publish_footer(site.pk,actor=request.user,expected=request.headers.get("If-Match"))
            except FooterPreconditionRequired:raise PreconditionRequired()
            except FooterConflict:raise PreconditionFailed()
            return Response(footer_envelope(site,row,lint_warnings=warnings),headers={"ETag":footer_etag(site.pk,row),"Cache-Control":"private, no-store"})

    @extend_schema(parameters=[IF_MATCH],request=EMPTY,responses=FooterEnvelopeSerializer,description="Copy the previous published footer back into the draft for review. Publication is unchanged until the publish action. Requires a saved previous publication.")
    @action(detail=True,methods=["post"],url_path="footer/restore-previous")
    def footer_restore_previous(self,request,pk=None):
        site=self.get_object()
        with translate_domain_errors():
            try:row=restore_previous_footer(site.pk,actor=request.user,expected=request.headers.get("If-Match"))
            except FooterPreconditionRequired:raise PreconditionRequired()
            except FooterConflict:raise PreconditionFailed()
            return Response(footer_envelope(site,row),headers={"ETag":footer_etag(site.pk,row),"Cache-Control":"private, no-store"})

    @extend_schema(methods=["GET"],responses=HeaderEnvelopeSerializer,description="Read Site-owned header settings with the currently published header and utility menus. Requires sites.update and the MENUS or PAGES module; no row is created by a read.")
    @extend_schema(methods=["PATCH"],parameters=[IF_MATCH],request=HeaderSettingsSerializer,responses=HeaderEnvelopeSerializer,description="Save only this Site's header draft using its strong header ETag. Nothing becomes public until the publish action; header and utility navigation stay on the menu draft/publish workflow. Unknown ownership/version fields are rejected.")
    @action(detail=True,methods=["get","patch"],url_path="header")
    def header(self,request,pk=None):
        site=self.get_object()
        from ..selectors.modules import module_is_available
        if not (module_is_available(site.pk,"MENUS") or module_is_available(site.pk,"PAGES")):
            raise PermissionDenied("Header settings require the MENUS or PAGES module.")
        with translate_domain_errors():
            if request.method=="PATCH":
                serializer=HeaderSettingsSerializer(data=request.data);serializer.is_valid(raise_exception=True)
                try:row=save_header(site.pk,serializer.validated_data,actor=request.user,expected=request.headers.get("If-Match"))
                except HeaderPreconditionRequired:raise PreconditionRequired()
                except HeaderConflict:raise PreconditionFailed()
            else:row=SiteHeader.objects.filter(site=site).first()
            return Response(header_envelope(site,row),headers={"ETag":header_etag(site.pk,row),"Cache-Control":"private, no-store"})

    @extend_schema(parameters=[IF_MATCH],request=EMPTY,responses=HeaderEnvelopeSerializer,description="Publish the saved header draft after validation and the pre-publish copy lint. The previous publication is retained for restore.")
    @action(detail=True,methods=["post"],url_path="header/publish")
    def header_publish(self,request,pk=None):
        site=self.get_object()
        from ..selectors.modules import module_is_available
        if not (module_is_available(site.pk,"MENUS") or module_is_available(site.pk,"PAGES")):
            raise PermissionDenied("Header settings require the MENUS or PAGES module.")
        with translate_domain_errors():
            try:row,warnings=publish_header(site.pk,actor=request.user,expected=request.headers.get("If-Match"))
            except HeaderPreconditionRequired:raise PreconditionRequired()
            except HeaderConflict:raise PreconditionFailed()
            return Response(header_envelope(site,row,lint_warnings=warnings),headers={"ETag":header_etag(site.pk,row),"Cache-Control":"private, no-store"})

    @extend_schema(parameters=[IF_MATCH],request=EMPTY,responses=HeaderEnvelopeSerializer,description="Copy the previous published header back into the draft for review. Publication is unchanged until the publish action.")
    @action(detail=True,methods=["post"],url_path="header/restore-previous")
    def header_restore_previous(self,request,pk=None):
        site=self.get_object()
        from ..selectors.modules import module_is_available
        if not (module_is_available(site.pk,"MENUS") or module_is_available(site.pk,"PAGES")):
            raise PermissionDenied("Header settings require the MENUS or PAGES module.")
        with translate_domain_errors():
            try:row=restore_previous_header(site.pk,actor=request.user,expected=request.headers.get("If-Match"))
            except HeaderPreconditionRequired:raise PreconditionRequired()
            except HeaderConflict:raise PreconditionFailed()
            return Response(header_envelope(site,row),headers={"ETag":header_etag(site.pk,row),"Cache-Control":"private, no-store"})

    @extend_schema(methods=["GET"],responses=EventSettingsEnvelopeSerializer,description="Read Site-owned Event Management settings. Requires sites.update and an enabled EVENTS module. Aggregation eligibility never grants cross-Site write access.")
    @extend_schema(methods=["PATCH"],parameters=[IF_MATCH],request=EventSettingsSerializer,responses=EventSettingsEnvelopeSerializer,description="Update this Site's Event settings using the strong ETag. Disabled EVENTS blocks writes without deleting retained settings. Unknown ownership/version fields are rejected.")
    @action(detail=True,methods=["get","patch"],url_path="event-settings")
    def event_settings(self,request,pk=None):
        site=self.get_object()
        with translate_domain_errors():
            require_events_module(site)
            if request.method=="PATCH":
                serializer=EventSettingsSerializer(data=request.data);serializer.is_valid(raise_exception=True)
                try:row=save_event_settings(site.pk,serializer.validated_data,actor=request.user,expected=request.headers.get("If-Match"))
                except EventSettingsPreconditionRequired:raise PreconditionRequired()
                except EventSettingsConflict:raise PreconditionFailed()
            else:row=SiteEventSettings.objects.filter(site=site).first()
            return Response(event_settings_envelope(site,row),headers={"ETag":event_settings_etag(site.pk,row),"Cache-Control":"private, no-store"})

    @extend_schema(methods=["GET"],responses=StaffDirectorySettingsEnvelopeSerializer,description="Read Site-owned Staff Directory settings and resolved Organization scope. Requires sites.update and an enabled STAFF_DIRECTORY module. Aggregation eligibility never grants cross-Site write access.")
    @extend_schema(methods=["PATCH"],parameters=[IF_MATCH],request=StaffDirectorySettingsSerializer,responses=StaffDirectorySettingsEnvelopeSerializer,description="Update this Site's Staff Directory settings using the strong ETag. Disabled STAFF_DIRECTORY blocks writes without deleting retained settings. Unknown ownership/version fields are rejected.")
    @action(detail=True,methods=["get","patch"],url_path="staff-directory-settings")
    def staff_directory_settings(self,request,pk=None):
        site=self.get_object()
        with translate_domain_errors():
            require_staff_directory_module(site)
            if request.method=="PATCH":
                serializer=StaffDirectorySettingsSerializer(data=request.data);serializer.is_valid(raise_exception=True)
                try:row=save_staff_directory_settings(site.pk,serializer.validated_data,actor=request.user,expected=request.headers.get("If-Match"))
                except StaffDirectorySettingsPreconditionRequired:raise PreconditionRequired()
                except StaffDirectorySettingsConflict:raise PreconditionFailed()
            else:row=SiteStaffDirectorySettings.objects.filter(site=site).first()
            return Response(staff_directory_settings_envelope(site,row),headers={"ETag":staff_directory_settings_etag(site.pk,row),"Cache-Control":"private, no-store"})

    @extend_schema(
        methods=["GET"],
        responses=JobNoticeSettingsEnvelopeSerializer,
        description=(
            "Read Site-owned Job Notice Board settings and resolved Organization subtree scope. "
            "Requires sites.update and an enabled JOB_NOTICE_BOARD module. University Main aggregation "
            "is strictly read-only for child-Site vacancies."
        ),
    )
    @extend_schema(
        methods=["PATCH"],
        parameters=[IF_MATCH],
        request=JobNoticeSettingsSerializer,
        responses=JobNoticeSettingsEnvelopeSerializer,
        description=(
            "Update this Site's Job Notice Board settings using the exact strong ETag. "
            "Disabled JOB_NOTICE_BOARD blocks writes without deleting retained settings. "
            "Unauthorized attempts return 403 and are audited."
        ),
    )
    @action(detail=True, methods=["get", "patch"], url_path="job-notice-settings")
    def job_notice_settings(self, request, pk=None):
        site = self.get_object()
        with translate_domain_errors():
            require_job_notice_module(site, user=request.user, request=request)
            if request.method == "PATCH":
                serializer = JobNoticeSettingsSerializer(data=request.data)
                serializer.is_valid(raise_exception=True)
                try:
                    row = save_job_notice_settings(
                        site.pk,
                        serializer.validated_data,
                        actor=request.user,
                        expected=request.headers.get("If-Match"),
                    )
                except JobNoticeSettingsPreconditionRequired:
                    raise PreconditionRequired()
                except JobNoticeSettingsConflict:
                    raise PreconditionFailed()
            else:
                row = SiteJobNoticeSettings.objects.filter(site=site).first()
            return Response(
                job_notice_settings_envelope(site, row),
                headers={
                    "ETag": job_notice_settings_etag(site.pk, row),
                    "Cache-Control": "private, no-store",
                },
            )

    @extend_schema(methods=["GET"], responses=CourseCatalogSettingsEnvelopeSerializer, description="Read Site-owned Course Catalog settings and resolved Organization scope.")
    @extend_schema(methods=["PATCH"], parameters=[IF_MATCH], request=CourseCatalogSettingsSerializer, responses=CourseCatalogSettingsEnvelopeSerializer, description="Update Course Catalog settings using the exact strong ETag.")
    @action(detail=True, methods=["get", "patch"], url_path="course-catalog-settings")
    def course_catalog_settings(self, request, pk=None):
        site = self.get_object()
        with translate_domain_errors():
            require_course_catalog_module(site)
            if request.method == "PATCH":
                serializer = CourseCatalogSettingsSerializer(data=request.data)
                serializer.is_valid(raise_exception=True)
                try:
                    row = save_course_catalog_settings(
                        site.pk, serializer.validated_data, actor=request.user,
                        expected=request.headers.get("If-Match"),
                    )
                except CatalogSettingsPreconditionRequired:
                    raise PreconditionRequired()
                except CatalogSettingsConflict:
                    raise PreconditionFailed()
            else:
                row = SiteCourseCatalogSettings.objects.filter(site=site).first()
            return Response(
                course_catalog_settings_envelope(site, row),
                headers={
                    "ETag": catalog_settings_etag(site.pk, row),
                    "Cache-Control": "private, no-store",
                },
            )


@extend_schema(tags=["Domains"])
@extend_schema_view(
    list=extend_schema(parameters=[OpenApiParameter("hostname", str), OpenApiParameter("status", str, enum=SiteDomain.Status.values), OpenApiParameter("is_primary", bool), OpenApiParameter("ordering", str), OpenApiParameter("page", int)], description="Domains for this Site only."),
    retrieve=extend_schema(description="404 when the domain belongs to another Site."),
    create=extend_schema(description="Development admin only. Hostname is normalized and globally unique."),
    partial_update=extend_schema(parameters=[IF_MATCH], description="Hostname and primary designation are not edited here."),
)
class SiteDomainViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, AdministrationViewSet):
    queryset = SiteDomain.objects.select_related("site").order_by("hostname")
    serializer_class = SiteDomainSerializer
    permission_by_action = {
        "list": "sites.view", "retrieve": "sites.view", "create": "sites.update",
        "partial_update": "sites.update", "activate": "sites.update", "deactivate": "sites.update",
        "set_primary": "sites.update",
    }

    def get_queryset(self):
        queryset = super().get_queryset()
        site_pk = self.kwargs.get("site_pk")
        if site_pk is not None:
            return queryset.filter(site_id=site_pk)
        code = self.permission_by_action.get(self.action, "sites.view")
        allowed = authorized_site_ids(self.request.user, code)
        if allowed is None:
            return queryset
        org_ids = authorized_organization_ids(self.request.user, code) or []
        return queryset.filter(Q(site_id__in=allowed) | Q(site__organization_unit_id__in=org_ids))

    def get_serializer_class(self):
        return SiteDomainUpdateSerializer if self.action == "partial_update" else SiteDomainSerializer

    def list(self, request, *args, **kwargs):
        get_object_or_404(Site, pk=self.kwargs["site_pk"])
        return _list(self, DomainQuerySerializer, (("hostname", "status", "is_primary"), (("hostname", "hostname"), ("status", "status"), ("is_primary", "is_primary"))), "hostname")

    def retrieve(self, request, *args, **kwargs):
        return self.respond(self.get_object(), serializer_class=SiteDomainSerializer)

    def create(self, request, *args, **kwargs):
        reject_idempotency(request)
        site = get_object_or_404(Site, pk=self.kwargs["site_pk"])
        with translate_domain_errors(), domain_write():
            serializer = self.get_serializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            domain = serializer.save(site=site)
        return self.respond(domain, serializer_class=SiteDomainSerializer, status=201, location=reverse("sites:sitedomain-detail", args=[site.pk, domain.pk]))

    def partial_update(self, request, *args, **kwargs):
        with translate_domain_errors(), domain_write():
            domain = self.lock(request, self.get_queryset(), SiteDomainSerializer)
            serializer = self.get_serializer(domain, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            return self.respond(serializer.save(), serializer_class=SiteDomainSerializer)

    def _status(self, request, command):
        with translate_domain_errors(), domain_write():
            domain = self.lock(request, self.get_queryset(), SiteDomainSerializer)
            EmptyObjectSerializer(data=request.data).is_valid(raise_exception=True)
            return self.respond(command(domain.pk), serializer_class=SiteDomainSerializer)

    @extend_schema(parameters=[IF_MATCH], request=EMPTY, responses=SiteDomainSerializer)
    @action(detail=True, methods=["post"])
    def activate(self, request, pk=None, site_pk=None):
        return self._status(request, activate_domain)

    @extend_schema(parameters=[IF_MATCH], request=DomainDeactivateSerializer, responses=SiteDomainSerializer, description="Deactivating the active primary requires replacement, the id of another active domain on this Site. Both changes commit together.")
    @action(detail=True, methods=["post"])
    def deactivate(self, request, pk=None, site_pk=None):
        with translate_domain_errors(), domain_write():
            domain = self.lock(request, self.get_queryset(), SiteDomainSerializer)
            payload = DomainDeactivateSerializer(data=request.data)
            payload.is_valid(raise_exception=True)
            return self.respond(
                deactivate_domain(domain.pk, replacement_id=payload.validated_data.get("replacement")),
                serializer_class=SiteDomainSerializer,
            )

    @extend_schema(parameters=[IF_MATCH], request=EMPTY, responses=SiteDomainSerializer, description="Atomically leaves exactly one primary domain for this Site.")
    @action(detail=True, methods=["post"], url_path="set-primary")
    def set_primary(self, request, pk=None, site_pk=None):
        with translate_domain_errors(), domain_write():
            domain = self.lock(request, self.get_queryset(), SiteDomainSerializer)
            EmptyObjectSerializer(data=request.data).is_valid(raise_exception=True)
            return self.respond(designate_primary(domain.pk), serializer_class=SiteDomainSerializer)


@extend_schema(tags=["Sites"])
@extend_schema_view(
    list=extend_schema(parameters=[OpenApiParameter("module", int), OpenApiParameter("is_enabled", bool), OpenApiParameter("ordering", str, description="module_id, optionally prefixed with '-'."), OpenApiParameter("page", int)], description="Enablement rows for this Site only."),
    retrieve=extend_schema(description="404 when the assignment belongs to another Site."),
    create=extend_schema(description="Enable one shipped, globally enabled module for this Site. A duplicate pair returns 409."),
    partial_update=extend_schema(parameters=[IF_MATCH], description="Replace this Site's module settings. The row lock, If-Match check and save commit in one transaction. Enabling uses the enable action."),
)
class SiteModuleViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, AdministrationViewSet):
    queryset = SiteModule.objects.select_related("site", "module").order_by("module_id")
    serializer_class = SiteModuleSerializer
    permission_by_action = {
        "list": "sites.view", "retrieve": "sites.view", "create": "sites.update",
        "partial_update": "sites.update", "enable": "sites.update", "disable": "sites.update",
    }

    def get_queryset(self):
        queryset = super().get_queryset()
        site_pk = self.kwargs.get("site_pk")
        if site_pk is not None:
            return queryset.filter(site_id=site_pk)
        code = self.permission_by_action.get(self.action, "sites.view")
        allowed = authorized_site_ids(self.request.user, code)
        if allowed is None:
            return queryset
        org_ids = authorized_organization_ids(self.request.user, code) or []
        return queryset.filter(Q(site_id__in=allowed) | Q(site__organization_unit_id__in=org_ids))

    def list(self, request, *args, **kwargs):
        get_object_or_404(Site, pk=self.kwargs["site_pk"])
        return _list(self, SiteModuleQuerySerializer, (("module_id",), (("module", "module_id"), ("is_enabled", "is_enabled"))), "module_id")

    def retrieve(self, request, *args, **kwargs):
        return self.respond(self.get_object(), serializer_class=SiteModuleSerializer)

    def create(self, request, *args, **kwargs):
        reject_idempotency(request)
        site = get_object_or_404(Site, pk=self.kwargs["site_pk"])
        with translate_domain_errors(), registry_write():
            serializer = self.get_serializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            module = serializer.validated_data["module"]
            if SiteModule.objects.filter(site=site, module=module).exists():
                raise Conflict({"module": ["This Site already has this module."]})
            # Enabling validates the shipped/global capability in the service.
            # A per-Site enabled check here would prevent first-time enablement.
            enablement = enable_module_for_site(site.pk, module.pk, configuration=serializer.validated_data.get("configuration"))
        return self.respond(enablement, serializer_class=SiteModuleSerializer, status=201, location=reverse("sites:sitemodule-detail", args=[site.pk, enablement.pk]))

    def partial_update(self, request, *args, **kwargs):
        with translate_domain_errors(), registry_write():
            enablement = self.lock(request, self.get_queryset(), SiteModuleSerializer)
            serializer = self.get_serializer(enablement, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            return self.respond(serializer.save(), serializer_class=SiteModuleSerializer)

    def _switch(self, request, command):
        """Flip the enablement; the on/off switch itself is never gated."""
        with translate_domain_errors(), registry_write():
            enablement = self.lock(request, self.get_queryset(), SiteModuleSerializer)
            EmptyObjectSerializer(data=request.data).is_valid(raise_exception=True)
            updated = command(enablement.site_id, enablement.module_id)
            return self.respond(updated, serializer_class=SiteModuleSerializer)

    @extend_schema(parameters=[IF_MATCH], request=EMPTY, responses=SiteModuleSerializer, description="Turns a shipped, globally enabled module back on for this Site. The row lock, If-Match check and save commit in one transaction. A planned or globally disabled module stays unavailable.")
    @action(detail=True, methods=["post"])
    def enable(self, request, pk=None, site_pk=None):
        return self._switch(request, enable_module_for_site)

    @extend_schema(parameters=[IF_MATCH], request=EMPTY, responses=SiteModuleSerializer, description="Turns the module off for this Site and keeps its row and configuration. The row lock, If-Match check and save commit in one transaction. Another Site's enablement is unchanged. Content rows stay; authoring and public delivery for that module stop.")
    @action(detail=True, methods=["post"])
    def disable(self, request, pk=None, site_pk=None):
        return self._switch(request, disable_module_for_site)


@extend_schema(tags=["Site templates"])
@extend_schema_view(
    list=extend_schema(parameters=[*LIST_PARAMETERS, OpenApiParameter("status", str, enum=SiteTemplate.Status.values)], description="Platform-admin only."),
    retrieve=extend_schema(description="Platform-admin only."),
    create=extend_schema(description="Development admin only. New templates start INACTIVE unless status is supplied."),
    partial_update=extend_schema(parameters=[IF_MATCH], description="Development admin only. Code is immutable. Existing Sites are not rewritten."),
)
class SiteTemplateViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, AdministrationViewSet):
    queryset = SiteTemplate.objects.order_by("code")
    serializer_class = SiteTemplateSerializer
    permission_by_action = {
        "list": "platform.sites.manage_registry", "retrieve": "platform.sites.manage_registry",
        "create": "platform.sites.manage_registry", "partial_update": "platform.sites.manage_registry",
    }

    def get_serializer_class(self):
        return SiteTemplateUpdateSerializer if self.action == "partial_update" else SiteTemplateSerializer

    def list(self, request, *args, **kwargs):
        return _list(self, TemplateQuerySerializer, (("code", "name", "status", "created_at", "updated_at"), (("code", "code"), ("status", "status"))), "code")

    def retrieve(self, request, *args, **kwargs):
        return self.respond(self.get_object(), serializer_class=SiteTemplateSerializer)

    def create(self, request, *args, **kwargs):
        reject_idempotency(request)
        with translate_domain_errors():
            serializer = self.get_serializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            template = serializer.save()
        return self.respond(template, serializer_class=SiteTemplateSerializer, status=201, location=reverse("site_templates:sitetemplate-detail", args=[template.pk]))

    def partial_update(self, request, *args, **kwargs):
        with translate_domain_errors(), registry_write():
            template = self.lock(request, self.get_queryset(), SiteTemplateSerializer)
            serializer = self.get_serializer(template, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            return self.respond(serializer.save(), serializer_class=SiteTemplateSerializer)


@extend_schema(tags=["Modules"])
@extend_schema_view(
    list=extend_schema(parameters=[*LIST_PARAMETERS, OpenApiParameter("status", str, enum=Module.Status.values), OpenApiParameter("is_enabled", bool), OpenApiParameter("exclude_planned", bool, description="When true, omit planned registry rows. The default list already omits planned rows.")], description="Platform-admin only. The default list omits planned registry rows. Pass status=PLANNED to inspect any remaining planned rows. Planned modules are never usable."),
    retrieve=extend_schema(description="Platform-admin only."),
    create=extend_schema(description="Development admin only. Registers a capability. It does not implement one."),
    partial_update=extend_schema(parameters=[IF_MATCH], description="Platform admins may change is_enabled alone in production. Other registry edits require the development write gate. The row lock, If-Match check, validation and save commit in one transaction. Planned or unshipped modules cannot be globally enabled."),
)
class ModuleViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, AdministrationViewSet):
    queryset = Module.objects.order_by("code")
    serializer_class = ModuleSerializer

    def get_queryset(self):
        queryset = super().get_queryset()
        if self.action == "list" and self.request.query_params.get("status") != "PLANNED":
            queryset = queryset.exclude(status=Module.Status.PLANNED)
        return queryset

    def get_permissions(self):
        # The operational switch is available in production; catalogue/schema
        # edits keep their existing development-only restriction.
        if (
            self.action == "partial_update"
            and isinstance(self.request.data, dict)
            and set(self.request.data) == {"is_enabled"}
        ):
            return [IsAuthenticated(), ManagementPermission()]
        return super().get_permissions()

    permission_by_action = {
        "list": "platform.sites.manage_registry", "retrieve": "platform.sites.manage_registry",
        "create": "platform.sites.manage_registry", "partial_update": "platform.sites.manage_registry",
        "activation_summary": "platform.sites.manage_registry",
    }

    def get_serializer_class(self):
        return ModuleUpdateSerializer if self.action == "partial_update" else ModuleSerializer

    @extend_schema(
        responses=ActivationSummarySerializer(many=True),
        description=(
            "Platform admin only. One row per registry module: implementation status (AVAILABLE, PLANNED, DEPRECATED or "
            "IMPLEMENTED_DISABLED), platform availability, Sites enabled and disabled, eligible Sites, and dependencies. "
            "Counts are read from SiteModule; nothing is stored twice."
        ),
    )
    @action(detail=False, methods=["get"], url_path="activation-summary")
    def activation_summary(self, request):
        return Response(activation_summary())

    def list(self, request, *args, **kwargs):
        return _list(self, ModuleQuerySerializer, (("code", "name", "status", "created_at", "updated_at"), (("code", "code"), ("status", "status"), ("is_enabled", "is_enabled"))), "code")

    def retrieve(self, request, *args, **kwargs):
        return self.respond(self.get_object(), serializer_class=ModuleSerializer)

    def create(self, request, *args, **kwargs):
        reject_idempotency(request)
        with translate_domain_errors():
            serializer = self.get_serializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            module = serializer.save()
        return self.respond(module, serializer_class=ModuleSerializer, status=201, location=reverse("platform_modules:module-detail", args=[module.pk]))

    def partial_update(self, request, *args, **kwargs):
        with translate_domain_errors(), registry_write():
            module = self.lock(request, self.get_queryset(), ModuleSerializer)
            serializer = self.get_serializer(module, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            return self.respond(serializer.save(), serializer_class=ModuleSerializer)
