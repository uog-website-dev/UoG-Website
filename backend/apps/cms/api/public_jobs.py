"""Host-resolved public Job Notice Board route enforcing module activation and scope."""
from __future__ import annotations

from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.sites.jobs import (
    JOB_NOTICE_BOARD_MODULE_CODE,
    public_job_notice_settings_payload,
    resolve_job_notice_organization_scope,
)
from apps.sites.selectors.modules import module_is_available


class PublicJobNoticeBoardResponse(serializers.Serializer):
    count = serializers.IntegerField()
    next = serializers.URLField(allow_null=True)
    previous = serializers.URLField(allow_null=True)
    results = serializers.ListField(child=serializers.DictField())
    settings = serializers.DictField()
    scope_mode = serializers.CharField()


class PublicSiteJobNotices(APIView):
    authentication_classes = []
    permission_classes = []

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        response["Vary"] = "Host"
        return response

    @extend_schema(
        operation_id="v1_site_context_jobs_list",
        tags=["Public Job Notice Board"],
        responses={200: PublicJobNoticeBoardResponse},
        description=(
            "Public Job Notice Board for the Host-resolved Site. Returns 404 when "
            "JOB_NOTICE_BOARD is disabled for the resolved Site. Scope is determined "
            "server-side from the Site's Organization subtree (plus read-only University "
            "Main aggregation for eligible Sites)."
        ),
    )
    def get(self, request):
        site = getattr(request, "site", None)
        if site is None or not module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
            raise NotFound("Job Notice Board is not available for this Site.")
        settings_payload = public_job_notice_settings_payload(site)
        if settings_payload is None:
            raise NotFound("Job Notice Board is not available for this Site.")
        scope = resolve_job_notice_organization_scope(site)
        version = settings_payload.get("version", 0)
        response = Response(
            {
                "count": 0,
                "next": None,
                "previous": None,
                "results": [],
                "settings": {k: v for k, v in settings_payload.items() if k != "version"},
                "scope_mode": scope["mode"],
            }
        )
        response["X-Job-Notice-Settings-Version"] = str(version)
        return response
