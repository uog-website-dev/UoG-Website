from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.models import (
    Module,
    Site,
    SiteCourseCatalogSettings,
    SiteDomain,
    SiteModule,
)
from apps.sites.models.course_catalog import (
    CatalogRecordStatus,
    CourseCatalogCourse,
    CourseCatalogCourseRelationship,
    CourseCatalogCurriculumAssignment,
    CourseCatalogCurriculumTerm,
    CourseCatalogCurriculumVersion,
    CourseCatalogCurriculumYear,
    CourseCatalogProgram,
)
from apps.sites.services.lifecycle import activate_site

pytestmark = pytest.mark.django_db


def _organization_type(code, name):
    row, _ = OrganizationType.objects.get_or_create(code=code, defaults={"name": name})
    return row


def _active_site(organization, code, name, hostname, *, is_main=False):
    site = Site.objects.create(
        organization_unit=organization,
        code=f"{code}_{uuid4().hex[:6].upper()}",
        name=name,
        is_main=is_main,
    )
    activate_site(site.pk)
    SiteDomain.objects.create(
        site=site,
        hostname=hostname,
        is_primary=True,
        status=SiteDomain.Status.ACTIVE,
    )
    SiteModule.objects.create(
        site=site,
        module=Module.objects.get(code="COURSE_CATALOG"),
        is_enabled=True,
    )
    return site


def _program(site, organization, *, title, code, status=CatalogRecordStatus.PUBLISHED, **changes):
    defaults = {
        "site": site,
        "organization_unit": organization,
        "code": code,
        "slug": f"{code.lower()}-{uuid4().hex[:6]}",
        "title": title,
        "summary": f"{title} program summary",
        "academic_level": "UNDERGRADUATE",
        "degree_award": "Bachelor of Science",
        "duration_unit": "YEARS",
        "duration_value": 4,
        "study_modes": ["FULL_TIME"],
        "status": status,
    }
    defaults.update(changes)
    return CourseCatalogProgram.objects.create(**defaults)


def _current_curriculum(program):
    return CourseCatalogCurriculumVersion.objects.create(
        program=program,
        number=1,
        label="Current curriculum",
        effective_academic_year="2026/27",
        status=CatalogRecordStatus.PUBLISHED,
        is_current=True,
        published_at=timezone.now(),
    )


@pytest.fixture
def college_catalog():
    university_type = _organization_type("UNIVERSITY", "University")
    college_type = _organization_type("COLLEGE", "College")
    department_type = _organization_type("DEPARTMENT", "Department")
    root = OrganizationUnit.objects.create(
        code=f"UOG_{uuid4().hex[:8].upper()}",
        name="University of Gondar",
        organization_type=university_type,
    )
    college = OrganizationUnit.objects.create(
        code=f"COL_{uuid4().hex[:8].upper()}",
        name="College of Informatics",
        organization_type=college_type,
        parent=root,
    )
    department = OrganizationUnit.objects.create(
        code=f"DEPT_{uuid4().hex[:8].upper()}",
        name="Computer Science",
        organization_type=department_type,
        parent=college,
    )
    site = _active_site(college, "INFORMATICS", "College of Informatics", f"catalog-{uuid4().hex[:8]}.uog.edu.et")
    SiteCourseCatalogSettings.objects.create(
        site=site,
        allow_program_without_current_curriculum=False,
        permitted_academic_levels=["UNDERGRADUATE", "POSTGRADUATE"],
    )
    return root, college, department, site


def test_college_directory_scopes_to_organization_descendants_and_ignores_scope_overrides(college_catalog):
    root, _college, department, site = college_catalog
    foreign_type = _organization_type("INSTITUTE", "Institute")
    foreign_org = OrganizationUnit.objects.create(
        code=f"FOREIGN_{uuid4().hex[:6].upper()}",
        name="Foreign Institute",
        organization_type=foreign_type,
        parent=root,
    )
    own_program = _program(site, department, title="Computer Science", code="CS101")
    _current_curriculum(own_program)
    foreign_site = _active_site(
        foreign_org, "FOREIGN", "Foreign Site", f"foreign-{uuid4().hex[:8]}.uog.edu.et",
    )
    foreign_program = _program(
        foreign_site, foreign_org, title="Foreign Program", code="FP101",
    )

    response = APIClient().get(
        f"/api/v1/site-context/course-catalog/?site={foreign_site.pk}"
        f"&organization={foreign_org.pk}",
        HTTP_HOST=site.domains.get(is_primary=True).hostname,
    )

    assert response.status_code == 200, response.content
    assert "Host" in response["Vary"].split(", ")
    assert response["Cache-Control"] == "public, max-age=0, must-revalidate"
    payload = response.json()
    assert payload["count"] == 1
    assert payload["results"][0]["code"] == "CS101"
    assert str(foreign_program.stable_id) not in {
        row["stable_id"] for row in payload["results"]
    }


def test_directory_public_cache_is_partitioned_by_resolved_site(college_catalog):
    root, _college, department, site = college_catalog
    own = _program(site, department, title="Site scoped", code="SITECACHE1")
    _current_curriculum(own)
    other_org = OrganizationUnit.objects.create(
        code=f"OTHER_{uuid4().hex[:8].upper()}",
        name="Other College",
        organization_type=_organization_type("COLLEGE", "College"),
        parent=root,
    )
    other_site = _active_site(
        other_org, "OTHER", "Other College", f"other-{uuid4().hex[:8]}.uog.edu.et",
    )
    SiteCourseCatalogSettings.objects.create(
        site=other_site,
        allow_program_without_current_curriculum=True,
        permitted_academic_levels=["UNDERGRADUATE", "POSTGRADUATE"],
    )
    foreign = _program(other_site, other_org, title="Other Site", code="SITECACHE2")

    client = APIClient()
    first = client.get(
        "/api/v1/site-context/course-catalog/?page=1",
        HTTP_HOST=site.domains.get(is_primary=True).hostname,
    )
    second = client.get(
        "/api/v1/site-context/course-catalog/?page=1",
        HTTP_HOST=other_site.domains.get(is_primary=True).hostname,
    )

    assert first.status_code == second.status_code == 200
    assert [row["stable_id"] for row in first.json()["results"]] == [str(own.stable_id)]
    assert [row["stable_id"] for row in second.json()["results"]] == [str(foreign.stable_id)]


def test_directory_search_combined_filters_and_stable_pagination(college_catalog):
    _root, college, department, site = college_catalog
    second_department = OrganizationUnit.objects.create(
        code=f"DEPT_{uuid4().hex[:8].upper()}",
        name="Information Systems",
        organization_type=_organization_type("DEPARTMENT", "Department"),
        parent=college,
    )
    first = _program(
        site, department, title="Computer Science", code="CS101",
        study_modes=["FULL_TIME", "DISTANCE"],
    )
    advanced = _program(
        site, department, title="Computer Science Advanced", code="CS201",
        academic_level="POSTGRADUATE", study_modes=["FULL_TIME"],
    )
    information_systems = _program(
        site, second_department, title="Information Systems", code="IS101",
        study_modes=["PART_TIME"],
    )
    _current_curriculum(first)
    _current_curriculum(advanced)
    _current_curriculum(information_systems)
    host = site.domains.get(is_primary=True).hostname

    filtered = APIClient().get(
        "/api/v1/site-context/course-catalog/"
        f"?search=CS&college={college.pk}&department={department.pk}"
        "&degree_level=UNDERGRADUATE&study_mode=distance"
        "&sort=CODE_DESC&page=1&page_size=1",
        HTTP_HOST=host,
    )

    assert filtered.status_code == 200, filtered.content
    body = filtered.json()
    assert body["count"] == 1
    assert body["results"][0]["stable_id"] == str(first.stable_id)
    assert body["results"][0]["organization"]["name"] == "Computer Science"
    assert body["results"][0]["duration_value"] == 4
    assert body["results"][0]["study_modes"] == ["FULL_TIME", "DISTANCE"]
    assert body["filters"]["colleges"][0]["id"] == college.pk

    paged = APIClient().get(
        "/api/v1/site-context/course-catalog/?sort=CODE_ASC&page_size=1&page=2",
        HTTP_HOST=host,
    )
    assert paged.status_code == 200, paged.content
    assert paged.json()["count"] == 3
    assert paged.json()["page"] == 2
    assert paged.json()["next"] == 3
    assert paged.json()["previous"] == 1


def test_public_directory_excludes_drafts_archived_and_missing_current_curriculum(college_catalog):
    _root, _college, department, site = college_catalog
    eligible = _program(site, department, title="Eligible", code="ELIGIBLE1")
    _current_curriculum(eligible)
    _program(site, department, title="Draft", code="DRAFT1", status=CatalogRecordStatus.DRAFT)
    _program(site, department, title="Archived", code="ARCHIVED1", status=CatalogRecordStatus.ARCHIVED)
    _program(site, department, title="No curriculum", code="NOCURRIC1")

    response = APIClient().get(
        "/api/v1/site-context/course-catalog/",
        HTTP_HOST=site.domains.get(is_primary=True).hostname,
    )

    assert response.status_code == 200, response.content
    assert [row["code"] for row in response.json()["results"]] == ["ELIGIBLE1"]


def test_main_directory_aggregates_only_opted_in_sites_and_detail_uses_stable_id(college_catalog):
    root, college, department, source_site = college_catalog
    main = _active_site(
        root, "MAIN", "University Main", f"main-{uuid4().hex[:8]}.uog.edu.et",
        is_main=True,
    )
    SiteCourseCatalogSettings.objects.create(
        site=main,
        main_aggregate_enabled=True,
        permitted_academic_levels=["UNDERGRADUATE"],
    )
    source_settings = source_site.course_catalog_settings
    source_settings.public_aggregation_eligible = True
    source_settings.save()
    eligible = _program(source_site, department, title="Main listing", code="MAINLIST1")
    _current_curriculum(eligible)
    _program(source_site, department, title="Not published", code="DRAFTMAIN1", status=CatalogRecordStatus.DRAFT)

    list_response = APIClient().get(
        "/api/v1/site-context/course-catalog/?site=999999",
        HTTP_HOST=main.domains.get(is_primary=True).hostname,
    )
    assert list_response.status_code == 200, list_response.content
    assert [row["stable_id"] for row in list_response.json()["results"]] == [str(eligible.stable_id)]

    detail_response = APIClient().get(
        f"/api/v1/site-context/course-catalog/programs/{eligible.stable_id}/",
        HTTP_HOST=main.domains.get(is_primary=True).hostname,
    )
    assert detail_response.status_code == 200, detail_response.content
    assert detail_response.json()["stable_id"] == str(eligible.stable_id)

    hidden_draft = _program(
        source_site, department, title="Hidden draft", code="HIDDENDRAFT1",
        status=CatalogRecordStatus.DRAFT,
    )
    missing_response = APIClient().get(
        f"/api/v1/site-context/course-catalog/programs/{hidden_draft.stable_id}/",
        HTTP_HOST=main.domains.get(is_primary=True).hostname,
    )
    assert missing_response.status_code == 404


def test_host_scoped_curriculum_history_and_courses_follow_public_scope(college_catalog):
    root, _college, department, site = college_catalog
    program = _program(site, department, title="Versioned Program", code="VERSIONED1")
    old = _current_curriculum(program)
    CourseCatalogCurriculumVersion.objects.filter(pk=old.pk).update(is_current=False)
    current = CourseCatalogCurriculumVersion.objects.create(
        program=program, number=2, label="Current curriculum",
        effective_academic_year="2027/28", status=CatalogRecordStatus.PUBLISHED,
        is_current=True, published_at=timezone.now(),
    )
    course = CourseCatalogCourse.objects.create(
        site=site, organization_unit=department, code="COURSE101",
        slug="course-101", title="Course 101", status=CatalogRecordStatus.PUBLISHED,
    )
    host = site.domains.get(is_primary=True).hostname
    client = APIClient()

    history = client.get(
        f"/api/v1/site-context/course-catalog/programs/{program.stable_id}/curricula/",
        HTTP_HOST=host,
    )
    assert history.status_code == 200, history.content
    assert history.json()["current_version"] == str(current.stable_id)
    assert [item["stable_id"] for item in history.json()["results"]] == [
        str(current.stable_id), str(old.stable_id),
    ]
    historical = client.get(
        f"/api/v1/site-context/course-catalog/programs/{program.stable_id}/curricula/{old.stable_id}/",
        HTTP_HOST=host,
    )
    assert historical.status_code == 200, historical.content
    assert historical.json()["effective_academic_year"] == "2026/27"

    visible_course = client.get(
        "/api/v1/site-context/course-catalog/courses/course-101/", HTTP_HOST=host,
    )
    assert visible_course.status_code == 200, visible_course.content
    assert visible_course.json()["stable_id"] == str(course.stable_id)

    foreign_site = _active_site(
        root, "FOREIGNCOURSE", "Foreign Course Site", f"course-{uuid4().hex[:8]}.uog.edu.et",
    )
    CourseCatalogCourse.objects.create(
        site=foreign_site, organization_unit=foreign_site.organization_unit,
        code="FOREIGN101", slug="foreign-101", title="Foreign Course",
        status=CatalogRecordStatus.PUBLISHED,
    )
    foreign = client.get(
        "/api/v1/site-context/course-catalog/courses/foreign-101/", HTTP_HOST=host,
    )
    assert foreign.status_code == 404


def test_public_courses_directory_search_filters_owner_use_and_hides_draft_only_associations(college_catalog):
    root, _college, department, site = college_catalog
    outside = OrganizationUnit.objects.create(
        code=f"OUTSIDE_{uuid4().hex[:7].upper()}", name="Outside Institute",
        organization_type=_organization_type("INSTITUTE", "Institute"), parent=root,
    )
    program = _program(site, department, title="Directory Program", code="DIRPROG1")
    current = CourseCatalogCurriculumVersion.objects.create(
        program=program, number=1, label="Current", effective_academic_year="2026/27",
        status=CatalogRecordStatus.DRAFT,
    )
    year = CourseCatalogCurriculumYear.objects.create(curriculum=current, title="Year 1", position=1)
    term = CourseCatalogCurriculumTerm.objects.create(year=year, title="Semester 1", position=1)
    used_course = CourseCatalogCourse.objects.create(
        site=site, organization_unit=outside, code="USED101", slug="used-course",
        title="Used Public Course", description="Listed through a public Program.",
        status=CatalogRecordStatus.PUBLISHED,
    )
    draft_only = CourseCatalogCourse.objects.create(
        site=site, organization_unit=outside, code="DRAFTUSE1", slug="draft-only-course",
        title="Draft Association Course", status=CatalogRecordStatus.PUBLISHED,
    )
    standalone = CourseCatalogCourse.objects.create(
        site=site, organization_unit=department, code="OWNED101", slug="owned-course",
        title="Owned Standalone Course", status=CatalogRecordStatus.PUBLISHED,
    )
    draft_standalone = CourseCatalogCourse.objects.create(
        site=site, organization_unit=department, code="DRAFTCOURSE1", slug="draft-course",
        title="Draft Standalone Course", status=CatalogRecordStatus.DRAFT,
    )
    published_assignment = CourseCatalogCurriculumAssignment.objects.create(
        site=site, program=program, course=used_course, term=term,
        curriculum_version=1, ects="6.00", classification="CORE",
        status=CatalogRecordStatus.DRAFT,
    )
    CourseCatalogCurriculumAssignment.objects.create(
        site=site, program=program, course=draft_only, term=term,
        curriculum_version=1, ects="3.00", classification="ELECTIVE",
        status=CatalogRecordStatus.DRAFT,
    )
    CourseCatalogCurriculumVersion.objects.filter(pk=current.pk).update(
        status=CatalogRecordStatus.PUBLISHED, is_current=True, published_at=timezone.now(),
    )
    CourseCatalogCurriculumAssignment.objects.filter(pk=published_assignment.pk).update(
        status=CatalogRecordStatus.PUBLISHED, published_at=timezone.now(),
    )
    host = site.domains.get(is_primary=True).hostname

    response = APIClient().get(
        "/api/v1/site-context/course-catalog/courses/"
        f"?search=Public&code=USED101&department={department.pk}&program={program.stable_id}"
        "&classification=CORE&sort=CODE_DESC&page=1&page_size=1",
        HTTP_HOST=host,
    )
    assert response.status_code == 200, response.content
    body = response.json()
    assert body["count"] == 1
    assert body["results"][0]["stable_id"] == str(used_course.stable_id)
    assert body["results"][0]["owner"]["name"] == outside.name
    assert body["results"][0]["is_owned"] is False
    assert body["results"][0]["is_used_in_published_program"] is True
    assert body["results"][0]["programs"][0]["classifications"] == ["CORE"]
    borrowed_detail = APIClient().get(
        "/api/v1/site-context/course-catalog/courses/used-course/", HTTP_HOST=host,
    )
    assert borrowed_detail.status_code == 200, borrowed_detail.content
    assert borrowed_detail.json()["stable_id"] == str(used_course.stable_id)
    draft_detail = APIClient().get(
        "/api/v1/site-context/course-catalog/courses/draft-only-course/", HTTP_HOST=host,
    )
    assert draft_detail.status_code == 404

    all_courses = APIClient().get(
        "/api/v1/site-context/course-catalog/courses/", HTTP_HOST=host,
    )
    assert all_courses.status_code == 200, all_courses.content
    codes = {row["code"] for row in all_courses.json()["results"]}
    assert codes == {"USED101", "OWNED101"}
    assert draft_only.code not in codes
    assert draft_standalone.code not in codes
    assert standalone.code in codes


def test_main_courses_directory_deduplicates_canonical_records(college_catalog):
    root, _college, _department, _source = college_catalog
    main = _active_site(
        root, "COURSEMAIN", "University Main", f"courses-main-{uuid4().hex[:8]}.uog.edu.et",
        is_main=True,
    )
    SiteCourseCatalogSettings.objects.create(
        site=main, main_aggregate_enabled=True,
        permitted_academic_levels=["UNDERGRADUATE"],
    )
    college_type = _organization_type("COLLEGE", "College")
    duplicates = []
    for suffix in ("A", "B"):
        college = OrganizationUnit.objects.create(
            code=f"CANON_{suffix}_{uuid4().hex[:5].upper()}",
            name=f"Canonical College {suffix}", organization_type=college_type, parent=root,
        )
        child_site = _active_site(
            college, f"CANON{suffix}", f"Canonical College {suffix}",
            f"canonical-{suffix.lower()}-{uuid4().hex[:8]}.uog.edu.et",
        )
        child_settings, _ = SiteCourseCatalogSettings.objects.get_or_create(site=child_site)
        child_settings.public_aggregation_eligible = True
        child_settings.save(update_fields=["public_aggregation_eligible"])
        duplicates.append(CourseCatalogCourse.objects.create(
            site=child_site, organization_unit=college, code="CANON101",
            slug=f"canonical-course-{suffix.lower()}", title="Canonical Course",
            canonical_url="https://catalog.uog.edu.et/academics/courses/canon101",
            status=CatalogRecordStatus.PUBLISHED,
        ))

    response = APIClient().get(
        "/api/v1/site-context/course-catalog/courses/",
        HTTP_HOST=main.domains.get(is_primary=True).hostname,
    )
    assert response.status_code == 200, response.content
    matching = [row for row in response.json()["results"] if row["canonical_url"] == duplicates[0].canonical_url]
    assert len(matching) == 1
    assert matching[0]["code"] == "CANON101"


def test_course_directory_cache_is_partitioned_by_resolved_site(college_catalog):
    root, _college, department, site = college_catalog
    own = CourseCatalogCourse.objects.create(
        site=site, organization_unit=department, code="CACHECOURSE1",
        slug="cache-course-one", title="First Site Course",
        status=CatalogRecordStatus.PUBLISHED,
    )
    other_org = OrganizationUnit.objects.create(
        code=f"CACHECOL_{uuid4().hex[:6].upper()}", name="Cache College",
        organization_type=_organization_type("COLLEGE", "College"), parent=root,
    )
    other_site = _active_site(
        other_org, "CACHEOTHER", "Cache Other Site", f"cache-other-{uuid4().hex[:8]}.uog.edu.et",
    )
    SiteCourseCatalogSettings.objects.create(
        site=other_site, permitted_academic_levels=["UNDERGRADUATE"],
    )
    other_course = CourseCatalogCourse.objects.create(
        site=other_site, organization_unit=other_org, code="CACHECOURSE2",
        slug="cache-course-two", title="Second Site Course",
        status=CatalogRecordStatus.PUBLISHED,
    )
    client = APIClient()
    first = client.get(
        f"/api/v1/site-context/course-catalog/courses/?site={other_site.pk}&organization={other_org.pk}",
        HTTP_HOST=site.domains.get(is_primary=True).hostname,
    )
    second = client.get(
        "/api/v1/site-context/course-catalog/courses/",
        HTTP_HOST=other_site.domains.get(is_primary=True).hostname,
    )
    assert first.status_code == second.status_code == 200
    assert [row["stable_id"] for row in first.json()["results"]] == [str(own.stable_id)]
    assert [row["stable_id"] for row in second.json()["results"]] == [str(other_course.stable_id)]


def test_course_detail_shows_only_public_relationships_and_versioned_program_ects(college_catalog):
    _root, _college, department, site = college_catalog
    course = CourseCatalogCourse.objects.create(
        site=site, organization_unit=department, code="SHARED201",
        slug="shared-201", title="Shared Course", status=CatalogRecordStatus.PUBLISHED,
    )
    prerequisite = CourseCatalogCourse.objects.create(
        site=site, organization_unit=department, code="PREREQ101",
        slug="prerequisite-101", title="Prerequisite Course", status=CatalogRecordStatus.PUBLISHED,
    )
    draft_related = CourseCatalogCourse.objects.create(
        site=site, organization_unit=department, code="DRAFTREL1",
        slug="draft-related", title="Draft Related Course", status=CatalogRecordStatus.DRAFT,
    )
    CourseCatalogCourseRelationship.objects.create(
        course=course, related_course=prerequisite,
        kind=CourseCatalogCourseRelationship.Kind.PREREQUISITE,
    )
    CourseCatalogCourseRelationship.objects.create(
        course=course, related_course=draft_related,
        kind=CourseCatalogCourseRelationship.Kind.COREQUISITE,
    )

    def version_with_assignment(program, *, number, label, year_label, ects, current, status=CatalogRecordStatus.PUBLISHED):
        version = CourseCatalogCurriculumVersion.objects.create(
            program=program, number=number, label=label,
            effective_academic_year=year_label,
            status=CatalogRecordStatus.DRAFT,
        )
        year = CourseCatalogCurriculumYear.objects.create(
            curriculum=version, title="Year 1", position=1,
        )
        term = CourseCatalogCurriculumTerm.objects.create(
            year=year, title="Semester 1", position=1,
        )
        assignment = CourseCatalogCurriculumAssignment.objects.create(
            site=site, program=program, course=course, term=term,
            curriculum_version=number, ects=ects, classification="CORE",
            status=CatalogRecordStatus.DRAFT,
        )
        if status == CatalogRecordStatus.PUBLISHED:
            CourseCatalogCurriculumVersion.objects.filter(pk=version.pk).update(
                status=CatalogRecordStatus.PUBLISHED, is_current=current,
                published_at=timezone.now(),
            )
            CourseCatalogCurriculumAssignment.objects.filter(pk=assignment.pk).update(
                status=CatalogRecordStatus.PUBLISHED, published_at=timezone.now(),
            )
        return version

    program_a = _program(site, department, title="Program A", code="SHAREDPROGA")
    program_b = _program(site, department, title="Program B", code="SHAREDPROGB")
    draft_program = _program(
        site, department, title="Unpublished Program", code="SHAREDDRAFTP",
        status=CatalogRecordStatus.DRAFT,
    )
    version_with_assignment(program_a, number=1, label="Old plan", year_label="2025/26", ects="4.00", current=False)
    version_with_assignment(program_a, number=2, label="New plan", year_label="2026/27", ects="6.00", current=True)
    draft_version = version_with_assignment(
        program_a, number=3, label="Draft plan", year_label="2027/28",
        ects="99.00", current=False, status=CatalogRecordStatus.DRAFT,
    )
    version_with_assignment(program_b, number=1, label="Program B plan", year_label="2026/27", ects="9.00", current=True)
    version_with_assignment(draft_program, number=1, label="Unpublished plan", year_label="2026/27", ects="88.00", current=True)
    assert draft_version.status == CatalogRecordStatus.DRAFT

    response = APIClient().get(
        "/api/v1/site-context/course-catalog/courses/shared-201/",
        HTTP_HOST=site.domains.get(is_primary=True).hostname,
    )
    assert response.status_code == 200, response.content
    payload = response.json()
    assert payload["stable_id"] == str(course.stable_id)
    assert [row["course"]["code"] for row in payload["relationships"]] == ["PREREQ101"]
    assert len(payload["program_associations"]) == 3
    ects = {(row["program"]["code"], row["curriculum"]["effective_academic_year"]): row["ects"] for row in payload["program_associations"]}
    assert ects[("SHAREDPROGA", "2025/26")] == "4.00"
    assert ects[("SHAREDPROGA", "2026/27")] == "6.00"
    assert ects[("SHAREDPROGB", "2026/27")] == "9.00"
    assert all(row["curriculum"]["version"] != 3 for row in payload["program_associations"])
    assert all(row["program"]["code"] != "SHAREDDRAFTP" for row in payload["program_associations"])

    hidden = CourseCatalogCourse.objects.create(
        site=site, organization_unit=department, code="HIDDEN401",
        slug="hidden-course", title="Unpublished Course", status=CatalogRecordStatus.DRAFT,
    )
    missing = APIClient().get(
        f"/api/v1/site-context/course-catalog/courses/{hidden.slug}/",
        HTTP_HOST=site.domains.get(is_primary=True).hostname,
    )
    assert missing.status_code == 404


def test_program_and_course_title_letters_normalize_unicode_and_combine_filters(college_catalog):
    _root, college, department, site = college_catalog
    settings_row = site.course_catalog_settings
    settings_row.allow_program_without_current_curriculum = True
    settings_row.save(update_fields=["allow_program_without_current_curriculum"])
    programs = [
        _program(site, department, title="\u00c9cology", code="LETTERECO"),
        _program(site, department, title="Biology", code="LETTERBIO"),
        _program(site, department, title="Животные", code="LETTERCYR"),
        _program(site, department, title="#Computing", code="LETTERSYM"),
        _program(site, department, title="7th Century History", code="LETTERDIG"),
    ]
    courses = [
        CourseCatalogCourse.objects.create(
            site=site, organization_unit=department, code=f"LCOURSE{index}",
            slug=f"letter-course-{index}", title=title,
            status=CatalogRecordStatus.PUBLISHED,
        )
        for index, title in enumerate(["\u00c9conomics", "Biology", "Животные", "!Computing", "8th Century"])
    ]
    client = APIClient()
    host = site.domains.get(is_primary=True).hostname

    program_letter = client.get(
        f"/api/v1/site-context/course-catalog/?letter=e&college={college.pk}&page=1",
        HTTP_HOST=host,
    )
    assert program_letter.status_code == 200, program_letter.content
    assert [row["code"] for row in program_letter.json()["results"]] == ["LETTERECO"]

    invalid_program_letter = client.get(
        "/api/v1/site-context/course-catalog/?letter=Ж", HTTP_HOST=host,
    )
    assert invalid_program_letter.status_code == 400

    course_letter = client.get(
        f"/api/v1/site-context/course-catalog/courses/?letter=E&department={department.pk}&code=LCOURSE0&page=1",
        HTTP_HOST=host,
    )
    assert course_letter.status_code == 200, course_letter.content
    assert [row["stable_id"] for row in course_letter.json()["results"]] == [str(courses[0].stable_id)]

    code_independent = client.get(
        "/api/v1/site-context/course-catalog/courses/?letter=B&code=LCOURSE1",
        HTTP_HOST=host,
    )
    assert code_independent.status_code == 200, code_independent.content
    assert [row["code"] for row in code_independent.json()["results"]] == [courses[1].code]

    non_latin = client.get(
        "/api/v1/site-context/course-catalog/courses/?letter=J", HTTP_HOST=host,
    )
    assert non_latin.status_code == 200
    assert non_latin.json()["count"] == 0
    all_courses = client.get(
        "/api/v1/site-context/course-catalog/courses/", HTTP_HOST=host,
    )
    assert all_courses.status_code == 200
    assert {row["stable_id"] for row in all_courses.json()["results"]} >= {str(courses[2].stable_id), str(courses[3].stable_id), str(courses[4].stable_id)}

    assert programs[0].status == CatalogRecordStatus.PUBLISHED


def test_catalog_loop_grid_widgets_are_public_scoped_filterable_and_module_gated(college_catalog):
    _root, _college, department, site = college_catalog
    program = _program(site, department, title="Widget Program", code="WIDGETPROG1")
    _current_curriculum(program)
    course = CourseCatalogCourse.objects.create(
        site=site, organization_unit=department, code="WIDGET101",
        slug="widget-101", title="Widget Course", status=CatalogRecordStatus.PUBLISHED,
    )
    host = site.domains.get(is_primary=True).hostname
    client = APIClient()

    programs = client.get(
        "/api/v1/site-context/widgets/?source=programs&degree_level=UNDERGRADUATE&limit=3",
        HTTP_HOST=host,
    )
    assert programs.status_code == 200, programs.content
    assert [row["id"] for row in programs.json()["results"]] == [str(program.stable_id)]
    assert programs.json()["results"][0]["href"] == f"/academics/programs/{program.stable_id}"
    from types import SimpleNamespace
    from apps.cms.menu_destinations import resolve_destination
    hidden_program = _program(site, department, title="Hidden Widget Program", code="HIDDENWIDGET1", status=CatalogRecordStatus.DRAFT)
    assert resolve_destination(SimpleNamespace(
        item_type="custom", site_id=site.pk,
        target=f"/academics/programs/{program.stable_id}",
    )) == f"/academics/programs/{program.stable_id}"
    assert resolve_destination(SimpleNamespace(
        item_type="custom", site_id=site.pk,
        target=f"/academics/programs/{hidden_program.stable_id}",
    )) is None

    courses = client.get(
        f"/api/v1/site-context/widgets/?source=courses&organization={department.pk}&limit=3",
        HTTP_HOST=host,
    )
    assert courses.status_code == 200, courses.content
    assert [row["id"] for row in courses.json()["results"]] == [str(course.stable_id)]
    assert courses.json()["results"][0]["href"] == "/academics/courses/widget-101"
    assert client.get(
        f"/api/v1/site-context/widgets/?source=programs&organization={department.pk}&site=999",
        HTTP_HOST=host,
    ).status_code == 400

    from apps.sites.services.modules import disable_module_for_site
    disable_module_for_site(site.pk, Module.objects.get(code="COURSE_CATALOG").pk)
    assert client.get(
        "/api/v1/site-context/widgets/?source=programs", HTTP_HOST=host,
    ).status_code == 404


def test_pilot_main_and_two_colleges_scope_and_aggregate_shared_course_ects():
    university = _organization_type("UNIVERSITY", "University")
    college_type = _organization_type("COLLEGE", "College")
    department_type = _organization_type("DEPARTMENT", "Department")
    root = OrganizationUnit.objects.create(
        code=f"PILOT_{uuid4().hex[:8].upper()}", name="University of Gondar",
        organization_type=university,
    )
    college_a = OrganizationUnit.objects.create(
        code=f"PILOTA_{uuid4().hex[:7].upper()}", name="College A",
        organization_type=college_type, parent=root,
    )
    college_b = OrganizationUnit.objects.create(
        code=f"PILOTB_{uuid4().hex[:7].upper()}", name="College B",
        organization_type=college_type, parent=root,
    )
    department_a = OrganizationUnit.objects.create(
        code=f"PILOTDA_{uuid4().hex[:6].upper()}", name="Computing Department",
        organization_type=department_type, parent=college_a,
    )
    department_b = OrganizationUnit.objects.create(
        code=f"PILOTDB_{uuid4().hex[:6].upper()}", name="Engineering Department",
        organization_type=department_type, parent=college_b,
    )
    site_a = _active_site(college_a, "PILOTA", "College A Site", f"pilot-a-{uuid4().hex[:8]}.uog.edu.et")
    site_b = _active_site(college_b, "PILOTB", "College B Site", f"pilot-b-{uuid4().hex[:8]}.uog.edu.et")
    main = _active_site(root, "PILOTMAIN", "University Main", f"pilot-main-{uuid4().hex[:8]}.uog.edu.et", is_main=True)
    SiteCourseCatalogSettings.objects.create(
        site=site_a, permitted_academic_levels=["UNDERGRADUATE"], public_aggregation_eligible=True,
    )
    SiteCourseCatalogSettings.objects.create(
        site=site_b, permitted_academic_levels=["UNDERGRADUATE"], public_aggregation_eligible=True,
    )
    SiteCourseCatalogSettings.objects.create(
        site=main, permitted_academic_levels=["UNDERGRADUATE"], main_aggregate_enabled=True,
    )

    pilot_programs = []
    for site, department, college_name, ects, stewardship in (
        (site_a, department_a, "College A", "6.00", CourseCatalogCourse.Stewardship.CANONICAL),
        (site_b, department_b, "College B", "9.00", CourseCatalogCourse.Stewardship.LOCAL),
    ):
        program = _program(site, department, title=f"{college_name} Computing", code=f"{college_name.replace(' ', '').upper()}PROG1")
        curriculum = CourseCatalogCurriculumVersion.objects.create(
            program=program, number=1, label="Pilot 2026/27",
            effective_academic_year="2026/27", status=CatalogRecordStatus.DRAFT,
        )
        year = CourseCatalogCurriculumYear.objects.create(curriculum=curriculum, title="Year 1", position=1)
        term = CourseCatalogCurriculumTerm.objects.create(year=year, title="Semester 1", position=1)
        course = CourseCatalogCourse.objects.create(
            site=site, organization_unit=department, code="SHARED101", slug="shared-101",
            title="Shared Foundations", status=CatalogRecordStatus.PUBLISHED,
            stewardship=stewardship, canonical_url="/academics/courses/shared-foundations",
        )
        assignment = CourseCatalogCurriculumAssignment.objects.create(
            site=site, program=program, course=course, term=term, curriculum_version=1,
            ects=ects, classification="CORE", status=CatalogRecordStatus.DRAFT,
        )
        CourseCatalogCurriculumVersion.objects.filter(pk=curriculum.pk).update(
            status=CatalogRecordStatus.PUBLISHED, is_current=True, published_at=timezone.now(),
        )
        CourseCatalogCurriculumAssignment.objects.filter(pk=assignment.pk).update(
            status=CatalogRecordStatus.PUBLISHED, published_at=timezone.now(),
        )
        pilot_programs.append((site, program, course))

    client = APIClient()
    for site, expected_code in ((site_a, "COLLEGEAPROG1"), (site_b, "COLLEGEBPROG1")):
        host = site.domains.get(is_primary=True).hostname
        programs = client.get("/api/v1/site-context/course-catalog/", HTTP_HOST=host)
        courses = client.get("/api/v1/site-context/course-catalog/courses/", HTTP_HOST=host)
        assert programs.status_code == courses.status_code == 200
        assert [row["code"] for row in programs.json()["results"]] == [expected_code]
        assert [row["code"] for row in courses.json()["results"]] == ["SHARED101"]

    main_host = main.domains.get(is_primary=True).hostname
    programs = client.get("/api/v1/site-context/course-catalog/", HTTP_HOST=main_host)
    courses = client.get("/api/v1/site-context/course-catalog/courses/", HTTP_HOST=main_host)
    assert programs.status_code == courses.status_code == 200
    assert {row["code"] for row in programs.json()["results"]} == {"COLLEGEAPROG1", "COLLEGEBPROG1"}
    assert [row["code"] for row in courses.json()["results"]] == ["SHARED101"]
    shared_detail = client.get(
        "/api/v1/site-context/course-catalog/courses/shared-101/", HTTP_HOST=main_host,
    )
    assert shared_detail.status_code == 200, shared_detail.content
    associations = shared_detail.json()["program_associations"]
    assert {row["program"]["code"]: row["ects"] for row in associations} == {
        "COLLEGEAPROG1": "6.00", "COLLEGEBPROG1": "9.00",
    }
