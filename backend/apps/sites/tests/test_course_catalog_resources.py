from types import SimpleNamespace
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from django.db import connection, transaction
from django.utils import timezone
from rest_framework.test import APIClient

from apps.cms.models import Document
from apps.cms.tests.support import transition_with_site_role
from apps.media.models import MediaAsset, MediaProcessing
from apps.media.services import _media_write_session
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.models import Site
from apps.sites.models.course_catalog import (
    CatalogRecordStatus,
    CourseCatalogCourse,
    CourseCatalogCourseResource,
    CourseCatalogProgram,
    CourseCatalogProgramResource,
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def resource_api_context(monkeypatch):
    organization_type, _ = OrganizationType.objects.get_or_create(
        code="UNIVERSITY", defaults={"name": "University"},
    )
    organization = OrganizationUnit.objects.create(
        code=f"RESOURCE_ORG_{uuid4().hex[:8].upper()}",
        name="Resource University",
        organization_type=organization_type,
    )
    site = Site.objects.create(
        code=f"RESOURCE_SITE_{uuid4().hex[:8].upper()}",
        name="Resource Site",
        organization_unit=organization,
    )
    program = CourseCatalogProgram.objects.create(
        site=site,
        organization_unit=organization,
        code=f"RES{uuid4().hex[:6].upper()}",
        slug=f"resource-program-{uuid4().hex[:8]}",
        title="Resource Program",
        academic_level="UNDERGRADUATE",
    )
    course = CourseCatalogCourse.objects.create(
        site=site,
        organization_unit=organization,
        code=f"CRS{uuid4().hex[:6].upper()}",
        slug=f"resource-course-{uuid4().hex[:8]}",
        title="Resource Course",
    )
    user = get_user_model().objects.create_user(username=f"resource-admin-{uuid4().hex[:8]}")

    from apps.sites.api import course_catalog_resources as resource_api
    from apps.sites import course_catalog_resources as resource_domain
    monkeypatch.setattr(resource_api, "_catalog_site", lambda request, site_pk: site)
    monkeypatch.setattr(resource_api, "_authorized_program_org_ids", lambda request, scoped_site: {organization.pk})
    monkeypatch.setattr(resource_domain, "module_is_available", lambda site_id, code: True)

    def validate_file(reference, site_id, **kwargs):
        return SimpleNamespace(
            site_id=site_id,
            status="READY",
            deleted_at=None,
            detected_mime="application/pdf",
            processing=SimpleNamespace(state="READY"),
            storage_reference=f"platform-documents:sites/{site_id}/assets/resource.pdf",
            original_filename="resource.pdf",
            byte_count=256,
        )
    monkeypatch.setattr(resource_domain, "validate_document_file", validate_file)
    events = []
    monkeypatch.setattr(resource_domain, "record_event", lambda **kwargs: events.append(kwargs))
    client = APIClient()
    client.force_authenticate(user)
    return {
        "client": client,
        "site": site,
        "organization": organization,
        "program": program,
        "course": course,
        "user": user,
        "events": events,
        "resource_api": resource_api,
        "resource_domain": resource_domain,
    }


def create_document(site, actor, *, title="Academic PDF"):
    from hashlib import sha256

    reference = f"platform-documents:sites/{site.pk}/assets/{uuid4()}"
    with transaction.atomic(), _media_write_session(actor, site.pk):
        asset = MediaAsset.objects.create(
            site=site,
            storage_reference=reference,
            original_filename=f"{title}.pdf",
            detected_mime="application/pdf",
            byte_count=256,
            checksum=sha256(reference.encode()).hexdigest(),
            status=MediaAsset.Status.PENDING,
            created_by=actor,
            updated_by=actor,
        )
        processing = MediaProcessing.objects.create(asset=asset, state="QUEUED")
        with connection.cursor() as cursor:
            cursor.execute("SET LOCAL media.processing = 'on'")
        processing.state = "READY"
        processing.save(update_fields=("state",))
        asset.status = MediaAsset.Status.READY
        asset.save(update_fields=("status",))
    return Document.objects.create(
        site=site,
        title=title,
        slug=f"academic-{uuid4().hex[:10]}",
        file_reference=f"sites/{site.pk}/assets/{asset.pk}",
        created_by=actor,
        updated_by=actor,
    )


def test_admin_can_associate_program_and_course_documents_and_detach_by_reference(resource_api_context):
    context = resource_api_context
    client, site = context["client"], context["site"]
    program, course = context["program"], context["course"]
    document = create_document(site, context["user"])
    second_document = create_document(site, context["user"], title="Second Academic PDF")

    program_url = f"/api/v1/sites/{site.pk}/course-catalog/programs/{program.pk}/resources/"
    course_url = f"/api/v1/sites/{site.pk}/course-catalog/courses/{course.pk}/resources/"
    program_resource = client.post(program_url, {
        "document_id": str(document.pk),
        "title": "Program brochure",
        "resource_type": "BROCHURE",
        "visibility": "PUBLIC",
    }, format="json")
    assert program_resource.status_code == 201, program_resource.content
    course_resource = client.post(course_url, {
        "document_id": str(document.pk),
        "title": "Course syllabus",
        "resource_type": "SYLLABUS",
        "visibility": "RESTRICTED",
    }, format="json")
    assert course_resource.status_code == 201, course_resource.content
    second_resource = client.post(program_url, {
        "document_id": str(second_document.pk),
        "title": "Outline",
        "resource_type": "COURSE_OUTLINE",
        "visibility": "RESTRICTED",
    }, format="json")
    assert second_resource.status_code == 201, second_resource.content

    updated = client.patch(
        f"{program_url}{program_resource.json()['id']}/",
        {"description": "Approved public brochure"},
        format="json",
    )
    assert updated.status_code == 200, updated.content
    assert updated.json()["description"] == "Approved public brochure"

    reordered = client.post(
        f"{program_url}reorder/",
        {"resource_ids": [second_resource.json()["id"], program_resource.json()["id"]]},
        format="json",
    )
    assert reordered.status_code == 200, reordered.content
    assert [row["id"] for row in reordered.json()["results"]] == [
        second_resource.json()["id"],
        program_resource.json()["id"],
    ]

    detached = client.delete(f"{program_url}{program_resource.json()['id']}/")
    assert detached.status_code == 204
    assert Document.objects.filter(pk=document.pk).exists()
    assert CourseCatalogProgramResource.objects.filter(document=document, program=program).count() == 0
    assert CourseCatalogCourseResource.objects.filter(document=document, course=course).exists()
    assert any(event["action"] == "COURSE_CATALOG_RESOURCE_ATTACHED" for event in context["events"])
    assert any(event["action"] == "COURSE_CATALOG_RESOURCE_UPDATED" for event in context["events"])
    assert any(event["action"] == "COURSE_CATALOG_RESOURCE_REORDERED" for event in context["events"])
    assert any(event["action"] == "COURSE_CATALOG_RESOURCE_DETACHED" for event in context["events"])


def test_cross_site_document_association_requires_explicit_sharing_authorization(resource_api_context, monkeypatch):
    context = resource_api_context
    other_site = Site.objects.create(
        code=f"RESOURCE_OTHER_{uuid4().hex[:8].upper()}",
        name="Other Resource Site",
        organization_unit=context["organization"],
    )
    document = create_document(other_site, context["user"], title="Shared resource")
    from apps.sites import course_catalog_resources as resource_domain
    monkeypatch.setattr(resource_domain, "record_decision", lambda **kwargs: None)
    monkeypatch.setattr(resource_domain, "actor_can_attach_cross_site_document", lambda *args, **kwargs: False)

    url = f"/api/v1/sites/{context['site'].pk}/course-catalog/programs/{context['program'].pk}/resources/"
    denied = context["client"].post(url, {
        "document_id": str(document.pk),
        "resource_type": "ACADEMIC_RESOURCE",
        "visibility": "PUBLIC",
    }, format="json")
    assert denied.status_code == 403

    monkeypatch.setattr(resource_domain, "actor_can_attach_cross_site_document", lambda *args, **kwargs: True)
    allowed = context["client"].post(url, {
        "document_id": str(document.pk),
        "resource_type": "ACADEMIC_RESOURCE",
        "visibility": "PUBLIC",
    }, format="json")
    assert allowed.status_code == 201, allowed.content
    assert allowed.json()["document_site_id"] == other_site.pk


def test_draft_document_associations_are_hidden_from_public_catalog_and_file_route(resource_api_context, monkeypatch):
    context = resource_api_context
    site, program = context["site"], context["program"]
    program.status = CatalogRecordStatus.PUBLISHED
    program.save(update_fields=("status",))
    document = create_document(site, context["user"])
    resource = CourseCatalogProgramResource.objects.create(
        site=site,
        program=program,
        document=document,
        title="Draft curriculum",
        resource_type="CURRICULUM",
        visibility="PUBLIC",
    )
    from apps.sites import course_catalog_resources as resource_domain
    monkeypatch.setattr(resource_domain, "public_catalog_settings_payload", lambda scoped_site: {
        "allow_program_without_current_curriculum": True,
        "permitted_academic_levels": ["UNDERGRADUATE"],
    })

    from apps.sites.api.course_catalog import PublicCourseCatalogProgramSerializer
    payload = PublicCourseCatalogProgramSerializer(program).data
    assert "resources" not in payload
    response = APIClient().get(
        f"/api/v1/sites/public/{site.pk}/course-catalog/resources/{resource.pk}/file/",
    )
    assert response.status_code == 404
    assert str(document.pk) not in response.content.decode("utf-8", errors="ignore")


def test_login_required_public_document_uses_document_access_policy(resource_api_context, monkeypatch):
    context = resource_api_context
    site, program = context["site"], context["program"]
    program.status = CatalogRecordStatus.PUBLISHED
    program.save(update_fields=("status",))
    document = create_document(site, context["user"])
    document.visibility = "PUBLIC"
    document.visible_to_public = True
    document.require_login_to_download = True
    document.save(update_fields=("visibility", "visible_to_public", "require_login_to_download"))
    transition_with_site_role(document, "submit", context["user"])
    reviewer = get_user_model().objects.create_user(username=f"resource-reviewer-{uuid4().hex[:8]}")
    transition_with_site_role(document, "approve", reviewer)
    publisher = get_user_model().objects.create_user(username=f"resource-publisher-{uuid4().hex[:8]}")
    transition_with_site_role(document, "publish", publisher)
    document.refresh_from_db()
    resource = CourseCatalogProgramResource.objects.create(
        site=site,
        program=program,
        document=document,
        title="Login-required resource",
        resource_type="ACADEMIC_RESOURCE",
        visibility="PUBLIC",
    )
    from apps.sites import course_catalog_resources as resource_domain
    monkeypatch.setattr(resource_domain, "public_catalog_settings_payload", lambda scoped_site: {
        "allow_program_without_current_curriculum": True,
        "permitted_academic_levels": ["UNDERGRADUATE"],
    })
    monkeypatch.setattr("apps.cms.services.document_access.module_is_available", lambda site_id, code: True)

    response = APIClient().get(
        f"/api/v1/sites/public/{site.pk}/course-catalog/resources/{resource.pk}/file/",
    )
    assert response.status_code == 401


def test_public_catalog_exposes_only_eligible_resources_with_stable_urls(resource_api_context, monkeypatch):
    context = resource_api_context
    site, program = context["site"], context["program"]
    program.status = CatalogRecordStatus.PUBLISHED
    program.save(update_fields=("status",))
    document = create_document(site, context["user"])
    document.visibility = "PUBLIC"
    document.visible_to_public = True
    document.save(update_fields=("visibility", "visible_to_public"))
    transition_with_site_role(document, "submit", context["user"])
    reviewer = get_user_model().objects.create_user(username=f"resource-reviewer-{uuid4().hex[:8]}")
    transition_with_site_role(document, "approve", reviewer)
    publisher = get_user_model().objects.create_user(username=f"resource-publisher-{uuid4().hex[:8]}")
    transition_with_site_role(document, "publish", publisher)
    resource = CourseCatalogProgramResource.objects.create(
        site=site,
        program=program,
        document=document,
        title="Public curriculum",
        resource_type="CURRICULUM",
        visibility="PUBLIC",
    )
    from apps.sites import course_catalog_resources as resource_domain
    monkeypatch.setattr(resource_domain, "public_catalog_settings_payload", lambda scoped_site: {
        "allow_program_without_current_curriculum": True,
        "permitted_academic_levels": ["UNDERGRADUATE"],
    })

    from apps.sites.api.course_catalog import PublicCourseCatalogProgramSerializer
    payload = PublicCourseCatalogProgramSerializer(program).data
    [public_resource] = payload["resources"]
    expected_file_url = (
        f"/api/v1/sites/public/{site.pk}/course-catalog/resources/{resource.pk}/file/"
    )
    assert public_resource["id"] == str(resource.pk)
    assert public_resource["download_url"] == expected_file_url
    assert public_resource["preview_url"] == f"{expected_file_url}?inline=1"
    assert public_resource["file_type"] == "application/pdf"
    assert public_resource["visibility"] == "PUBLIC"


def test_archived_document_reference_is_unavailable_and_not_public(resource_api_context, monkeypatch):
    context = resource_api_context
    site, program = context["site"], context["program"]
    program.status = CatalogRecordStatus.PUBLISHED
    program.save(update_fields=("status",))
    document = create_document(site, context["user"])
    transition_with_site_role(document, "submit", context["user"])
    reviewer = get_user_model().objects.create_user(username=f"resource-reviewer-{uuid4().hex[:8]}")
    transition_with_site_role(document, "approve", reviewer)
    publisher = get_user_model().objects.create_user(username=f"resource-publisher-{uuid4().hex[:8]}")
    transition_with_site_role(document, "archive", publisher)
    document.refresh_from_db()
    resource = CourseCatalogProgramResource.objects.create(
        site=site,
        program=program,
        document=document,
        title="Archived curriculum",
        resource_type="CURRICULUM",
        visibility="PUBLIC",
    )
    from apps.sites import course_catalog_resources as resource_domain
    monkeypatch.setattr(resource_domain, "public_catalog_settings_payload", lambda scoped_site: {
        "allow_program_without_current_curriculum": True,
        "permitted_academic_levels": ["UNDERGRADUATE"],
    })

    admin_row = resource_domain.serialize_admin_resource(resource, actor=context["user"])
    assert admin_row["effective_visibility"] == "UNAVAILABLE"
    assert admin_row["available"] is False
    public_response = APIClient().get(
        f"/api/v1/sites/public/{site.pk}/course-catalog/resources/{resource.pk}/file/",
    )
    assert public_response.status_code == 404
    from apps.sites.api.course_catalog import PublicCourseCatalogProgramSerializer
    assert "resources" not in PublicCourseCatalogProgramSerializer(program).data


def test_restricted_document_direct_resource_url_does_not_disclose_file(resource_api_context, monkeypatch):
    context = resource_api_context
    site, program = context["site"], context["program"]
    program.status = CatalogRecordStatus.PUBLISHED
    program.save(update_fields=("status",))
    document = create_document(site, context["user"])
    document.visibility = "HIDDEN"
    document.visible_to_public = False
    document.save(update_fields=("visibility", "visible_to_public"))
    transition_with_site_role(document, "submit", context["user"])
    reviewer = get_user_model().objects.create_user(username=f"resource-reviewer-{uuid4().hex[:8]}")
    transition_with_site_role(document, "approve", reviewer)
    publisher = get_user_model().objects.create_user(username=f"resource-publisher-{uuid4().hex[:8]}")
    transition_with_site_role(document, "publish", publisher)
    resource = CourseCatalogProgramResource.objects.create(
        site=site,
        program=program,
        document=document,
        title="Restricted file",
        resource_type="ACADEMIC_RESOURCE",
        visibility="PUBLIC",
    )
    from apps.sites import course_catalog_resources as resource_domain
    monkeypatch.setattr(resource_domain, "public_catalog_settings_payload", lambda scoped_site: {
        "allow_program_without_current_curriculum": True,
        "permitted_academic_levels": ["UNDERGRADUATE"],
    })

    response = APIClient().get(
        f"/api/v1/sites/public/{site.pk}/course-catalog/resources/{resource.pk}/file/",
    )
    assert response.status_code == 404
    assert str(document.pk) not in response.content.decode("utf-8", errors="ignore")


def test_resource_api_enforces_catalog_record_organization_scope(resource_api_context, monkeypatch):
    context = resource_api_context
    monkeypatch.setattr(
        context["resource_api"],
        "_authorized_program_org_ids",
        lambda request, site: set(),
    )
    response = context["client"].get(
        f"/api/v1/sites/{context['site'].pk}/course-catalog/programs/{context['program'].pk}/resources/",
    )
    assert response.status_code == 403


def test_available_documents_are_site_scoped_and_resource_inputs_are_strict(resource_api_context):
    context = resource_api_context
    site = context["site"]
    document = create_document(site, context["user"])
    url = f"/api/v1/sites/{site.pk}/course-catalog/available-documents/"
    response = context["client"].get(url)
    assert response.status_code == 200, response.content
    assert [item["id"] for item in response.json()["results"]] == [str(document.pk)]
    invalid = context["client"].post(
        f"/api/v1/sites/{site.pk}/course-catalog/programs/{context['program'].pk}/resources/",
        {"document_id": str(document.pk), "unexpected": True},
        format="json",
    )
    assert invalid.status_code == 400
