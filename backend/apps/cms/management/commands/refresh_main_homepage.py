"""Refresh the MAIN Site homepage into a professional university layout."""

from itertools import count

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.cms.authorization import cms_administrator_allows
from apps.cms.layout_contract import validate_layout
from apps.cms.services.working_drafts import content_etag, save_visual_draft
from apps.cms.services.workflow import transition_content
from apps.sites.models import Site

# Stable media already imported for the management demo.
IMG = {
    "campus": ("f9b5c790-00da-4347-a04d-68633517f200", "University of Gondar campus surrounded by hills"),
    "research": ("6e40d75b-5c8d-4482-b5e8-98045836d4d5", "University representatives at a research meeting"),
    "president": ("59bb8dc1-5506-4ff7-9921-dded708793d4", "Dr. Yechale Kebede"),
    "amharic1": ("03156e3a-15d9-439c-b4b1-836b462249ed", "University readiness for autonomy"),
    "amharic2": ("95d6e233-a319-42cd-971a-ac448d597535", "University ranking among Ethiopian institutions"),
    "amharic3": ("e10abbff-6eeb-4dfe-824e-da2814a470d2", "Student arts performance"),
    "partner1": ("50907337-25d7-4818-8fcf-e73a886675c6", "Mastercard Foundation Scholars Program"),
    "partner2": ("e765f483-8441-4011-b4f5-c5d0e1af9b2d", "The Ohio State University"),
    "partner3": ("c6d6d198-dee6-4ea1-93c6-2e79ea56fef7", "Leipzig University"),
    "partner4": ("5ddb0008-b200-451c-8752-5d6705e5863d", "University of Maryland"),
    "partner5": ("b3ffeb20-58b8-42c8-b081-e939da492016", "Queen’s University"),
    "campus2": ("95f20a17-0812-4194-bb3c-29288c11e31b", "Campus life at the University of Gondar"),
    "campus3": ("9ea1551c-3594-4fd5-8713-943140cc3322", "University of Gondar academic facilities"),
}


def asset(key):
    asset_id, alt = IMG[key]
    return dict(asset_id=asset_id, alt=alt)


def build_homepage():
    ids = count(1)

    def uid(prefix="home"):
        return f"uog-{prefix}-{next(ids):03d}"

    def widget(kind, /, **props):
        return dict(id=uid(kind[:8]), type=kind, props=props)

    def link(label, href):
        return dict(id=uid("link"), label=label, href=href)

    def row(*groups, content_width="wide", padding="md", gap="md", ratios=None):
        if ratios is None:
            ratios = [100] if len(groups) == 1 else [50, 50]
        return dict(
            id=uid("row"),
            type="section",
            ratios=ratios,
            style=dict(content_width=content_width, padding=padding, gap=gap),
            columns=[dict(id=uid("col"), type="column", children=list(nodes)) for nodes in groups],
            responsive=dict(mobile=dict(stack=True, gap="md")),
        )

    def heading(text, level=2):
        return widget("headline", text=text, level=level)

    colleges = [
        ("College of Medicine & Health Sciences", "https://cmhs.uog.edu.et", "school"),
        ("College of Natural & Computational Sciences", "https://cncs.uog.edu.et", "book"),
        ("College of Informatics", "https://coi.uog.edu.et", "research"),
        ("College of Business & Economics", "https://cbe.uog.edu.et/", "building"),
        ("College of Social Sciences & Humanities", "https://cssh.uog.edu.et/", "people"),
        ("College of Veterinary Medicine & Animal Sciences", "https://cvmas.uog.edu.et", "info"),
        ("College of Agriculture and Environmental Sciences", "https://caes.uog.edu.et", "globe"),
        ("College of Education", "https://coe.uog.edu.et", "school"),
        ("Institute of Public Health", "https://iph.uog.edu.et/", "people"),
        ("Institute of Technology", "https://iot.uog.edu.et", "building"),
        ("Institute of Biotechnology", "https://iob.uog.edu.et", "research"),
        ("School of Law", "https://sol.uog.edu.et", "book"),
    ]

    # Official homepage figures from uog.edu.et (snapshot — confirm before external release).
    numbers = [
        ("Academic units", "11", "school"),
        ("Staff", "8,300", "people"),
        ("Undergraduate programs", "87", "book"),
        ("Campuses", "5", "building"),
        ("PhD programs", "29", "research"),
        ("Graduate programs", "138", "book"),
        ("Students", "45,000", "people"),
        ("Directorates", "29", "building"),
    ]

    rows = [
        # 1. Brand-first hero
        row(
            [
                widget(
                    "layout_slider",
                    navigation="overlay",
                    height="tall",
                    autoplay_seconds=8,
                    items=[
                        dict(
                            id=uid("slide"),
                            children=[
                                dict(
                                    id=uid("hero"),
                                    type="hero_image",
                                    props=dict(
                                        **asset("campus"),
                                        title="University of Gondar",
                                        text="Higher education in Gondar since 1954. Teaching, research and community service across five campuses.",
                                        layout="overlay",
                                        height="tall",
                                        mask="none",
                                        heading_level=1,
                                        heading_size="display",
                                        heading_weight="heavy",
                                        text_align="center",
                                        actions=[link("Discover our history", "/our-history")],
                                    ),
                                    style=dict(background="navy", text_color="inverse"),
                                )
                            ],
                        ),
                        dict(
                            id=uid("slide"),
                            children=[
                                dict(
                                    id=uid("hero"),
                                    type="hero_image",
                                    props=dict(
                                        **asset("research"),
                                        title="Research that serves society",
                                        text="Centres, partnerships and journals connecting Gondar with communities in Ethiopia and beyond.",
                                        layout="overlay",
                                        height="tall",
                                        mask="none",
                                        heading_size="xl",
                                        heading_weight="bold",
                                        text_align="left",
                                        actions=[link("Explore research", "/research-directory")],
                                    ),
                                    style=dict(background="navy", text_color="inverse"),
                                )
                            ],
                        ),
                    ],
                )
            ],
            content_width="full",
            padding="none",
            gap="none",
        ),
        # 2. Essential quick links
        row(
            [
                widget(
                    "button_grid",
                    items=[
                        link("Students", "https://student.uog.edu.et/"),
                        link("Registrar", "https://registrar.uog.edu.et/"),
                        link("Library", "https://library.uog.edu.et/"),
                        link("Academic programs", "/academic-vice-president"),
                        link("Campuses", "/uog-campus-and-locations"),
                    ],
                )
            ],
            padding="sm",
        ),
        # 3. President's message
        row(
            [
                dict(
                    id=uid("hero"),
                    type="hero_image",
                    props=dict(
                        **asset("president"),
                        title="A message from the President",
                        text="Yechale Kebede, PhD · President, University of Gondar",
                        layout="split",
                        height="medium",
                        mask="curve",
                        actions=[link("Read the message", "/presidents-message")],
                    ),
                    style=dict(background="navy", text_color="inverse"),
                )
            ],
            padding="md",
        ),
        # 4. University news
        row(
            [
                heading("University news"),
                widget(
                    "editor",
                    html="<p>Latest news, pictures and special events from across the university.</p>",
                ),
                widget(
                    "loop_grid",
                    source="posts",
                    category="university-news",
                    limit=5,
                    presentation="featured",
                    image_hover="zoom",
                ),
                widget("button_grid", items=[link("All university news", "/posts/categories/university-news")]),
            ]
        ),
        # 5. Amharic news
        row(
            [
                widget(
                    "features",
                    presentation="showcase",
                    design="image",
                    display="grid",
                    preset="light",
                    columns=3,
                    tablet_columns=2,
                    mobile_columns=1,
                    heading="አማርኛ ዜና",
                    subtitle="የዩኒቨርሲቲያችን ወቅታዊ ጉዳዮች እና ክንውኖችን ይከታተሉ።",
                    heading_align="center",
                    underline=True,
                    underline_color="gold",
                    image_ratio="4:3",
                    image_shape="rounded",
                    image_hover="zoom",
                    show_cta=True,
                    cta_style="outline",
                    spacing=24,
                    padding=32,
                    items=[
                        dict(
                            id=uid("item"),
                            title="ዩኒቨርሲቲው ወደ ራስ ገዝነት ለመሸጋገር ያደረገው ዝግጅት",
                            text="ወደ ራስ ገዝነት ለመሸጋገር የሚያደርገውን ዝግጁነት የሚገመግም የባለሙያዎች ቡድን ስራውን ጀመረ።",
                            **asset("amharic1"),
                            label="ዜናውን ያንብቡ",
                            href="/posts/university-2026-05-18-0",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="የጎንደር ዩኒቨርሲቲ በኢትዮጵያ የከፍተኛ ትምህርት ተቋማት ደረጃ አሰጣጥ",
                            text="ከሚገኙ የመንግስት ከፍተኛ ትምህርት ተቋማት የሁለተኛ ደረጃን አገኘ።",
                            **asset("amharic2"),
                            label="ዜናውን ያንብቡ",
                            href="https://uog.edu.et/%e1%8b%a8%e1%8c%8e%e1%8a%95%e1%8b%b0%e1%88%ad-%e1%8b%a9%e1%8a%92%e1%89%a8%e1%88%ad%e1%88%b2%e1%89%b2-%e1%8a%a2%e1%89%b5%e1%8b%ae%e1%8c%b5%e1%8b%ab-%e1%8b%8d%e1%88%b5%e1%8c%a5-%e1%8a%a8%e1%88%9a/",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="የተማሪዎች የኪነ ጥበብ ዝግጅት",
                            text="ባለ ተሰጥኦ አካል ጉዳተኛ ተማሪዎች የኪነጥበብ ዝግጅታቸውን አቀረቡ።",
                            **asset("amharic3"),
                            label="ዜናውን ያንብቡ",
                            href="https://uog.edu.et/%e1%8b%a8%e1%8c%8e%e1%8a%95%e1%8b%b0%e1%88%ad-%e1%8b%a9%e1%8a%92%e1%89%a8%e1%88%ad%e1%88%b2%e1%89%b2-%e1%89%a3%e1%88%88-%e1%89%b0%e1%88%b0%e1%8c%a5%e1%8a%a6-%e1%8a%a0%e1%8a%ab%e1%88%8d-%e1%8c%89/",
                            enabled=True,
                        ),
                    ],
                )
            ]
        ),
        # 6. Research
        row(
            [
                widget(
                    "features",
                    presentation="showcase",
                    design="icon",
                    display="grid",
                    preset="mist",
                    columns=3,
                    tablet_columns=2,
                    mobile_columns=1,
                    heading="Research",
                    subtitle="Explore thematic areas, research centres and university journals.",
                    heading_align="center",
                    underline=True,
                    underline_color="gold",
                    icon_shape="circle",
                    icon_size="lg",
                    show_cta=True,
                    cta_style="outline",
                    spacing=24,
                    padding=32,
                    items=[
                        dict(
                            id=uid("item"),
                            title="Research themes",
                            text="Twenty thematic areas guide research that addresses community needs.",
                            icon="research",
                            label="Thematic areas",
                            href="/research-thematic-areas",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="Research centres",
                            text="Centres advancing health, agriculture, technology and society.",
                            icon="building",
                            label="Meet the centres",
                            href="/research-centers-directory",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="University journals",
                            text="Scholarly journals including titles with international indexing.",
                            icon="book",
                            label="Browse journals",
                            href="https://journal.uog.edu.et/",
                            enabled=True,
                        ),
                    ],
                )
            ]
        ),
        # 7. Academics
        row(
            [
                widget(
                    "features",
                    presentation="showcase",
                    design="icon",
                    display="grid",
                    preset="light",
                    columns=3,
                    tablet_columns=2,
                    mobile_columns=1,
                    heading="Academics",
                    subtitle="Undergraduate and postgraduate programmes across colleges, institutes and the School of Law.",
                    heading_align="center",
                    underline=True,
                    underline_color="gold",
                    icon_shape="rounded",
                    icon_size="md",
                    show_cta=True,
                    cta_style="text",
                    initial_count=6,
                    search=True,
                    spacing=24,
                    padding=32,
                    items=[
                        dict(
                            id=uid("item"),
                            title=name,
                            text="Visit the academic unit website.",
                            icon=icon,
                            label="Visit website",
                            href=href,
                            enabled=True,
                            new_tab=True,
                        )
                        for name, href, icon in colleges
                    ],
                )
            ]
        ),
        row(
            [
                widget(
                    "button_grid",
                    items=[
                        link("Colleges", "/colleges"),
                        link("Institutes and School", "/institutes-and-school"),
                        link("Postgraduate study", "/postgraduate-directorate"),
                        link("Distance education", "/continuing-and-distance-education"),
                    ],
                )
            ],
            padding="sm",
        ),
        # 8. Initiatives
        row(
            [
                widget(
                    "features",
                    presentation="showcase",
                    design="image",
                    display="grid",
                    preset="mist",
                    columns=3,
                    tablet_columns=2,
                    mobile_columns=1,
                    heading="Unique initiatives and partnerships",
                    subtitle="Programmes that improve learning outcomes and community development.",
                    heading_align="center",
                    underline=True,
                    underline_color="brand",
                    image_ratio="4:3",
                    image_shape="rounded",
                    image_hover="zoom",
                    show_cta=True,
                    cta_style="outline",
                    spacing=24,
                    padding=32,
                    items=[
                        dict(
                            id=uid("item"),
                            title="Gondar Family Project",
                            text="Local families welcome first-year students as they settle into life in Gondar.",
                            **asset("campus2"),
                            label="Explore the project",
                            href="/gondar-family-project",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="Community-based rehabilitation",
                            text="One of the country’s longest-running CBR programmes supporting people with disabilities.",
                            **asset("campus3"),
                            label="Explore rehabilitation",
                            href="https://uog.edu.et/cbr/",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="Mastercard Foundation",
                            text="A ten-year partnership with Queen’s University for inclusive higher education.",
                            **asset("partner1"),
                            label="Scholars Program",
                            href="https://uogqueensmcf.com/",
                            enabled=True,
                        ),
                    ],
                )
            ]
        ),
        # 9. Events
        row(
            [
                heading("Events"),
                widget(
                    "editor",
                    html="<p>Campus gatherings, public lectures and opportunities to take part in university life.</p>",
                ),
                widget(
                    "button_grid",
                    items=[
                        link("University calendar", "https://uog.edu.et/all-events/"),
                        link("Announcements", "https://uog.edu.et/announcements/"),
                    ],
                ),
            ],
            padding="sm",
        ),
        # 10. Numbers
        row(
            [
                widget(
                    "features",
                    presentation="statistics",
                    preset="navy",
                    asset_id=IMG["campus"][0],
                    heading="UoG in Numbers",
                    subtitle="Key figures from the University of Gondar.",
                    heading_align="center",
                    columns=4,
                    tablet_columns=2,
                    mobile_columns=2,
                    alignment="vertical",
                    spacing=16,
                    padding=32,
                    radius=16,
                    number_size=44,
                    number_weight=800,
                    pattern="dots",
                    overlay_opacity=88,
                    overlay_color="#004424",
                    animate=True,
                    duration_ms=1200,
                    easing="ease-out",
                    dividers=True,
                    items=[
                        dict(
                            id=uid("item"),
                            title=label,
                            value=value,
                            icon=icon,
                            href="/academic-units",
                        )
                        for label, value, icon in numbers
                    ],
                )
            ]
        ),
        # 11. Partners
        row(
            [
                widget(
                    "features",
                    presentation="showcase",
                    design="image",
                    display="grid",
                    preset="light",
                    columns=5,
                    tablet_columns=3,
                    mobile_columns=2,
                    heading="Our partners",
                    subtitle="Institutions we work with to share learning, skills and capacity.",
                    heading_align="center",
                    underline=True,
                    underline_color="gold",
                    image_ratio="1:1",
                    image_shape="rounded",
                    image_fit="contain",
                    image_hover="none",
                    show_cta=True,
                    cta_style="text",
                    spacing=16,
                    padding=32,
                    items=[
                        dict(
                            id=uid("item"),
                            title="Mastercard Foundation",
                            text="",
                            **asset("partner1"),
                            label="Scholars Program",
                            href="https://uogqueensmcf.com/",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="Ohio State University",
                            text="",
                            **asset("partner2"),
                            label="Ohio State",
                            href="https://www.osu.edu/",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="Leipzig University",
                            text="",
                            **asset("partner3"),
                            label="Leipzig",
                            href="https://www.uni-leipzig.de/",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="University of Maryland",
                            text="",
                            **asset("partner4"),
                            label="Maryland",
                            href="https://www.umd.edu/",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="Queen’s University",
                            text="",
                            **asset("partner5"),
                            label="Queen’s",
                            href="https://www.queensu.ca/",
                            enabled=True,
                        ),
                    ],
                )
            ]
        ),
        # 12. Single resources strip
        row(
            [
                heading("University resources"),
                widget(
                    "button_grid",
                    items=[
                        link("Our history", "/our-history"),
                        link("Leadership", "/uog-board-members"),
                        link("Administration", "/administration"),
                        link("Contact us", "/contact-us"),
                        link("Documents", "/documents"),
                        link("Staff profiles", "https://uog.edu.et/staff-profile/"),
                        link("Alumni", "https://alumni.uog.edu.et/"),
                        link("Service desk", "https://servicedesk.uog.edu.et/"),
                    ],
                ),
            ],
            padding="md",
        ),
    ]

    layout = dict(
        schema_version=1,
        settings=dict(show_title=False, content_width="full", bleed=True),
        rows=rows,
    )
    validate_layout(layout)
    return layout


class Command(BaseCommand):
    help = "Replace the MAIN homepage visual layout with a professional UoG-aligned structure."

    def add_arguments(self, parser):
        parser.add_argument("--actor", required=True)
        parser.add_argument("--apply", action="store_true")

    @transaction.atomic
    def handle(self, **options):
        if not settings.DEBUG:
            raise CommandError("Development only")
        actor = get_user_model().objects.get(username=options["actor"], is_active=True)
        site = Site.objects.get(code="MAIN")
        if not cms_administrator_allows(actor, site.pk):
            raise CommandError("Site Administrator required")
        page = site.homepage
        if page is None:
            raise CommandError("MAIN has no assigned homepage")
        layout = build_homepage()
        page = save_visual_draft(
            site_id=site.pk,
            page_id=page.pk,
            actor=actor,
            if_match=content_etag(page),
            visual_layout=layout,
        )
        transition_content(
            page.pk,
            action="publish",
            actor=actor,
            expected_revision=page.revision_number,
            comment="Professional homepage refresh aligned with uog.edu.et",
        )
        self.stdout.write(f"MAIN homepage {page.pk} rev={page.revision_number} rows={len(layout['rows'])}")
        if not options["apply"]:
            transaction.set_rollback(True)
            self.stdout.write("Dry run rolled back")
