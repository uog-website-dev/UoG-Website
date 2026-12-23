"""Rebuild UOG-COI Dean's Message with a real dean profile and About College sidebar."""

from __future__ import annotations

import hashlib
import time
import uuid
import urllib.request
from html import escape
from io import BytesIO
from itertools import count

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.cms.authorization import cms_administrator_allows
from apps.cms.layout_contract import validate_layout
from apps.cms.menu_models import Menu, MenuItem
from apps.cms.models import Page
from apps.cms.services import sidebars
from apps.cms.services.menus import create_menu, create_menu_item, menu_etag, set_menu_active
from apps.cms.services.published_edits import save_published_instance
from apps.cms.services.workflow import transition_content
from apps.cms.services.working_drafts import content_etag, save_visual_draft
from apps.cms.sidebar_models import Sidebar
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
from apps.media.services import update_asset
from apps.media.uploads import process_asset, upload_asset
from apps.sites.models import Module, Site
from apps.sites.selectors.modules import module_is_available
from apps.sites.services.modules import enable_module_for_site
from apps.sites.staff import STAFF_DIRECTORY_MODULE_CODE

SITE_CODE = "UOG-COI"
DEAN_SLUG = "tewodros-alemu-tiruneh"
SIDEBAR_MENU_CODE = "coi-about-college-sidebar"
SIDEBAR_NAME = "About the College"
DEAN_PHOTO_URL = "https://coi.uog.edu.et/wp-content/uploads/2022/09/photo_2022-08-17_14-00-11-400x220.jpg"

MESSAGE_PARAS = [
    "Welcome to the College of Informatics at the University of Gondar. The College of Informatics was established to educate students on the most critical skills needed today in the global workforce. We are living in the information age. A computer has become an integral part of our daily life. The fields of computing and information technology are growing at an exponential rate, and our unique, highly interdisciplinary college is mirroring that growth in students, research, and innovation. Our programs are enriched by the variety of cultural, economic, and educational backgrounds of our students, faculty, and staff.",
    "The College of Informatics is committed to cultivating highly talented individuals with broad perspectives and insight through the pursuit of pioneering and creative interdisciplinary research and constructive contributions to the field of informatics. The breadth and depth of our areas of study allow students to apply their knowledge in a vast array of subjects.",
    "The College’s academic programs include undergraduate Bachelor of Science degrees in Computer Science, Information Technology, Information System, and Information Science. The postgraduate-level programs offered include Master of Science in Computer Science, Master of Science in Information Technology, Master of Science in Information Systems, and Master of Science in Data Science & Analytics. Our undergraduate and postgraduate programs are offered in regular and extension modes and in the summer.",
    "Our skilled and dedicated staff, computer laboratories, libraries, and state-of-the-art teaching methodology create a conducive environment for dynamic graduate education. Our classrooms and computer laboratories are equipped with smart boards, the latest computers, Internet connections, and high-resolution projectors to make the teaching-learning process engaging.",
    "We are driven by the belief that every individual deserves a high-quality education and that educational opportunity is a fundamental human right. The future is now, and it is brighter than ever. Join us on this fascinating and exciting journey as we boldly create new realities and new opportunities for the next generation.",
]

ABOUT_SIDEBAR_PAGES = [
    ("About the College", "about-the-college"),
    ("Dean’s Message", "deans-message"),
    ("Facility and Services", "facility-and-services"),
    ("Faculty Administration", "faculty-administration"),
]


class Command(BaseCommand):
    help = "Rebuild COI Dean’s Message with Staff profile, people card, and About College right sidebar."

    def add_arguments(self, parser):
        parser.add_argument("--actor", required=True)
        parser.add_argument("--apply", action="store_true")

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("Development only.")
        actor = get_user_model().objects.get(username=options["actor"], is_active=True)
        site = Site.objects.select_related("organization_unit").get(code=SITE_CODE)
        if not cms_administrator_allows(actor, site.pk):
            raise CommandError("Site Administrator required for UOG-COI.")

        with transaction.atomic():
            self._enable_modules(site)
            photo_id = self._import_dean_photo(site, actor)
            profile = self._upsert_dean_profile(site, actor, photo_id)
            page_map = self._page_map(site)
            menu = self._upsert_about_menu(site, actor, page_map)
            sidebar = self._upsert_sidebar(site, actor, menu)
            page = self._rebuild_deans_page(site, actor, page_map["deans-message"], photo_id, sidebar)
            for slug in ("about-the-college", "facility-and-services", "faculty-administration"):
                self._assign_sidebar(page_map[slug], sidebar, actor)

            self.stdout.write(
                self.style.SUCCESS(
                    f"Dean profile={profile.pk} sidebar={sidebar.pk} page={page.pk} "
                    f"layout={page.layout} apply={options['apply']}"
                )
            )
            if not options["apply"]:
                transaction.set_rollback(True)
                self.stdout.write("Dry run rolled back.")

    def _enable_modules(self, site: Site):
        for code in ("PAGES", "MENUS", "VISUAL_BUILDER", STAFF_DIRECTORY_MODULE_CODE):
            module = Module.objects.filter(code=code).first()
            if module is None:
                self.stdout.write(self.style.WARNING(f"Module {code} missing; skipped."))
                continue
            enable_module_for_site(site.pk, module.pk)
            self.stdout.write(f"Enabled {code}")

    def _import_dean_photo(self, site: Site, actor) -> str:
        req = urllib.request.Request(DEAN_PHOTO_URL, headers={"User-Agent": "UoG-CMS-Migration/1.0"})
        data = urllib.request.urlopen(req, timeout=60).read()
        checksum = hashlib.sha256(data).hexdigest()
        asset = MediaAsset.objects.filter(
            site_id=site.pk, checksum=checksum, status="READY", deleted_at__isnull=True
        ).first()
        if asset is None:
            stream = BytesIO(data)
            asset = upload_asset(
                actor,
                site.pk,
                stream,
                filename="COI - Dean Tewodros Alemu Tiruneh.jpg",
                request_key=uuid.uuid5(uuid.NAMESPACE_URL, f"{site.pk}:{DEAN_PHOTO_URL}:{checksum}"),
                expected_length=len(data),
            )
            start = time.monotonic()
            while asset.status not in {"READY", "REJECTED"} and time.monotonic() - start < 120:
                if asset.status == "PENDING" and time.monotonic() - start > 5:
                    try:
                        process_asset(asset.pk)
                    except Exception:  # noqa: BLE001
                        pass
                time.sleep(0.5)
                asset.refresh_from_db()
            if asset.status != "READY":
                raise CommandError(f"Dean photo failed: {asset.status}")
        update_asset(
            actor,
            site.pk,
            asset.pk,
            changes={
                "alt_text": "Dean Tewodros Alemu Tiruneh",
                "display_name": "COI - Dean Tewodros Alemu Tiruneh",
                "categories": ["COI migration", "Leadership"],
            },
        )
        self.stdout.write(f"Dean photo {asset.pk}")
        return str(asset.pk)

    def _upsert_dean_profile(self, site: Site, actor, photo_id: str) -> StaffProfile:
        if not module_is_available(site.pk, STAFF_DIRECTORY_MODULE_CODE):
            raise CommandError("STAFF_DIRECTORY is not enabled.")
        payload = {
            "full_name": "Tewodros Alemu Tiruneh",
            "display_name": "Tewodros Alemu Tiruneh (Ass. Professor)",
            "slug": DEAN_SLUG,
            "category": StaffProfileCategory.FACULTY,
            "professional_title": "Dean, College of Informatics",
            "institutional_email": "tewodros.alemu@uog.edu.et",
            "office_phone": "+251 918 776 951",
            "photo_asset": photo_id,
            "photo_alt_text": "Dean Tewodros Alemu Tiruneh",
            "contact_visibility": {
                **DEFAULT_CONTACT_VISIBILITY,
                "photo": True,
                "institutional_email": True,
                "office_phone": True,
            },
            "biography": (
                "Dean of the College of Informatics at the University of Gondar. "
                "Leads teaching, research and community engagement across Computer Science, "
                "Information Technology, Information Systems and Information Science."
            ),
            "responsibilities": "College leadership, academic programmes, and institutional partnerships.",
        }
        profile = StaffProfile.objects.filter(home_site=site, slug=DEAN_SLUG).first()
        if profile is None:
            profile = create_staff_profile(site, payload, actor=actor)
            self.stdout.write(f"Created staff profile {profile.pk}")
        else:
            profile = update_staff_profile(
                site, profile, payload, actor=actor, expected=staff_profile_etag(profile)
            )
            self.stdout.write(f"Updated staff profile {profile.pk}")

        org = site.organization_unit
        if not StaffAffiliation.objects.filter(staff_profile=profile, is_primary=True).exists():
            StaffAffiliation.objects.create(
                staff_profile=profile,
                organization=org,
                position="Dean, College of Informatics",
                rank="Assistant Professor",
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

        existing = StaffLeadershipAssignment.objects.filter(
            staff_profile=profile, organization=org, role=StaffLeadershipRole.DEAN, is_public=True
        ).first()
        if existing is None:
            StaffLeadershipAssignment.objects.create(
                staff_profile=profile,
                organization=org,
                role=StaffLeadershipRole.DEAN,
                role_title="Dean, College of Informatics",
                is_public=True,
                is_exclusive=True,
                sort_order=1,
                created_by=actor,
                updated_by=actor,
            )
            self.stdout.write("Assigned Dean leadership role")
        return profile

    def _page_map(self, site: Site) -> dict[str, Page]:
        needed = {slug for _, slug in ABOUT_SIDEBAR_PAGES}
        rows = {
            page.slug: page
            for page in Page.objects.filter(site=site, slug__in=needed).exclude(status="ARCHIVED")
        }
        missing = needed - set(rows)
        if missing:
            raise CommandError(f"Missing COI pages: {', '.join(sorted(missing))}")
        return rows

    def _upsert_about_menu(self, site: Site, actor, page_map: dict[str, Page]) -> Menu:
        menu = Menu.objects.filter(site=site, code=SIDEBAR_MENU_CODE).first()
        if menu is None:
            menu = create_menu(
                actor=actor,
                site_id=site.pk,
                name=SIDEBAR_NAME,
                code=SIDEBAR_MENU_CODE,
                location="",
                is_active=False,
            )
        else:
            if menu.name != SIDEBAR_NAME:
                menu.name = SIDEBAR_NAME
                menu.save(update_fields=["name"])
            MenuItem.objects.filter(menu=menu).delete()

        for label, slug in ABOUT_SIDEBAR_PAGES:
            menu.refresh_from_db()
            create_menu_item(
                menu.pk,
                actor=actor,
                expected=menu_etag(menu),
                label=label,
                item_type=MenuItem.ItemType.PAGE,
                page_id=page_map[slug].pk,
            )
        menu.refresh_from_db()
        if not menu.is_active:
            set_menu_active(menu.pk, actor=actor, expected=menu_etag(menu), active=True)
        self.stdout.write(f"About College menu {menu.pk}")
        return menu

    def _upsert_sidebar(self, site: Site, actor, menu: Menu) -> Sidebar:
        components = [{"id": "about-college", "type": "menu", "menu_id": str(menu.pk)}]
        existing = Sidebar.objects.filter(site=site, name=SIDEBAR_NAME, status="ACTIVE").first()
        if existing is None:
            sidebar = sidebars.write(
                site_id=site.pk,
                actor=actor,
                data={"name": SIDEBAR_NAME, "components": components},
            )
            self.stdout.write(f"Created sidebar {sidebar.pk}")
            return sidebar
        sidebar = sidebars.write(
            site_id=site.pk,
            actor=actor,
            sidebar_id=existing.pk,
            expected=existing.version,
            data={"name": SIDEBAR_NAME, "components": components},
        )
        self.stdout.write(f"Updated sidebar {sidebar.pk}")
        return sidebar

    def _dean_layout(self, photo_id: str) -> dict:
        counter = count(1)

        def uid(prefix="dean"):
            return f"coi-{prefix}-{next(counter):03d}"

        html = "".join(f"<p>{escape(para)}</p>" for para in MESSAGE_PARAS)
        layout = {
            "schema_version": 1,
            "settings": {"show_title": False, "content_width": "wide"},
            "rows": [
                {
                    "id": uid("row"),
                    "type": "section",
                    "ratios": [100],
                    "style": {"content_width": "wide", "padding": "md"},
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
                                        "show_bio": False,
                                        "show_contact": True,
                                        "show_social": False,
                                        "show_actions": False,
                                        "detail_mode": "link",
                                        "image_shape": "rounded",
                                        "image_ratio": "16:9",
                                        "image_fit": "cover",
                                        "image_size": "xl",
                                        "preset": "light",
                                        "card_radius": 8,
                                        "card_shadow": "none",
                                        "gap": 24,
                                        "items": [
                                            {
                                                "id": uid("person"),
                                                "enabled": True,
                                                "name": "Tewodros Alemu Tiruneh (Ass. Professor)",
                                                "title": "Dean, College of Informatics",
                                                "rank": "Assistant Professor",
                                                "department": "College of Informatics",
                                                "phone": "+251 918 776 951",
                                                "email": "mailto:tedealemu@gmail.com",
                                                "email_alt": "mailto:tewodros.alemu@uog.edu.et",
                                                "asset_id": photo_id,
                                                "alt": "Dean Tewodros Alemu Tiruneh",
                                                "detail_href": f"/staff/{DEAN_SLUG}",
                                            }
                                        ],
                                    },
                                },
                                {
                                    "id": uid("editor"),
                                    "type": "editor",
                                    "props": {"html": html},
                                },
                            ],
                        }
                    ],
                    "responsive": {"mobile": {"stack": True, "gap": "md"}},
                }
            ],
        }
        validate_layout(layout)
        return layout

    def _rebuild_deans_page(self, site: Site, actor, page: Page, photo_id: str, sidebar: Sidebar) -> Page:
        page = save_visual_draft(
            site_id=site.pk,
            page_id=page.pk,
            actor=actor,
            if_match=content_etag(page),
            visual_layout=self._dean_layout(photo_id),
        )
        page.refresh_from_db()
        page.layout = "RIGHT_SIDEBAR"
        page.sidebar = sidebar
        page.updated_by = actor
        save_published_instance(page)
        page.refresh_from_db()
        if page.status != "PUBLISHED":
            page = transition_content(
                page.pk,
                action="publish",
                actor=actor,
                expected_revision=page.revision_number,
                comment="COI Dean’s Message profile and About College sidebar",
            )
        self.stdout.write(
            f"Dean’s Message layout={page.layout} sidebar={page.sidebar_id} "
            f"snapshot={bool(page.sidebar_snapshot)}"
        )
        return page

    def _assign_sidebar(self, page: Page, sidebar: Sidebar, actor):
        page.layout = "RIGHT_SIDEBAR"
        page.sidebar = sidebar
        page.updated_by = actor
        save_published_instance(page)
        self.stdout.write(f"Assigned sidebar to /{page.slug}")
