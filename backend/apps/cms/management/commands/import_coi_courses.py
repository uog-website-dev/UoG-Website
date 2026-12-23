"""Import COI programs and courses into Site UOG-COI Course Catalog."""

from __future__ import annotations

import json
import re
from decimal import Decimal
from pathlib import Path

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify

from apps.organizations.models import OrganizationUnit
from apps.sites.course_catalog import COURSE_CATALOG_MODULE_CODE, DEFAULT_COURSE_CATALOG_SETTINGS
from apps.sites.models import Module, Site
from apps.sites.models.course_catalog import (
    CatalogRecordStatus,
    CourseCatalogCourse,
    CourseCatalogCurriculumAssignment,
    CourseCatalogCurriculumTerm,
    CourseCatalogCurriculumVersion,
    CourseCatalogCurriculumYear,
    CourseCatalogProgram,
)
from apps.sites.models.course_catalog_settings import SiteCourseCatalogSettings
from apps.sites.selectors.modules import module_is_available
from apps.sites.services.modules import enable_module_for_site

SITE_CODE = "UOG-COI"


class Command(BaseCommand):
    help = "Import College of Informatics programs/courses from a capture JSON into UOG-COI."

    def add_arguments(self, parser):
        parser.add_argument("--actor", required=True, help="Username of the acting CMS administrator.")
        parser.add_argument(
            "--capture",
            default="docs/qa/coi-migration/programs.json",
            help="Path to programs.json produced by scripts/capture_coi_programs.py",
        )
        parser.add_argument("--site-code", default=SITE_CODE)
        parser.add_argument("--apply", action="store_true", help="Persist changes (otherwise dry-run).")
        parser.add_argument(
            "--replace",
            action="store_true",
            help="Refresh matching COI programs and append changed curricula without deleting history.",
        )

    def handle(self, *args, **options):
        actor = self._actor(options["actor"])
        site = self._site(options["site_code"])
        capture_path = Path(options["capture"])
        if not capture_path.is_file():
            raise CommandError(f"Capture file not found: {capture_path}")
        payload = json.loads(capture_path.read_text(encoding="utf-8"))
        programs = payload.get("programs") or []
        if not programs:
            raise CommandError("Capture file has no programs.")

        org = self._org(site)
        self.stdout.write(f"Site {site.code} org={org.code} actor={actor.username} apply={options['apply']}")

        plan_courses = {}
        for program in programs:
            for course in program.get("courses") or []:
                plan_courses.setdefault(course["code"], course)
        for course in payload.get("courses") or []:
            plan_courses.setdefault(course["code"], course)

        self.stdout.write(f"Plan: {len(programs)} programs, {len(plan_courses)} unique courses")
        for program in programs:
            self.stdout.write(
                f"  {program['code']}: {program['title']} "
                f"({len(program.get('courses') or [])} curriculum rows)"
            )

        if not options["apply"]:
            self.stdout.write(self.style.WARNING("Dry-run only. Re-run with --apply to import."))
            return

        with transaction.atomic():
            self._enable_module(site)
            self._ensure_settings(site, actor)
            self._check_conflicts(site, programs, replace=options["replace"])
            course_map = self._upsert_courses(site, org, actor, plan_courses)
            program_map = self._upsert_programs(site, org, actor, programs)
            for program in programs:
                self._upsert_curriculum(site, actor, program_map[program["code"]], course_map, program)

        self.stdout.write(
            self.style.SUCCESS(
                f"Imported {len(program_map)} programs and {len(course_map)} courses into {site.code}."
            )
        )

    def _actor(self, username: str):
        User = get_user_model()
        try:
            return User.objects.get(username=username)
        except User.DoesNotExist as error:
            raise CommandError(f"User {username!r} was not found.") from error

    def _site(self, code: str) -> Site:
        try:
            return Site.objects.select_related("organization_unit").get(code=code)
        except Site.DoesNotExist as error:
            raise CommandError(f"Site {code!r} was not found.") from error

    def _org(self, site: Site) -> OrganizationUnit:
        if not site.organization_unit_id:
            raise CommandError(f"Site {site.code} has no mapped organization_unit.")
        child = (
            OrganizationUnit.objects.filter(parent_id=site.organization_unit_id, code="CI").first()
            or OrganizationUnit.objects.filter(parent_id=site.organization_unit_id).order_by("id").first()
        )
        return child or site.organization_unit

    def _enable_module(self, site: Site):
        module = Module.objects.filter(code=COURSE_CATALOG_MODULE_CODE).first()
        if module is None:
            raise CommandError("COURSE_CATALOG module is not registered.")
        enable_module_for_site(site.pk, module.pk)
        if not module_is_available(site.pk, COURSE_CATALOG_MODULE_CODE):
            raise CommandError("COURSE_CATALOG could not be enabled for this site.")
        self.stdout.write("Enabled COURSE_CATALOG")

    def _ensure_settings(self, site: Site, actor):
        row, created = SiteCourseCatalogSettings.objects.get_or_create(
            site=site,
            defaults={
                **DEFAULT_COURSE_CATALOG_SETTINGS,
                "allow_program_without_current_curriculum": True,
                "public_aggregation_eligible": True,
                "created_by": actor,
                "updated_by": actor,
            },
        )
        changed = False
        if row.public_visibility != "PUBLIC":
            row.public_visibility = "PUBLIC"
            changed = True
        if not row.public_list_path:
            row.public_list_path = "/academics"
            changed = True
        if not row.allow_program_without_current_curriculum:
            row.allow_program_without_current_curriculum = True
            changed = True
        if not row.public_aggregation_eligible:
            row.public_aggregation_eligible = True
            changed = True
        if changed:
            row.updated_by = actor
            row.save()
        self.stdout.write(f"Course catalog settings ready (created={created})")

    def _check_conflicts(self, site, programs, *, replace):
        for raw in programs:
            code = raw["code"].strip().upper()
            program = CourseCatalogProgram.objects.select_for_update().filter(
                site=site, code=code, locale="en"
            ).first()
            if program is None:
                continue
            source = {"label": "Source programme page", "url": raw["url"]}
            if source not in program.external_references or not program.overview.endswith(
                " curriculum imported from the College of Informatics website.</p>"
            ):
                raise CommandError(f"{code}: independently managed program. Resolve the code collision first.")
            if not replace:
                raise CommandError(f"{code}: already imported. Review the capture before using --replace.")
            if not raw.get("courses") and program.curriculum_versions.exists():
                raise CommandError(f"{code}: empty replacement curriculum. Existing records retained.")

    def _upsert_courses(self, site, org, actor, plan_courses: dict) -> dict[str, CourseCatalogCourse]:
        result: dict[str, CourseCatalogCourse] = {}
        for code, raw in sorted(plan_courses.items()):
            if not re.fullmatch(r"[A-Z][A-Z0-9_-]{0,63}", code):
                self.stdout.write(self.style.WARNING(f"Skip invalid course code {code!r}"))
                continue
            slug = slugify(code.lower())[:255] or code.lower()
            title = (raw.get("title") or code).strip()[:255]
            hours = {
                "lecture": int(raw.get("lecture") or 0),
                "lab": int(raw.get("lab") or 0),
                "tutorial": int(raw.get("tutorial") or 0),
                "practical": 0,
                "other": 0,
            }
            existing = CourseCatalogCourse.objects.select_for_update().filter(site=site, code=code, locale="en").first()
            if existing:
                # Course records may also serve other programs. Never rewrite them on import.
                if (existing.title != title or existing.contact_hours != hours
                        or existing.status != CatalogRecordStatus.PUBLISHED):
                    raise CommandError(f"{code}: conflicting course. Reconcile it before importing.")
                result[code] = existing
                continue
            course = CourseCatalogCourse(
                site=site,
                organization_unit=org,
                code=code,
                slug=slug,
                title=title,
                description=f"<p>{title}</p>",
                contact_hours=hours,
                status=CatalogRecordStatus.PUBLISHED,
                stewardship=CourseCatalogCourse.Stewardship.CANONICAL,
                canonical_url=f"/academics/courses/{slug}",
                created_by=actor,
                updated_by=actor,
            )
            course.full_clean(exclude={"created_by", "updated_by"})
            course.save()
            result[code] = course
        self.stdout.write(f"Upserted {len(result)} courses.")
        return result

    def _upsert_programs(self, site, org, actor, programs: list[dict]) -> dict[str, CourseCatalogProgram]:
        result: dict[str, CourseCatalogProgram] = {}
        for raw in programs:
            code = raw["code"].strip().upper()
            slug = (raw.get("slug") or slugify(raw["title"]))[:255]
            admission = raw.get("admission_requirements") or ""
            admission_html = f"<p>{admission}</p>" if admission and not admission.startswith("<") else admission
            defaults = {
                "slug": slug,
                "title": raw["title"][:255],
                "summary": f"{raw['title']} at the College of Informatics, University of Gondar.",
                "description": f"<p>{raw['title']} offered by the College of Informatics.</p>",
                "overview": f"<p>{raw['title']} curriculum imported from the College of Informatics website.</p>",
                "admission_requirements": admission_html,
                "academic_level": raw.get("level") or "UNDERGRADUATE",
                "degree_award": (raw.get("degree_award") or raw["title"])[:255],
                "duration_unit": CourseCatalogProgram.DurationUnit.YEARS,
                "duration_value": int(raw.get("duration_years") or (2 if "MSC" in code else 4)),
                "study_modes": raw.get("study_modes") or ["FULL_TIME"],
                "delivery_language": "English",
                "external_references": [{"label": "Source programme page", "url": raw["url"]}],
                "status": CatalogRecordStatus.PUBLISHED,
                "stewardship": CourseCatalogProgram.Stewardship.LOCAL,
                "canonical_url": f"/academics/programs/{slug}",
                "organization_unit": org,
            }
            existing = CourseCatalogProgram.objects.filter(site=site, code=code, locale="en").first()
            if existing:
                for key, value in defaults.items():
                    setattr(existing, key, value)
                existing.updated_by = actor
                existing.full_clean(exclude={"created_by", "updated_by"})
                existing.save()
                result[code] = existing
                continue
            program = CourseCatalogProgram(
                site=site,
                code=code,
                locale="en",
                created_by=actor,
                updated_by=actor,
                **defaults,
            )
            program.full_clean(exclude={"created_by", "updated_by"})
            program.save()
            result[code] = program
        self.stdout.write(f"Upserted {len(result)} programs.")
        return result

    def _upsert_curriculum(self, site, actor, program: CourseCatalogProgram, course_map, raw: dict):
        rows = raw.get("courses") or []
        if not rows:
            self.stdout.write(f"  {program.code}: no curriculum tables on source (program record only)")
            return

        versions = CourseCatalogCurriculumVersion.objects.select_for_update().filter(program=program)
        latest = versions.order_by("-number").first()
        label = "Imported from coi.uog.edu.et"
        planned = []
        for row in rows:
            course = course_map.get(row["code"])
            if course is None:
                raise CommandError(f"Missing course {row['code']} for {program.code}")
            year = int(row.get("year") or 0)
            term = int(row.get("term") or 0)
            semester = int(row.get("semester") or 0)
            if not year or not term:
                year, term = divmod(max(semester - 1, 0), 2)
                year, term = year + 1, term + 1
            semester = semester or (year - 1) * 2 + term
            ects = Decimal(str(row.get("ects") or 3))
            if not ects.is_finite() or not 0 < ects <= 120:
                raise CommandError(f"Invalid ECTS for {course.code}")
            classification = row.get("classification") or CourseCatalogCurriculumAssignment.Classification.CORE
            planned.append((course.pk, year, term, semester, ects, classification))
        if latest:
            if not latest.is_current or latest.label != label:
                raise CommandError(f"{program.code}: resolve the existing curriculum before importing.")
            current = CourseCatalogCurriculumAssignment.objects.filter(
                program=program, curriculum_version=latest.number
            ).order_by("position").values_list(
                "course_id", "term__year__position", "term__position", "semester", "ects", "classification"
            )
            if list(current) == planned:
                return
        number = latest.number + 1 if latest else 1
        version = CourseCatalogCurriculumVersion.objects.create(
            program=program,
            number=number,
            label=label,
            based_on=latest,
            effective_academic_year="2024/25",
            status=CatalogRecordStatus.DRAFT,
            target_ects=None,
            ects_mismatch_policy=CourseCatalogCurriculumVersion.EctsMismatchPolicy.WARN,
            created_by=actor,
            updated_by=actor,
        )

        year_cache: dict[int, CourseCatalogCurriculumYear] = {}
        term_cache: dict[tuple[int, int], CourseCatalogCurriculumTerm] = {}

        def year_for(year_no: int) -> CourseCatalogCurriculumYear:
            if year_no not in year_cache:
                year_cache[year_no] = CourseCatalogCurriculumYear.objects.create(
                    curriculum=version,
                    title=f"Year {year_no}",
                    position=year_no,
                )
            return year_cache[year_no]

        def term_for(year_no: int, term_no: int) -> CourseCatalogCurriculumTerm:
            key = (year_no, term_no)
            if key not in term_cache:
                term_cache[key] = CourseCatalogCurriculumTerm.objects.create(
                    year=year_for(year_no),
                    title=f"Semester {term_no}",
                    position=term_no,
                )
            return term_cache[key]

        for position, (course_id, year_no, term_no, semester, ects_value, classification) in enumerate(planned, 1):
            assignment = CourseCatalogCurriculumAssignment(
                site=site,
                program=program,
                course_id=course_id,
                term=term_for(year_no, term_no),
                position=position,
                classification=classification,
                semester=semester,
                curriculum_version=number,
                ects=ects_value,
                status=CatalogRecordStatus.DRAFT,
                created_by=actor,
                updated_by=actor,
            )
            assignment.full_clean(exclude={"created_by", "updated_by", "published_at"})
            assignment.save()

        now = timezone.now()
        CourseCatalogCurriculumAssignment.objects.filter(program=program, curriculum_version=number).update(
            status=CatalogRecordStatus.PUBLISHED,
            published_at=now,
        )
        versions.filter(is_current=True).update(is_current=False)
        CourseCatalogCurriculumVersion.objects.filter(pk=version.pk).update(
            status=CatalogRecordStatus.PUBLISHED,
            is_current=True,
            published_at=now,
        )
        self.stdout.write(f"  {program.code}: published curriculum with {len(planned)} assignments")
