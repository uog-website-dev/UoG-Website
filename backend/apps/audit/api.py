"""Activity history API for the administration console."""
from django.http import HttpResponse
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.exceptions import NotFound
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.audit.query import (
    access_queryset, event_queryset, export_csv, integrity_report, require_audit, serialize_access, serialize_event,
    site_titles,
)
from apps.sites.models import Site
from apps.sites.selectors.modules import module_is_available


FILTERS = [
    OpenApiParameter("q", description="Search event metadata, without searching snapshots."),
    OpenApiParameter("action", description="Exact action code."),
    OpenApiParameter("actor", description="Actor ID."),
    OpenApiParameter("request_id", type=OpenApiTypes.UUID),
    OpenApiParameter("from", description="ISO date or timestamp. Defaults to UTC."),
    OpenApiParameter("to", description="Inclusive ISO date or timestamp. Defaults to UTC."),
]
CHANGES = [OpenApiParameter("module"), OpenApiParameter("entity_type")]
ACCESS = [OpenApiParameter("outcome", enum=["ALLOW", "DENY", "CHANGE"])]
PAGING = [OpenApiParameter("page", int), OpenApiParameter("page_size", int, description="Default 25, maximum 100.")]
EXPORT = FILTERS + CHANGES + ACCESS + [OpenApiParameter("kind", enum=["changes", "access"], default="changes")]


@method_decorator(never_cache, name="dispatch")
class _AuditView(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]


class _Pager(PageNumberPagination):
    page_size = 25
    page_size_query_param = "page_size"
    max_page_size = 100


def _site_or_404(site_id):
    site = Site.objects.filter(pk=site_id).first()
    if site is None or not module_is_available(site.pk, "AUDIT"):
        raise NotFound()
    return site


class AuditEventListView(_AuditView):
    @extend_schema(operation_id="v1_audit_events", parameters=FILTERS + CHANGES + PAGING, tags=["Audit"], responses={200: OpenApiTypes.OBJECT}, description="Change history. Secrets are already removed from stored snapshots.")
    def get(self, request):
        rows = event_queryset(request.user, request.query_params)
        pager = _Pager()
        page = pager.paginate_queryset(rows, request, view=self)
        titles = site_titles(row.site_id for row in page)
        return pager.get_paginated_response([serialize_event(row, titles) for row in page])


class AuditEventDetailView(_AuditView):
    @extend_schema(operation_id="v1_audit_event", tags=["Audit"], responses={200: OpenApiTypes.OBJECT})
    def get(self, request, event_id):
        row = event_queryset(request.user, {}).filter(pk=event_id).first()
        if row is None:
            raise NotFound()
        return Response(serialize_event(row))


class AuditAccessListView(_AuditView):
    @extend_schema(operation_id="v1_audit_access", parameters=FILTERS + ACCESS + PAGING, tags=["Audit"], responses={200: OpenApiTypes.OBJECT}, description="Sign-in permission decisions and access changes.")
    def get(self, request):
        rows = access_queryset(request.user, request.query_params)
        pager = _Pager()
        page = pager.paginate_queryset(rows, request, view=self)
        titles = site_titles(row.site_id for row in page)
        return pager.get_paginated_response([serialize_access(row, titles) for row in page])


class AuditIntegrityView(_AuditView):
    @extend_schema(operation_id="v1_audit_integrity", tags=["Audit"], responses={200: OpenApiTypes.OBJECT}, description="Check that the change history and access history chains are intact.")
    def get(self, request):
        require_audit(request.user, "audit.logs.view")
        from apps.audit.tasks import monitor_status

        return Response({**integrity_report(), "monitor": monitor_status()})


class AuditExportView(_AuditView):
    @extend_schema(operation_id="v1_audit_export", parameters=EXPORT, tags=["Audit"], responses={(200, "text/csv"): OpenApiTypes.BINARY}, description="Export changes or access decisions as CSV. Narrow the filters if more than 5,000 rows match.")
    def get(self, request):
        content = export_csv(request.user, request.query_params)
        response = HttpResponse(content, content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="activity-history.csv"'
        return response


class SiteAuditEventListView(_AuditView):
    @extend_schema(operation_id="v1_sites_audit_events", parameters=FILTERS + CHANGES + PAGING, tags=["Audit"], responses={200: OpenApiTypes.OBJECT})
    def get(self, request, site_pk):
        _site_or_404(site_pk)
        rows = event_queryset(request.user, request.query_params, site_id=site_pk)
        pager = _Pager()
        page = pager.paginate_queryset(rows, request, view=self)
        titles = site_titles(row.site_id for row in page)
        return pager.get_paginated_response([serialize_event(row, titles) for row in page])


class SiteAuditAccessListView(_AuditView):
    @extend_schema(operation_id="v1_sites_audit_access", parameters=FILTERS + ACCESS + PAGING, tags=["Audit"], responses={200: OpenApiTypes.OBJECT})
    def get(self, request, site_pk):
        _site_or_404(site_pk)
        rows = access_queryset(request.user, request.query_params, site_id=site_pk)
        pager = _Pager()
        page = pager.paginate_queryset(rows, request, view=self)
        titles = site_titles(row.site_id for row in page)
        return pager.get_paginated_response([serialize_access(row, titles) for row in page])


class SiteAuditExportView(_AuditView):
    @extend_schema(operation_id="v1_sites_audit_export", parameters=EXPORT, tags=["Audit"], responses={(200, "text/csv"): OpenApiTypes.BINARY})
    def get(self, request, site_pk):
        _site_or_404(site_pk)
        content = export_csv(request.user, request.query_params, site_id=site_pk)
        response = HttpResponse(content, content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="site-activity-history.csv"'
        return response
