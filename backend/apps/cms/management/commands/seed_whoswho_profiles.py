"""Seed sample Who's Who biographies from the University's existing listing.

Profiles come from a snapshot of https://whoswho.uog.edu.et/ kept in
``apps/cms/seed_data/whoswho_profiles.json``. The snapshot holds public
listing text only; no contact details. Portraits are downloaded into the
Site Media Library unless --skip-photos is given.

Fields are cleaned by the same code the admin API uses. With --publish each
profile is recorded as reviewed, approved and published by the actor, as if
it had gone through the editorial workflow.

Usage:
  python manage.py seed_whoswho_profiles --site-id 102 --actor-username site-admin --publish
  python manage.py seed_whoswho_profiles --site-id 102 --actor-username site-admin --publish --replace
"""
from __future__ import annotations

import json
from pathlib import Path

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import APIException

from apps.cms.api.whoswho import MODULE, _apply, _require_admin, _require_ready
from apps.cms.management.commands.seed_whoswho_staff import import_whoswho_portrait
from apps.cms.whoswho_models import WhoProfile, WhoProfileStatus
from apps.sites.models import Site
from apps.sites.selectors.modules import module_is_available

SNAPSHOT = Path(__file__).resolve().parents[2] / "seed_data" / "whoswho_profiles.json"
FIELDS = (
    "full_name", "first_name", "middle_name", "last_name", "professional_title", "category",
    "affiliation", "organization", "college", "department", "current_position", "former_position",
    "country", "headline", "short_biography", "biography", "achievements", "contributions",
    "research_interests", "education", "career", "awards", "featured", "featured_order",
)


class Command(BaseCommand):
    help = "Seed sample Who's Who biographies from the University of Gondar listing."

    def add_arguments(self, parser):
        parser.add_argument("--site-id", type=int)
        parser.add_argument("--site-code", type=str)
        parser.add_argument("--actor-username", type=str, required=True)
        parser.add_argument("--publish", action="store_true", help="Record review, approval and publication.")
        parser.add_argument("--replace", action="store_true", help="Recreate profiles this command seeded earlier.")
        parser.add_argument("--skip-photos", action="store_true", help="Do not download portraits.")

    def handle(self, *args, **options):
        site = self._site(options)
        if not module_is_available(site.pk, MODULE):
            raise CommandError(f"Who's Who is not enabled for Site {site.code}.")
        actor = self._actor(options["actor_username"])
        try:
            _require_admin(actor, site)
        except APIException as error:
            raise CommandError(f"{actor.username} cannot manage Who's Who on {site.code}: {error.detail}") from error

        profiles = json.loads(SNAPSHOT.read_text(encoding="utf-8"))["profiles"]
        created, skipped, failed = [], [], []
        for row in profiles:
            existing = WhoProfile.objects.filter(site=site, slug=row["slug"]).first()
            if existing is not None:
                if not options["replace"]:
                    skipped.append(row["slug"])
                    continue
                existing.delete()

            portrait = None
            if not options["skip_photos"] and row.get("photo_url"):
                try:
                    portrait = import_whoswho_portrait(
                        site, actor, url=row["photo_url"], full_name=row["full_name"],
                        alt_text=f"Portrait of {row['full_name']}",
                    )
                except Exception as error:  # noqa: BLE001 - a portrait must not block the biography
                    self.stdout.write(self.style.WARNING(f"{row['slug']}: portrait skipped ({error})"))

            try:
                with transaction.atomic():
                    self._seed(site, actor, row, portrait, publish=options["publish"])
            except APIException as error:
                failed.append((row["slug"], error.detail))
                continue
            created.append(row["slug"])
            self.stdout.write(f"Seeded {row['full_name']}")

        state = (" (published)" if options["publish"] else " (draft)") if created else ""
        self.stdout.write(self.style.SUCCESS(f"{len(created)} Who's Who profile(s) seeded on {site.code}{state}."))
        if skipped:
            self.stdout.write(f"{len(skipped)} already present; pass --replace to recreate: {', '.join(skipped)}")
        for slug, reason in failed:
            self.stdout.write(self.style.ERROR(f"{slug}: {reason}"))
        if failed:
            raise CommandError(f"{len(failed)} profile(s) could not be seeded.")

    def _seed(self, site, actor, row, portrait, *, publish):
        profile = WhoProfile(site=site, slug=row["slug"], created_by=actor, updated_by=actor)
        _apply(profile, {field: row[field] for field in FIELDS if field in row})
        profile.portrait_id = portrait
        # Public listing text, already published by the University.
        profile.consent_to_publish = True
        if publish:
            _require_ready(profile)
            now = timezone.now()
            profile.status = WhoProfileStatus.PUBLISHED
            profile.submitted_at = profile.reviewed_at = profile.approved_at = profile.published_at = now
            profile.reviewed_by = profile.approved_by = actor
        profile.save()
        return profile

    def _site(self, options) -> Site:
        if options.get("site_id"):
            site = Site.objects.filter(pk=options["site_id"]).first()
            if site is None:
                raise CommandError("Site id was not found.")
            return site
        code = (options.get("site_code") or "").strip()
        if not code:
            raise CommandError("Provide --site-id or --site-code.")
        site = Site.objects.filter(code=code).first()
        if site is None:
            raise CommandError(f"Site code {code!r} was not found.")
        return site

    def _actor(self, username):
        actor = get_user_model().objects.filter(username=username.strip(), is_active=True).first()
        if actor is None:
            raise CommandError(f"Active user {username!r} was not found.")
        return actor
