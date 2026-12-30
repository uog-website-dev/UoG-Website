"""
URL configuration for the UoG Digital Platform backend.
"""
from django.contrib import admin
from django.urls import include, path

from apps.core import views as core_views
from apps.core.documentation import RedocView, SchemaView, SwaggerView
from apps.sites.api.workspace import WorkspaceBootstrap, WorkspaceSites
from apps.cms.api.assistant import (
    AssistantAgentActivateView,
    AssistantAgentDetailView,
    AssistantAgentListView,
    AssistantProviderSettingsView,
)
from apps.core.dashboard import DashboardSummary, DashboardActivity
from apps.core.platform_api import PlatformSettingsTestView, PlatformSettingsView
from apps.audit.api import (
    AuditAccessListView,
    AuditEventDetailView,
    AuditEventListView,
    AuditExportView,
    AuditIntegrityView,
    SiteAuditAccessListView,
    SiteAuditEventListView,
    SiteAuditExportView,
)
from apps.cms.api.pay import GatewayCallback, PlatformPaySettings, PlatformPaySettingsTest
from apps.cms.api.pay_integrations import (
    CallbackHistory,
    ConnectedAppDetail,
    ConnectedAppList,
    ConnectedAppRotate,
    IntegrationPaymentDetail,
    IntegrationPayments,
    IntegrationServices,
)

urlpatterns = [
    # One route for every gateway: /api/v1/uogpay/callbacks/telebirr/, .../chapa/, .../santimpay/
    path("api/v1/uogpay/callbacks/<slug:gateway>/", GatewayCallback.as_view(), name="uogpay-gateway-callback"),
    path("api/v1/uogpay/platform-settings/", PlatformPaySettings.as_view(), name="uogpay-platform-settings"),
    path("api/v1/uogpay/platform-settings/test/", PlatformPaySettingsTest.as_view(), name="uogpay-platform-settings-test"),
    path("api/v1/uogpay/connected-apps/", ConnectedAppList.as_view(), name="uogpay-connected-apps"),
    path("api/v1/uogpay/connected-apps/<uuid:app_id>/", ConnectedAppDetail.as_view(), name="uogpay-connected-app"),
    path("api/v1/uogpay/connected-apps/<uuid:app_id>/callbacks/", CallbackHistory.as_view(), name="uogpay-callback-history"),
    path("api/v1/uogpay/connected-apps/<uuid:app_id>/rotate/", ConnectedAppRotate.as_view(), name="uogpay-connected-app-rotate"),
    path("api/v1/uogpay/integrations/services/", IntegrationServices.as_view(), name="uogpay-integration-services"),
    path("api/v1/uogpay/integrations/payments/", IntegrationPayments.as_view(), name="uogpay-integration-payments"),
    path("api/v1/uogpay/integrations/payments/<str:reference>/", IntegrationPaymentDetail.as_view(), name="uogpay-integration-payment"),
    path("api/workspace/dashboard/", DashboardSummary.as_view(), name="workspace-dashboard"),
    path("api/workspace/dashboard/activity/", DashboardActivity.as_view(), name="workspace-dashboard-activity"),
    path("api/workspace/", WorkspaceBootstrap.as_view(), name="workspace-bootstrap"),
    path("api/workspace/sites/", WorkspaceSites.as_view(), name="workspace-sites"),
    path("admin/", admin.site.urls),
    path("api/schema/", SchemaView.as_view(), name="schema"),
    path("api/docs/", SwaggerView.as_view(url_name="schema"), name="swagger-ui"),
    path("api/redoc/", RedocView.as_view(url_name="schema"), name="redoc"),
    path("api/", include("apps.api.urls")),
    # Identity endpoints (Keycloak access tokens): /api/me/, /api/admin/*
    path("api/", include("apps.accounts.urls")),
    path("api/v1/authorization/", include("apps.authorization.urls")),
    path("api/v1/organizations/", include("apps.organizations.api.urls")),
    path("api/v1/sites/", include("apps.sites.api.urls")),
    path("api/v1/sites/", include("apps.media.api")),
    path("api/v1/cms/sites/", include("apps.cms.api.urls")),
    path("api/v1/site-context/", include("apps.sites.api.context_urls")),
    path("api/v1/site-templates/", include("apps.sites.api.template_urls")),
    path("api/v1/modules/", include("apps.sites.api.module_urls")),
    path("api/v1/site-modules/", include("apps.sites.api.site_module_urls")),
    path("api/v1/audit/events/", AuditEventListView.as_view(), name="audit-events"),
    path("api/v1/audit/events/<int:event_id>/", AuditEventDetailView.as_view(), name="audit-event"),
    path("api/v1/audit/access/", AuditAccessListView.as_view(), name="audit-access"),
    path("api/v1/audit/integrity/", AuditIntegrityView.as_view(), name="audit-integrity"),
    path("api/v1/audit/export/", AuditExportView.as_view(), name="audit-export"),
    path("api/v1/sites/<int:site_pk>/audit/events/", SiteAuditEventListView.as_view(), name="site-audit-events"),
    path("api/v1/sites/<int:site_pk>/audit/access/", SiteAuditAccessListView.as_view(), name="site-audit-access"),
    path("api/v1/sites/<int:site_pk>/audit/export/", SiteAuditExportView.as_view(), name="site-audit-export"),
    path("api/v1/platform/settings/", PlatformSettingsView.as_view(), name="platform-settings"),
    path("api/v1/platform/settings/test/", PlatformSettingsTestView.as_view(), name="platform-settings-test"),
    path("api/v1/assistant/settings/", AssistantProviderSettingsView.as_view(), name="assistant-provider-settings"),
    path("api/v1/assistant/agents/", AssistantAgentListView.as_view(), name="assistant-agent-list"),
    path("api/v1/assistant/agents/<uuid:agent_id>/", AssistantAgentDetailView.as_view(), name="assistant-agent-detail"),
    path("api/v1/assistant/agents/<uuid:agent_id>/activate/", AssistantAgentActivateView.as_view(), name="assistant-agent-activate"),
    # Health endpoints (documented in docs/development/health.md)
    path("health/", include("apps.core.urls")),
    # Legacy liveness URL kept for backward compatibility
    path("health/", core_views.liveness),
]
