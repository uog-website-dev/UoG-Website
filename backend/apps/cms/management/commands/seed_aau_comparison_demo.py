"""Seed the AAU Builder Comparison Site with full module demo data.

Usage:
  python manage.py seed_aau_comparison_demo --site-code AAU-COMPARISON --actor-username devuser --replace
"""
from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone
from django.utils.text import slugify

from apps.api.models import Category
from apps.cms.event_domain import event_etag, publish_event
from apps.cms.event_models import Event, EventFormat, EventStatus
from apps.cms.event_person_models import EventPerson, SessionPerson, SessionPersonRole
from apps.cms.event_pilot import SEMINAR_SLUG, SYMPOSIUM_SLUG, seed_site_pilots
from apps.cms.event_session_models import EventSession, SessionStatus, SessionType, SessionVisibility
from apps.cms.job_category_domain import _unique_code
from apps.cms.job_pilot import PILOT_SLUGS as JOB_PILOT_SLUGS
from apps.cms.job_pilot import build_pilot_vacancies
from apps.cms.job_vacancy_models import Vacancy
from apps.cms.menu_cache import invalidate_menu_state
from apps.cms.menu_destinations import snapshot_items
from apps.cms.menu_models import Menu, MenuItem
from apps.cms.staff_affiliation_models import (
    StaffAffiliation,
    StaffAffiliationType,
    StaffAffiliationVisibility,
)
from apps.cms.staff_credential_models import StaffQualification
from apps.cms.staff_leadership_models import StaffLeadershipAssignment, StaffLeadershipRole
from apps.cms.staff_profile_models import StaffProfile, StaffProfileCategory, StaffProfileStatus
from apps.cms.staff_research_models import (
    StaffProfileKeyword,
    StaffPublication,
    StaffPublicationAssociation,
    StaffPublicationType,
    StaffResearchKeyword,
)
from apps.organizations.models import OrganizationUnit
from apps.sites.course_catalog import COURSE_CATALOG_MODULE_CODE, DEFAULT_COURSE_CATALOG_SETTINGS
from apps.sites.events import EVENTS_MODULE_CODE
from apps.sites.jobs import JOB_NOTICE_BOARD_MODULE_CODE, ensure_job_notice_settings
from apps.sites.models import Module, Site
from apps.sites.models.course_catalog import (
    CatalogRecordStatus,
    CourseCatalogCourse,
    CourseCatalogCourseRelationship,
    CourseCatalogCurriculumAssignment,
    CourseCatalogProgram,
)
from apps.sites.models.course_catalog_settings import SiteCourseCatalogSettings
from apps.sites.selectors.modules import module_is_available
from apps.sites.services.modules import enable_module_for_site
from apps.sites.staff import STAFF_DIRECTORY_MODULE_CODE

DEMO_COURSE_CODES = (
    "CS101", "CS102", "CS201", "CS220", "CS230",
    "CS310", "CS320", "CS340", "CS410", "CS450",
)
DEMO_PROGRAM_CODES = ("BSCS", "MSCS")
DEMO_STAFF_SLUGS = (
    "demo-ada-lovelace",
    "demo-yonas-alemu",
    "demo-selamawit-desta",
    "demo-hanna-bekele",
    "demo-mulugeta-tadesse",
    "demo-rahel-asenake",
    "demo-daniel-kebede",
    "demo-helen-girma",
    "demo-abebe-tesfaye",
    "demo-meron-worku",
)
DEMO_EVENT_SLUGS = (
    SEMINAR_SLUG,
    SYMPOSIUM_SLUG,
    "demo-open-day",
    "demo-graduation-week",
    "demo-research-colloquium",
)
HEADER_MENU_NAME = "AAU comparison header"
TZ = "Africa/Addis_Ababa"


class Command(BaseCommand):
    help = "Seed full Courses, Staff, Events, Jobs, and header menu on AAU-COMPARISON for demos."

    def add_arguments(self, parser):
        parser.add_argument("--site-id", type=int)
        parser.add_argument("--site-code", type=str, default="AAU-COMPARISON")
        parser.add_argument("--actor-username", type=str, default="devuser")
        parser.add_argument(
            "--replace",
            action="store_true",
            help="Replace existing demo rows for courses/staff/events/jobs before seeding.",
        )

    def handle(self, *args, **options):
        site = self._site(options)
        actor = self._actor(options)
        org = self._org(site)

        self._enable_modules(site)
        self._ensure_catalog_settings(site, actor)

        if options["replace"]:
            self._replace_demo_rows(site)

        courses = self._seed_courses(site, org, actor)
        programs = self._seed_programs(site, org, actor, courses)
        staff = self._seed_staff(site, org, actor)
        events = self._seed_events(site, actor)
        jobs = self._seed_jobs(site, org, actor)
        menu_labels = self._seed_header_menu(site)

        self.stdout.write(self.style.SUCCESS(
            "AAU comparison demo ready: "
            f"courses={len(courses)} programs={len(programs)} "
            f"staff={len(staff)} events={len(events)} jobs={len(jobs)} "
            f"header={menu_labels}"
        ))
        hosts = list(site.domains.values_list("hostname", flat=True))
        self.stdout.write(f"Public hosts: {hosts}")

    def _site(self, options) -> Site:
        if options.get("site_id"):
            try:
                return Site.objects.select_related("organization_unit").get(pk=options["site_id"])
            except Site.DoesNotExist as error:
                raise CommandError("Site id was not found.") from error
        code = (options.get("site_code") or "").strip()
        try:
            return Site.objects.select_related("organization_unit").get(code=code)
        except Site.DoesNotExist as error:
            raise CommandError(f"Site code {code!r} was not found.") from error

    def _actor(self, options):
        username = (options.get("actor_username") or "").strip()
        if not username:
            raise CommandError("--actor-username is required.")
        User = get_user_model()
        try:
            return User.objects.get(username=username)
        except User.DoesNotExist as error:
            raise CommandError(f"User {username!r} was not found.") from error

    def _org(self, site: Site) -> OrganizationUnit:
        if not site.organization_unit_id:
            raise CommandError(f"Site {site.code} has no mapped organization_unit.")
        child = (
            OrganizationUnit.objects.filter(parent_id=site.organization_unit_id, code="CI").first()
            or OrganizationUnit.objects.filter(parent_id=site.organization_unit_id).order_by("id").first()
        )
        return child or site.organization_unit

    def _enable_modules(self, site: Site):
        for code in (
            COURSE_CATALOG_MODULE_CODE,
            STAFF_DIRECTORY_MODULE_CODE,
            EVENTS_MODULE_CODE,
            JOB_NOTICE_BOARD_MODULE_CODE,
            "MENUS",
            "DOCUMENTS",
            "PAGES",
            "POSTS",
        ):
            module = Module.objects.filter(code=code).first()
            if module is None:
                self.stdout.write(self.style.WARNING(f"Module {code} is not registered; skipped."))
                continue
            enable_module_for_site(site.pk, module.pk)
            self.stdout.write(f"Enabled {code}")

    def _ensure_catalog_settings(self, site: Site, actor):
        row, created = SiteCourseCatalogSettings.objects.get_or_create(
            site=site,
            defaults={
                **DEFAULT_COURSE_CATALOG_SETTINGS,
                "created_by": actor,
                "updated_by": actor,
            },
        )
        if not created:
            changed = False
            if row.public_visibility != "PUBLIC":
                row.public_visibility = "PUBLIC"
                changed = True
            if not row.public_list_path:
                row.public_list_path = "/academics"
                changed = True
            if changed:
                row.updated_by = actor
                row.save()
        self.stdout.write(f"Course catalog settings ready (created={created})")

    def _replace_demo_rows(self, site: Site):
        CourseCatalogCurriculumAssignment.objects.filter(site=site, course__code__in=DEMO_COURSE_CODES).delete()
        CourseCatalogCourseRelationship.objects.filter(course__site=site, course__code__in=DEMO_COURSE_CODES).delete()
        # Courses/programs cannot be deleted once created — archive instead when present.
        CourseCatalogCourse.objects.filter(site=site, code__in=DEMO_COURSE_CODES).update(
            status=CatalogRecordStatus.ARCHIVED,
        )
        CourseCatalogProgram.objects.filter(site=site, code__in=DEMO_PROGRAM_CODES).update(
            status=CatalogRecordStatus.ARCHIVED,
        )
        # Re-use codes by flipping archived rows back after replace via unique constraint —
        # so hard-delete is blocked. Rename archived codes out of the way.
        for course in CourseCatalogCourse.objects.filter(site=site, code__in=DEMO_COURSE_CODES):
            CourseCatalogCourse.objects.filter(pk=course.pk).update(
                code=f"X{course.code}{course.pk}"[:64],
                slug=f"archived-{course.slug}-{course.pk}"[:255],
            )
        for program in CourseCatalogProgram.objects.filter(site=site, code__in=DEMO_PROGRAM_CODES):
            CourseCatalogProgram.objects.filter(pk=program.pk).update(
                code=f"X{program.code}{program.pk}"[:64],
                slug=f"archived-{program.slug}-{program.pk}"[:255],
            )

        StaffProfile.objects.filter(home_site=site, slug__in=DEMO_STAFF_SLUGS).delete()
        StaffProfile.objects.filter(home_site=site, slug__in=("pilot-ada-lovelace", "pilot-draft-faculty")).delete()
        site.events.filter(slug__in=DEMO_EVENT_SLUGS).delete()
        Vacancy.objects.filter(site=site, slug__in=JOB_PILOT_SLUGS).delete()
        self.stdout.write("Replaced previous demo rows.")

    def _seed_courses(self, site, org, actor) -> dict[str, CourseCatalogCourse]:
        if not module_is_available(site.pk, COURSE_CATALOG_MODULE_CODE):
            raise CommandError("COURSE_CATALOG is not enabled.")

        blueprint = [
            ("CS101", "Introduction to Programming", "Foundations of procedural and object-oriented programming.",
             {"lecture": 3, "lab": 2, "tutorial": 1, "practical": 0, "other": 0},
             ["Write correct programs in a high-level language.", "Apply basic debugging techniques."]),
            ("CS102", "Data Structures", "Linear and non-linear structures with complexity analysis.",
             {"lecture": 3, "lab": 2, "tutorial": 1, "practical": 0, "other": 0},
             ["Implement classic data structures.", "Analyze asymptotic complexity."]),
            ("CS201", "Algorithms", "Design and analysis of efficient algorithms.",
             {"lecture": 3, "lab": 1, "tutorial": 1, "practical": 0, "other": 0},
             ["Select algorithms for common problem classes.", "Prove basic correctness arguments."]),
            ("CS220", "Database Systems", "Relational modeling, SQL, and transaction fundamentals.",
             {"lecture": 3, "lab": 2, "tutorial": 0, "practical": 1, "other": 0},
             ["Design normalized schemas.", "Write efficient SQL queries."]),
            ("CS230", "Computer Networks", "Layered network architectures and Internet protocols.",
             {"lecture": 3, "lab": 1, "tutorial": 1, "practical": 0, "other": 0},
             ["Explain the TCP/IP stack.", "Configure basic network services."]),
            ("CS310", "Operating Systems", "Processes, memory, concurrency, and file systems.",
             {"lecture": 3, "lab": 2, "tutorial": 0, "practical": 0, "other": 0},
             ["Explain process scheduling.", "Implement concurrency primitives."]),
            ("CS320", "Software Engineering", "Requirements, design, testing, and team delivery.",
             {"lecture": 2, "lab": 0, "tutorial": 1, "practical": 2, "other": 0},
             ["Apply iterative delivery practices.", "Produce maintainable designs."]),
            ("CS340", "Artificial Intelligence", "Search, knowledge representation, and machine learning intro.",
             {"lecture": 3, "lab": 1, "tutorial": 1, "practical": 0, "other": 0},
             ["Apply search and ML baselines.", "Evaluate model quality carefully."]),
            ("CS410", "Distributed Systems", "Replication, consistency, and fault-tolerant services.",
             {"lecture": 3, "lab": 1, "tutorial": 1, "practical": 0, "other": 0},
             ["Reason about consistency models.", "Design resilient service topologies."]),
            ("CS450", "Capstone Project", "Team project delivering a production-ready campus system.",
             {"lecture": 1, "lab": 0, "tutorial": 0, "practical": 4, "other": 1},
             ["Deliver a complete software product.", "Defend design trade-offs publicly."]),
        ]
        courses: dict[str, CourseCatalogCourse] = {}
        for code, title, description, hours, outcomes in blueprint:
            slug = slugify(f"{code}-{title}")
            course = CourseCatalogCourse(
                site=site,
                organization_unit=org,
                code=code,
                slug=slug,
                title=title,
                description=description,
                syllabus=(
                    f"<h2>{title}</h2>"
                    f"<p>{description}</p>"
                    "<h3>Assessment</h3><p>Continuous assessment 40%, final examination 60%.</p>"
                    "<h3>Resources</h3><p>Lecture notes, lab manuals, and open textbooks.</p>"
                ),
                learning_outcomes=[
                    {"id": str(index + 1), "text": f"<p>{text}</p>", "order": index}
                    for index, text in enumerate(outcomes)
                ],
                contact_hours=hours,
                status=CatalogRecordStatus.PUBLISHED,
                stewardship=CourseCatalogCourse.Stewardship.CANONICAL,
                canonical_url=f"/academics/courses/{slug}",
                created_by=actor,
                updated_by=actor,
            )
            course.full_clean(exclude={"created_by", "updated_by"})
            course.save()
            courses[code] = course

        # Prerequisites / corequisites for a realistic catalog graph.
        pairs = (
            ("CS102", "CS101", CourseCatalogCourseRelationship.Kind.PREREQUISITE, "Required programming foundation."),
            ("CS201", "CS102", CourseCatalogCourseRelationship.Kind.PREREQUISITE, "Requires data structures."),
            ("CS220", "CS102", CourseCatalogCourseRelationship.Kind.PREREQUISITE, "Requires data structures."),
            ("CS310", "CS201", CourseCatalogCourseRelationship.Kind.PREREQUISITE, "Requires algorithms."),
            ("CS320", "CS220", CourseCatalogCourseRelationship.Kind.PREREQUISITE, "Requires databases."),
            ("CS340", "CS201", CourseCatalogCourseRelationship.Kind.PREREQUISITE, "Requires algorithms."),
            ("CS410", "CS310", CourseCatalogCourseRelationship.Kind.PREREQUISITE, "Requires operating systems."),
            ("CS410", "CS230", CourseCatalogCourseRelationship.Kind.PREREQUISITE, "Requires networks."),
            ("CS450", "CS320", CourseCatalogCourseRelationship.Kind.PREREQUISITE, "Capstone after SE."),
            ("CS450", "CS340", CourseCatalogCourseRelationship.Kind.COREQUISITE, "May run with AI elective."),
        )
        for course_code, related_code, kind, notes in pairs:
            CourseCatalogCourseRelationship.objects.create(
                course=courses[course_code],
                related_course=courses[related_code],
                kind=kind,
                notes=notes,
                created_by=actor,
                updated_by=actor,
            )
        self.stdout.write(f"Seeded {len(courses)} published courses.")
        return courses

    def _seed_programs(self, site, org, actor, courses) -> dict[str, CourseCatalogProgram]:
        undergrad = CourseCatalogProgram(
            site=site,
            organization_unit=org,
            code="BSCS",
            slug="bsc-computer-science",
            title="BSc Computer Science",
            summary="Four-year undergraduate programme in computing systems and software.",
            description="<p>Prepares graduates for software engineering, systems, and research pathways.</p>",
            overview="<p>Core computing with electives in AI, networks, and distributed systems.</p>",
            objectives="<p>Build strong foundations in algorithms, systems, and professional practice.</p>",
            learning_outcomes=[
                {"id": "1", "text": "<p>Design and implement reliable software systems.</p>", "order": 0},
                {"id": "2", "text": "<p>Analyze computational problems rigorously.</p>", "order": 1},
                {"id": "3", "text": "<p>Communicate technical work to academic and industry audiences.</p>", "order": 2},
            ],
            admission_requirements="<p>University entrance examination plus mathematics and English readiness.</p>",
            graduation_requirements="<p>Complete 240 ECTS including the capstone project with a passing grade.</p>",
            career_opportunities="<p>Software engineer, systems analyst, data engineer, research assistant.</p>",
            delivery_language="English",
            academic_contact={
                "name": "Office of Undergraduate Studies",
                "email": "cs-undergrad@uog.edu.et",
                "phone": "+251-58-114-0000",
            },
            admission_notes="<p>Applications open each summer semester.</p>",
            external_references=[
                {"label": "Faculty handbook", "url": "https://www.uog.edu.et/"},
            ],
            academic_level="UNDERGRADUATE",
            degree_award="Bachelor of Science in Computer Science",
            duration_unit=CourseCatalogProgram.DurationUnit.YEARS,
            duration_value=4,
            study_modes=["FULL_TIME"],
            contacts=[
                {"role": "Program coordinator", "name": "Dr. Yonas Alemu", "email": "yonas.demo@uog.edu.et"},
            ],
            status=CatalogRecordStatus.PUBLISHED,
            stewardship=CourseCatalogProgram.Stewardship.LOCAL,
            canonical_url="/academics/programs/bsc-computer-science",
            created_by=actor,
            updated_by=actor,
        )
        undergrad.full_clean(exclude={"created_by", "updated_by"})
        undergrad.save()

        postgrad = CourseCatalogProgram(
            site=site,
            organization_unit=org,
            code="MSCS",
            slug="msc-computer-science",
            title="MSc Computer Science",
            summary="Two-year postgraduate programme emphasizing research and advanced systems.",
            description="<p>Advanced coursework with a supervised thesis track.</p>",
            overview="<p>Focus areas include AI, distributed systems, and software engineering research.</p>",
            objectives="<p>Prepare graduates for doctoral study and senior engineering roles.</p>",
            learning_outcomes=[
                {"id": "1", "text": "<p>Conduct independent computing research.</p>", "order": 0},
                {"id": "2", "text": "<p>Publish or present peer-reviewed findings.</p>", "order": 1},
            ],
            admission_requirements="<p>BSc in Computer Science or related field with strong GPA.</p>",
            graduation_requirements="<p>Complete coursework and defend a thesis.</p>",
            career_opportunities="<p>Senior engineer, research scientist, university lecturer.</p>",
            delivery_language="English",
            academic_contact={
                "name": "Graduate School Liaison",
                "email": "cs-grad@uog.edu.et",
            },
            academic_level="POSTGRADUATE",
            degree_award="Master of Science in Computer Science",
            duration_unit=CourseCatalogProgram.DurationUnit.YEARS,
            duration_value=2,
            study_modes=["FULL_TIME", "PART_TIME"],
            contacts=[
                {"role": "Graduate coordinator", "name": "Prof. Selamawit Desta", "email": "selamawit.demo@uog.edu.et"},
            ],
            status=CatalogRecordStatus.PUBLISHED,
            stewardship=CourseCatalogProgram.Stewardship.LOCAL,
            canonical_url="/academics/programs/msc-computer-science",
            created_by=actor,
            updated_by=actor,
        )
        postgrad.full_clean(exclude={"created_by", "updated_by"})
        postgrad.save()

        undergrad_plan = [
            ("CS101", 1, "6.00", "CORE"),
            ("CS102", 2, "6.00", "CORE"),
            ("CS201", 3, "6.00", "CORE"),
            ("CS220", 3, "5.00", "CORE"),
            ("CS230", 4, "5.00", "CORE"),
            ("CS310", 5, "6.00", "CORE"),
            ("CS320", 5, "6.00", "CORE"),
            ("CS340", 6, "5.00", "ELECTIVE"),
            ("CS410", 7, "6.00", "ELECTIVE"),
            ("CS450", 8, "12.00", "CORE"),
        ]
        for course_code, semester, ects, classification in undergrad_plan:
            assignment = CourseCatalogCurriculumAssignment(
                site=site,
                program=undergrad,
                course=courses[course_code],
                curriculum_version=1,
                semester=semester,
                ects=Decimal(ects),
                classification=classification,
                status=CatalogRecordStatus.PUBLISHED,
                published_at=timezone.now(),
                created_by=actor,
                updated_by=actor,
            )
            assignment.save()

        for course_code, semester, ects, classification in (
            ("CS340", 1, "6.00", "CORE"),
            ("CS410", 1, "6.00", "CORE"),
            ("CS450", 2, "12.00", "CORE"),
        ):
            assignment = CourseCatalogCurriculumAssignment(
                site=site,
                program=postgrad,
                course=courses[course_code],
                curriculum_version=1,
                semester=semester,
                ects=Decimal(ects),
                classification=classification,
                status=CatalogRecordStatus.PUBLISHED,
                published_at=timezone.now(),
                created_by=actor,
                updated_by=actor,
            )
            assignment.save()

        self.stdout.write("Seeded BSCS and MSCS programs with curriculum assignments.")
        return {"BSCS": undergrad, "MSCS": postgrad}

    def _seed_staff(self, site, org, actor) -> list[StaffProfile]:
        if not module_is_available(site.pk, STAFF_DIRECTORY_MODULE_CODE):
            raise CommandError("STAFF_DIRECTORY is not enabled.")

        now = timezone.now()
        blueprints = [
            ("demo-ada-lovelace", "Ada Lovelace", "Dr. Ada Lovelace", "Dean of Computing",
             "ada.demo@uog.edu.et", "Innovation Complex 201", StaffLeadershipRole.DEAN,
             "Dean of Computing", "PhD", "Computer Science", "Distributed Systems",
             "Foundations of University Staff Directories", "10.5555/uog-demo-ada"),
            ("demo-yonas-alemu", "Yonas Alemu", "Dr. Yonas Alemu", "Associate Professor of Algorithms",
             "yonas.demo@uog.edu.et", "Informatics 118", None, "",
             "PhD", "Algorithms", "Algorithms", "Practical Algorithm Design for Campus Systems", "10.5555/uog-demo-yonas"),
            ("demo-selamawit-desta", "Selamawit Desta", "Prof. Selamawit Desta", "Professor of Health Informatics",
             "selamawit.demo@uog.edu.et", "CMHS Block B 12", StaffLeadershipRole.DIRECTOR,
             "Graduate Program Director", "PhD", "Health Informatics", "Health Informatics",
             "Clinical Data Interoperability in Ethiopian Hospitals", "10.5555/uog-demo-selam"),
            ("demo-hanna-bekele", "Hanna Bekele", "Dr. Hanna Bekele", "Research Methods Lead",
             "hanna.demo@uog.edu.et", "Graduate School 3", None, "",
             "PhD", "Research Methods", "Research Integrity", "Reproducible Campus Studies", "10.5555/uog-demo-hanna"),
            ("demo-mulugeta-tadesse", "Mulugeta Tadesse", "Mr. Mulugeta Tadesse", "Senior Lecturer in Networks",
             "mulugeta.demo@uog.edu.et", "Informatics 220", None, "",
             "MSc", "Computer Networks", "Computer Networks", "Campus Network Resilience Patterns", "10.5555/uog-demo-mulugeta"),
            ("demo-rahel-asenake", "Rahel Asenake", "Ms. Rahel Asenake", "Lecturer in Software Engineering",
             "rahel.demo@uog.edu.et", "Informatics 105", None, "",
             "MSc", "Software Engineering", "Software Engineering", "Team Delivery in Academic Capstones", "10.5555/uog-demo-rahel"),
            ("demo-daniel-kebede", "Daniel Kebede", "Dr. Daniel Kebede", "Assistant Professor of AI",
             "daniel.demo@uog.edu.et", "AI Lab 2", None, "",
             "PhD", "Artificial Intelligence", "Machine Learning", "Low-resource Language Models for Amharic", "10.5555/uog-demo-daniel"),
            ("demo-helen-girma", "Helen Girma", "Dr. Helen Girma", "Assistant Professor of Databases",
             "helen.demo@uog.edu.et", "Informatics 210", None, "",
             "PhD", "Database Systems", "Data Management", "Transactional Integrity in Campus Registries", "10.5555/uog-demo-helen"),
            ("demo-abebe-tesfaye", "Abebe Tesfaye", "Mr. Abebe Tesfaye", "Laboratory Coordinator",
             "abebe.demo@uog.edu.et", "Labs Wing 1", None, "",
             "BSc", "Information Technology", "Systems Administration", "Open Lab Scheduling for Teaching Clusters", "10.5555/uog-demo-abebe"),
            ("demo-meron-worku", "Meron Worku", "Ms. Meron Worku", "Academic Advisor",
             "meron.demo@uog.edu.et", "Student Success 4", None, "",
             "MA", "Higher Education", "Student Success", "Advising Pathways in Computing Programmes", "10.5555/uog-demo-meron"),
        ]
        created: list[StaffProfile] = []
        for index, row in enumerate(blueprints):
            (
                slug, full_name, display_name, title, email, office, leadership_role, leadership_title,
                degree, field, keyword_label, publication_title, doi,
            ) = row
            profile = StaffProfile.objects.create(
                home_site=site,
                steward_organization=site.organization_unit,
                slug=slug,
                full_name=full_name,
                display_name=display_name,
                category=(
                    StaffProfileCategory.FACULTY
                    if "Lab" not in title and "Advisor" not in title
                    else StaffProfileCategory.ADMINISTRATIVE
                ),
                professional_title=title,
                institutional_email=email,
                office_location=office,
                contact_visibility={
                    "photo": True,
                    "institutional_email": True,
                    "office_location": True,
                },
                biography=(
                    f"{display_name} serves the University of Gondar computing community. "
                    f"Research and teaching focus on {keyword_label.lower()}."
                ),
                status=StaffProfileStatus.PUBLISHED,
                published_at=now,
                created_by=actor,
                updated_by=actor,
            )
            StaffAffiliation.objects.create(
                staff_profile=profile,
                organization=org,
                position=title,
                rank="Faculty" if profile.category == StaffProfileCategory.FACULTY else "Staff",
                affiliation_type=StaffAffiliationType.PRIMARY_APPOINTMENT,
                visibility=StaffAffiliationVisibility.PUBLIC,
                is_primary=True,
                created_by=actor,
                updated_by=actor,
            )
            StaffQualification.objects.create(
                staff_profile=profile,
                degree=degree,
                field=field,
                institution="University of Gondar",
                year_completed=2010 + (index % 12),
                created_by=actor,
                updated_by=actor,
            )
            keyword, _ = StaffResearchKeyword.objects.get_or_create(
                normalized=keyword_label.lower(),
                defaults={"label": keyword_label},
            )
            StaffProfileKeyword.objects.create(staff_profile=profile, keyword=keyword, sort_order=0)
            publication = StaffPublication.objects.create(
                home_site=site,
                title=publication_title,
                authors=display_name,
                year=2024 + (index % 3),
                venue="Journal of Institutional Computing",
                doi=doi,
                doi_normalized=doi.lower(),
                publication_type=StaffPublicationType.JOURNAL,
                created_by=actor,
                updated_by=actor,
            )
            StaffPublicationAssociation.objects.create(
                staff_profile=profile, publication=publication, sort_order=0,
            )
            if leadership_role is not None:
                StaffLeadershipAssignment.objects.create(
                    staff_profile=profile,
                    organization=site.organization_unit,
                    role=leadership_role,
                    role_title=leadership_title or title,
                    is_public=True,
                    is_exclusive=True,
                    sort_order=index + 1,
                    created_by=actor,
                    updated_by=actor,
                )
            created.append(profile)
        self.stdout.write(f"Seeded {len(created)} published staff profiles.")
        return created

    def _seed_events(self, site, actor) -> list[Event]:
        if not module_is_available(site.pk, EVENTS_MODULE_CODE):
            raise CommandError("EVENTS is not enabled.")

        pilots = seed_site_pilots(site, actor=actor)
        events = [bundle["event"] for bundle in pilots.values()]

        now = timezone.now().replace(microsecond=0)
        extras = [
            {
                "title": "Campus Open Day",
                "slug": "demo-open-day",
                "summary": "Visit computing labs, meet faculty, and tour student services.",
                "description": "<p>Families and prospective students explore programmes, scholarships, and campus life.</p>",
                "starts_at": now + timedelta(days=21),
                "hours": 6,
                "format": EventFormat.PHYSICAL,
                "venue": "Main Plaza",
                "capacity": 300,
                "sessions": (("Campus Tour", SessionType.OTHER, "Plaza"), ("Programme Fair", SessionType.PANEL, "Hall A")),
            },
            {
                "title": "Graduation Week Showcase",
                "slug": "demo-graduation-week",
                "summary": "Capstone demos and employer networking for graduating cohorts.",
                "description": "<p>Students present projects to faculty, alumni, and industry partners.</p>",
                "starts_at": now + timedelta(days=35),
                "hours": 8,
                "format": EventFormat.HYBRID,
                "venue": "Innovation Complex",
                "online_url": "https://meet.example.edu/graduation-showcase",
                "capacity": 200,
                "sessions": (("Capstone Demos", SessionType.OTHER, "Gallery"), ("Employer Roundtable", SessionType.PANEL, "Auditorium")),
            },
            {
                "title": "Faculty Research Colloquium",
                "slug": "demo-research-colloquium",
                "summary": "Monthly colloquium featuring AI and systems research.",
                "description": "<p>Short talks with discussion for graduate students and faculty.</p>",
                "starts_at": now + timedelta(days=10),
                "hours": 2,
                "format": EventFormat.PHYSICAL,
                "venue": "Seminar Room 4",
                "capacity": 60,
                "sessions": (("Invited Talk", SessionType.KEYNOTE, "Seminar Room 4"),),
            },
        ]
        for spec in extras:
            start = spec["starts_at"]
            end = start + timedelta(hours=spec["hours"])
            event = Event.objects.create(
                site=site,
                title=spec["title"],
                slug=spec["slug"],
                summary=spec["summary"],
                description=spec["description"],
                status=EventStatus.DRAFT,
                starts_at=start,
                ends_at=end,
                timezone=TZ,
                format=spec["format"],
                venue=spec["venue"],
                online_url=spec.get("online_url", ""),
                organizer_name="College of Informatics",
                registration_required=True,
                registration_open=True,
                registration_capacity=spec["capacity"],
                waitlist_enabled=True,
                registration_required_fields=["participant_name", "email"],
                registration_notice="Bring a campus ID when attending in person.",
                created_by=actor,
                updated_by=actor,
            )
            person = EventPerson.objects.create(
                event=event,
                display_name="Dr. Ada Lovelace",
                affiliation="College of Informatics",
                biography="<p>Faculty host for the session.</p>",
                visibility="PUBLIC",
                sort_order=0,
                created_by=actor,
                updated_by=actor,
            )
            for order, (title, session_type, room) in enumerate(spec["sessions"]):
                session_start = start + timedelta(minutes=30 * order)
                session = EventSession.objects.create(
                    event=event,
                    day_date=timezone.localtime(start, ZoneInfo(TZ)).date(),
                    starts_at=session_start,
                    ends_at=session_start + timedelta(minutes=75),
                    title=title,
                    description=f"<p>{title} session.</p>",
                    session_type=session_type,
                    venue_room=room,
                    track="Main",
                    sort_order=order,
                    visibility=SessionVisibility.PUBLIC,
                    status=SessionStatus.SCHEDULED,
                    created_by=actor,
                    updated_by=actor,
                )
                SessionPerson.objects.create(
                    session=session,
                    person=person,
                    role=SessionPersonRole.SPEAKER if order == 0 else SessionPersonRole.MODERATOR,
                    sort_order=0,
                    created_by=actor,
                    updated_by=actor,
                )
            events.append(event)

        for event in events:
            if event.status != EventStatus.PUBLISHED:
                publish_event(event, actor=actor, expected=event_etag(event))
        self.stdout.write(f"Seeded and published {len(events)} events.")
        return events

    def _seed_jobs(self, site, org, actor) -> list[Vacancy]:
        if not module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
            self.stdout.write(self.style.WARNING("JOB_NOTICE_BOARD not enabled; skipping jobs."))
            return []
        ensure_job_notice_settings(site)
        category = Category.objects.filter(
            site_id=site.pk, kind=Category.Kind.JOBS, slug="academic", is_active=True,
        ).first()
        if category is None:
            category = Category(
                site=site,
                kind=Category.Kind.JOBS,
                code=_unique_code(site, "academic"),
                name="Academic",
                slug="academic",
                description="Academic vacancies",
                position=0,
                is_active=True,
                created_by=actor,
                updated_by=actor,
            )
            category.full_clean()
            category.save()
        rows = build_pilot_vacancies(
            site, site.organization_unit, actor=actor, now=timezone.now(), ref_suffix=site.code,
        )
        for vacancy in rows.values():
            vacancy.categories.set([category])
        published = [row for row in rows.values() if row.status == "PUBLISHED"]
        self.stdout.write(f"Seeded {len(rows)} job vacancies ({len(published)} published).")
        return list(rows.values())

    def _seed_header_menu(self, site: Site) -> list[str]:
        menu = Menu.objects.filter(site=site, name=HEADER_MENU_NAME).first()
        if menu is None:
            menu = Menu.objects.create(
                site=site,
                name=HEADER_MENU_NAME,
                code="aau-header",
                location="",
                is_active=True,
            )

        # Keep existing About page destination if present.
        about = menu.items.filter(label__iexact="About", item_type="page").first()
        about_page_id = about.page_id if about is not None else None

        # Parent FKs are PROTECT — clear leaves before parents.
        while menu.items.exists():
            menu.items.filter(children__isnull=True).delete()
        labels: list[str] = []
        order = 0

        def add_item(*, label: str, item_type: str, target: str = "", parent=None, description: str = "", page_id=None):
            nonlocal order
            item = MenuItem.objects.create(
                menu=menu,
                site=site,
                label=label,
                description=description,
                item_type=item_type,
                target=target,
                page_id=page_id,
                parent=parent,
                sort_order=order if parent is None else MenuItem.objects.filter(menu=menu, parent=parent).count(),
                is_active=True,
            )
            if parent is None:
                labels.append(label)
                order += 1
            return item

        add_item(label="Home", item_type="custom", target="/")
        if about_page_id is not None:
            # Nesting (not descriptions) drives the mega menu: column headings
            # are the depth-1 items that themselves have children.
            about_root = add_item(label="About", item_type="page", page_id=about_page_id)
            about_identity = add_item(label="Identity", item_type="custom", target="/about", parent=about_root)
            add_item(label="History", item_type="custom", target="/about", parent=about_identity)
            add_item(label="Leadership", item_type="custom", target="/about", parent=about_identity)
            about_campus = add_item(label="Campus", item_type="custom", target="/about", parent=about_root)
            add_item(label="Media Gallery", item_type="custom", target="/about", parent=about_campus)
            add_item(label="Contact", item_type="custom", target="/about", parent=about_campus)

        academics = add_item(label="Academics", item_type="custom", target="/academics")
        programmes = add_item(label="Programmes", item_type="custom", target="/academics", parent=academics)
        add_item(label="Undergraduate", item_type="custom", target="/academics", parent=programmes)
        add_item(label="Graduate", item_type="custom", target="/academics", parent=programmes)
        courses = add_item(label="Courses", item_type="custom", target="/academics", parent=academics)
        add_item(label="Course catalogue", item_type="custom", target="/academics", parent=courses)
        add_item(label="Staff directory", item_type="staff", parent=academics)

        add_item(label="Staff", item_type="staff")
        add_item(label="Events", item_type="events")
        add_item(label="Documents", item_type="docs")
        if module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
            add_item(label="Jobs", item_type="jobs")
        add_item(label="News", item_type="custom", target="/posts")

        menu.published_items = snapshot_items(menu)
        menu.is_active = True
        menu.save(update_fields=["published_items", "is_active", "updated_at"])
        invalidate_menu_state(site.pk, "header", False)
        self.stdout.write(f"Header menu published with: {labels}")
        return labels
