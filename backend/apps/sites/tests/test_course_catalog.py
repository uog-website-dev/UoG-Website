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
        program.full_clean()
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
