"""Rebuild MAIN President's Message with official profile + people widget."""

from __future__ import annotations

from html import escape
from itertools import count

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.cms.authorization import cms_administrator_allows
from apps.cms.layout_contract import validate_layout
from apps.cms.models import Page
from apps.cms.services.workflow import transition_content
from apps.cms.services.working_drafts import content_etag, save_visual_draft
from apps.cms.staff_affiliation_models import (
    StaffAffiliation,
    StaffAffiliationType,
    StaffAffiliationVisibility,
)
from apps.cms.staff_leadership_models import StaffLeadershipAssignment, StaffLeadershipRole
from apps.cms.staff_profile_domain import (
    create_staff_profile,
    publish_staff_profile,
    staff_profile_etag,
    update_staff_profile,
)
from apps.cms.staff_profile_models import (
    DEFAULT_CONTACT_VISIBILITY,
    StaffProfile,
    StaffProfileCategory,
    StaffProfileStatus,
)
from apps.media.models import MediaAsset
from apps.sites.models import Module, Site
from apps.sites.services.modules import enable_module_for_site
from apps.sites.staff import STAFF_DIRECTORY_MODULE_CODE

SITE_CODE = "MAIN"
PAGE_SLUG = "presidents-message"
PRESIDENT_SLUG = "yechale-kebede"
# Existing MAIN media used on the homepage president slide.
PRESIDENT_PHOTO_ID = "59bb8dc1-5506-4ff7-9921-dded708793d4"

# Source: https://uog.edu.et/presidents-message/
MESSAGE_PARAS = [
    "Welcome to the University of Gondar (UoG), and thank you for taking the time to learn more about us.",
    (
        "I am deeply honored and privileged to serve as the President of UoG, and I am enthusiastic about "
        "working with the faculty, staff, and students at this outstanding and diverse institution. I approach "
        "my role with a sense of stewardship and am excited to be part of the UoG community, which is dedicated, "
        "caring, and focused on excellence. Our University has dedicated faculty and staff, visionary leadership, "
        "disciplined students with inquisitive minds, and a community that recognizes us as a vital educational, "
        "economic, and cultural resource for our country and the world."
    ),
    (
        "UoG has implemented various methods to ensure the quality of education in all academic programs, enabling "
        "our students to gain knowledge, skills, and attitudes that prepare them to live and work in a multicultural "
        "national and global world. Our recent accomplishments demonstrate that UoG is truly on the rise. We intend "
        "to maintain this positive momentum as we strive for more successes and even higher national prominence and "
        "international alliances. While we are proud of our achievements thus far, our vision is to be the leading "
        "institution in solving societal problems in the country, with a continued aspiration to go even further."
    ),
    (
        "The expansion and enrollment rates at the University of Gondar are rapidly increasing. We have over 100,000 "
        "alumni working within and outside the country, contributing to the higher demand for the country’s "
        "socio-economic growth and development. Currently, we have over 48,300 students (2021) enrolled in 87 "
        "undergraduate degrees, 227 master’s degrees, 82 PhD programs, and 8 subspecialty programs. We are committed "
        "to finding ways to invest in programs, services, technology, and educational infrastructure to further "
        "enhance student graduation and success, in line with national demand. We employ the latest technologies for "
        "effective delivery, and our curricula emphasize a practice-oriented approach throughout our programs."
    ),
    (
        "Consistent communication with faculty, staff, students, community members, and partners, along with a "
        "steadfast focus on what is best for our staff and students, are key principles that guide my tenure as "
        "President. I warmly welcome you to visit our campus and interact with our students, faculty, and staff to "
        "learn more about the University and our activities."
    ),
    "Thank you for your interest in the University of Gondar. We look forward to welcoming you on campus.",
]

BIO = (
    "Associate Professor of Environmental Sciences and President of the University of Gondar. "
    "Previously served as Vice President for Academic Affairs and Vice President for Administration "
    "at Arba Minch University. Holds a PhD in land use and land cover dynamics using geospatial "
    "technology from Andhra University, and BA/MA degrees in Geography and Environmental Studies "
    "from Addis Ababa University."
)


class Command(BaseCommand):
    help = "Rebuild MAIN President’s Message with Staff profile and people widget from official UoG copy."

    def add_arguments(self, parser):
        parser.add_argument("--actor", required=True)
        parser.add_argument("--apply", action="store_true")

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("Development only.")
        actor = get_user_model().objects.get(username=options["actor"], is_active=True)
        site = Site.objects.select_related("organization_unit").get(code=SITE_CODE)
        if not cms_administrator_allows(actor, site.pk):
            raise CommandError("Site Administrator required for MAIN.")

        page = Page.objects.filter(site=site, slug=PAGE_SLUG).exclude(status="ARCHIVED").first()
        if page is None:
            raise CommandError(f"Missing page /{PAGE_SLUG}")

        with transaction.atomic():
            self._enable_modules(site)
            photo_id = self._president_photo(site)
            profile = self._upsert_president_profile(site, actor, photo_id)
            page = self._rebuild_page(site, actor, page, photo_id)
            self.stdout.write(
                self.style.SUCCESS(
                    f"President profile={profile.pk} page={page.pk} rev={page.revision_number} "
                    f"apply={options['apply']}"
                )
            )
            if not options["apply"]:
                transaction.set_rollback(True)
                self.stdout.write("Dry run rolled back.")

    def _enable_modules(self, site: Site):
        for code in ("PAGES", "VISUAL_BUILDER", STAFF_DIRECTORY_MODULE_CODE):
            module = Module.objects.filter(code=code).first()
            if module is None:
                self.stdout.write(self.style.WARNING(f"Module {code} missing; skipped."))
                continue
            enable_module_for_site(site.pk, module.pk)
            self.stdout.write(f"Enabled {code}")

    def _president_photo(self, site: Site) -> str:
        asset = MediaAsset.objects.filter(
            pk=PRESIDENT_PHOTO_ID, site_id=site.pk, status="READY", deleted_at__isnull=True
        ).first()
        if asset is None:
            raise CommandError(f"President photo {PRESIDENT_PHOTO_ID} is not ready on MAIN.")
        self.stdout.write(f"President photo {asset.pk}")
        return str(asset.pk)

    def _upsert_president_profile(self, site: Site, actor, photo_id: str) -> StaffProfile:
        payload = {
            "full_name": "Yechale Kebede",
            "display_name": "Yechale Kebede, PhD",
            "slug": PRESIDENT_SLUG,
            "category": StaffProfileCategory.FACULTY,
            "professional_title": "President, University of Gondar",
            "institutional_email": "yechale.kebede@uog.edu.et",
            "office_phone": "+251 58 114 1231",
            "photo_asset": photo_id,
            "photo_alt_text": "Dr. Yechale Kebede, President of the University of Gondar",
            "contact_visibility": {
                **DEFAULT_CONTACT_VISIBILITY,
                "photo": True,
                "institutional_email": True,
                "office_phone": True,
            },
            "biography": BIO,
            "responsibilities": (
                "University leadership for teaching, research, community engagement and "
                "institutional partnerships across the University of Gondar."
            ),
        }
        profile = StaffProfile.objects.filter(home_site=site, slug=PRESIDENT_SLUG).first()
        if profile is None:
            profile = create_staff_profile(site, payload, actor=actor)
            self.stdout.write(f"Created staff profile {profile.pk}")
        else:
            profile = update_staff_profile(
                site, profile, payload, actor=actor, expected=staff_profile_etag(profile)
            )
            self.stdout.write(f"Updated staff profile {profile.pk}")

        org = site.organization_unit
        if org and not StaffAffiliation.objects.filter(staff_profile=profile, is_primary=True).exists():
            StaffAffiliation.objects.create(
                staff_profile=profile,
                organization=org,
                position="President, University of Gondar",
                rank="Associate Professor",
                affiliation_type=StaffAffiliationType.PRIMARY_APPOINTMENT,
                visibility=StaffAffiliationVisibility.PUBLIC,
                is_primary=True,
                created_by=actor,
                updated_by=actor,
            )
            self.stdout.write("Created primary affiliation")

        if profile.status != StaffProfileStatus.PUBLISHED:
            profile = publish_staff_profile(
                site, profile, actor=actor, expected=staff_profile_etag(profile)
            )
            self.stdout.write("Published staff profile")

        if org and not StaffLeadershipAssignment.objects.filter(
            staff_profile=profile, organization=org, role=StaffLeadershipRole.OTHER, is_public=True
        ).exists():
            StaffLeadershipAssignment.objects.create(
                staff_profile=profile,
                organization=org,
                role=StaffLeadershipRole.OTHER,
                role_title="President, University of Gondar",
                is_public=True,
                is_exclusive=False,
                sort_order=1,
                created_by=actor,
                updated_by=actor,
            )
            self.stdout.write("Assigned President leadership role")
        return profile

    def _layout(self, photo_id: str) -> dict:
        counter = count(1)

        def uid(prefix="pres"):
            return f"uog-{prefix}-{next(counter):03d}"

        body = "".join(f"<p>{escape(para)}</p>" for para in MESSAGE_PARAS)
        signature = (
            f"<p><strong>{escape('Yechale Kebede, PhD')}</strong><br/>"
            f"{escape('President, University of Gondar')}</p>"
        )
        layout = {
            "schema_version": 1,
            "settings": {"show_title": True, "content_width": "wide"},
            "rows": [
                {
                    "id": uid("row"),
                    "type": "section",
                    "ratios": [100],
                    "style": {"content_width": "wide", "padding": "md", "tone": "muted"},
                    "columns": [
                        {
                            "id": uid("col"),
                            "type": "column",
                            "children": [
                                {
                                    "id": uid("people"),
                                    "type": "people",
                                    "props": {
                                        "layout": "featured",
                                        "display": "list",
                                        "columns": 1,
                                        "show_images": True,
                                        "show_bio": True,
                                        "show_contact": True,
                                        "show_social": False,
                                        "show_actions": True,
                                        "detail_mode": "link",
                                        "image_shape": "rounded",
                                        "image_ratio": "3:4",
                                        "image_fit": "cover",
                                        "image_size": "xl",
                                        "preset": "mist",
                                        "card_radius": 12,
                                        "card_shadow": "sm",
                                        "gap": 24,
                                        "items": [
                                            {
                                                "id": uid("person"),
                                                "enabled": True,
                                                "name": "Yechale Kebede, PhD",
                                                "title": "President, University of Gondar",
                                                "rank": "Associate Professor",
                                                "department": "Office of the President",
                                                "qualification": "PhD, Environmental Sciences",
                                                "phone": "+251 58 114 1231",
                                                "email": "mailto:yechale.kebede@uog.edu.et",
                                                "office": "President’s Office",
                                                "address": "University of Gondar, Gondar, Ethiopia",
                                                "bio": BIO,
                                                "asset_id": photo_id,
                                                "alt": "Dr. Yechale Kebede, President of the University of Gondar",
                                                "detail_href": f"/staff/{PRESIDENT_SLUG}",
                                            }
                                        ],
                                    },
                                }
                            ],
                        }
                    ],
                    "responsive": {"mobile": {"stack": True, "gap": "md"}},
                },
                {
                    "id": uid("row"),
                    "type": "section",
                    "ratios": [100],
                    "style": {"content_width": "wide", "padding": "lg"},
                    "columns": [
                        {
                            "id": uid("col"),
                            "type": "column",
                            "children": [
                                {
                                    "id": uid("headline"),
                                    "type": "headline",
                                    "props": {"text": "A message from the President", "level": 2},
                                    "style": {"text_size": "lg"},
                                },
                                {
                                    "id": uid("editor"),
                                    "type": "editor",
                                    "props": {"html": body + signature},
                                },
                            ],
                        }
                    ],
                    "responsive": {"mobile": {"stack": True, "gap": "md"}},
                },
                {
                    "id": uid("row"),
                    "type": "section",
                    "ratios": [100],
                    "style": {"content_width": "wide", "padding": "md", "align": "center"},
                    "columns": [
                        {
                            "id": uid("col"),
                            "type": "column",
                            "children": [
                                {
                                    "id": uid("buttons"),
                                    "type": "button_grid",
                                    "props": {
                                        "items": [
                                            {
                                                "id": uid("link"),
                                                "label": "Office of the President",
                                                "href": "/president-office",
                                            },
                                            {
                                                "id": uid("link"),
                                                "label": "University leadership",
                                                "href": "/uog-board-members",
                                            },
                                            {
                                                "id": uid("link"),
                                                "label": "Our history",
                                                "href": "/our-history",
                                            },
                                        ]
                                    },
                                }
                            ],
                        }
                    ],
                },
            ],
        }
        validate_layout(layout)
        return layout

    def _rebuild_page(self, site: Site, actor, page: Page, photo_id: str) -> Page:
        page = save_visual_draft(
            site_id=site.pk,
            page_id=page.pk,
            actor=actor,
            if_match=content_etag(page),
            visual_layout=self._layout(photo_id),
        )
        page.refresh_from_db()
        if page.status != "PUBLISHED":
            page = transition_content(
                page.pk,
                action="publish",
                actor=actor,
                expected_revision=page.revision_number,
                comment="President’s Message: official profile and people widget",
            )
        else:
            # save_visual_draft on a published page already updates the live tree;
            # publish again so the public snapshot matches.
            page = transition_content(
                page.pk,
                action="publish",
                actor=actor,
                expected_revision=page.revision_number,
                comment="President’s Message: official profile and people widget",
            )
        return page
