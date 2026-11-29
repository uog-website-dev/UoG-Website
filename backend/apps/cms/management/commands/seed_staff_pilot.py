"""Seed representative pilot Staff profiles on a Site for release rehearsal.

Usage:
  python manage.py seed_staff_pilot --site-code COLLEGE
  python manage.py seed_staff_pilot --site-code COLLEGE --secondary-org-code RESEARCH --publish --actor-username site-admin
"""
from __future__ import annotations

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from apps.cms.staff_affiliation_models import (
    StaffAffiliation,
    StaffAffiliationType,
    StaffAffiliationVisibility,
)
from apps.cms.staff_credential_models import StaffQualification
from apps.cms.staff_leadership_models import (
    StaffLeadershipAssignment,
    StaffLeadershipRole,
)
from apps.cms.staff_profile_models import (
    StaffProfile,
    StaffProfileCategory,
    StaffProfileStatus,
)
from apps.cms.staff_research_models import (
    StaffProfileKeyword,
    StaffPublication,
    StaffPublicationAssociation,
    StaffPublicationType,
    StaffResearchKeyword,
)
from apps.organizations.models import OrganizationUnit
from apps.sites.models import Site
from apps.sites.selectors.modules import module_is_available
from apps.sites.staff import STAFF_DIRECTORY_MODULE_CODE

PILOT_SLUGS = ("pilot-ada-lovelace", "pilot-draft-faculty")


class Command(BaseCommand):
    help = "Seed representative multi-affiliated pilot Staff profiles for release validation."

    def add_arguments(self, parser):
        parser.add_argument("--site-id", type=int)
        parser.add_argument("--site-code", type=str)
        parser.add_argument("--secondary-org-code", type=str, default="")
        parser.add_argument("--actor-username", type=str, default="")
        parser.add_argument("--publish", action="store_true", help="Publish canonical pilot profile after seeding.")
        parser.add_argument(
            "--replace",
            action="store_true",
            help="Delete existing pilot slugs on the Site before seeding.",
        )

    def handle(self, *args, **options):
        site = self._site(options)
        if not module_is_available(site.pk, STAFF_DIRECTORY_MODULE_CODE):
            raise CommandError(f"STAFF_DIRECTORY is not enabled for Site {site.code}.")
        if not site.organization_unit_id:
            raise CommandError(f"Site {site.code} has no mapped organization_unit.")
        actor = self._actor(options)
        secondary_org = self._secondary_org(options)

        if options["replace"]:
            removed, _ = StaffProfile.objects.filter(home_site=site, slug__in=PILOT_SLUGS).delete()
            self.stdout.write(f"Removed {removed} existing pilot row(s).")
        elif StaffProfile.objects.filter(home_site=site, slug__in=PILOT_SLUGS).exists():
            raise CommandError(
                "Pilot slugs already exist on this Site. Pass --replace to recreate, or choose another Site."
            )

        status = StaffProfileStatus.PUBLISHED if options["publish"] else StaffProfileStatus.DRAFT
        published_at = timezone.now() if options["publish"] else None
        primary_org = (
            OrganizationUnit.objects.filter(parent_id=site.organization_unit_id).order_by("id").first()
            or site.organization_unit
        )

        ada = StaffProfile.objects.create(
            home_site=site,
            steward_organization=site.organization_unit,
            slug=PILOT_SLUGS[0],
            full_name="Ada Lovelace",
            display_name="Dr. Ada Lovelace",
            category=StaffProfileCategory.FACULTY,
            professional_title="Dean of Computing",
            institutional_email="ada.pilot@uog.edu.et",
            office_location="Innovation Complex 201",
            contact_visibility={
                "photo": True,
                "institutional_email": False,
                "office_location": True,
            },
            biography="Professor and researcher in computing systems.",
            status=status,
            published_at=published_at,
            created_by=actor,
            updated_by=actor,
        )
        StaffAffiliation.objects.create(
            staff_profile=ada,
            organization=primary_org,
            position="Professor",
            rank="Full Professor",
            affiliation_type=StaffAffiliationType.PRIMARY_APPOINTMENT,
            visibility=StaffAffiliationVisibility.PUBLIC,
            is_primary=True,
            created_by=actor,
            updated_by=actor,
        )
        if secondary_org is not None and secondary_org.pk != primary_org.pk:
            StaffAffiliation.objects.create(
                staff_profile=ada,
                organization=secondary_org,
                position="Principal Investigator",
                rank="Senior Fellow",
                affiliation_type=StaffAffiliationType.RESEARCH,
                visibility=StaffAffiliationVisibility.PUBLIC,
                is_primary=False,
                created_by=actor,
                updated_by=actor,
            )

        StaffQualification.objects.create(
            staff_profile=ada,
            degree="PhD",
            field="Computer Science",
            institution="University of Gondar",
            year_completed=2018,
            created_by=actor,
            updated_by=actor,
        )
        keyword, _ = StaffResearchKeyword.objects.get_or_create(
            normalized="distributed systems",
            defaults={"label": "Distributed Systems"},
        )
        StaffProfileKeyword.objects.create(staff_profile=ada, keyword=keyword, sort_order=0)
        publication = StaffPublication.objects.create(
            home_site=site,
            title="Foundations of University Staff Directories",
            authors="A. Lovelace",
            year=2026,
            venue="Journal of Institutional Computing",
            doi="10.5555/uog-staff-pilot",
            doi_normalized="10.5555/uog-staff-pilot",
            publication_type=StaffPublicationType.JOURNAL,
            created_by=actor,
            updated_by=actor,
        )
        StaffPublicationAssociation.objects.create(staff_profile=ada, publication=publication, sort_order=0)
        StaffLeadershipAssignment.objects.create(
            staff_profile=ada,
            organization=site.organization_unit,
            role=StaffLeadershipRole.DEAN,
            role_title="Dean of Computing",
            is_public=True,
            is_exclusive=True,
            sort_order=1,
            created_by=actor,
            updated_by=actor,
        )

        # Keep one unpublished draft on the same Site to validate non-leakage on public endpoints.
        draft = StaffProfile.objects.create(
            home_site=site,
            steward_organization=site.organization_unit,
            slug=PILOT_SLUGS[1],
            full_name="Bob Draft",
            display_name="Bob Draft",
            category=StaffProfileCategory.FACULTY,
            professional_title="Lecturer",
            institutional_email="bob.draft@uog.edu.et",
            status=StaffProfileStatus.DRAFT,
            created_by=actor,
            updated_by=actor,
        )
        StaffAffiliation.objects.create(
            staff_profile=draft,
            organization=primary_org,
            position="Lecturer",
            affiliation_type=StaffAffiliationType.PRIMARY_APPOINTMENT,
            visibility=StaffAffiliationVisibility.PUBLIC,
            is_primary=True,
            created_by=actor,
            updated_by=actor,
        )

        self.stdout.write(
            self.style.SUCCESS(
                f"Seeded Staff Directory pilot profiles on {site.code}: {[ada.slug, draft.slug]} (status={status})"
            )
        )

    def _site(self, options) -> Site:
        if options.get("site_id"):
            try:
                return Site.objects.get(pk=options["site_id"])
            except Site.DoesNotExist as error:
                raise CommandError("Site id was not found.") from error
        code = (options.get("site_code") or "").strip()
        if not code:
            raise CommandError("Provide --site-id or --site-code.")
        try:
            return Site.objects.get(code=code)
        except Site.DoesNotExist as error:
            raise CommandError(f"Site code {code!r} was not found.") from error

    def _secondary_org(self, options) -> OrganizationUnit | None:
        code = (options.get("secondary_org_code") or "").strip()
        if not code:
            return None
        try:
            return OrganizationUnit.objects.get(code=code)
        except OrganizationUnit.DoesNotExist as error:
            raise CommandError(f"Secondary organization code {code!r} was not found.") from error

    def _actor(self, options):
        username = (options.get("actor_username") or "").strip()
        if not username:
            return None
        User = get_user_model()
        try:
            return User.objects.get(username=username)
        except User.DoesNotExist as error:
            raise CommandError(f"User {username!r} was not found.") from error
