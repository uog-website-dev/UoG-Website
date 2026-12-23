"""Import College of Informatics content from coi.uog.edu.et into Site UOG-COI."""

from __future__ import annotations

import hashlib
import json
import re
from io import BytesIO
import uuid
import urllib.request
from html import escape
from itertools import count
from pathlib import Path

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.cms.authorization import cms_administrator_allows
from apps.cms.layout_contract import validate_layout
from apps.cms.menu_models import MenuItem
from apps.cms.models import Page
from apps.cms.services.homepage import assign_homepage
from apps.cms.services.menu_locations import location_state, write_location
from apps.cms.services.menus import create_menu, create_menu_item, menu_etag, set_menu_active
from apps.cms.services.pages import create_page
from apps.cms.services.workflow import transition_content
from apps.cms.services.working_drafts import content_etag, save_visual_draft
from apps.media.models import MediaAsset
from apps.media.services import update_asset
from apps.media.uploads import upload_asset
from apps.sites.models import Site
from apps.sites.services.configuration import apply_site_configuration

SOURCE = "https://coi.uog.edu.et/"
SITE_CODE = "UOG-COI"

# Curated bodies where automated capture was thin or noisy.
CONTENT = {
    "about-the-college": """
<p>The College of Informatics is one of the colleges in the University of Gondar, established in June 2016. The college was formed from four departments: Computer Science, Information Technology, Information Science and Information System.</p>
<p>In addition to undergraduate programmes, the college runs Master of Science programmes in Computer Science, Information Technology, Information Systems and Information Science in the regular programme, and Computer Science and Information Technology in extension.</p>
<p>The vision of the College of Informatics is to be a nationally recognised centre for teaching, research and consultancy services in computing sciences and applications. Its mission is to train and produce highly qualified graduates in computing and related fields.</p>
<p>The college has developed its infrastructure with 20 computer laboratories, each containing 40 computers, for the four departments. The college has 145 active academic staff in different academic positions and 25 laboratory assistants.</p>
""",
    "deans-message": """
<p><strong>Tewodros Alemu Tiruneh (Ass. Professor)</strong><br/>+251 918 776 951<br/><a href="mailto:tewodros.alemu@uog.edu.et">tewodros.alemu@uog.edu.et</a></p>
<p>Welcome to the College of Informatics at the University of Gondar. The College of Informatics was established to educate students on the most critical skills needed today in the global workforce. We are living in the information age. A computer has become an integral part of our daily life. The fields of computing and information technology are growing at an exponential rate, and our unique, highly interdisciplinary college is mirroring that growth in students, research and innovation.</p>
<p>The College of Informatics is committed to cultivating highly talented individuals with broad perspectives and insight through pioneering and creative interdisciplinary research and constructive contributions to the field of informatics.</p>
<p>Academic programmes include Bachelor of Science degrees in Computer Science, Information Technology, Information System and Information Science, and postgraduate programmes including MSc in Computer Science, Information Technology, Information Systems, and Data Science &amp; Analytics. Undergraduate and postgraduate programmes are offered in regular, extension and summer modes.</p>
<p>Thank you for your interest in the College of Informatics. We look forward to welcoming you.</p>
""",
    "facility-and-services": """
<p>The College of Informatics has developed its infrastructure with 20 computer laboratories, each containing 40 computers, supporting teaching and learning across the four departments.</p>
<p>Classrooms and laboratories are equipped to support practice-oriented computing education, including internet connectivity and presentation facilities for an engaging teaching and learning process.</p>
""",
    "faculty-administration": """
<p>The college has administration offices that support teaching and learning. The table below lists key offices and responsible staff as published on the college website.</p>
<table>
<thead><tr><th>Name</th><th>Title</th><th>Mobile</th><th>Email</th></tr></thead>
<tbody>
<tr><td>Mr. Theodros Alemu</td><td>Dean, Faculty of Informatics</td><td>(25191) 877-6951</td><td>tedealemu@gmail.com</td></tr>
<tr><td>Tesfamariam Mulugeta (PhD)</td><td>Vice Dean, Faculty of Informatics</td><td></td><td>tesfaabeba@gmail.com</td></tr>
<tr><td>Lamesgne Addise</td><td>Head, Department of Information Technology</td><td>(25192) 128-9065</td><td></td></tr>
<tr><td>Mr. Seid Hassne</td><td>Head, Department of Computer Science</td><td>(25193) 053-6847</td><td>seid2u@gmail.com</td></tr>
<tr><td>Asmira Yemata</td><td>Head, Department of Information Systems</td><td>(25192) 128-9065</td><td></td></tr>
<tr><td>Mr. Demke Alene</td><td>Head, Department of Information Science</td><td>(25191) 856-9686</td><td>demeale25@gmail.com</td></tr>
<tr><td>Mr. Daniel Shimelis</td><td>Continuing and Distance Education Coordinator</td><td>(25192) 025-3797</td><td></td></tr>
<tr><td>Fedlu Nurhusane</td><td>Community Service Coordinator</td><td>(25196) 836-2181</td><td></td></tr>
<tr><td>Setegn Asinakew</td><td>Assistant Registrar</td><td>(25191) 815-8367</td><td>setegnasnakew@gmail.com</td></tr>
<tr><td>Mr. Shiferaw Tegen</td><td>Postgraduate Coordinator</td><td>(25191) 806-9315</td><td></td></tr>
<tr><td>Mr. Belay Telale</td><td>Coordinator, Technology Transfer and Industry Linkage</td><td>(25191) 016-6524</td><td>belaytelale@gmail.com</td></tr>
<tr><td>Mr. Mulualem Bitew</td><td>Coordinator of EQAA</td><td>(25191) 086-0495</td><td>mulerkal@gmail.com</td></tr>
<tr><td>Mr. Abebe Mulu</td><td>Research and Publication Coordinator</td><td>(25191) 804-6690</td><td></td></tr>
<tr><td>Mrs. Serkaddis Adem</td><td>Exam Centre Coordinator</td><td>(25192) 438-5238</td><td></td></tr>
<tr><td>Miss Redeat Bereket</td><td>Gender Coordinator</td><td>(25193) 222-6263</td><td></td></tr>
</tbody>
</table>
""",
    "msc-programs": """
<p>List of MSc programmes in the College of Informatics:</p>
<ul>
<li>MSc in Computer Science (Regular, Extension)</li>
<li>MSc in Information Technology (Regular, Extension, Summer)</li>
<li>MSc in Information Technology for Teachers (Regular, Extension and Summer)</li>
<li>MSc in Information Systems (Regular, Extension)</li>
<li>MSc in Data Science and Analytics (Regular, Extension)</li>
</ul>
""",
    "bsc-programs": """
<p>List of BSc programmes in the College of Informatics:</p>
<ul>
<li>BSc in Computer Science (Regular, Extension and Summer)</li>
<li>BSc in Information Technology (Regular, Extension and Summer)</li>
<li>BSc in Information Technology for Teachers (Regular, Extension and Summer)</li>
<li>BSc in Information Systems (Regular, Extension and Summer)</li>
<li>BSc in Information Science (Regular, Extension and Summer)</li>
</ul>
""",
}

PAGES = [
    ("about-the-college", "About the College", "https://coi.uog.edu.et/about-the-college/"),
    ("deans-message", "Dean’s Message", "https://coi.uog.edu.et/deans-message/"),
    ("facility-and-services", "Facility and Services", "https://coi.uog.edu.et/facility-and-services/"),
    ("faculty-administration", "College Administration", "https://coi.uog.edu.et/faculty-administration/"),
    ("msc-programs", "MSc Programs", "https://coi.uog.edu.et/msc-programs/"),
    ("bsc-programs", "BSc Programs", "https://coi.uog.edu.et/bsc-programs/"),
    ("about-computer-science", "About Computer Science", "https://coi.uog.edu.et/about-computer-science/"),
    ("computer-science-programs", "Computer Science Programs", "https://coi.uog.edu.et/computer-science-programs/"),
    ("about-information-technology", "About Information Technology", "https://coi.uog.edu.et/about-information-technology/"),
    ("information-technology-programs", "Information Technology Programs", "https://coi.uog.edu.et/information-technology-programs/"),
    ("about-information-system", "About Information System", "https://coi.uog.edu.et/about-information-system/"),
    ("information-system-programs", "Information System Programs", "https://coi.uog.edu.et/information-system-programs/"),
    ("about-information-science", "About Information Science", "https://coi.uog.edu.et/about-information-science/"),
    ("information-science-programs", "Information Science Programs", "https://coi.uog.edu.et/information-science-programs/"),
    ("research", "Research", "https://coi.uog.edu.et/research/"),
    ("community-services", "Community Services", "https://coi.uog.edu.et/community-services/"),
    ("technology-transfer", "Technology Transfer", "https://coi.uog.edu.et/technology-transfer/"),
    ("publications", "Publications", "https://coi.uog.edu.et/publications/"),
]

ASSETS = {
    "logo": ("https://coi.uog.edu.et/wp-content/uploads/2022/11/informatics.png", "College of Informatics logo"),
    "campus": ("https://coi.uog.edu.et/wp-content/uploads/2022/09/photo_2022-08-18_09-00-44.jpg", "College of Informatics campus"),
    "cs": ("https://coi.uog.edu.et/wp-content/uploads/2023/01/code-editor-150x150.png", "Computer Science"),
    "it": ("https://coi.uog.edu.et/wp-content/uploads/2023/01/code-editor-150x150.png", "Information Technology"),
    "isys": (
        "https://coi.uog.edu.et/wp-content/uploads/2023/01/png-transparent-information-technology-business-managed-services-computer-icons-system-electronics-text-service-150x150.png",
        "Information System",
    ),
    "isci": ("https://coi.uog.edu.et/wp-content/uploads/2023/01/information-science-150x150.png", "Information Science"),
}


def _ids():
    counter = count(1)

    def uid(prefix="coi"):
        return f"coi-{prefix}-{next(counter):03d}"

    return uid


def _widget(uid, kind, style=None, **props):
    node = dict(id=uid(kind[:8]), type=kind, props=props)
    if style:
        node["style"] = style
    return node


def _row(uid, children, *, content_width="wide", padding="md", **style):
    return dict(
        id=uid("row"),
        type="section",
        ratios=[100],
        style=dict(content_width=content_width, padding=padding, **style),
        columns=[dict(id=uid("col"), type="column", children=children)],
        responsive=dict(mobile=dict(stack=True, gap="md")),
    )


def clean_captured_html(html: str) -> str:
    text = re.sub(r"<[^>]+>", " ", html or "")
    text = " ".join(text.split())
    for noise in [
        "Back UoG Home",
        "TV Radio",
        "Staff-Profile Events Mail",
        "Important Links",
        "Student Information System",
        "Copyright",
    ]:
        text = text.replace(noise, " ")
    text = " ".join(text.split())
    if len(text) < 40:
        return ""
    # Keep from first substantial college sentence when chrome remains
    marker = "The College of Informatics"
    idx = text.find(marker)
    if idx > 0:
        text = text[idx:]
    paras = []
    buf = []
    for bit in re.split(r"(?<=[.!?])\s+", text):
        buf.append(bit)
        if sum(len(x) for x in buf) > 320:
            paras.append(" ".join(buf))
            buf = []
    if buf:
        paras.append(" ".join(buf))
    return "".join(f"<p>{escape(p)}</p>" for p in paras[:30])


def page_layout(uid, title: str, html: str):
    layout = dict(
        schema_version=1,
        settings=dict(show_title=False, content_width="wide"),
        rows=[
            _row(
                uid,
                [
                    _widget(uid, "headline", text=title, level=2),
                    _widget(uid, "editor", html=html),
                ],
            )
        ],
    )
    validate_layout(layout)
    return layout


def homepage_layout(uid, assets: dict):
    def link(label, href):
        return dict(id=uid("link"), label=label, href=href)

    def info_card(title, text, asset_key, *, eyebrow, label, href, chip_icon, chip_style="icon_title"):
        return dict(
            id=uid("card"),
            asset_id=assets[asset_key],
            alt=ASSETS[asset_key][1],
            eyebrow=eyebrow,
            title=title,
            text=text,
            label=label,
            href=href,
            chip_icon=chip_icon,
            chip_style=chip_style,
        )

    rows = [
        _row(
            uid,
            [
                _widget(
                    uid,
                    "layout_slider",
                    navigation="overlay",
                    height="tall",
                    autoplay_seconds=8,
                    items=[
                        dict(
                            id=uid("slide"),
                            children=[
                                _widget(
                                    uid,
                                    "hero_image",
                                    asset_id=assets["campus"],
                                    alt=ASSETS["campus"][1],
                                    title="College of Informatics",
                                    text="Teaching, research and consultancy in computing sciences at the University of Gondar.",
                                    layout="overlay",
                                    height="tall",
                                    mask="none",
                                    heading_level=1,
                                    heading_size="display",
                                    heading_weight="heavy",
                                    text_align="center",
                                    actions=[
                                        link("About the college", "/about-the-college"),
                                        link("BSc programmes", "/bsc-programs"),
                                    ],
                                    cards_label="Explore",
                                    items=[
                                        info_card(
                                            "Departments",
                                            "Computer Science, IT, Information Systems and Information Science.",
                                            "cs",
                                            eyebrow="Academics",
                                            label="Departments",
                                            href="/about-computer-science",
                                            chip_icon="school",
                                        ),
                                        info_card(
                                            "Dean’s message",
                                            "Welcome from the Dean of the College of Informatics.",
                                            "logo",
                                            eyebrow="Leadership",
                                            label="Read message",
                                            href="/deans-message",
                                            chip_icon="people",
                                            chip_style="icon",
                                        ),
                                    ],
                                    style=dict(background="navy", text_color="inverse"),
                                )
                            ],
                        ),
                        dict(
                            id=uid("slide"),
                            children=[
                                _widget(
                                    uid,
                                    "hero_image",
                                    asset_id=assets["logo"],
                                    alt=ASSETS["logo"][1],
                                    title="Programmes that prepare graduates",
                                    text="Undergraduate and postgraduate computing programmes in regular, extension and summer modes.",
                                    layout="overlay",
                                    height="tall",
                                    mask="none",
                                    heading_size="xl",
                                    text_align="left",
                                    actions=[
                                        link("MSc programmes", "/msc-programs"),
                                        link("Research", "/research"),
                                    ],
                                    cards_label="Study",
                                    items=[
                                        info_card(
                                            "BSc programmes",
                                            "Five undergraduate pathways across the college.",
                                            "it",
                                            eyebrow="Undergraduate",
                                            label="View BSc",
                                            href="/bsc-programs",
                                            chip_icon="book",
                                        ),
                                        info_card(
                                            "MSc programmes",
                                            "Including Data Science and Analytics.",
                                            "isci",
                                            eyebrow="Postgraduate",
                                            label="View MSc",
                                            href="/msc-programs",
                                            chip_icon="research",
                                            chip_style="icon",
                                        ),
                                    ],
                                    style=dict(background="navy", text_color="inverse"),
                                )
                            ],
                        ),
                    ],
                )
            ],
            content_width="full",
            padding="none",
        ),
        _row(
            uid,
            [
                _widget(uid, "headline", text="College of Informatics", level=2),
                _widget(
                    uid,
                    "editor",
                    html=(
                        "<p>The College of Informatics was established in June 2016 with four departments: "
                        "Computer Science, Information Technology, Information Science and Information System. "
                        "The college aims to be a nationally recognised centre for teaching, research and "
                        "consultancy in computing sciences and applications.</p>"
                    ),
                ),
                _widget(
                    uid,
                    "button_grid",
                    items=[
                        link("Students", "https://student.uog.edu.et/"),
                        link("Registrar", "https://registrar.uog.edu.et/"),
                        link("Library", "https://library.uog.edu.et/"),
                        link("About the college", "/about-the-college"),
                    ],
                ),
            ],
        ),
        _row(
            uid,
            [
                _widget(
                    uid,
                    "features",
                    presentation="statistics",
                    preset="navy",
                    asset_id=assets["campus"],
                    heading="College in numbers",
                    columns=3,
                    tablet_columns=2,
                    mobile_columns=1,
                    alignment="vertical",
                    spacing=16,
                    padding=32,
                    radius=16,
                    number_size=52,
                    number_weight=800,
                    pattern="dots",
                    overlay_opacity=88,
                    overlay_color="#102A43",
                    animate=True,
                    duration_ms=1200,
                    items=[
                        dict(id=uid("item"), title="Staff", value="104", icon="people"),
                        dict(id=uid("item"), title="Undergraduate students", value="409", icon="school"),
                        dict(id=uid("item"), title="Postgraduate students", value="84", icon="book"),
                        dict(id=uid("item"), title="Undergraduate programmes", value="5", icon="book"),
                        dict(id=uid("item"), title="Postgraduate programmes", value="18", icon="research"),
                        dict(id=uid("item"), title="Computer laboratories", value="20", icon="building"),
                    ],
                )
            ],
        ),
        _row(
            uid,
            [
                _widget(
                    uid,
                    "features",
                    presentation="showcase",
                    design="image",
                    display="grid",
                    preset="mist",
                    columns=4,
                    tablet_columns=2,
                    mobile_columns=1,
                    heading="Departments",
                    subtitle="Explore the four departments of the College of Informatics.",
                    heading_align="center",
                    underline=True,
                    underline_color="gold",
                    image_ratio="1:1",
                    image_shape="rounded",
                    show_cta=True,
                    cta_style="outline",
                    spacing=24,
                    padding=32,
                    items=[
                        dict(
                            id=uid("item"),
                            title="Computer Science",
                            text="About the department, programmes and staff.",
                            asset_id=assets["cs"],
                            alt="Computer Science",
                            label="Learn more",
                            href="/about-computer-science",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="Information Technology",
                            text="About the department, programmes and staff.",
                            asset_id=assets["it"],
                            alt="Information Technology",
                            label="Learn more",
                            href="/about-information-technology",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="Information System",
                            text="About the department, programmes and staff.",
                            asset_id=assets["isys"],
                            alt="Information System",
                            label="Learn more",
                            href="/about-information-system",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="Information Science",
                            text="About the department, programmes and staff.",
                            asset_id=assets["isci"],
                            alt="Information Science",
                            label="Learn more",
                            href="/about-information-science",
                            enabled=True,
                        ),
                    ],
                )
            ],
        ),
        _row(
            uid,
            [
                _widget(
                    uid,
                    "features",
                    presentation="showcase",
                    design="icon",
                    display="grid",
                    preset="light",
                    columns=4,
                    tablet_columns=2,
                    mobile_columns=1,
                    heading="Research and engagement",
                    show_cta=True,
                    cta_style="text",
                    icon_shape="circle",
                    spacing=24,
                    padding=24,
                    items=[
                        dict(
                            id=uid("item"),
                            title="Research",
                            text="College research priorities and activities.",
                            icon="research",
                            label="Open",
                            href="/research",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="Community services",
                            text="Outreach and community engagement.",
                            icon="people",
                            label="Open",
                            href="/community-services",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="Technology transfer",
                            text="Industry linkage and technology transfer.",
                            icon="globe",
                            label="Open",
                            href="/technology-transfer",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="Publications",
                            text="Scholarly outputs from the college.",
                            icon="book",
                            label="Open",
                            href="/publications",
                            enabled=True,
                        ),
                    ],
                )
            ],
        ),
    ]
    layout = dict(schema_version=1, settings=dict(show_title=False, content_width="full", bleed=True), rows=rows)
    validate_layout(layout)
    return layout


class _RehearsalStorage:
    """Isolate the current upload and thumbnail from persistent object storage."""

    def __init__(self):
        self.objects = {}

    def put(self, bucket, key, stream, *, content_type):
        self.objects[bucket, key] = stream.read()

    def open(self, bucket, key):
        return BytesIO(self.objects[bucket, key])

    def delete(self, bucket, key):
        self.objects.pop((bucket, key), None)


class Command(BaseCommand):
    help = "Import coi.uog.edu.et pages, menus and homepage into the UOG-COI Site (DEBUG only)."

    def add_arguments(self, parser):
        parser.add_argument("--actor", required=True)
        parser.add_argument("--apply", action="store_true")
        parser.add_argument(
            "--capture",
            default="",
            help="Optional path to pages.json from scripts/capture_coi_site.py",
        )

    @transaction.atomic
    def handle(self, **options):
        if not settings.DEBUG:
            raise CommandError("Development only")
        actor = get_user_model().objects.get(username=options["actor"], is_active=True)
        site = Site.objects.get(code=SITE_CODE)
        if not cms_administrator_allows(actor, site.pk):
            raise CommandError("Site Administrator required for UOG-COI")
        before = {
            s.pk: {"homepage": str(s.homepage_id), "configuration": s.configuration}
            for s in Site.objects.exclude(pk=site.pk)
        }

        capture = {}
        capture_path = options["capture"]
        if capture_path:
            path = Path(capture_path)
            if not path.is_file():
                raise CommandError(f"Capture file not found: {path}")
            for row in json.loads(path.read_text(encoding="utf-8")):
                if row.get("slug"):
                    capture[row["slug"]] = row

        uid = _ids()
        assets = self._import_assets(site, actor, apply=options["apply"])
        apply_site_configuration(
            site.pk,
            {"identity": {"display_name": "College of Informatics", "logo_ref": assets["logo"]}},
        )

        page_map = {}
        for slug, title, source_url in PAGES:
            html = CONTENT.get(slug)
            if not html:
                captured = capture.get(slug) or {}
                html = clean_captured_html(captured.get("html") or "")
            if not html:
                html = (
                    f"<p>Content adapted from the College of Informatics website. "
                    f'<a href="{escape(source_url, quote=True)}">View the original page</a>.</p>'
                )
            page = Page.objects.filter(site=site, slug=slug).exclude(status="ARCHIVED").first()
            if page is None:
                page = create_page(site=site, title=title, slug=slug, actor=actor, blocks=[])
            else:
                page.title = title
                page.updated_by = actor
                page.save(update_fields=["title", "updated_by"])
            page = save_visual_draft(
                site_id=site.pk,
                page_id=page.pk,
                actor=actor,
                if_match=content_etag(page),
                visual_layout=page_layout(uid, title, html.strip()),
            )
            if page.status != "PUBLISHED":
                page = transition_content(
                    page.pk,
                    action="publish",
                    actor=actor,
                    expected_revision=page.revision_number,
                    comment="COI migration from coi.uog.edu.et",
                )
            page_map[slug] = page
            self.stdout.write(f"page {slug} {page.pk}")

        home = Page.objects.filter(site=site, slug="home").exclude(status="ARCHIVED").first()
        if home is None:
            home = create_page(site=site, title="College of Informatics", slug="home", actor=actor, blocks=[])
        else:
            home.title = "College of Informatics"
            home.updated_by = actor
            home.save(update_fields=["title", "updated_by"])
        home = save_visual_draft(
            site_id=site.pk,
            page_id=home.pk,
            actor=actor,
            if_match=content_etag(home),
            visual_layout=homepage_layout(uid, assets),
        )
        if home.status != "PUBLISHED":
            home = transition_content(
                home.pk,
                action="publish",
                actor=actor,
                expected_revision=home.revision_number,
                comment="COI homepage migration",
            )
        assign_homepage(site_id=site.pk, page_id=home.pk, actor=actor)
        self.stdout.write(f"homepage {home.pk}")

        header = self._build_header_menu(site, actor, page_map)
        footer = self._build_footer_menu(site, actor, page_map)
        for location, menu_id in (("header", header), ("footer", footer)):
            state = next(row for row in location_state(site) if row["location"] == location)
            kwargs = {"menu_id": menu_id} if location == "header" else {"menu_ids": [menu_id]}
            row = write_location(
                site.pk, location, actor=actor, expected=state["version"], replace=True, **kwargs
            )
            write_location(site.pk, location, actor=actor, expected=row["version"], publish=True)

        after = {
            s.pk: {"homepage": str(s.homepage_id), "configuration": s.configuration}
            for s in Site.objects.exclude(pk=site.pk)
        }
        if after != before:
            raise CommandError("Another Site changed during import; aborting.")

        self.stdout.write(
            json.dumps(
                {
                    "site": site.pk,
                    "code": site.code,
                    "pages": len(page_map) + 1,
                    "assets": len(assets),
                    "header": header,
                    "footer": footer,
                    "source": SOURCE,
                }
            )
        )
        if not options["apply"]:
            transaction.set_rollback(True)
            self.stdout.write("Dry run rolled back")

    def _import_assets(self, site, actor, *, apply):
        assets = {}
        for key, (url, alt) in ASSETS.items():
            req = urllib.request.Request(url, headers={"User-Agent": "UoG-CMS-Migration/1.0"})
            data = urllib.request.urlopen(req, timeout=60).read()
            if len(data) > 8 * 1024 * 1024:
                raise CommandError(f"Asset too large: {key}")
            checksum = hashlib.sha256(data).hexdigest()
            asset = MediaAsset.objects.filter(
                site_id=site.pk, checksum=checksum, status="READY", deleted_at__isnull=True
            ).first()
            if asset is None:
                filename = url.rstrip("/").split("/")[-1] or f"{key}.bin"
                storage = None if apply else _RehearsalStorage()

                from apps.media.uploads import process_asset as process_upload_asset

                stream = BytesIO(data)
                asset = upload_asset(
                    actor,
                    site.pk,
                    stream,
                    filename=f"COI - {filename}",
                    request_key=uuid.uuid5(uuid.NAMESPACE_URL, f"{site.pk}:{url}:{checksum}"),
                    expected_length=len(data),
                    storage=storage,
                )
                # The worker cannot see the new row before the outer transaction commits.
                if asset.status == "PENDING":
                    process_upload_asset(asset.pk, storage=storage)
                    asset.refresh_from_db()
                if asset.status != "READY":
                    raise CommandError(f"Asset {key} failed: {asset.status}")
            update_asset(
                actor,
                site.pk,
                asset.pk,
                changes={"alt_text": alt[:1000], "display_name": f"COI - {key}", "categories": ["COI migration"]},
            )
            assets[key] = str(asset.pk)
            self.stdout.write(f"asset {key} {asset.pk}")
        return assets

    def _build_header_menu(self, site, actor, page_map):
        menu = create_menu(
            actor=actor,
            site_id=site.pk,
            name="COI primary navigation",
            code=f"coi-header-{uuid.uuid4().hex[:8]}",
            location="",
            is_active=False,
        )

        def add(**fields):
            menu.refresh_from_db()
            return create_menu_item(menu.pk, actor=actor, expected=menu_etag(menu), **fields)

        add(label="Home", item_type=MenuItem.ItemType.CUSTOM, target="/")
        about = add(label="About Us", item_type=MenuItem.ItemType.CUSTOM, target="/about-the-college")
        for label, slug in [
            ("About the College", "about-the-college"),
            ("Dean’s Message", "deans-message"),
            ("Facility and Services", "facility-and-services"),
            ("College Administration", "faculty-administration"),
        ]:
            add(label=label, item_type=MenuItem.ItemType.PAGE, page_id=page_map[slug].pk, parent_id=about.pk)

        programs = add(label="Programs", item_type=MenuItem.ItemType.CUSTOM, target="/bsc-programs")
        add(label="MSc Programs", item_type=MenuItem.ItemType.PAGE, page_id=page_map["msc-programs"].pk, parent_id=programs.pk)
        add(label="BSc Programs", item_type=MenuItem.ItemType.PAGE, page_id=page_map["bsc-programs"].pk, parent_id=programs.pk)

        departments = add(label="Departments", item_type=MenuItem.ItemType.CUSTOM, target="/about-computer-science")
        dept_tree = [
            (
                "Computer Science",
                "about-computer-science",
                "computer-science-programs",
                "https://uog.edu.et/staff-profile/?category=computer-science",
            ),
            (
                "Information Technology",
                "about-information-technology",
                "information-technology-programs",
                "https://uog.edu.et/staff-profile/?category=information-technology",
            ),
            (
                "Information System",
                "about-information-system",
                "information-system-programs",
                "https://uog.edu.et/staff-profile/?category=information-system",
            ),
            (
                "Information Science",
                "about-information-science",
                "information-science-programs",
                "https://uog.edu.et/staff-profile/?category=information-science",
            ),
        ]
        for name, about_slug, programs_slug, staff_url in dept_tree:
            parent = add(
                label=name,
                item_type=MenuItem.ItemType.PAGE,
                page_id=page_map[about_slug].pk,
                parent_id=departments.pk,
            )
            add(
                label="About the Department",
                item_type=MenuItem.ItemType.PAGE,
                page_id=page_map[about_slug].pk,
                parent_id=parent.pk,
            )
            add(
                label="Programs",
                item_type=MenuItem.ItemType.PAGE,
                page_id=page_map[programs_slug].pk,
                parent_id=parent.pk,
            )
            add(label="Staff Profile", item_type=MenuItem.ItemType.EXTERNAL, target=staff_url, parent_id=parent.pk)

        research = add(label="Research", item_type=MenuItem.ItemType.PAGE, page_id=page_map["research"].pk)
        for label, slug in [
            ("Research", "research"),
            ("Community Services", "community-services"),
            ("Technology Transfer", "technology-transfer"),
            ("Publications", "publications"),
        ]:
            add(label=label, item_type=MenuItem.ItemType.PAGE, page_id=page_map[slug].pk, parent_id=research.pk)

        add(label="UoG Home", item_type=MenuItem.ItemType.EXTERNAL, target="https://www.uog.edu.et/")
        menu.refresh_from_db()
        set_menu_active(menu.pk, actor=actor, expected=menu_etag(menu), active=True)
        return str(menu.pk)

    def _build_footer_menu(self, site, actor, page_map):
        menu = create_menu(
            actor=actor,
            site_id=site.pk,
            name="COI footer",
            code=f"coi-footer-{uuid.uuid4().hex[:8]}",
            location="",
            is_active=False,
        )

        def add(**fields):
            menu.refresh_from_db()
            return create_menu_item(menu.pk, actor=actor, expected=menu_etag(menu), **fields)

        for label, slug in [
            ("About the College", "about-the-college"),
            ("Dean’s Message", "deans-message"),
            ("BSc Programs", "bsc-programs"),
            ("MSc Programs", "msc-programs"),
            ("Research", "research"),
            ("Publications", "publications"),
        ]:
            add(label=label, item_type=MenuItem.ItemType.PAGE, page_id=page_map[slug].pk)
        add(label="Library", item_type=MenuItem.ItemType.EXTERNAL, target="https://library.uog.edu.et/")
        add(label="Registrar", item_type=MenuItem.ItemType.EXTERNAL, target="https://registrar.uog.edu.et/")
        add(label="University of Gondar", item_type=MenuItem.ItemType.EXTERNAL, target="https://www.uog.edu.et/")
        menu.refresh_from_db()
        set_menu_active(menu.pk, actor=actor, expected=menu_etag(menu), active=True)
        return str(menu.pk)
