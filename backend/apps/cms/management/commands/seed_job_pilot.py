"""Seed representative pilot Job Notice Board vacancies for release rehearsal.

Usage:
  python manage.py seed_job_pilot --site-code COLLEGE
  python manage.py seed_job_pilot --site-code COLLEGE --publish --actor-username site-admin --replace
"""
from __future__ import annotations

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from apps.api.models import Category
from apps.cms.job_category_domain import _unique_code
from apps.cms.job_pilot import PILOT_SLUGS, build_pilot_vacancies
from apps.cms.job_vacancy_models import Vacancy
from apps.sites.jobs import JOB_NOTICE_BOARD_MODULE_CODE, ensure_job_notice_settings
from apps.sites.models import Site
from apps.sites.selectors.modules import module_is_available


class Command(BaseCommand):
    help = "Seed representative lifecycle pilot vacancies for Job Notice Board release validation."

    def add_arguments(self, parser):
        parser.add_argument("--site-id", type=int)
        parser.add_argument("--site-code", type=str)
        parser.add_argument("--actor-username", type=str, default="")
        parser.add_argument(
            "--publish",
            action="store_true",
            help="Ensure Site Job Notice settings mark the Site aggregation-eligible when appropriate.",
        )
        parser.add_argument(
            "--replace",
            action="store_true",
            help="Delete existing pilot slugs on the Site before seeding.",
        )
        parser.add_argument(
            "--aggregation-eligible",
            action="store_true",
            help="Set public_aggregation_eligible=True on Site Job Notice settings.",
        )

    def handle(self, *args, **options):
        site = self._site(options)
        if not module_is_available(site.pk, JOB_NOTICE_BOARD_MODULE_CODE):
            raise CommandError(f"JOB_NOTICE_BOARD is not enabled for Site {site.code}.")
        if not site.organization_unit_id:
            raise CommandError(f"Site {site.code} has no mapped organization_unit.")
        actor = self._actor(options)

        if options["replace"]:
            removed, _ = Vacancy.objects.filter(site=site, slug__in=PILOT_SLUGS).delete()
            self.stdout.write(f"Removed {removed} existing pilot vacancy row(s).")
        elif Vacancy.objects.filter(site=site, slug__in=PILOT_SLUGS).exists():
            raise CommandError(
                "Pilot vacancy slugs already exist on this Site. Pass --replace to recreate."
            )

        settings_obj = ensure_job_notice_settings(site)
        if options["aggregation_eligible"] or options["publish"]:
            if not site.is_main and not settings_obj.public_aggregation_eligible:
                settings_obj.public_aggregation_eligible = True
                settings_obj.updated_by = actor
                settings_obj.save(update_fields=["public_aggregation_eligible", "updated_by", "updated_at"])
                self.stdout.write("Marked Site public_aggregation_eligible=True.")

        category = Category.objects.filter(
            site_id=site.pk, kind=Category.Kind.JOBS, slug="academic", is_active=True
        ).first()
        if category is None:
            category = Category(
                site=site,
                kind=Category.Kind.JOBS,
                code=_unique_code(site, "academic"),
                name="Academic",
                slug="academic",
                description="Pilot academic vacancies",
                position=0,
                is_active=True,
                created_by=actor,
                updated_by=actor,
            )
            category.full_clean()
            category.save()

        rows = build_pilot_vacancies(
            site,
            site.organization_unit,
            actor=actor,
            now=timezone.now(),
            ref_suffix=site.code,
        )
        for vacancy in rows.values():
            vacancy.categories.set([category])

        public_slugs = [
            rows["upcoming"].slug,
            rows["open"].slug,
            rows["closed"].slug,
            rows["cancelled"].slug,
        ]
        self.stdout.write(
            self.style.SUCCESS(
                f"Seeded {len(rows)} pilot vacancies on Site {site.code} "
                f"(public-eligible statuses: {', '.join(public_slugs)}; draft/archived retained privately)."
            )
        )

    def _site(self, options) -> Site:
        if options.get("site_id"):
            site = Site.objects.filter(pk=options["site_id"]).first()
        elif options.get("site_code"):
            site = Site.objects.filter(code=options["site_code"]).first()
        else:
            raise CommandError("Provide --site-id or --site-code.")
        if site is None:
            raise CommandError("Site was not found.")
        return site

    def _actor(self, options):
        username = (options.get("actor_username") or "").strip()
        if not username:
            return None
        user = get_user_model().objects.filter(username=username).first()
        if user is None:
            raise CommandError(f"Actor username {username!r} was not found.")
        return user
