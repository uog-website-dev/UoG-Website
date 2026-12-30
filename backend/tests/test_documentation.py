"""Verify the generated contract and documentation's access boundary."""
import io
import os
import subprocess
import sys
import time
from uuid import UUID, uuid4

import pytest
import yaml
from django.core.management import call_command
from django.contrib.auth import get_user_model

DOC_URLS = ("/api/schema/", "/api/docs/", "/api/redoc/")


def test_production_default_disables_docs():
    environment = {**os.environ, "DEBUG": "False"}
    environment.pop("API_DOCS_ENABLED", None)
    subprocess.run(
        [sys.executable, "-c", "from config.settings import API_DOCS_ENABLED; assert API_DOCS_ENABLED is False"],
        env=environment, check=True,
    )


def test_self_hosted_assets_work_with_debug_false(client, settings):
    settings.DEBUG = False
    call_command("collectstatic", interactive=False, verbosity=0)
    assert settings.STATIC_URL == "/api/static/"
    response = client.get("/api/static/drf_spectacular_sidecar/swagger-ui-dist/swagger-ui-bundle.js")
    assert response.status_code == 200
    assert "javascript" in response["Content-Type"]
    redoc = client.get("/api/static/drf_spectacular_sidecar/redoc/bundles/redoc.standalone.js")
    assert redoc.status_code == 200


def test_schema_validates_without_warnings_and_describes_live_contract():
    output = io.StringIO()
    call_command("spectacular", stdout=output, validate=True, fail_on_warn=True)
    schema = yaml.safe_load(output.getvalue())
    assert schema["openapi"] == "3.0.3"
    paths = schema["paths"]
    assert set(paths) == {
        "/api/workspace/", "/api/workspace/sites/", "/api/workspace/dashboard/", "/api/workspace/dashboard/activity/",
        "/api/pages/", "/api/pages/{id}/", "/api/pages/home/",
        "/api/v1/sites/{site_pk}/sidebars/",
        "/api/v1/sites/{site_pk}/sidebars/{id}/",
        "/api/v1/sites/{site_pk}/homepage-templates/",
        "/api/v1/sites/{site_pk}/homepage-templates/prepare/",
        "/api/v1/sites/{site_pk}/homepage-templates/apply/",
        "/api/v1/sites/{site_pk}/section-templates/",
        "/api/v1/sites/{site_pk}/section-templates/{id}/",
        "/api/v1/sites/{site_pk}/pages/{id}/visual-draft/insert-template/",
        "/api/me/", "/api/admin/overview/",
        "/api/v1/authorization/assignments/",
        "/api/v1/authorization/assignments/site-roles/",
        "/api/v1/authorization/assignments/site-users/",
        "/api/v1/authorization/assignments/site-create-user/",
        "/api/v1/authorization/assignments/site-user-search/",
        "/api/v1/authorization/assignments/user-search/",
        "/api/v1/authorization/assignments/users/{user_id}/effective/",
        "/api/v1/authorization/assignments/{id}/revoke/",
        "/api/v1/authorization/assignments/{id}/scope/",
        "/api/v1/authorization/audit/",
        "/api/v1/authorization/me/permissions/",
        "/api/v1/authorization/permissions/",
        "/api/v1/authorization/permissions/{id}/",
        "/api/v1/authorization/roles/",
        "/api/v1/authorization/roles/{code}/",
        "/api/v1/authorization/roles/{code}/permissions/",
        "/api/v1/organizations/", "/api/v1/organizations/{id}/",
        "/api/v1/organizations/{id}/archive/", "/api/v1/organizations/{id}/deactivate/",
        "/api/v1/organizations/tree/", "/api/v1/organizations/{id}/children/",
        "/api/v1/organizations/{id}/ancestors/", "/api/v1/organizations/{id}/descendants/",
        "/api/v1/organizations/{id}/subtree/",
        "/api/v1/sites/", "/api/v1/sites/{id}/",
        "/api/v1/sites/{site_pk}/assets/",
        "/api/v1/sites/{site_pk}/assets/upload/",
        "/api/v1/sites/{site_pk}/assets/upload-policy/",
        "/api/v1/sites/{site_pk}/assets/{asset_id}/",
        "/api/v1/sites/{site_pk}/assets/{asset_id}/image/",
        "/api/v1/sites/{site_pk}/assets/{asset_id}/download/",
        "/api/v1/sites/{site_pk}/assets/{asset_id}/preview/",
        "/api/v1/sites/{site_pk}/assets/{asset_id}/references/",
        "/api/v1/sites/{site_pk}/assets/{asset_id}/deletion/",
        "/api/v1/sites/{site_pk}/asset-references/",
        "/api/v1/sites/{site_pk}/asset-references/{reference_id}/",
        "/api/v1/sites/{id}/activate/", "/api/v1/sites/{id}/suspend/",
        "/api/v1/sites/{id}/archive/", "/api/v1/sites/{id}/configuration/",
        "/api/v1/sites/{id}/header/", "/api/v1/sites/{id}/header/publish/", "/api/v1/sites/{id}/header/restore-previous/",
        "/api/v1/sites/{id}/footer/", "/api/v1/sites/{id}/footer/publish/", "/api/v1/sites/{id}/footer/restore-previous/",
        "/api/v1/sites/{id}/event-settings/",
        "/api/v1/sites/{site_pk}/event-categories/",
        "/api/v1/sites/{site_pk}/event-categories/{category_id}/",
        "/api/v1/sites/{site_pk}/events/",
        "/api/v1/sites/{site_pk}/events/{event_id}/",
        "/api/v1/sites/{site_pk}/events/{event_id}/preview/",
        "/api/v1/sites/{site_pk}/events/{event_id}/{action}/",
        "/api/v1/site-context/events/",
        "/api/v1/site-context/events/{slug}/",
        "/api/v1/sites/{site_pk}/documents/",
        "/api/v1/sites/{site_pk}/documents/categories/",
        "/api/v1/sites/{site_pk}/documents/categories/{category_id}/",
        "/api/v1/sites/{site_pk}/documents/{document_id}/",
        "/api/v1/sites/{site_pk}/documents/{document_id}/file/",
        "/api/v1/sites/{site_pk}/documents/{document_id}/{action}/",
        "/api/v1/sites/{site_pk}/domains/", "/api/v1/sites/{site_pk}/domains/{id}/",
        "/api/v1/sites/{site_pk}/domains/{id}/activate/",
        "/api/v1/sites/{site_pk}/domains/{id}/deactivate/",
        "/api/v1/sites/{site_pk}/domains/{id}/set-primary/",
        "/api/v1/sites/{site_pk}/pages/",
        "/api/v1/sites/{site_pk}/pages/authors/",
        "/api/v1/sites/{site_pk}/pages/{id}/",
        "/api/v1/sites/{site_pk}/pages/{id}/workflow/",
        "/api/v1/sites/{site_pk}/pages/{id}/homepage/",
        "/api/v1/sites/{site_pk}/pages/{id}/duplicate/",
        "/api/v1/sites/{site_pk}/pages/{id}/workflow-history/",
        "/api/v1/sites/{site_pk}/pages/{id}/working-draft/",
        "/api/v1/sites/{site_pk}/pages/{id}/visual-draft/",
        "/api/v1/sites/{site_pk}/pages/{id}/preview/",
        "/api/v1/sites/{site_pk}/posts/",
        "/api/v1/sites/{site_pk}/posts/authors/",
        "/api/v1/sites/{site_pk}/posts/{id}/",
        "/api/v1/sites/{site_pk}/posts/{id}/preview/",
        "/api/v1/sites/{site_pk}/posts/{id}/working-draft/",
        "/api/v1/sites/{site_pk}/categories/",
        "/api/v1/sites/{site_pk}/categories/{id}/",
        "/api/v1/sites/{site_pk}/tags/",
        "/api/v1/sites/{site_pk}/tags/{id}/",
        "/api/v1/sites/{site_pk}/menus/",
        "/api/v1/sites/{site_pk}/menus/locations/",
        "/api/v1/sites/{site_pk}/menus/locations/{location}/draft/",
        "/api/v1/sites/{site_pk}/menus/locations/{location}/publish/",
        "/api/v1/sites/{site_pk}/menus/preview-navigation/",
        "/api/v1/sites/{site_pk}/menus/targets/",
        "/api/v1/sites/{site_pk}/menus/{id}/preview/",
        "/api/v1/sites/{site_pk}/menus/{id}/",
        "/api/v1/sites/{site_pk}/menus/{id}/activate/",
        "/api/v1/sites/{site_pk}/menus/{id}/deactivate/",
        "/api/v1/sites/{site_pk}/menus/{id}/reorder/",
        "/api/v1/sites/{site_pk}/menus/{id}/tree/",
        "/api/v1/sites/{site_pk}/menus/{menu_pk}/items/",
        "/api/v1/sites/{site_pk}/menus/{menu_pk}/items/{id}/",
        "/api/v1/sites/{site_pk}/menus/{menu_pk}/items/{id}/move/",
        "/api/v1/sites/{site_pk}/menu-inheritance/",
        "/api/v1/sites/{site_pk}/menu-inheritance/{location}/",
        "/api/v1/sites/{site_pk}/modules/", "/api/v1/sites/{site_pk}/modules/{id}/",
        "/api/v1/sites/{site_pk}/modules/{id}/enable/",
        "/api/v1/sites/{site_pk}/modules/{id}/disable/",
        "/api/v1/cms/sites/{site_pk}/content/{content_id}/workflow/",
        "/api/v1/cms/sites/{site_pk}/content/{content_id}/workflow-history/",
        "/api/v1/cms/sites/{site_pk}/content/{content_id}/revisions/",
        "/api/v1/cms/sites/{site_pk}/content/{content_id}/revisions/{revision_number}/",
        "/api/v1/cms/sites/{site_pk}/content/{content_id}/revisions/{revision_number}/restore/",
        "/api/v1/site-templates/", "/api/v1/site-templates/{id}/",
        "/api/v1/modules/", "/api/v1/modules/{id}/",
        "/api/v1/modules/activation-summary/",
        "/api/v1/site-modules/", "/api/v1/site-modules/bulk-preview/",
        "/api/v1/site-modules/bulk-apply/",
        "/api/v1/site-modules/operations/", "/api/v1/site-modules/operations/{id}/",
        "/api/v1/site-context/",
        "/api/v1/site-context/media/{asset_id}/",
        "/api/v1/site-context/pages/",
        "/api/v1/site-context/posts/",
        "/api/v1/site-context/posts/categories/{category_slug}/",
        "/api/v1/site-context/posts/{post_slug}/",
        "/api/v1/site-context/homepage/",
        "/api/v1/site-context/widgets/",
        "/api/v1/site-context/identity/logo/",
        "/api/v1/site-context/contact/{page_id}/{form_code}/",
        "/api/v1/site-context/search/",
        "/api/v1/site-context/documents/",
        "/api/v1/site-context/documents/categories/",
        "/api/v1/site-context/documents/{document_id}/file/",
        "/api/v1/sites/{site_pk}/pages/{id}/widget-data/",
        "/api/v1/site-context/pages/{page_path}/",
        "/api/v1/site-context/menus/",
        # Course Catalog module
        "/api/v1/site-context/course-catalog/",
        "/api/v1/site-context/course-catalog/courses/",
        "/api/v1/site-context/course-catalog/courses/{slug}/",
        "/api/v1/site-context/course-catalog/programs/{stable_id}/",
        "/api/v1/site-context/course-catalog/programs/{stable_id}/curricula/",
        "/api/v1/site-context/course-catalog/programs/{stable_id}/curricula/{version_id}/",
        "/api/v1/site-context/course-catalog/resources/{resource_id}/file/",
        "/api/v1/sites/public/{site_pk}/course-catalog/",
        "/api/v1/sites/public/{site_pk}/course-catalog/courses/{slug}/",
        "/api/v1/sites/public/{site_pk}/course-catalog/curricula/{stable_id}/",
        "/api/v1/sites/public/{site_pk}/course-catalog/programs/{slug}/",
        "/api/v1/sites/public/{site_pk}/course-catalog/programs/{slug}/curricula/",
        "/api/v1/sites/public/{site_pk}/course-catalog/programs/{slug}/curricula/{stable_id}/",
        "/api/v1/sites/public/{site_pk}/course-catalog/resources/{resource_id}/file/",
        "/api/v1/sites/{id}/course-catalog-settings/",
        "/api/v1/sites/{site_pk}/course-catalog/available-documents/",
        "/api/v1/sites/{site_pk}/course-catalog/courses/",
        "/api/v1/sites/{site_pk}/course-catalog/courses/{course_id}/",
        "/api/v1/sites/{site_pk}/course-catalog/courses/{course_id}/archive/",
        "/api/v1/sites/{site_pk}/course-catalog/courses/{course_id}/relationships/",
        "/api/v1/sites/{site_pk}/course-catalog/courses/{course_id}/relationships/{relationship_id}/",
        "/api/v1/sites/{site_pk}/course-catalog/programs/",
        "/api/v1/sites/{site_pk}/course-catalog/programs/{program_id}/",
        "/api/v1/sites/{site_pk}/course-catalog/programs/{program_id}/archive/",
        "/api/v1/sites/{site_pk}/course-catalog/programs/{program_id}/assignments/",
        "/api/v1/sites/{site_pk}/course-catalog/programs/{program_id}/assignments/{assignment_id}/",
        "/api/v1/sites/{site_pk}/course-catalog/programs/{program_id}/curriculum/",
        "/api/v1/sites/{site_pk}/course-catalog/programs/{program_id}/curriculum/{curriculum_id}/",
        "/api/v1/sites/{site_pk}/course-catalog/programs/{program_id}/curriculum/{curriculum_id}/publish/",
        "/api/v1/sites/{site_pk}/course-catalog/programs/{program_id}/preview/",
        "/api/v1/sites/{site_pk}/course-catalog/programs/{program_id}/restore/",
        "/api/v1/sites/{site_pk}/course-catalog/{owner_type}/{owner_id}/resources/",
        "/api/v1/sites/{site_pk}/course-catalog/{owner_type}/{owner_id}/resources/reorder/",
        "/api/v1/sites/{site_pk}/course-catalog/{owner_type}/{owner_id}/resources/{resource_id}/",
        # Events module
        "/api/v1/site-context/events/calendar/",
        "/api/v1/site-context/events/categories/",
        "/api/v1/site-context/events/{slug}/agenda/",
        "/api/v1/site-context/events/{slug}/gallery/",
        "/api/v1/site-context/events/{slug}/notices/",
        "/api/v1/site-context/events/{slug}/registrations/",
        "/api/v1/site-context/events/{slug}/registrations/cancel/",
        "/api/v1/site-context/events/{slug}/resources/",
        "/api/v1/site-context/events/{slug}/resources/{resource_id}/entitlement/",
        "/api/v1/site-context/events/{slug}/resources/{resource_id}/file/",
        "/api/v1/site-context/events/{slug}/speakers/",
        "/api/v1/site-context/events/{slug}/updates/",
        "/api/v1/sites/{site_pk}/events/{event_id}/attendance/",
        "/api/v1/sites/{site_pk}/events/{event_id}/attendance/check-in/",
        "/api/v1/sites/{site_pk}/events/{event_id}/attendance/scan/",
        "/api/v1/sites/{site_pk}/events/{event_id}/attendance/{registration_id}/check-out/",
        "/api/v1/sites/{site_pk}/events/{event_id}/gallery/",
        "/api/v1/sites/{site_pk}/events/{event_id}/gallery/reorder/",
        "/api/v1/sites/{site_pk}/events/{event_id}/gallery/{image_id}/",
        "/api/v1/sites/{site_pk}/events/{event_id}/gallery/{image_id}/publish/",
        "/api/v1/sites/{site_pk}/events/{event_id}/people/",
        "/api/v1/sites/{site_pk}/events/{event_id}/people/{person_id}/",
        "/api/v1/sites/{site_pk}/events/{event_id}/registrations/",
        "/api/v1/sites/{site_pk}/events/{event_id}/registrations/export/",
        "/api/v1/sites/{site_pk}/events/{event_id}/registrations/{registration_id}/",
        "/api/v1/sites/{site_pk}/events/{event_id}/registrations/{registration_id}/badge/",
        "/api/v1/sites/{site_pk}/events/{event_id}/report/",
        "/api/v1/sites/{site_pk}/events/{event_id}/report/export/",
        "/api/v1/sites/{site_pk}/events/{event_id}/resources/",
        "/api/v1/sites/{site_pk}/events/{event_id}/resources/reorder/",
        "/api/v1/sites/{site_pk}/events/{event_id}/resources/{resource_id}/",
        "/api/v1/sites/{site_pk}/events/{event_id}/resources/{resource_id}/file/",
        "/api/v1/sites/{site_pk}/events/{event_id}/resources/{resource_id}/visibility/",
        "/api/v1/sites/{site_pk}/events/{event_id}/sessions/",
        "/api/v1/sites/{site_pk}/events/{event_id}/sessions/reorder/",
        "/api/v1/sites/{site_pk}/events/{event_id}/sessions/{session_id}/",
        "/api/v1/sites/{site_pk}/events/{event_id}/sessions/{session_id}/people/",
        "/api/v1/sites/{site_pk}/events/{event_id}/sessions/{session_id}/people/reorder/",
        "/api/v1/sites/{site_pk}/events/{event_id}/sessions/{session_id}/people/{assignment_id}/",
        "/api/v1/sites/{site_pk}/events/{event_id}/sessions/{session_id}/revisions/",
        "/api/v1/sites/{site_pk}/events/{event_id}/sessions/{session_id}/{action}/",
        "/api/v1/sites/{site_pk}/events/{event_id}/updates/",
        "/api/v1/sites/{site_pk}/events/{event_id}/updates/{update_id}/",
        "/api/v1/sites/{site_pk}/events/{event_id}/updates/{update_id}/action/",
        # Job Notices module
        "/api/v1/site-context/jobs/",
        "/api/v1/site-context/jobs/categories/",
        "/api/v1/site-context/jobs/{slug}/",
        "/api/v1/site-context/jobs/{slug}/documents/{attachment_id}/file/",
        "/api/v1/site-context/jobs/{slug}/notices/",
        "/api/v1/site-context/jobs/{slug}/notices/{notice_id}/documents/{attachment_id}/file/",
        "/api/v1/sites/{id}/job-notice-settings/",
        "/api/v1/sites/{site_pk}/vacancies/",
        "/api/v1/sites/{site_pk}/vacancies/available-documents/",
        "/api/v1/sites/{site_pk}/vacancies/export/",
        "/api/v1/sites/{site_pk}/vacancies/organizations/",
        "/api/v1/sites/{site_pk}/vacancies/overview/",
        "/api/v1/sites/{site_pk}/vacancies/{vacancy_id}/",
        "/api/v1/sites/{site_pk}/vacancies/{vacancy_id}/documents/",
        "/api/v1/sites/{site_pk}/vacancies/{vacancy_id}/documents/reorder/",
        "/api/v1/sites/{site_pk}/vacancies/{vacancy_id}/documents/{attachment_id}/",
        "/api/v1/sites/{site_pk}/vacancies/{vacancy_id}/duplicate/",
        "/api/v1/sites/{site_pk}/vacancies/{vacancy_id}/history/",
        "/api/v1/sites/{site_pk}/vacancies/{vacancy_id}/notices/",
        "/api/v1/sites/{site_pk}/vacancies/{vacancy_id}/notices/reorder/",
        "/api/v1/sites/{site_pk}/vacancies/{vacancy_id}/notices/{notice_id}/",
        "/api/v1/sites/{site_pk}/vacancies/{vacancy_id}/notices/{notice_id}/documents/",
        "/api/v1/sites/{site_pk}/vacancies/{vacancy_id}/notices/{notice_id}/documents/{attachment_id}/",
        "/api/v1/sites/{site_pk}/vacancies/{vacancy_id}/notices/{notice_id}/history/",
        "/api/v1/sites/{site_pk}/vacancies/{vacancy_id}/notices/{notice_id}/publish/",
        "/api/v1/sites/{site_pk}/vacancies/{vacancy_id}/notices/{notice_id}/withdraw/",
        "/api/v1/sites/{site_pk}/vacancies/{vacancy_id}/preview/",
        "/api/v1/sites/{site_pk}/vacancies/{vacancy_id}/{action}/",
        "/api/v1/sites/{site_pk}/vacancy-categories/",
        "/api/v1/sites/{site_pk}/vacancy-categories/seed-defaults/",
        "/api/v1/sites/{site_pk}/vacancy-categories/{category_id}/",
        # Staff Directory module
        "/api/v1/site-context/leadership/",
        "/api/v1/site-context/staff/",
        "/api/v1/site-context/staff/{slug}/",
        "/api/v1/sites/{id}/staff-directory-settings/",
        "/api/v1/sites/{site_pk}/staff-profiles/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/affiliations/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/affiliations/{affiliation_id}/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/experiences/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/experiences/reorder/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/experiences/{experience_id}/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/leadership/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/leadership/{assignment_id}/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/preview/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/publications/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/publications/reorder/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/publications/{association_id}/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/qualifications/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/qualifications/reorder/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/qualifications/{qualification_id}/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/research-keywords/",
        "/api/v1/sites/{site_pk}/staff-profiles/{profile_id}/{action}/",
        "/api/v1/sites/{site_pk}/staff-publications/",
        "/api/v1/sites/{site_pk}/staff-publications/{publication_id}/",
        # Who's Who module
        "/api/v1/site-context/pay/",
        "/api/v1/site-context/pay/services/",
        "/api/v1/site-context/pay/services/{slug}/",
        "/api/v1/site-context/pay/checkout/",
        "/api/v1/site-context/pay/payments/{reference}/",
        "/api/v1/site-context/pay/payments/{reference}/start/",
        "/api/v1/site-context/pay/payments/{reference}/reference/",
        "/api/v1/site-context/pay/payments/{reference}/cancel/",
        "/api/v1/site-context/pay/payments/{reference}/receipt/",
        "/api/v1/site-context/pay/verify/{token}/",
        "/api/v1/site-context/pay/test-checkout/{reference}/",
        "/api/v1/sites/{site_pk}/pay/categories/",
        "/api/v1/sites/{site_pk}/pay/categories/{category_id}/",
        "/api/v1/sites/{site_pk}/pay/services/",
        "/api/v1/sites/{site_pk}/pay/services/{service_id}/",
        "/api/v1/sites/{site_pk}/pay/methods/",
        "/api/v1/sites/{site_pk}/pay/providers/",
        "/api/v1/sites/{site_pk}/pay/methods/{method_id}/",
        "/api/v1/sites/{site_pk}/pay/transactions/",
        "/api/v1/sites/{site_pk}/pay/transactions/export/",
        "/api/v1/sites/{site_pk}/pay/transactions/{transaction_id}/",
        "/api/v1/sites/{site_pk}/pay/transactions/{transaction_id}/{action}/",
        "/api/v1/sites/{site_pk}/pay/report/",
        "/api/v1/uogpay/callbacks/{gateway}/",
        "/api/v1/site-context/gebeya/",
        "/api/v1/site-context/gebeya/checkout/",
        "/api/v1/site-context/gebeya/download/{token}/",
        "/api/v1/site-context/gebeya/orders/{reference}/",
        "/api/v1/site-context/gebeya/orders/{reference}/cancel/",
        "/api/v1/site-context/gebeya/orders/{reference}/reference/",
        "/api/v1/site-context/gebeya/products/",
        "/api/v1/site-context/gebeya/products/{slug}/",
        "/api/v1/site-context/pay/payments/{reference}/method/",
        "/api/v1/sites/{site_pk}/gebeya/",
        "/api/v1/sites/{site_pk}/gebeya/categories/",
        "/api/v1/sites/{site_pk}/gebeya/categories/{category_id}/",
        "/api/v1/sites/{site_pk}/gebeya/orders/",
        "/api/v1/sites/{site_pk}/gebeya/orders/{order_id}/",
        "/api/v1/sites/{site_pk}/gebeya/orders/{order_id}/{action}/",
        "/api/v1/sites/{site_pk}/gebeya/products/",
        "/api/v1/sites/{site_pk}/gebeya/products/{product_id}/",
        "/api/v1/sites/{site_pk}/gebeya/report/",
        "/api/v1/sites/{site_pk}/gebeya/settings/",
        "/api/v1/uogpay/connected-apps/",
        "/api/v1/uogpay/connected-apps/{app_id}/",
        "/api/v1/uogpay/connected-apps/{app_id}/callbacks/",
        "/api/v1/uogpay/connected-apps/{app_id}/rotate/",
        "/api/v1/uogpay/integrations/payments/",
        "/api/v1/uogpay/integrations/payments/{reference}/",
        "/api/v1/uogpay/integrations/services/",
        "/api/v1/uogpay/platform-settings/",
        "/api/v1/uogpay/platform-settings/test/",
        "/api/v1/site-context/whoswho/",
        "/api/v1/site-context/whoswho/profiles/",
        "/api/v1/site-context/whoswho/profiles/{slug}/",
        "/api/v1/site-context/whoswho/applications/",
        "/api/v1/site-context/whoswho/applications/draft/",
        "/api/v1/site-context/whoswho/applications/documents/",
        "/api/v1/site-context/whoswho/applications/submit/",
        "/api/v1/site-context/whoswho/applications/status/",
        "/api/v1/sites/{site_pk}/whoswho/",
        "/api/v1/sites/{site_pk}/whoswho/{profile_id}/",
        "/api/v1/sites/{site_pk}/whoswho/{profile_id}/documents/{document_id}/file/",
        "/api/v1/sites/{site_pk}/whoswho/{profile_id}/{action}/",
        "/api/v1/assistant/agents/",
        "/api/v1/assistant/agents/{agent_id}/",
        "/api/v1/assistant/agents/{agent_id}/activate/",
        "/api/v1/platform/settings/",
        "/api/v1/platform/settings/test/",
        "/api/v1/audit/events/",
        "/api/v1/audit/events/{event_id}/",
        "/api/v1/audit/access/",
        "/api/v1/audit/integrity/",
        "/api/v1/audit/export/",
        "/api/v1/sites/{site_pk}/audit/events/",
        "/api/v1/sites/{site_pk}/audit/access/",
        "/api/v1/sites/{site_pk}/audit/export/",
        "/api/v1/assistant/settings/",
        "/api/v1/site-context/assistant/appearance/",
        "/api/v1/site-context/assistant/chat/",
        "/api/v1/site-context/assistant/conversations/",
        "/api/v1/site-context/assistant/conversations/{conversation_id}/",
        "/api/v1/site-context/assistant/feedback/",
        "/api/v1/sites/{site_pk}/assistant/analytics/",
        "/api/v1/sites/{site_pk}/assistant/appearance/",
        "/api/v1/sites/{site_pk}/assistant/articles/",
        "/api/v1/sites/{site_pk}/assistant/articles/{article_id}/",
        "/api/v1/sites/{site_pk}/assistant/categories/",
        "/api/v1/sites/{site_pk}/assistant/chat/",
        "/api/v1/sites/{site_pk}/assistant/conversations/",
        "/api/v1/sites/{site_pk}/assistant/conversations/{conversation_id}/",
        "/api/v1/sites/{site_pk}/assistant/feedback/",
        "/api/v1/site-context/events/{slug}/badge/",
        "/api/v1/sites/{site_pk}/event-managers/",
        "/api/v1/sites/{site_pk}/events/starters/",
        "/api/v1/sites/{site_pk}/events/{event_id}/managers/",
        "/api/v1/sites/{site_pk}/events/{event_id}/managers/{user_id}/",
        "/api/v1/sites/{site_pk}/events/{event_id}/sessions/{session_id}/attendance/",
        "/api/v1/sites/{site_pk}/events/{event_id}/sessions/{session_id}/attendance/{registration_id}/",
    }
    # These routes prepare/preview private content; they must not accidentally
    # acquire anonymous access or expose additional write methods.
    private_methods = {
        "/api/workspace/": {"get"},
        "/api/workspace/sites/": {"get"},
        "/api/v1/sites/{site_pk}/homepage-templates/": {"get"},
        "/api/v1/sites/{site_pk}/homepage-templates/prepare/": {"post"},
        "/api/v1/sites/{site_pk}/homepage-templates/apply/": {"post"},
        "/api/v1/sites/{site_pk}/pages/authors/": {"get"},
        "/api/v1/sites/{site_pk}/posts/authors/": {"get"},
        "/api/v1/sites/{site_pk}/menus/locations/": {"get"},
        "/api/v1/sites/{site_pk}/menus/locations/{location}/draft/": {"post"},
        "/api/v1/sites/{site_pk}/menus/locations/{location}/publish/": {"post"},
        "/api/v1/sites/{site_pk}/menus/preview-navigation/": {"get"},
        "/api/v1/sites/{site_pk}/menus/targets/": {"get"},
        "/api/v1/sites/{site_pk}/menus/{id}/preview/": {"get"},
    }
    for route, methods in private_methods.items():
        assert set(paths[route]) == methods, route
        for method in methods:
            assert paths[route][method]["security"] == [{"keycloakBearer": []}], route
    prepare = paths["/api/v1/sites/{site_pk}/homepage-templates/prepare/"]["post"]
    prepare_ref = prepare["requestBody"]["content"]["application/json"]["schema"]["$ref"].rsplit("/", 1)[-1]
    prepare_input = schema["components"]["schemas"][prepare_ref]
    assert set(prepare_input["required"]) == {"template_id", "version"}
    assert {"template_id", "version"} <= set(prepare_input["properties"])
    assert set(prepare_input["properties"]) <= {"template_id", "version", "assets"}
    post_list = paths["/api/v1/sites/{site_pk}/posts/"]["get"]
    assert {
        "status", "category", "tag", "author", "created_after",
        "created_before", "published_after", "published_before",
        "search", "ordering", "page", "page_size",
    } <= {parameter["name"] for parameter in post_list["parameters"]}
    assert post_list["security"] == [{"keycloakBearer": []}]
    public_post_list = paths["/api/v1/site-context/posts/"]["get"]
    assert {} in public_post_list["security"]
    assert {"category", "tag", "locale", "page", "page_size"} <= {
        parameter["name"] for parameter in public_post_list["parameters"]
    }
    assert {"Cache-Control", "Vary", "X-Publication-Version"} <= set(
        public_post_list["responses"]["200"]["headers"]
    )
    public_detail = paths["/api/v1/site-context/posts/{post_slug}/"]["get"]
    assert {} in public_detail["security"]
    post_schemas = schema["components"]["schemas"]
    assert {"Post", "PostCategory", "PostTag"} <= set(post_schemas)
    assert {"categories", "tags", "title", "slug"} <= set(
        post_schemas["Post"]["properties"]
    )
    for route in (
        "/api/v1/sites/{site_pk}/posts/{id}/",
        "/api/v1/sites/{site_pk}/categories/{id}/",
        "/api/v1/sites/{site_pk}/tags/{id}/",
    ):
        assert {"get", "patch", "delete"} <= set(paths[route])
    assert paths["/api/me/"]["get"]["security"] == [{"keycloakBearer": []}]
    assert not paths["/api/pages/"]["get"].get("security", [])
    assert paths["/api/pages/"]["post"]["security"] == [{"keycloakBearer": []}, {"cookieAuth": []}]
    assert not paths["/api/pages/home/"]["get"].get("security", [])
    public_posts = paths["/api/v1/site-context/posts/"]["get"]
    assert {} in public_posts["security"]
    assert {"category", "tag", "locale", "page", "page_size"} <= {
        parameter["name"] for parameter in public_posts["parameters"]
    }
    assert {"Cache-Control", "Vary", "X-Publication-Version"} <= set(
        public_posts["responses"]["200"]["headers"]
    )
    assert {} in paths["/api/v1/site-context/posts/{post_slug}/"]["get"]["security"]
    public_post_schema = schema["components"]["schemas"]["PublicPostDetail"]
    assert {"content", "excerpt", "featured_media", "author", "seo", "categories", "tags"} <= set(
        public_post_schema["properties"]
    )
    assert paths["/api/v1/authorization/roles/"]["get"]["security"] == [{"keycloakBearer": []}]
    assert paths["/api/me/"]["get"]["tags"] == ["Identity"]
    page_list = paths["/api/pages/"]["get"]
    assert page_list["tags"] == ["CMS"]
    assert any(p["name"] == "page" for p in page_list["parameters"])
    home = paths["/api/pages/home/"]["get"]
    assert not any(p["name"] == "page" for p in home["parameters"])
    assert home["responses"]["200"]["content"]["application/json"]["schema"]["$ref"].endswith("/Page")
    create = paths["/api/pages/"]["post"]
    assert create["requestBody"]["required"]
    assert {"201", "400", "401", "403", "415"} <= set(create["responses"])
    assert "X-Request-ID" in create["responses"]["400"]["headers"]
    assert schema["components"]["securitySchemes"]["keycloakBearer"]["scheme"] == "bearer"
    organizations = paths["/api/v1/organizations/"]
    discovery = organizations["get"]
    assert {"400", "404"} <= set(discovery["responses"])
    assert {"search", "name", "code", "type", "parent", "status", "ordering", "page"} <= {
        parameter["name"] for parameter in discovery["parameters"]
    }
    assert organizations["post"]["tags"] == ["Organizations"]
    assert organizations["post"]["security"] == [{"keycloakBearer": []}]
    assert {"ETag", "Location"} <= set(organizations["post"]["responses"]["201"]["headers"])
    patch = paths["/api/v1/organizations/{id}/"]["patch"]
    assert {"400", "401", "403", "404", "409", "412", "428", "503"} <= set(patch["responses"])
    assert any(p["name"] == "If-Match" and p["required"] for p in patch["parameters"])
    patch_fields = schema["components"]["schemas"]["PatchedOrganizationUpdateRequest"]["properties"]
    assert not {"id", "code", "status", "created_at", "updated_at"} & set(patch_fields)
    action = paths["/api/v1/organizations/{id}/archive/"]["post"]
    assert action["requestBody"]["content"]["application/json"]["schema"]["maxProperties"] == 0
    hierarchy_paths = ["/api/v1/organizations/tree/"] + [
        f"/api/v1/organizations/{{id}}/{relation}/"
        for relation in ["children", "ancestors", "descendants", "subtree"]
    ]
    for path in hierarchy_paths:
        operation = paths[path]["get"]
        assert operation["tags"] == ["Organizations"]
        assert operation["security"] == [{"keycloakBearer": []}]
        assert "409" in operation["responses"]
        assert not any(parameter["name"] == "page" for parameter in operation["parameters"])
        assert not any(parameter["name"] in {"search", "name", "code", "type", "parent", "status", "ordering"} for parameter in operation["parameters"])
        success = operation["responses"]["200"]
        assert success["content"]["application/json"]["schema"]["$ref"].endswith("/OrganizationHierarchy")
        assert "ETag" not in success["headers"]
    sites = paths["/api/v1/sites/"]
    assert sites["get"]["security"] == [{"keycloakBearer": []}]
    assert sites["post"]["tags"] == ["Sites"]
    assert {"search", "code", "status", "organization_unit", "ordering", "page"} <= {
        parameter["name"] for parameter in sites["get"]["parameters"]
    }
    assert {"ETag", "Location"} <= set(sites["post"]["responses"]["201"]["headers"])
    site_patch = paths["/api/v1/sites/{id}/"]["patch"]
    assert {"401", "403", "409", "412", "428"} <= set(site_patch["responses"])
    assert any(parameter["name"] == "If-Match" and parameter["required"] for parameter in site_patch["parameters"])
    activate = paths["/api/v1/sites/{id}/activate/"]["post"]
    assert activate["requestBody"]["content"]["application/json"]["schema"]["maxProperties"] == 0
    assert {"412", "428"} <= set(activate["responses"])
    assert paths["/api/v1/sites/{id}/configuration/"]["patch"]["tags"] == ["Sites"]
    domains = paths["/api/v1/sites/{site_pk}/domains/"]
    assert domains["get"]["tags"] == ["Domains"]
    assert "Location" in domains["post"]["responses"]["201"]["headers"]
    primary = paths["/api/v1/sites/{site_pk}/domains/{id}/set-primary/"]["post"]
    assert primary["tags"] == ["Domains"]
    assert {"409", "412", "428"} <= set(primary["responses"])
    assert paths["/api/v1/site-templates/"]["get"]["tags"] == ["Site templates"]
    assert paths["/api/v1/modules/"]["get"]["tags"] == ["Modules"]
    assert paths["/api/v1/sites/{site_pk}/modules/"]["post"]["tags"] == ["Sites"]
    assert not any("content-roles" in path for path in paths)
    workflow = paths["/api/v1/cms/sites/{site_pk}/content/{content_id}/workflow/"]["post"]
    assert workflow["tags"] == ["CMS workflow"]
    assert workflow["security"] == [{"keycloakBearer": []}]
    workflow_input = workflow["requestBody"]["content"]["application/json"][
        "schema"
    ]["$ref"].rsplit("/", 1)[-1]
    workflow_fields = schema["components"]["schemas"][workflow_input]["properties"]
    assert set(workflow_fields) == {"action", "comment"}
    workflow_content = schema["components"]["schemas"]["WorkflowContent"]
    assert "Post" in {
        item["$ref"].rsplit("/", 1)[-1]
        for item in workflow_content["oneOf"]
    }
    revisions = paths[
        "/api/v1/cms/sites/{site_pk}/content/{content_id}/revisions/"
    ]["get"]
    assert revisions["security"] == [{"keycloakBearer": []}]
    assert "ETag" in revisions["responses"]["200"]["headers"]
    restore = paths[
        "/api/v1/cms/sites/{site_pk}/content/{content_id}/revisions/{revision_number}/restore/"
    ]["post"]
    assert restore["security"] == [{"keycloakBearer": []}]
    assert {"409", "428"} <= set(restore["responses"])
    assert "ETag" in restore["responses"]["200"]["headers"]
    assert any(
        parameter["name"] == "If-Match" and parameter["required"]
        for parameter in restore["parameters"]
    )
    assert "requestBody" not in restore
    context = paths["/api/v1/site-context/"]["get"]
    assert {} in context["security"]
    assert context["tags"] == ["Sites"]
    assert "post" not in paths["/api/v1/site-context/"]
    admin_pages = paths["/api/v1/sites/{site_pk}/pages/"]
    assert admin_pages["get"]["security"] == [{"keycloakBearer": []}]
    assert admin_pages["post"]["security"] == [{"keycloakBearer": []}]
    assert {"search", "status", "visibility", "locale", "parent", "ordering", "page", "page_size"} <= {
        parameter["name"] for parameter in admin_pages["get"]["parameters"]
    }
    page_patch = paths["/api/v1/sites/{site_pk}/pages/{id}/"]["patch"]
    assert {"409", "428"} <= set(page_patch["responses"])
    assert {"200", "409", "428"} <= set(page_patch["responses"])
    assert any(
        parameter["name"] == "If-Match" and parameter["required"]
        for parameter in page_patch["parameters"]
    )
    visual = paths["/api/v1/sites/{site_pk}/pages/{id}/visual-draft/"]
    assert set(visual) == {"get", "patch"}
    assert {"200","400","409","428"} <= set(visual["patch"]["responses"])
    assert "412" not in visual["patch"]["responses"]
    assert any(p["name"] == "If-Match" and p["required"] for p in visual["patch"]["parameters"])
    assert "ETag" in visual["get"]["responses"]["200"]["headers"]
    visual_input = visual["patch"]["requestBody"]["content"]["application/json"]["schema"]
    assert visual_input["required"] == ["visual_layout"]
    assert visual_input["properties"]["visual_layout"]["properties"]["schema_version"]["enum"] == [1]
    public_list = paths["/api/v1/site-context/pages/"]["get"]
    assert {} in public_list["security"]
    assert "site_id" not in {
        parameter["name"] for parameter in public_list["parameters"]
    }
    public_detail = paths["/api/v1/site-context/pages/{page_path}/"]["get"]
    assert {} in public_detail["security"]
    assert "308" in public_detail["responses"]
    assert {
        "ETag", "Cache-Control", "X-Publication-Version",
    } <= set(public_detail["responses"]["200"]["headers"])


@pytest.mark.parametrize("path", DOC_URLS)
def test_development_docs_are_public_and_not_cacheable(client, settings, path):
    settings.DEBUG = True
    settings.API_DOCS_ENABLED = True
    response = client.get(path)
    assert response.status_code == 200
    assert response["Cache-Control"] == "private, no-store"
    UUID(response["X-Request-ID"])
    if path != "/api/schema/":
        html = response.content.decode()
        assert f"{settings.STATIC_URL}drf_spectacular_sidecar/" in html
        assert "cdn.jsdelivr.net" not in html
        assert "unpkg.com" not in html


@pytest.mark.parametrize("path", DOC_URLS)
def test_production_docs_disabled_even_for_staff(client, settings, path):
    settings.DEBUG = False
    settings.API_DOCS_ENABLED = False
    assert client.get(path).status_code == 404


@pytest.mark.django_db
@pytest.mark.parametrize("path", DOC_URLS)
def test_enabled_production_docs_require_database_platform_assignment(client, settings, oidc, path):
    settings.DEBUG = False
    settings.API_DOCS_ENABLED = True
    assert client.get(path).status_code == 401
    assert client.get(path, **oidc.header(realm_access={"roles": ["platform-admin"]})).status_code == 403
    staff = get_user_model().objects.create_user(username="docs-staff", is_staff=True)
    from django.test import Client
    staff_client = Client()
    staff_client.force_login(staff)
    assert staff_client.get(path).status_code == 200

    client.get("/api/me/", **oidc.header())
    user = get_user_model().objects.get(username="devuser")
    from django.core.management import call_command
    from apps.authorization.models import Role, UserRoleAssignment
    call_command("seed_rbac", verbosity=0)
    UserRoleAssignment.objects.create(
        user=user, role=Role.objects.get(code="platform-administrator"),
        scope=UserRoleAssignment.Scope.PLATFORM, assigned_by=user,
    )
    assert client.get(path, **oidc.header()).status_code == 200
    assert client.get(path, **oidc.header(exp=int(time.time()) - 60)).status_code == 401
    settings.API_DOCS_ENABLED = False
    assert client.get(path, **oidc.header()).status_code == 404


@pytest.mark.django_db
def test_session_can_open_staff_docs_but_cannot_bypass_bearer_api_permissions(client, settings):
    settings.DEBUG = False
    settings.API_DOCS_ENABLED = True
    user = get_user_model().objects.create_user(username="docs-staff", is_staff=True)
    client.force_login(user)
    assert client.get("/api/docs/").status_code == 200  # docs retain the staff-only operational gate
    assert client.get("/api/me/").status_code == 401
    assert client.get("/api/admin/overview/").status_code == 401


@pytest.mark.django_db
def test_validation_and_auth_errors_match_envelope_and_request_id(client, oidc):
    client.get("/api/me/", **oidc.header())
    user = get_user_model().objects.get(username="devuser")
    from django.core.management import call_command
    from apps.authorization.models import Role, UserRoleAssignment
    call_command("seed_rbac", verbosity=0)
    UserRoleAssignment.objects.create(
        user=user, role=Role.objects.get(code="platform-administrator"),
        scope=UserRoleAssignment.Scope.PLATFORM, assigned_by=user,
    )
    request_id = str(uuid4())
    response = client.post(
        "/api/pages/", {}, content_type="application/json",
        HTTP_X_REQUEST_ID=request_id, **oidc.header(),
    )
    assert response.status_code == 400
    assert response["X-Request-ID"] == request_id
    body = response.json()
    assert body["request_id"] == request_id
    assert body["error"]["code"] == "validation_error"
    assert "title" in body["error"]["details"]
    unauthenticated = client.get("/api/me/", HTTP_X_REQUEST_ID="untrusted-invalid-id")
    assert unauthenticated.status_code == 401
    assert unauthenticated["WWW-Authenticate"].startswith("Bearer")
    assert unauthenticated.json()["request_id"] == unauthenticated["X-Request-ID"]
    UUID(unauthenticated["X-Request-ID"])
