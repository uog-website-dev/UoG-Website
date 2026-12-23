import json
import pytest
from django.core.exceptions import ValidationError
from django.core.exceptions import PermissionDenied
from django.contrib.auth import get_user_model

from apps.authorization.models import Role, RolePermission, Permission, UserRoleAssignment
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.course_catalog import (
    validate_course_catalog_settings,
    resolve_catalog_scope,
    save_course_catalog_settings,
)
from apps.sites.models import Module, Site, SiteModule
from apps.sites.models.course_catalog import CourseCatalogProgram, CatalogRecordStatus
from apps.sites.models.course_catalog import CourseCatalogProgramRedirect
from apps.sites.models.course_catalog import (
    CourseCatalogCourse,
    CourseCatalogCurriculumAssignment,
    CourseCatalogCourseRelationship,
    CourseCatalogCurriculumVersion,
)
from apps.authorization.models import AuthorizationAuditEvent
from apps.authorization.services import record_decision
from rest_framework.test import APIClient

pytestmark = pytest.mark.django_db


@pytest.fixture
def hierarchy():
    university_type, _ = OrganizationType.objects.get_or_create(code="UNIVERSITY", defaults={"name": "University"})
    college_type, _ = OrganizationType.objects.get_or_create(code="COLLEGE", defaults={"name": "College"})
    root = OrganizationUnit.objects.create(code="UOG_TEST", name="University", organization_type=university_type)
    college = OrganizationUnit.objects.create(code="COLLEGE_ONE_TEST", name="College One", organization_type=college_type, parent=root)
    department = OrganizationUnit.objects.create(code="DEPARTMENT_ONE_TEST", name="Department", organization_type=college_type, parent=college)
    return root, college, department


def test_course_catalog_settings_validation():
    with pytest.raises(ValidationError) as exc:
        validate_course_catalog_settings({
            "page_size": 4,
            "permitted_academic_levels": ["UNKNOWN"],
            "public_list_path": "academics",
        })
    errors = exc.value.message_dict
    assert "page_size" in errors
    assert "permitted_academic_levels" in errors
    assert "public_list_path" in errors


def test_college_scope_includes_configured_organization_descendants(hierarchy):
    root, college, department = hierarchy
    site = Site.objects.create(code="COLLEGE_ONE", name="College One", organization_unit=college)
    scope = resolve_catalog_scope(site)
    assert scope["organization_unit_id"] == college.pk
    assert college.pk in scope["organization_ids"]
    assert department.pk in scope["organization_ids"]


def test_main_aggregate_mode_is_explicit(hierarchy):
    root, college, department = hierarchy
    main = Site.objects.create(code="MAIN_TEST", name="University Main", organization_unit=root, is_main=True)
    assert resolve_catalog_scope(main)["mode"] == "mapped_organization"


def test_site_administrator_isolation(hierarchy):
    root, college, department = hierarchy
    site_a = Site.objects.create(code="SITE_A_TEST", name="Site A", organization_unit=college)
    site_b = Site.objects.create(code="SITE_B_TEST", name="Site B", organization_unit=college)
    module = Module.objects.get(code="COURSE_CATALOG")
    SiteModule.objects.create(site=site_a, module=module, is_enabled=True)
    permission, _ = Permission.objects.get_or_create(
        code="sites.update",
        defaults={
            "name": "Update sites",
            "module": "sites",
            "resource_type": "site",
            "action": "update",
        },
    )
    role = Role.objects.create(code="catalog-admin-test", name="Catalog admin", is_system=False, is_active=True)
    RolePermission.objects.create(role=role, permission=permission)
    user = get_user_model().objects.create_user(username="catalog-admin-test", password="test-password")
    UserRoleAssignment.objects.create(
        user=user, role=role, scope=UserRoleAssignment.Scope.SITE,
        organization=college, site=site_a,
    )
    with pytest.raises(PermissionDenied):
        save_course_catalog_settings(
            site_b.pk,
            {"page_size": 25},
            actor=user,
            expected='"site-course-catalog-1-v0"',
        )


def test_program_required_fields_and_code_validation(hierarchy):
    root, college, department = hierarchy
    site = Site.objects.create(code="PROGRAM_TEST", name="Program Test", organization_unit=college)
    program = CourseCatalogProgram(
        site=site,
        organization_unit=college,
        code="INVALID code",
        slug="invalid-code",
        title="",
        academic_level="",
    )
    with pytest.raises(ValidationError) as exc:
        program.full_clean(exclude={"created_by", "updated_by"})
    assert "code" in exc.value.message_dict
    assert "title" in exc.value.message_dict
    assert "academic_level" in exc.value.message_dict


def test_program_duplicate_code_and_archive_retention(hierarchy):
    root, college, department = hierarchy
    site = Site.objects.create(code="PROGRAM_DUP_TEST", name="Program Duplicate", organization_unit=college)
    first = CourseCatalogProgram.objects.create(
        site=site, organization_unit=college, code="CS101",
        slug="computer-science", title="Computer Science", academic_level="UNDERGRADUATE",
    )
    second = CourseCatalogProgram(
        site=site, organization_unit=college, code="CS101",
        slug="computer-science-2", title="Computer Science 2", academic_level="UNDERGRADUATE",
    )
    with pytest.raises(ValidationError):
        second.full_clean()
    first.status = CatalogRecordStatus.ARCHIVED
    first.save(update_fields=["status"])
    first.refresh_from_db()
    assert first.status == CatalogRecordStatus.ARCHIVED
    assert CourseCatalogProgram.objects.filter(pk=first.pk).exists()


def test_program_slug_redirect_preserves_canonical_old_slug(hierarchy):
    root, college, department = hierarchy
    site = Site.objects.create(code="PROGRAM_REDIRECT_TEST", name="Program Redirect", organization_unit=college)
    program = CourseCatalogProgram.objects.create(
        site=site, organization_unit=college, code="REDIRECT101",
        slug="old-program", title="Redirect Program", academic_level="UNDERGRADUATE",
        status=CatalogRecordStatus.PUBLISHED,
    )
    redirect = CourseCatalogProgramRedirect.objects.create(
        site=site, program=program, old_slug="old-program", new_slug="new-program",
    )
    program.slug = "new-program"
    program.canonical_url = "/academics/programs/new-program"
    program.save(update_fields=["slug", "canonical_url"])
    assert redirect.old_slug == "old-program"
    assert redirect.program_id == program.pk


def test_program_academic_information_sanitizes_html(hierarchy):
    root, college, department = hierarchy
    site = Site.objects.create(code="PROGRAM_INFO_TEST", name="Program Info", organization_unit=college)
    program = CourseCatalogProgram(
        site=site, organization_unit=college, code="INFO101",
        slug="program-info", title="Program Info", academic_level="UNDERGRADUATE",
        overview='<p>Safe</p><script>alert("xss")</script>',
        learning_outcomes=[
            {"id": "2", "text": "<strong>Analyze</strong><script>bad()</script>", "order": 3},
        ],
    )
    program.full_clean(exclude={"created_by", "updated_by"})
    assert "<script" not in program.overview.lower()
    assert "bad" not in program.learning_outcomes[0]["text"].lower()
    assert program.learning_outcomes[0]["order"] == 0


def test_program_external_references_require_http_https(hierarchy):
    root, college, department = hierarchy
    site = Site.objects.create(code="PROGRAM_LINK_TEST", name="Program Links", organization_unit=college)
    program = CourseCatalogProgram(
        site=site, organization_unit=college, code="LINK101",
        slug="program-links", title="Program Links", academic_level="UNDERGRADUATE",
        external_references=[{"label": "Unsafe", "url": "javascript:alert(1)"}],
    )
    with pytest.raises(ValidationError) as exc:
        program.full_clean(exclude={"created_by", "updated_by"})
    assert "external_references" in exc.value.message_dict


def test_public_program_serializer_hides_empty_sections(hierarchy):
    root, college, department = hierarchy
    site = Site.objects.create(code="PUBLIC_INFO_TEST", name="Public Info", organization_unit=college)
    program = CourseCatalogProgram.objects.create(
        site=site, organization_unit=college, code="PUBLIC101",
        slug="public-info", title="Public Info", academic_level="UNDERGRADUATE",
        status=CatalogRecordStatus.PUBLISHED,
        overview="", objectives="", learning_outcomes=[],
    )
    from apps.sites.api.course_catalog import PublicCourseCatalogProgramSerializer
    data = PublicCourseCatalogProgramSerializer(program).data
    assert "overview" not in data
    assert "objectives" not in data
    assert "learning_outcomes" not in data


def test_unauthorized_academic_edit_scope_is_audited(hierarchy):
    root, college, department = hierarchy
    site = Site.objects.create(code="AUDIT_SCOPE_TEST", name="Audit Scope", organization_unit=college)
    user = get_user_model().objects.create_user(username="catalog-audit-test", password="test-password")
    record_decision(
        user=user,
        action="COURSE_CATALOG_PROGRAM_SCOPE_DENIED",
        outcome="DENY",
        permission_code="sites.update",
        resource_type="sites.course_catalog_program",
        resource_id="999",
        organization_id=root.pk,
        site_id=site.pk,
    )
    event = AuthorizationAuditEvent.objects.filter(
        action="COURSE_CATALOG_PROGRAM_SCOPE_DENIED",
        outcome="DENY",
    ).latest("created_at")
    assert event.resource_id == "999"
    assert event.site_id == str(site.pk)


def test_canonical_course_validation_and_duplicate_code(hierarchy):
    root, college, department = hierarchy
    site = Site.objects.create(code="CANONICAL_TEST", name="Canonical", organization_unit=college)
    first = CourseCatalogCourse.objects.create(
        site=site, organization_unit=college, code="CS101",
        slug="computer-science-101", title="Computer Science I",
    )
    duplicate = CourseCatalogCourse(
        site=site, organization_unit=college, code="CS101",
        slug="computer-science-one", title="Distinct long title",
    )
    with pytest.raises(ValidationError):
        duplicate.full_clean(exclude={"created_by", "updated_by"})
    assert first.pk


def test_course_shared_by_multiple_programs_keeps_one_canonical_row(hierarchy):
    root, college, department = hierarchy
    site = Site.objects.create(code="SHARED_COURSE_TEST", name="Shared", organization_unit=college)
    course = CourseCatalogCourse.objects.create(
        site=site, organization_unit=college, code="SHARED101",
        slug="shared-course", title="Shared Course",
    )
    program_a = CourseCatalogProgram.objects.create(
        site=site, organization_unit=college, code="PROGA",
        slug="program-a", title="Program A", academic_level="UNDERGRADUATE",
    )
    program_b = CourseCatalogProgram.objects.create(
        site=site, organization_unit=college, code="PROGB",
        slug="program-b", title="Program B", academic_level="UNDERGRADUATE",
    )
    CourseCatalogCurriculumAssignment.objects.create(
        site=site, program=program_a, course=course, ects=6,
        classification="CORE", semester=1,
    )
    CourseCatalogCurriculumAssignment.objects.create(
        site=site, program=program_b, course=course, ects=5,
        classification="ELECTIVE", semester=2,
    )
    assert CourseCatalogCourse.objects.filter(pk=course.pk).count() == 1
    assert course.program_assignments.count() == 2
    assert not hasattr(course, "ects")
    assert not hasattr(course, "classification")


def test_archived_course_preserves_curriculum_assignment(hierarchy):
    root, college, department = hierarchy
    site = Site.objects.create(code="ARCHIVE_COURSE_TEST", name="Archive Course", organization_unit=college)
    course = CourseCatalogCourse.objects.create(
        site=site, organization_unit=college, code="HIST101",
        slug="historical-course", title="Historical Course",
    )
    program = CourseCatalogProgram.objects.create(
        site=site, organization_unit=college, code="HISTPROG",
        slug="historical-program", title="Historical Program", academic_level="UNDERGRADUATE",
    )
    assignment = CourseCatalogCurriculumAssignment.objects.create(
        site=site, program=program, course=course, ects=6,
        classification="CORE", semester=1,
    )
    course.status = CatalogRecordStatus.ARCHIVED
    course.save(update_fields=["status"])
    assignment.refresh_from_db()
    assert assignment.course_id == course.pk
    assert CourseCatalogCurriculumAssignment.objects.filter(pk=assignment.pk).exists()


def test_course_outcomes_and_contact_hours_validation(hierarchy):
    root, college, department = hierarchy
    site = Site.objects.create(code="COURSE_INFO_TEST", name="Course Info", organization_unit=college)
    course = CourseCatalogCourse(
        site=site, organization_unit=college, code="INFO201",
        slug="course-info", title="Course Info",
        syllabus='<p>Safe syllabus</p><script>alert("xss")</script>',
        learning_outcomes=[{"id": "2", "text": "<strong>Analyze</strong><script>bad()</script>", "order": 9}],
        contact_hours={"lecture": 3, "lab": 2, "tutorial": 0, "practical": 0, "other": 0},
    )
    course.full_clean(exclude={"created_by", "updated_by"})
    assert "<script" not in course.syllabus.lower()
    assert "bad" not in course.learning_outcomes[0]["text"].lower()
    assert course.learning_outcomes[0]["order"] == 0

    course.contact_hours["lab"] = -1
    with pytest.raises(ValidationError) as exc:
        course.full_clean(exclude={"created_by", "updated_by"})
    assert "contact_hours" in exc.value.message_dict


def test_course_relationship_self_duplicate_and_cycle(hierarchy):
    root, college, department = hierarchy
    site = Site.objects.create(code="COURSE_DEP_TEST", name="Course Dependencies", organization_unit=college)
    course_a = CourseCatalogCourse.objects.create(
        site=site, organization_unit=college, code="DEP101",
        slug="dep-101", title="Dependency 101",
    )
    course_b = CourseCatalogCourse.objects.create(
        site=site, organization_unit=college, code="DEP102",
        slug="dep-102", title="Dependency 102",
    )
    with pytest.raises(ValidationError):
        CourseCatalogCourseRelationship(
            course=course_a, related_course=course_a,
            kind=CourseCatalogCourseRelationship.Kind.PREREQUISITE,
        ).full_clean(exclude={"created_by", "updated_by"})
    relationship = CourseCatalogCourseRelationship(
        course=course_a, related_course=course_b,
        kind=CourseCatalogCourseRelationship.Kind.PREREQUISITE,
    )
    relationship.full_clean(exclude={"created_by", "updated_by"})
    relationship.save()
    with pytest.raises(ValidationError):
        CourseCatalogCourseRelationship(
            course=course_a, related_course=course_b,
            kind=CourseCatalogCourseRelationship.Kind.PREREQUISITE,
        ).full_clean(exclude={"created_by", "updated_by"})
    with pytest.raises(ValidationError):
        CourseCatalogCourseRelationship(
            course=course_b, related_course=course_a,
            kind=CourseCatalogCourseRelationship.Kind.PREREQUISITE,
        ).full_clean(exclude={"created_by", "updated_by"})


def test_archived_prerequisite_remains_linked(hierarchy):
    root, college, department = hierarchy
    site = Site.objects.create(code="COURSE_ARCHIVED_DEP_TEST", name="Archived Dependency", organization_unit=college)
    prerequisite = CourseCatalogCourse.objects.create(
        site=site, organization_unit=college, code="OLD101",
        slug="old-101", title="Old Course", status=CatalogRecordStatus.ARCHIVED,
    )
    course = CourseCatalogCourse.objects.create(
        site=site, organization_unit=college, code="NEW101",
        slug="new-101", title="New Course",
    )
    relationship = CourseCatalogCourseRelationship.objects.create(
        course=course,
        related_course=prerequisite,
        kind=CourseCatalogCourseRelationship.Kind.PREREQUISITE,
        notes="Required historically",
    )
    assert relationship.related_course.status == CatalogRecordStatus.ARCHIVED


def test_assignment_mult_program_ects_and_classification_isolation(hierarchy):
    root, college, department = hierarchy
    site = Site.objects.create(code="ASSIGN_TEST", name="Assignments", organization_unit=college)
    course = CourseCatalogCourse.objects.create(
        site=site, organization_unit=college, code="SHARE201",
        slug="shared-201", title="Shared 201", status=CatalogRecordStatus.PUBLISHED,
    )
    program_a = CourseCatalogProgram.objects.create(
        site=site, organization_unit=college, code="ASSIGNPA",
        slug="assign-pa", title="Assignment A", academic_level="UNDERGRADUATE",
    )
    program_b = CourseCatalogProgram.objects.create(
        site=site, organization_unit=college, code="ASSIGNPB",
        slug="assign-pb", title="Assignment B", academic_level="UNDERGRADUATE",
    )
    assignment_a = CourseCatalogCurriculumAssignment.objects.create(
        site=site, program=program_a, course=course,
        curriculum_version=1, semester=1, ects="6.50",
        classification="CORE",
    )
    assignment_b = CourseCatalogCurriculumAssignment.objects.create(
        site=site, program=program_b, course=course,
        curriculum_version=1, semester=2, ects="3.25",
        classification="ELECTIVE",
    )
    assignment_a.ects = "7.00"
    assignment_a.save()
    assignment_b.refresh_from_db()
    assert str(assignment_a.ects) == "7.00"
    assert str(assignment_b.ects) == "3.25"
    assert assignment_a.classification == "CORE"
    assert assignment_b.classification == "ELECTIVE"
    assert CourseCatalogCourse.objects.filter(pk=course.pk).count() == 1


def test_assignment_duplicate_published_and_invalid_ects(hierarchy):
    root, college, department = hierarchy
    site = Site.objects.create(code="ASSIGN_VALIDATE_TEST", name="Assignment Validation", organization_unit=college)
    course = CourseCatalogCourse.objects.create(
        site=site, organization_unit=college, code="VALID201",
        slug="valid-201", title="Valid 201", status=CatalogRecordStatus.PUBLISHED,
    )
    program = CourseCatalogProgram.objects.create(
        site=site, organization_unit=college, code="VALIDPA",
        slug="valid-pa", title="Valid Program", academic_level="UNDERGRADUATE",
    )
    assignment = CourseCatalogCurriculumAssignment(
        site=site, program=program, course=course,
        curriculum_version=1, semester=1, ects="6.00",
        classification="CORE",
    )
    assignment.full_clean(exclude={"created_by", "updated_by"})
    assignment.save()
    duplicate = CourseCatalogCurriculumAssignment(
        site=site, program=program, course=course,
        curriculum_version=1, semester=1, ects="9.00",
        classification="ELECTIVE",
    )
    with pytest.raises(ValidationError):
        duplicate.full_clean()

    assignment.status = CatalogRecordStatus.PUBLISHED
    assignment.save()
    assignment.ects = "7.00"
    with pytest.raises(ValidationError):
        assignment.save()

    assignment.refresh_from_db()
    invalid = CourseCatalogCurriculumAssignment(
        site=site, program=program, course=course,
        curriculum_version=1, semester=2, ects="6.333",
        classification="CORE", repeat_allowed=True,
    )
    with pytest.raises(ValidationError):
        invalid.full_clean(exclude={"created_by", "updated_by"})


def test_assignment_update_rejects_course_outside_authorized_scope(hierarchy, monkeypatch):
    from apps.sites.api import course_catalog as curriculum_api

    root, college, department = hierarchy
    site = Site.objects.create(code="ASSIGN_SCOPE_TEST", name="Assignment Scope", organization_unit=college)
    program = CourseCatalogProgram.objects.create(
        site=site, organization_unit=college, code="SCOPEDPA",
        slug="scoped-pa", title="Scoped Program", academic_level="UNDERGRADUATE",
    )
    owned_course = CourseCatalogCourse.objects.create(
        site=site, organization_unit=college, code="OWNED101",
        slug="owned-101", title="Owned Course",
    )
    other_course = CourseCatalogCourse.objects.create(
        site=site, organization_unit=department, code="OTHER101",
        slug="other-101", title="Other Course",
    )
    assignment = CourseCatalogCurriculumAssignment.objects.create(
        site=site, program=program, course=owned_course,
        curriculum_version=1, semester=1, ects="3.00",
        classification="CORE",
    )
    actor = get_user_model().objects.create_user(username="assignment-scope-editor")
    client = APIClient()
    client.force_authenticate(actor)
    monkeypatch.setattr(curriculum_api, "_catalog_site", lambda request, site_pk: site)
    monkeypatch.setattr(curriculum_api, "_authorized_program_org_ids", lambda request, scoped_site: {college.pk})
    monkeypatch.setattr(curriculum_api, "record_event", lambda **kwargs: None)

    response = client.patch(
        f"/api/v1/sites/{site.pk}/course-catalog/programs/{program.pk}/assignments/{assignment.pk}/",
        {"course": other_course.pk},
        format="json",
    )

    assert response.status_code == 403
    assignment.refresh_from_db()
    assert assignment.course_id == owned_course.pk


def test_curriculum_editor_reorders_terms_calculates_totals_and_rejects_stale_writes(hierarchy, monkeypatch):
    from apps.sites.api import course_catalog as curriculum_api

    root, college, department = hierarchy
    site = Site.objects.create(code="CURRICULUM_API_TEST", name="Curriculum API", organization_unit=college)
    program = CourseCatalogProgram.objects.create(
        site=site, organization_unit=college, code="CURRICULUM",
        slug="curriculum", title="Curriculum", academic_level="UNDERGRADUATE",
    )
    courses = [
        CourseCatalogCourse.objects.create(
            site=site, organization_unit=college, code=f"CURR{index}",
            slug=f"curr-{index}", title=f"Curriculum Course {index}",
            status=CatalogRecordStatus.PUBLISHED,
            contact_hours={"lecture": index, "practical": 1},
        )
        for index in range(1, 4)
    ]
    actor = get_user_model().objects.create_user(username="curriculum-editor")
    client = APIClient()
    client.force_authenticate(actor)
    monkeypatch.setattr(curriculum_api, "_catalog_site", lambda request, site_pk: site)
    monkeypatch.setattr(curriculum_api, "_authorized_program_org_ids", lambda request, scoped_site: {college.pk})
    monkeypatch.setattr(curriculum_api, "record_event", lambda **kwargs: None)

    collection_url = f"/api/v1/sites/{site.pk}/course-catalog/programs/{program.pk}/curriculum/"
    created = client.post(collection_url, {}, format="json")
    assert created.status_code == 201, created.content
    curriculum_id = created.json()["id"]
    detail_url = f"{collection_url}{curriculum_id}/"
    original_etag = created["ETag"]
    document = {
        "years": [
            {
                "title": "Foundation Year",
                "position": 1,
                "terms": [
                    {"title": "Autumn", "position": 1, "assignments": [
                        {"course_id": courses[0].pk, "ects": "3.25", "classification": "CORE"},
                    ]},
                    {"title": "Spring", "position": 2, "elective_groups": [{
                        "name": "A", "required_selection_count": 1,
                        "required_ects": None, "eligible_course_ids": [courses[1].pk],
                    }], "assignments": [
                        {"course_id": courses[1].pk, "ects": "4.00", "classification": "ELECTIVE", "elective_group": "A"},
                    ]},
                ],
            },
            {
                "title": "Advanced Year",
                "position": 2,
                "terms": [
                    {"title": "Trimester", "position": 1, "assignments": [
                        {"course_id": courses[2].pk, "ects": "5.00", "classification": "CORE"},
                    ]},
                ],
            },
        ],
    }
    saved = client.patch(detail_url, document, format="json", HTTP_IF_MATCH=original_etag)
    assert saved.status_code == 200, saved.content
    data = saved.json()
    assert len(data["years"][0]["terms"]) == 2
    assert len(data["years"][1]["terms"]) == 1
    assert data["total_ects"] == "12.25"
    assert data["years"][0]["total_ects"] == "7.25"
    assert data["years"][0]["terms"][1]["classification_ects"]["ELECTIVE"] == "4.00"
    assert data["years"][1]["terms"][0]["assignments"][0]["contact_hours"]["lecture"] == 3
    assert data["years"][0]["terms"][1]["assignments"][0]["local_notes"] == ""

    stale = client.patch(detail_url, document, format="json", HTTP_IF_MATCH=original_etag)
    assert stale.status_code == 412
    assert CourseCatalogCurriculumVersion.objects.get(pk=curriculum_id).revision == 2
    reordered = {
        "years": [
            {
                "title": "Foundation Year",
                "position": 1,
                "terms": [
                    {"title": "Spring", "position": 1, "assignments": []},
                    {"title": "Autumn", "position": 2, "assignments": [
                        {"course_id": courses[0].pk, "ects": "3.25", "classification": "CORE"},
                    ]},
                ],
            },
            {
                "title": "Advanced Year",
                "position": 2,
                "terms": [
                    {"title": "Trimester", "position": 1, "elective_groups": [{
                        "name": "A", "required_selection_count": 1,
                        "required_ects": None, "eligible_course_ids": [courses[1].pk],
                    }], "assignments": [
                        {"course_id": courses[1].pk, "ects": "4.00", "classification": "ELECTIVE", "elective_group": "A"},
                    ]},
                ],
            },
        ],
    }
    changed = client.patch(detail_url, reordered, format="json", HTTP_IF_MATCH=saved["ETag"])
    assert changed.status_code == 200, changed.content
    assert [term["title"] for term in changed.json()["years"][0]["terms"]] == ["Spring", "Autumn"]
    assert changed.json()["years"][1]["terms"][0]["assignments"][0]["course_id"] == courses[1].pk
    assert changed.json()["total_ects"] == "7.25"


def test_elective_credit_policy_validation_publication_and_version_isolation(hierarchy, monkeypatch):
    from apps.sites.api import course_catalog as curriculum_api

    root, college, department = hierarchy
    site = Site.objects.create(code="ELECTIVE_POLICY_TEST", name="Elective Policy", organization_unit=college)
    program = CourseCatalogProgram.objects.create(
        site=site, organization_unit=college, code="ELECTIVEPOLICY",
        slug="elective-policy", title="Elective Policy", academic_level="UNDERGRADUATE",
        status=CatalogRecordStatus.PUBLISHED,
    )
    courses = [
        CourseCatalogCourse.objects.create(
            site=site, organization_unit=college, code=f"EP{index}",
            slug=f"ep-{index}", title=f"Elective Policy Course {index}",
            status=CatalogRecordStatus.PUBLISHED,
        )
        for index in range(1, 5)
    ]
    actor = get_user_model().objects.create_user(username="elective-policy-editor")
    client = APIClient()
    client.force_authenticate(actor)
    monkeypatch.setattr(curriculum_api, "_catalog_site", lambda request, site_pk: site)
    monkeypatch.setattr(curriculum_api, "_authorized_program_org_ids", lambda request, scoped_site: {college.pk})
    audit_events = []
    monkeypatch.setattr(curriculum_api, "record_event", lambda **kwargs: audit_events.append(kwargs))
    from apps.sites.models import SiteModule, SiteCourseCatalogSettings
    SiteModule.objects.create(site=site, module=Module.objects.get(code="COURSE_CATALOG"), is_enabled=True)
    public_program_url = f"/api/v1/sites/public/{site.pk}/course-catalog/programs/{program.slug}/"
    assert client.get(public_program_url).status_code == 404
    catalog_settings = SiteCourseCatalogSettings.objects.create(
        site=site, allow_program_without_current_curriculum=True,
    )
    assert client.get(public_program_url).status_code == 200
    catalog_settings.allow_program_without_current_curriculum = False
    catalog_settings.save()

    collection_url = f"/api/v1/sites/{site.pk}/course-catalog/programs/{program.pk}/curriculum/"
    created = client.post(collection_url, {}, format="json")
    curriculum_id = created.json()["id"]
    detail_url = f"{collection_url}{curriculum_id}/"
    document = {
        "label": "Initial curriculum",
        "effective_academic_year": "2026/27",
        "target_ects": "66.00",
        "ects_tolerance": "1.00",
        "ects_mismatch_policy": "WARN",
        "years": [{
            "title": "Year 1", "position": 1, "terms": [{
                "title": "Semester 1", "position": 1,
                "elective_groups": [{
                    "name": "Humanities", "required_selection_count": 1,
                    "required_ects": "5.00",
                    "eligible_course_ids": [courses[1].pk, courses[2].pk, courses[3].pk],
                }],
                "assignments": [
                    {"course_id": courses[0].pk, "ects": "60.00", "classification": "CORE"},
                    {"course_id": courses[1].pk, "ects": "4.00", "classification": "ELECTIVE", "elective_group": "Humanities"},
                    {"course_id": courses[2].pk, "ects": "6.00", "classification": "ELECTIVE", "elective_group": "Humanities"},
                    {"course_id": courses[3].pk, "ects": "8.00", "classification": "ELECTIVE", "elective_group": "Humanities"},
                ],
            }],
        }],
    }
    saved = client.patch(detail_url, document, format="json", HTTP_IF_MATCH=created["ETag"])
    assert saved.status_code == 200, saved.content
    result = saved.json()
    assert result["core_ects"] == "60.00"
    assert result["required_elective_ects"] == "5.00"
    assert result["available_elective_ects"] == "18.00"
    assert result["required_total_ects"] == "65.00"
    assert not any(item["code"] == "program_target_mismatch" for item in result["validation_results"])

    document["target_ects"] = "68.00"
    warned = client.patch(detail_url, document, format="json", HTTP_IF_MATCH=saved["ETag"])
    assert warned.status_code == 200, warned.content
    warning = next(item for item in warned.json()["validation_results"] if item["code"] == "program_target_mismatch")
    assert warning["severity"] == "WARNING"
    assert warning["code"] == "program_target_mismatch"
    assert client.get(detail_url).json()["validation_results"] == warned.json()["validation_results"]

    publish_url = f"{detail_url}publish/"
    refused = client.post(publish_url, {}, format="json", HTTP_IF_MATCH=warned["ETag"])
    assert refused.status_code == 400
    published = client.post(
        publish_url, {"acknowledge_warnings": True}, format="json", HTTP_IF_MATCH=warned["ETag"],
    )
    assert published.status_code == 200, published.content
    assert published.json()["status"] == CatalogRecordStatus.PUBLISHED
    assert published.json()["stable_id"]
    assert published.json()["published_at"]
    assert published.json()["updated_by_id"] == actor.pk
    assert client.get(public_program_url).status_code == 200
    from apps.sites.api.course_catalog import PublicCourseCatalogProgramSerializer
    public = PublicCourseCatalogProgramSerializer(program).data["curriculum"]
    assert public["required_total_ects"] == "65.00"
    assert public["available_elective_ects"] == "18.00"
    assert public["years"][0]["terms"][0]["elective_groups"][0]["name"] == "Humanities"

    next_draft = client.post(collection_url, {
        "clone_from": curriculum_id,
        "effective_academic_year": "2027/28",
    }, format="json")
    assert next_draft.status_code == 201, next_draft.content
    assert next_draft.json()["based_on"]["stable_id"] == published.json()["stable_id"]
    assert isinstance(audit_events[-1]["after"]["created_at"], str)
    json.dumps(audit_events[-1]["after"])
    assert len(next_draft.json()["years"][0]["terms"][0]["assignments"]) == 4
    assert client.get(
        f"/api/v1/sites/public/{site.pk}/course-catalog/programs/{program.slug}/curricula/"
        f"{next_draft.json()['stable_id']}/",
    ).status_code == 404
    assert client.get(
        f"/api/v1/sites/public/{site.pk}/course-catalog/programs/{program.slug}/curricula/",
    ).json()["results"][0]["stable_id"] == published.json()["stable_id"]
    stable_url = public["url"]
    assert stable_url == f"/api/v1/sites/public/{site.pk}/course-catalog/curricula/{published.json()['stable_id']}/"
    assert client.get(stable_url).status_code == 200
    next_detail_url = f"{collection_url}{next_draft.json()['id']}/"
    changed_draft = {
        "label": "Revised curriculum",
        "effective_academic_year": "2027/28",
        "years": [{
            "title": "Year 1", "position": 1, "terms": [{
                "title": "Semester 1", "position": 1,
                "elective_groups": [{
                    "name": "Science", "required_selection_count": 1,
                    "required_ects": "3.00", "eligible_course_ids": [courses[1].pk],
                }],
                "assignments": [
                    {"course_id": courses[0].pk, "ects": "60.00", "classification": "CORE"},
                    {"course_id": courses[1].pk, "ects": "4.00", "classification": "ELECTIVE", "elective_group": "Science"},
                ],
            }],
        }],
    }
    draft_saved = client.patch(
        next_detail_url, changed_draft, format="json", HTTP_IF_MATCH=next_draft["ETag"],
    )
    assert draft_saved.status_code == 200, draft_saved.content
    original = client.get(detail_url).json()
    assert original["years"][0]["terms"][0]["elective_groups"][0]["name"] == "Humanities"
    assert original["years"][0]["terms"][0]["elective_groups"][0]["required_ects"] == "5.00"
    assert original["status"] == CatalogRecordStatus.PUBLISHED
    assert original["is_current"] is True
    assert original["effective_academic_year"] == "2026/27"
    second_published = client.post(
        f"{next_detail_url}publish/", {"acknowledge_warnings": True},
        format="json", HTTP_IF_MATCH=draft_saved["ETag"],
    )
    assert second_published.status_code == 200, second_published.content
    original = client.get(detail_url).json()
    assert original["is_current"] is False
    assert second_published.json()["is_current"] is True
    assert CourseCatalogCurriculumVersion.objects.filter(
        program=program, status=CatalogRecordStatus.PUBLISHED, is_current=True,
    ).count() == 1
    public_versions = client.get(
        f"/api/v1/sites/public/{site.pk}/course-catalog/programs/{program.slug}/curricula/",
    ).json()["results"]
    assert len(public_versions) == 2
    historical = client.get(
        f"/api/v1/sites/public/{site.pk}/course-catalog/programs/{program.slug}/curricula/"
        f"{published.json()['stable_id']}/",
    )
    assert historical.status_code == 200
    assert historical.json()["effective_academic_year"] == "2026/27"
    rollback_draft = client.post(collection_url, {
        "clone_from": curriculum_id,
        "label": "Rollback clone",
        "effective_academic_year": "2028/29",
    }, format="json")
    assert rollback_draft.status_code == 201, rollback_draft.content
    assert rollback_draft.json()["years"][0]["terms"][0]["elective_groups"][0]["name"] == "Humanities"
    rollback_publish = client.post(
        f"{collection_url}{rollback_draft.json()['id']}/publish/",
        {"acknowledge_warnings": True},
        format="json",
        HTTP_IF_MATCH=rollback_draft["ETag"],
    )
    assert rollback_publish.status_code == 200, rollback_publish.content
    assert rollback_publish.json()["based_on"]["stable_id"] == published.json()["stable_id"]
    assert rollback_publish.json()["is_current"] is True
    after_rollback = client.get(
        f"/api/v1/sites/public/{site.pk}/course-catalog/programs/{program.slug}/curricula/",
    ).json()
    assert after_rollback["current_version"] == rollback_publish.json()["stable_id"]
    assert len(after_rollback["results"]) == 3
    assert CourseCatalogCurriculumVersion.objects.filter(
        program=program, status=CatalogRecordStatus.PUBLISHED, is_current=True,
    ).count() == 1
    from django.db import IntegrityError, transaction
    with pytest.raises(IntegrityError):
        with transaction.atomic():
            CourseCatalogCurriculumVersion.objects.create(
                program=program, number=999, label="Race", effective_academic_year="2029/30",
                status=CatalogRecordStatus.PUBLISHED, is_current=True,
            )
    actions = [event["action"] for event in audit_events]
    assert "COURSE_CATALOG_CURRICULUM_VERSION_CREATED" in actions
    assert actions.count("COURSE_CATALOG_CURRICULUM_PUBLISHED") == 3
    assert actions.count("COURSE_CATALOG_CURRICULUM_SUPERSEDED") == 2
    program.slug = "elective-policy-renamed"
    program.save(update_fields=("slug",))
    assert client.get(stable_url).status_code == 200


def test_critical_curriculum_validation_blocks_publication(hierarchy, monkeypatch):
    from apps.sites.api import course_catalog as curriculum_api

    root, college, department = hierarchy
    site = Site.objects.create(code="CURRICULUM_BLOCK_TEST", name="Curriculum Block", organization_unit=college)
    program = CourseCatalogProgram.objects.create(
        site=site, organization_unit=college, code="CURRICULUMBLOCK",
        slug="curriculum-block", title="Curriculum Block", academic_level="UNDERGRADUATE",
    )
    course = CourseCatalogCourse.objects.create(
        site=site, organization_unit=college, code="ZEROECTS",
        slug="zero-ects", title="Zero ECTS", status=CatalogRecordStatus.PUBLISHED,
    )
    elective = CourseCatalogCourse.objects.create(
        site=site, organization_unit=college, code="ONECHOICE",
        slug="one-choice", title="Single elective choice", status=CatalogRecordStatus.PUBLISHED,
    )
    actor = get_user_model().objects.create_user(username="curriculum-block-publisher")
    client = APIClient()
    client.force_authenticate(actor)
    monkeypatch.setattr(curriculum_api, "_catalog_site", lambda request, site_pk: site)
    monkeypatch.setattr(curriculum_api, "_authorized_program_org_ids", lambda request, scoped_site: {college.pk})
    monkeypatch.setattr(curriculum_api, "record_event", lambda **kwargs: None)

    collection_url = f"/api/v1/sites/{site.pk}/course-catalog/programs/{program.pk}/curriculum/"
    created = client.post(collection_url, {}, format="json")
    detail_url = f"{collection_url}{created.json()['id']}/"
    missing_course = client.patch(detail_url, {
        "years": [{
            "title": "Year 1", "position": 1, "terms": [{
                "title": "Semester 1", "position": 1,
                "assignments": [{"course_id": 999999, "ects": "6.00", "classification": "CORE"}],
            }],
        }],
    }, format="json", HTTP_IF_MATCH=created["ETag"])
    assert missing_course.status_code == 400
    missing_result = missing_course.json()["error"]["details"]["validation_results"][0]
    assert missing_result["code"] == "missing_course"
    assert missing_result["year"] == "Year 1"
    assert missing_result["term"] == "Semester 1"
    invalid_group = client.patch(detail_url, {
        "years": [{
            "title": "Year 1", "position": 1, "terms": [{
                "title": "Semester 1", "position": 1,
                "elective_groups": [{
                    "name": "Invalid", "required_selection_count": None,
                    "required_ects": None, "eligible_course_ids": [],
                }],
            }],
        }],
    }, format="json", HTTP_IF_MATCH=created["ETag"])
    assert invalid_group.status_code == 400
    assert "elective_groups" in str(invalid_group.json()["error"]["details"])
    saved = client.patch(detail_url, {
        "label": "First published version",
        "effective_academic_year": "2026/27",
        "years": [{
            "title": "Year 1", "position": 1, "terms": [{
                "title": "Semester 1", "position": 1,
                "elective_groups": [{
                    "name": "Choices", "required_selection_count": 2,
                    "required_ects": None, "eligible_course_ids": [elective.pk],
                }],
                "assignments": [
                    {"course_id": course.pk, "ects": "0.00", "classification": "CORE"},
                    {"course_id": elective.pk, "ects": "6.00", "classification": "ELECTIVE", "elective_group": "Choices"},
                ],
            }],
        }],
    }, format="json", HTTP_IF_MATCH=created["ETag"])
    assert saved.status_code == 200, saved.content
    results = saved.json()["validation_results"]
    assert any(item["code"] == "invalid_ects" and item["course"] == course.code for item in results)
    shortfall = next(item for item in results if item["code"] == "elective_selection_shortfall")
    assert shortfall["year"] == "Year 1"
    assert shortfall["term"] == "Semester 1"
    assert shortfall["group"] == "Choices"
    blocked = client.post(
        f"{detail_url}publish/", {}, format="json", HTTP_IF_MATCH=saved["ETag"],
    )
    assert blocked.status_code == 400
    details = blocked.json()["error"]["details"]
    assert any(item["code"] == "invalid_ects" for item in details["validation_results"])


def test_curriculum_publication_is_immutable_and_public_payload_hides_notes(hierarchy, monkeypatch):
    from apps.sites.api import course_catalog as curriculum_api
    from apps.sites.api.course_catalog import PublicCourseCatalogProgramSerializer

    root, college, department = hierarchy
    site = Site.objects.create(code="CURRICULUM_PUBLISH_TEST", name="Curriculum Publish", organization_unit=college)
    program = CourseCatalogProgram.objects.create(
        site=site, organization_unit=college, code="CURRICULUMPUB",
        slug="curriculum-pub", title="Curriculum Publish", academic_level="UNDERGRADUATE",
        status=CatalogRecordStatus.PUBLISHED,
    )
    course = CourseCatalogCourse.objects.create(
        site=site, organization_unit=college, code="PUB101",
        slug="pub-101", title="Published course", status=CatalogRecordStatus.PUBLISHED,
        contact_hours={"lecture": 2, "practical": 3},
    )
    actor = get_user_model().objects.create_user(username="curriculum-publisher")
    client = APIClient()
    client.force_authenticate(actor)
    monkeypatch.setattr(curriculum_api, "_catalog_site", lambda request, site_pk: site)
    monkeypatch.setattr(curriculum_api, "_authorized_program_org_ids", lambda request, scoped_site: {college.pk})
    monkeypatch.setattr(curriculum_api, "record_event", lambda **kwargs: None)
    collection_url = f"/api/v1/sites/{site.pk}/course-catalog/programs/{program.pk}/curriculum/"
    created = client.post(collection_url, {}, format="json")
    curriculum_id = created.json()["id"]
    detail_url = f"{collection_url}{curriculum_id}/"
    saved = client.patch(detail_url, {
        "label": "Validation fixture",
        "effective_academic_year": "2026/27",
        "years": [{
            "title": "Year One", "position": 1, "terms": [{
                "title": "Semester A", "position": 1, "assignments": [{
                    "course_id": course.pk, "ects": "6.00", "classification": "CORE",
                    "local_notes": "Internal mapping note",
                }],
            }],
        }],
    }, format="json", HTTP_IF_MATCH=created["ETag"])
    assert saved.status_code == 200, saved.content
    published = client.post(
        f"{detail_url}publish/", {}, format="json", HTTP_IF_MATCH=saved["ETag"],
    )
    assert published.status_code == 200, published.content
    assert published.json()["status"] == CatalogRecordStatus.PUBLISHED
    assert published.json()["effective_academic_year"] == "2026/27"
    blocked = client.patch(detail_url, {"years": []}, format="json", HTTP_IF_MATCH=published["ETag"])
    assert blocked.status_code == 400
    public = PublicCourseCatalogProgramSerializer(program).data
    assert public["curriculum"]["total_ects"] == "6.00"
    public_assignment = public["curriculum"]["years"][0]["terms"][0]["assignments"][0]
    assert public_assignment["contact_hours"] == {"lecture": 2, "practical": 3, "lab": 0, "tutorial": 0, "other": 0}
    assert "local_notes" not in public_assignment


def test_curriculum_editor_enforces_program_scope(hierarchy, monkeypatch):
    from apps.sites.api import course_catalog as curriculum_api
    from rest_framework.exceptions import PermissionDenied

    root, college, department = hierarchy
    site = Site.objects.create(code="CURRICULUM_SCOPE_TEST", name="Curriculum Scope", organization_unit=college)
    program = CourseCatalogProgram.objects.create(
        site=site, organization_unit=college, code="CURRSCOPED",
        slug="curriculum-scoped", title="Curriculum Scope", academic_level="UNDERGRADUATE",
    )
    curriculum = CourseCatalogCurriculumVersion.objects.create(program=program, number=1)
    actor = get_user_model().objects.create_user(username="curriculum-outsider")
    client = APIClient()
    client.force_authenticate(actor)
    monkeypatch.setattr(curriculum_api, "_catalog_site", lambda request, site_pk: site)
    monkeypatch.setattr(curriculum_api, "_authorized_program_org_ids", lambda request, scoped_site: set())
    response = client.get(
        f"/api/v1/sites/{site.pk}/course-catalog/programs/{program.pk}/curriculum/{curriculum.pk}/",
    )
    assert response.status_code == 403
    publish_response = client.post(
        f"/api/v1/sites/{site.pk}/course-catalog/programs/{program.pk}/curriculum/{curriculum.pk}/publish/",
        {},
        format="json",
    )
    assert publish_response.status_code == 403


def test_course_api_saves_and_returns_contact_hours(hierarchy, monkeypatch):
    """The course form sends contact_hours on create and edit; it must be stored."""
    from apps.sites.api import course_catalog as curriculum_api

    root, college, department = hierarchy
    site = Site.objects.create(code="HOURS_API_TEST", name="Hours API", organization_unit=college)
    actor = get_user_model().objects.create_user(username="contact-hours-editor")
    client = APIClient()
    client.force_authenticate(actor)
    monkeypatch.setattr(curriculum_api, "_catalog_site", lambda request, site_pk: site)
    monkeypatch.setattr(curriculum_api, "_authorized_program_org_ids", lambda request, scoped_site: {college.pk})
    monkeypatch.setattr(curriculum_api, "record_event", lambda **kwargs: None)
    base = f"/api/v1/sites/{site.pk}/course-catalog/courses/"

    created = client.post(base, {
        "organization_unit": college.pk, "code": "HRS101", "slug": "hrs-101",
        "title": "Hours", "status": "DRAFT",
        "contact_hours": {"lecture": 3, "lab": 2, "tutorial": 0, "practical": 1, "other": 0},
    }, format="json")
    assert created.status_code == 201, created.json()
    assert created.json()["contact_hours"] == {"lecture": 3, "lab": 2, "tutorial": 0, "practical": 1, "other": 0}
    course = CourseCatalogCourse.objects.get(code="HRS101")
    assert course.contact_hours["lecture"] == 3

    # Missing keys read back as 0; edits replace the stored hours.
    updated = client.patch(f"{base}{course.pk}/", {"contact_hours": {"lecture": 4.5}}, format="json")
    assert updated.status_code == 200, updated.json()
    assert updated.json()["contact_hours"] == {"lecture": 4.5, "lab": 0, "tutorial": 0, "practical": 0, "other": 0}

    for bad in ({"lecture": -1}, {"lecture": "three"}, {"lecture": True}, {"seminar": 2}, [3]):
        rejected = client.patch(f"{base}{course.pk}/", {"contact_hours": bad}, format="json")
        assert rejected.status_code == 400, bad
        assert "contact_hours" in rejected.json() or "contact_hours" in str(rejected.json())
    course.refresh_from_db()
    assert course.contact_hours["lecture"] == 4.5

    # A course saved without contact_hours still reads back every key.
    other = client.post(base, {
        "organization_unit": college.pk, "code": "HRS102", "slug": "hrs-102",
        "title": "No hours", "status": "DRAFT",
    }, format="json")
    assert other.status_code == 201, other.json()
    assert other.json()["contact_hours"] == {"lecture": 0, "lab": 0, "tutorial": 0, "practical": 0, "other": 0}


def test_program_api_create_succeeds(hierarchy, monkeypatch):
    """Creating a Program through the API stores it under the chosen Organization."""
    from apps.sites.api import course_catalog as curriculum_api

    root, college, department = hierarchy
    site = Site.objects.create(code="PROGRAM_API_TEST", name="Program API", organization_unit=college)
    actor = get_user_model().objects.create_user(username="program-creator")
    client = APIClient()
    client.force_authenticate(actor)
    monkeypatch.setattr(curriculum_api, "_catalog_site", lambda request, site_pk: site)
    monkeypatch.setattr(curriculum_api, "_authorized_program_org_ids", lambda request, scoped_site: {college.pk})
    monkeypatch.setattr(curriculum_api, "record_decision", lambda **kwargs: None)

    response = client.post(f"/api/v1/sites/{site.pk}/course-catalog/programs/", {
        "organization_unit": college.pk, "code": "BSCCS", "slug": "bsc-cs",
        "title": "BSc Computer Science", "academic_level": "UNDERGRADUATE", "status": "DRAFT",
    }, format="json")
    assert response.status_code == 201, response.json()
    program = CourseCatalogProgram.objects.get(code="BSCCS")
    assert program.organization_unit_id == college.pk
    assert program.created_by_id == actor.pk
