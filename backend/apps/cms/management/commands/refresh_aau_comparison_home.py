"""Refresh AAU-COMPARISON homepage layout and AAU-like theme colors."""

from __future__ import annotations

import json
from pathlib import Path

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.cms.authorization import cms_administrator_allows
from apps.cms.comparison_layout import comparison_layout
from apps.cms.models import Page
from apps.cms.services.workflow import transition_content
from apps.cms.services.working_drafts import content_etag, save_visual_draft
from apps.media.models import MediaAsset
from apps.sites.footer import footer_etag, publish_footer, save_footer
from apps.sites.header import header_etag, publish_header, save_header
from apps.sites.models import Site, SiteFooter, SiteHeader
from apps.sites.services.configuration import apply_site_configuration

AAU_SOCIAL_LINKS = (
    {"platform": "facebook", "url": "https://www.facebook.com/p/Addis-Ababa-University-100064311447035/"},
    {"platform": "x", "url": "https://x.com/AAU_Official"},
    {"platform": "youtube", "url": "https://www.youtube.com/@AddisAbabaUniversity-AAU"},
    {"platform": "telegram", "url": "https://t.me/aau_official"},
    {"platform": "instagram", "url": "https://www.instagram.com/aau_official_/"},
    {"platform": "tiktok", "url": "https://www.tiktok.com/@aauniversity"},
    {"platform": "linkedin", "url": "https://www.linkedin.com/company/addis-ababa-university-official"},
)

SITE_CODE = "AAU-COMPARISON"
DEFAULT_DIRECTORY = Path("docs/qa/aau-comparison-2026-11-22")
PAGE_SLUGS = (
    "aau-homepage-comparison",
    "aau-homepage-builder-capability-audit",
)


class Command(BaseCommand):
    help = "Apply AAU-like theme colors and rebuild the comparison homepage partners/hero layout."

    def add_arguments(self, parser):
        parser.add_argument("--actor", required=True)
        parser.add_argument("--directory", default=str(DEFAULT_DIRECTORY))
        parser.add_argument("--apply", action="store_true")

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("Development only.")
        actor = get_user_model().objects.get(username=options["actor"], is_active=True)
        site = Site.objects.get(code=SITE_CODE)
        if not cms_administrator_allows(actor, site.pk):
            raise CommandError("Site Administrator required for AAU-COMPARISON.")

        directory = Path(options["directory"]).resolve()
        manifest_path = directory / "import-manifest.json"
        if not manifest_path.is_file():
            raise CommandError(f"Missing import manifest: {manifest_path}")
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

        assets = {}
        for key, entry in (manifest.get("assets") or {}).items():
            asset = MediaAsset.objects.filter(
                site_id=site.pk, checksum=entry["sha256"], status="READY", deleted_at__isnull=True
            ).first()
            if asset is None:
                raise CommandError(f"Missing READY asset for {key}; re-run import_aau_comparison first.")
            assets[key] = str(asset.pk)

        logo = assets.get("logo")
        with transaction.atomic():
            apply_site_configuration(
                site.pk,
                {
                    "identity": {
                        "display_name": "Addis Ababa University",
                        **({"logo_ref": logo} if logo else {}),
                    },
                    "presentation": {
                        "theme": "custom",
                        "colors": {
                            "primary": "#004B87",
                            "dark": "#00325A",
                            "accent": "#E57373",
                            "background": "#F5F7FA",
                            "text": "#102A43",
                        },
                    },
                },
            )
            self.stdout.write("Applied AAU theme colors")

            layout = comparison_layout(manifest, assets)
            page = site.homepage
            if page is None or page.status == "ARCHIVED":
                page = (
                    Page.objects.filter(site=site, slug__in=PAGE_SLUGS)
                    .exclude(status="ARCHIVED")
                    .order_by("slug")
                    .first()
                )
            if page is None:
                raise CommandError("AAU homepage comparison page not found.")
            page = save_visual_draft(
                site_id=site.pk,
                page_id=page.pk,
                actor=actor,
                if_match=content_etag(page),
                visual_layout=layout,
            )
            if page.status == "PUBLISHED":
                page = transition_content(
                    page.pk,
                    action="publish",
                    actor=actor,
                    expected_revision=page.revision_number,
                    comment="AAU homepage: production-style heroes, partners carousel, no comparison copy.",
                )
            self.stdout.write(
                f"Homepage refreshed slug={page.slug} ({len(layout['rows'])} rows) apply={options['apply']}"
            )

            header_row = SiteHeader.objects.filter(site=site).first()
            header = save_header(
                site.pk,
                {
                    "brand_quote": "Devoted for Excellence!",
                    "accent_underline": "medium",
                    "accent_underline_style": "solid",
                    "accent_color": "#E57373",
                    "background_color": "#00325A",
                },
                actor=actor,
                expected=header_etag(site.pk, header_row),
            )
            publish_header(site.pk, actor=actor, expected=header_etag(site.pk, header))
            self.stdout.write("Header underline decorator published")

            footer_row = SiteFooter.objects.filter(site=site).first()
            footer = save_footer(
                site.pk,
                {
                    # Match aau.edu.et: brand column is logo + name + radio only.
                    "description": "",
                    "copyright_text": "\u00a9 {year} Addis Ababa University. All rights reserved.",
                    "highlight_label": "Stay Tuned 99.4FM",
                    "newsletter_label": "Visit AAU newsletter",
                    "newsletter_url": "https://aau.edu.et/",
                    "social_links": list(AAU_SOCIAL_LINKS),
                },
                actor=actor,
                expected=footer_etag(site.pk, footer_row),
            )
            publish_footer(site.pk, actor=actor, expected=footer_etag(site.pk, footer))
            self.stdout.write("Footer social profiles and production copy published")

            if not options["apply"]:
                transaction.set_rollback(True)
                self.stdout.write("Dry run rolled back.")
