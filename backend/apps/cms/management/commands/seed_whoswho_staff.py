"""Seed Staff Directory profiles from the University's Who's Who listing.

The people, biographies and section text come from a snapshot of
https://whoswho.uog.edu.et/ kept in ``apps/cms/seed_data/whoswho_staff.json``.
Personal contact details are not part of the snapshot. Portraits are
downloaded from the listing when the command runs, unless --skip-photos is
given.

Every write goes through the Staff Directory domain services, so the same
validation, permissions and audit trail apply as in the admin.

Usage:
  python manage.py seed_whoswho_staff --site-id 102 --actor-username site-admin
  python manage.py seed_whoswho_staff --site-id 102 --actor-username site-admin --publish --replace
"""
from __future__ import annotations

import hashlib
import json
import time
import urllib.request
import uuid
from datetime import date
from io import BytesIO
from pathlib import Path

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from rest_framework.exceptions import ValidationError as DRFValidationError

from apps.cms.staff_affiliation_domain import create_staff_affiliation
from apps.cms.staff_affiliation_models import StaffAffiliationVisibility
from apps.cms.staff_credential_domain import create_qualification
from apps.cms.staff_leadership_domain import create_staff_leadership
from apps.cms.staff_leadership_models import StaffLeadershipRole
from apps.cms.staff_profile_domain import (
    create_staff_profile,
    publish_staff_profile,
    staff_profile_etag,
)
from apps.cms.staff_profile_models import StaffProfile
from apps.cms.staff_research_domain import set_profile_keywords
from apps.media.models import MediaAsset
from apps.media.services import update_asset
from apps.media.uploads import process_asset, upload_asset
from apps.organizations.models import OrganizationUnit
from apps.sites.models import Site
from apps.sites.selectors.modules import module_is_available
from apps.sites.staff import STAFF_DIRECTORY_MODULE_CODE

SNAPSHOT = Path(__file__).resolve().parents[2] / "seed_data" / "whoswho_staff.json"
PHOTO_HOST = "https://whoswho.uog.edu.et/"
PHOTO_MAX_BYTES = 8 * 1024 * 1024
MEDIA_CATEGORY = "Who's Who"


def import_whoswho_portrait(site, actor, *, url: str, full_name: str, alt_text: str) -> str:
    """Download a Who's Who portrait into the Site Media Library (deduplicated by checksum)."""
    if not url.startswith(PHOTO_HOST):
        raise ValueError("portrait is not hosted on the Who's Who site")
    request = urllib.request.Request(url, headers={"User-Agent": "UoG-CMS-Seed/1.0"})
    with urllib.request.urlopen(request, timeout=60) as response:
        data = response.read(PHOTO_MAX_BYTES + 1)
    if len(data) > PHOTO_MAX_BYTES:
        raise ValueError("portrait is larger than 8 MB")
    checksum = hashlib.sha256(data).hexdigest()
    asset = MediaAsset.objects.filter(
        site_id=site.pk, checksum=checksum, status="READY", deleted_at__isnull=True,
    ).first()
    if asset is None:
        extension = Path(url.split("?", 1)[0]).suffix.lower() or ".jpg"
        asset = upload_asset(
            actor,
            site.pk,
            BytesIO(data),
            filename=f"Who's Who - {full_name}{extension}",
            request_key=uuid.uuid5(uuid.NAMESPACE_URL, f"{site.pk}:{url}:{checksum}"),
            expected_length=len(data),
        )
        deadline = time.monotonic() + 120
        while asset.status not in {"READY", "REJECTED"} and time.monotonic() < deadline:
            if asset.status == "PENDING":
                try:
                    process_asset(asset.pk)
                except Exception:  # noqa: BLE001 - the worker may be processing it already
                    pass
            time.sleep(0.5)
            asset.refresh_from_db()
        if asset.status != "READY":
            raise ValueError(f"portrait processing ended as {asset.status}")
    update_asset(
        actor,
        site.pk,
        asset.pk,
        changes={
            "alt_text": alt_text,
            "display_name": f"Who's Who - {full_name}",
            "categories": [MEDIA_CATEGORY],
        },
    )
    return str(asset.pk)


class Command(BaseCommand):
    help = "Seed Staff profiles from the University of Gondar Who's Who listing."

    def add_arguments(self, parser):
        parser.add_argument("--site-id", type=int)
        parser.add_argument("--site-code", type=str)
        parser.add_argument("--actor-username", type=str, required=True)
        parser.add_argument("--publish", action="store_true", help="Publish each profile after seeding.")
        parser.add_argument(
            "--replace",
            action="store_true",
            help="Delete and recreate profiles this command seeded earlier on the Site.",
        )
        parser.add_argument("--skip-photos", action="store_true", help="Do not download portraits.")

    def handle(self, *args, **options):
        site = self._site(options)
        if not module_is_available(site.pk, STAFF_DIRECTORY_MODULE_CODE):
            raise CommandError(f"The Staff Directory is not enabled for Site {site.code}.")
        if not site.organization_unit_id:
            raise CommandError(f"Site {site.code} has no mapped Organization.")
        actor = self._actor(options["actor_username"])
        people = json.loads(SNAPSHOT.read_text(encoding="utf-8"))["people"]
        organizations = self._organizations(people)

        created, skipped, failed = [], [], []
        for person in people:
            slug = person["slug"]
            existing = StaffProfile.objects.filter(slug=slug).first()
            if existing is not None:
                if existing.home_site_id != site.pk:
                    failed.append((slug, "the web address is already used on another Site"))
                    continue
                if not options["replace"]:
                    skipped.append(slug)
                    continue
                existing.delete()

            photo_id = None
            if not options["skip_photos"] and person.get("photo_url"):
                try:
                    photo_id = import_whoswho_portrait(
                        site, actor, url=person["photo_url"], full_name=person["full_name"],
                        alt_text=person["photo_alt_text"],
                    )
                except Exception as error:  # noqa: BLE001 - a portrait must not block the profile
                    self.stdout.write(self.style.WARNING(f"{slug}: portrait skipped ({error})"))

            try:
                with transaction.atomic():
                    self._seed_person(site, actor, person, organizations, photo_id, publish=options["publish"])
            except (DjangoValidationError, DRFValidationError) as error:
                detail = getattr(error, "message_dict", None) or getattr(error, "detail", None) or error
                failed.append((slug, detail))
                continue
            created.append(slug)
            self.stdout.write(f"Seeded {person['display_name']}")

        state = " (published)" if options["publish"] and created else " (draft)" if created else ""
        self.stdout.write(self.style.SUCCESS(f"{len(created)} profile(s) seeded on {site.code}{state}."))
        if skipped:
            self.stdout.write(f"{len(skipped)} already present; pass --replace to recreate: {', '.join(skipped)}")
        for slug, reason in failed:
            self.stdout.write(self.style.ERROR(f"{slug}: {reason}"))
        if failed:
            raise CommandError(f"{len(failed)} profile(s) could not be seeded.")

    def _seed_person(self, site, actor, person, organizations, photo_id, *, publish):
        payload = {
            "full_name": person["full_name"],
            "display_name": person["display_name"],
            "slug": person["slug"],
            "category": person["category"],
            "professional_title": person["professional_title"],
            "biography": person["biography"],
            "about_sections": person["about_sections"],
        }
        if photo_id:
            payload["photo_asset"] = photo_id
            payload["photo_alt_text"] = person["photo_alt_text"]
        profile = create_staff_profile(site, payload, actor=actor)

        affiliation = person["affiliation"]
        create_staff_affiliation(
            site,
            profile,
            {
                "organization": organizations[affiliation["organization"]].pk,
                "position": affiliation["position"],
                "rank": affiliation["rank"],
                "affiliation_type": affiliation["affiliation_type"],
                "visibility": StaffAffiliationVisibility.PUBLIC,
                "is_primary": True,
            },
            actor=actor,
        )
        for index, row in enumerate(person["leadership"]):
            create_staff_leadership(
                site,
                profile,
                {
                    "organization": organizations[row["organization"]].pk,
                    "role": StaffLeadershipRole.OTHER,
                    "role_title": row["role_title"],
                    "starts_on": date.fromisoformat(row["starts_on"]) if row["starts_on"] else None,
                    "is_public": True,
                    "is_exclusive": False,
                    "sort_order": index,
                },
                actor=actor,
            )
        for index, row in enumerate(person["qualifications"]):
            create_qualification(site, profile, {**row, "sort_order": index}, actor=actor)
        if person["keywords"]:
            set_profile_keywords(site, profile, person["keywords"], actor=actor)
        if publish:
            profile.refresh_from_db()
            publish_staff_profile(site, profile, actor=actor, expected=staff_profile_etag(profile))
        return profile

    def _organizations(self, people) -> dict[str, OrganizationUnit]:
        codes = {person["affiliation"]["organization"] for person in people}
        codes |= {row["organization"] for person in people for row in person["leadership"]}
        found = {unit.code: unit for unit in OrganizationUnit.objects.filter(code__in=codes)}
        missing = sorted(codes - set(found))
        if missing:
            raise CommandError(f"Organization code(s) not found: {', '.join(missing)}")
        return found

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
