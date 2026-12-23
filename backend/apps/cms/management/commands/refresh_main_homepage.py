"""Refresh the MAIN Site homepage into an AAU-like layout with UoG content."""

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

# Media imported for the University of Gondar management demo.
IMG = {
    "campus": ("f9b5c790-00da-4347-a04d-68633517f200", "University of Gondar campus surrounded by hills"),
    "research": ("6e40d75b-5c8d-4482-b5e8-98045836d4d5", "University representatives at a research meeting"),
    "president": ("59bb8dc1-5506-4ff7-9921-dded708793d4", "Dr. Yechale Kebede"),
    "life": ("e10abbff-6eeb-4dfe-824e-da2814a470d2", "Student arts and campus life"),
    "partner1": ("50907337-25d7-4818-8fcf-e73a886675c6", "Mastercard Foundation Scholars Program"),
    "partner2": ("e765f483-8441-4011-b4f5-c5d0e1af9b2d", "The Ohio State University"),
    "partner3": ("c6d6d198-dee6-4ea1-93c6-2e79ea56fef7", "Leipzig University"),
    "partner4": ("5ddb0008-b200-451c-8752-5d6705e5863d", "University of Maryland"),
    "partner5": ("b3ffeb20-58b8-42c8-b081-e939da492016", "Queen’s University"),
    "campus2": ("95f20a17-0812-4194-bb3c-29288c11e31b", "Campus life at the University of Gondar"),
    "campus3": ("9ea1551c-3594-4fd5-8713-943140cc3322", "University of Gondar academic facilities"),
    "campus4": ("76181429-6c48-4cf8-a390-82e7f8567d22", "University of Gondar learning spaces"),
}


def asset(key):
    asset_id, alt = IMG[key]
    return dict(asset_id=asset_id, alt=alt)


def build_homepage():
    """AAU.edu.et section order, filled with uog.edu.et content and widgets."""
    ids = count(1)

    def uid(prefix="home"):
        return f"uog-{prefix}-{next(ids):03d}"

    def widget(kind, /, style=None, **props):
        node = dict(id=uid(kind[:8]), type=kind, props=props)
        if style:
            node["style"] = style
        return node

    def link(label, href):
        return dict(id=uid("link"), label=label, href=href)

    def row(*groups, content_width="wide", padding="md", gap="md", ratios=None, **style_extra):
        if ratios is None:
            ratios = [100] if len(groups) == 1 else [50, 50]
        return dict(
            id=uid("row"),
            type="section",
            ratios=ratios,
            style=dict(content_width=content_width, padding=padding, gap=gap, **style_extra),
            columns=[dict(id=uid("col"), type="column", children=list(nodes)) for nodes in groups],
            responsive=dict(mobile=dict(stack=True, gap="md")),
        )

    def heading(text, level=2):
        return widget("headline", text=text, level=level)

    def info_card(title, text, img_key, *, eyebrow, label, href, chip_icon, chip_style="icon_title"):
        return dict(
            id=uid("card"),
            **asset(img_key),
            eyebrow=eyebrow,
            title=title,
            text=text,
            label=label,
            href=href,
            chip_icon=chip_icon,
            chip_style=chip_style,
        )

    def hero(
        key,
        title,
        text,
        actions,
        *,
        mode="overlay",
        background="navy",
        height="tall",
        heading_level=2,
        cards=None,
        cards_label="Explore",
        heading_size="xl",
        text_align="left",
    ):
        props = dict(
            **asset(key),
            title=title,
            text=text,
            layout=mode,
            height=height,
            mask="curve" if mode in {"split", "split_reverse"} else "none",
            heading_level=heading_level,
            heading_size=heading_size,
            heading_weight="heavy" if heading_level == 1 else "bold",
            text_align=text_align,
            body_size="md",
            actions=actions,
        )
        if cards:
            props["cards_label"] = cards_label
            props["items"] = cards
        return widget(
            "hero_image",
            style={
                "background": background,
                "text_color": "inverse" if background == "navy" or mode == "overlay" else "default",
            },
            **props,
        )

    def slide(child):
        return dict(id=uid("slide"), children=[child])

    # Snapshot figures from uog.edu.et — confirm before external presentation.
    numbers = [
        ("Academic units", "11", "school"),
        ("Staff", "8,300", "people"),
        ("Students", "45,000", "people"),
        ("Campuses", "5", "building"),
    ]

    rows = [
        # 1. Full-bleed hero slider with floating info cards
        row(
            [
                widget(
                    "layout_slider",
                    navigation="overlay",
                    height="tall",
                    autoplay_seconds=8,
                    items=[
                        slide(
                            hero(
                                "campus",
                                "University of Gondar",
                                "Higher education in Gondar since 1954. Teaching, research and community service across five campuses.",
                                [link("Discover our history", "/our-history"), link("Academic programs", "/academic-vice-president")],
                                mode="overlay",
                                background="navy",
                                height="tall",
                                heading_level=1,
                                heading_size="display",
                                text_align="center",
                                cards_label="Campus highlights",
                                cards=[
                                    info_card(
                                        "Academic life",
                                        "Colleges, institutes and programmes across disciplines.",
                                        "campus3",
                                        eyebrow="Academics",
                                        label="Browse colleges",
                                        href="/colleges",
                                        chip_icon="school",
                                        chip_style="icon_title",
                                    ),
                                    info_card(
                                        "Student life",
                                        "Societies, sport and spaces that make campus home.",
                                        "life",
                                        eyebrow="Campus",
                                        label="Campus locations",
                                        href="/uog-campus-and-locations",
                                        chip_icon="people",
                                        chip_style="icon",
                                    ),
                                ],
                            )
                        ),
                        slide(
                            hero(
                                "research",
                                "Research that serves society",
                                "Centres, partnerships and journals connecting Gondar with communities in Ethiopia and beyond.",
                                [link("Explore research", "/research-directory"), link("Browse journals", "https://journal.uog.edu.et/")],
                                mode="overlay",
                                background="navy",
                                height="tall",
                                heading_size="xl",
                                text_align="left",
                                cards_label="Research",
                                cards=[
                                    info_card(
                                        "Research centres",
                                        "Teams working on health, agriculture and society.",
                                        "campus4",
                                        eyebrow="Centres",
                                        label="Meet the centres",
                                        href="/research-centers-directory",
                                        chip_icon="research",
                                        chip_style="icon_title",
                                    ),
                                    info_card(
                                        "Global partners",
                                        "Partnerships that widen access and impact.",
                                        "partner1",
                                        eyebrow="Partners",
                                        label="Scholars Program",
                                        href="https://uogqueensmcf.com/",
                                        chip_icon="globe",
                                        chip_style="icon",
                                    ),
                                ],
                            )
                        ),
                        slide(
                            hero(
                                "president",
                                "A message from the President",
                                "Yechale Kebede, PhD · President, University of Gondar",
                                [link("Read the message", "/presidents-message"), link("Leadership", "/uog-board-members")],
                                mode="overlay",
                                background="navy",
                                height="tall",
                                heading_size="xl",
                                text_align="left",
                                cards_label="Leadership",
                                cards=[
                                    info_card(
                                        "President’s office",
                                        "Welcome and priorities for the university community.",
                                        "president",
                                        eyebrow="Office",
                                        label="Read more",
                                        href="/presidents-message",
                                        chip_icon="people",
                                        chip_style="icon_title",
                                    ),
                                    info_card(
                                        "Our history",
                                        "A public university rooted in Gondar since 1954.",
                                        "campus",
                                        eyebrow="About",
                                        label="Discover history",
                                        href="/our-history",
                                        chip_icon="book",
                                        chip_style="icon",
                                    ),
                                ],
                            )
                        ),
                    ],
                )
            ],
            content_width="full",
            padding="none",
        ),
        # 2. Impact in numbers
        row(
            [
                heading("Our Impact in Numbers"),
                widget(
                    "features",
                    presentation="statistics",
                    preset="navy",
                    asset_id=IMG["campus"][0],
                    columns=4,
                    tablet_columns=2,
                    mobile_columns=2,
                    alignment="vertical",
                    spacing=16,
                    padding=32,
                    radius=16,
                    number_size=52,
                    number_weight=800,
                    pattern="dots",
                    overlay_opacity=88,
                    overlay_color="#004424",
                    animate=True,
                    duration_ms=1200,
                    easing="ease-out",
                    dividers=True,
                    items=[
                        dict(id=uid("item"), title=label, value=value, icon=icon, href="/academic-units")
                        for label, value, icon in numbers
                    ],
                ),
                widget("button", label="Explore academic units", href="/academic-units", variant="solid"),
            ],
        ),
        # 3. What's New
        row(
            [
                heading("What's New"),
                widget(
                    "editor",
                    html="<p>Latest news, pictures and special events from the University of Gondar.</p>",
                ),
                widget(
                    "loop_grid",
                    source="posts",
                    category="university-news",
                    limit=4,
                    presentation="featured",
                    image_hover="zoom",
                ),
                widget("button", label="View more news", href="/posts/categories/university-news", variant="solid"),
            ]
        ),
        # 4. Quick links
        row(
            [
                widget(
                    "button_grid",
                    items=[
                        link("Library", "https://library.uog.edu.et/"),
                        link("Student portal", "https://student.uog.edu.et/"),
                        link("Registrar", "https://registrar.uog.edu.et/"),
                        link("Alumni", "https://alumni.uog.edu.et/"),
                        link("Staff profiles", "https://uog.edu.et/staff-profile/"),
                    ],
                )
            ],
            padding="sm",
        ),
        # 5. Campus life overlay
        row(
            [
                widget("menu_anchor", anchor="campus-life"),
                widget(
                    "layout_slider",
                    navigation="overlay",
                    height="medium",
                    autoplay_seconds=0,
                    items=[
                        slide(
                            hero(
                                "campus3",
                                "Campus life",
                                "Student activities, societies and spaces that make Gondar home.",
                                [link("Explore campus life", "/uog-campus-and-locations")],
                                mode="overlay",
                                background="navy",
                                height="medium",
                                heading_size="lg",
                                cards_label="Life on campus",
                                cards=[
                                    info_card(
                                        "Events",
                                        "Talks, festivals and open days.",
                                        "life",
                                        eyebrow="Calendar",
                                        label="University calendar",
                                        href="https://uog.edu.et/all-events/",
                                        chip_icon="calendar",
                                        chip_style="icon_title",
                                    ),
                                    info_card(
                                        "Libraries",
                                        "Study spaces and digital collections.",
                                        "campus4",
                                        eyebrow="Facilities",
                                        label="Library",
                                        href="https://library.uog.edu.et/",
                                        chip_icon="book",
                                        chip_style="icon",
                                    ),
                                ],
                            )
                        ),
                        slide(
                            hero(
                                "campus4",
                                "Learning and discovery",
                                "Libraries, labs and facilities for teaching and collaboration.",
                                [link("Explore the library", "https://library.uog.edu.et/")],
                                mode="overlay",
                                background="navy",
                                height="medium",
                                heading_size="lg",
                            )
                        ),
                    ],
                ),
            ],
            content_width="full",
            padding="none",
        ),
        # 6. Campus photo grid
        row(
            [
                widget(
                    "image_grid",
                    items=[
                        dict(id=uid("img"), **asset("life"), caption="Student events and activities"),
                        dict(id=uid("img"), **asset("campus2"), caption="Campus community"),
                        dict(id=uid("img"), **asset("campus4"), caption="Learning facilities"),
                    ],
                )
            ]
        ),
        # 7. Academic community carousel
        row(
            [
                heading("Explore our academic community"),
                widget(
                    "layout_slider",
                    navigation="overlay",
                    height="medium",
                    autoplay_seconds=0,
                    items=[
                        slide(
                            hero(
                                "campus",
                                "Five campuses",
                                "Find colleges, institutes and the School of Law across the University of Gondar.",
                                [link("Explore campuses", "/uog-campus-and-locations")],
                                mode="split_reverse",
                                background="navy",
                                height="medium",
                                heading_size="lg",
                                cards=[
                                    info_card(
                                        "Colleges",
                                        "Undergraduate and postgraduate study pathways.",
                                        "campus2",
                                        eyebrow="Academics",
                                        label="Browse colleges",
                                        href="/colleges",
                                        chip_icon="school",
                                        chip_style="icon_title",
                                    ),
                                    info_card(
                                        "Institutes",
                                        "Specialist institutes and the School of Law.",
                                        "campus3",
                                        eyebrow="Units",
                                        label="Institutes",
                                        href="/institutes-and-school",
                                        chip_icon="building",
                                        chip_style="icon",
                                    ),
                                ],
                            )
                        ),
                        slide(
                            hero(
                                "research",
                                "Research centres",
                                "Teams working on health, agriculture, technology and society.",
                                [link("Meet the centres", "/research-centers-directory")],
                                mode="split_reverse",
                                background="navy",
                                height="medium",
                                heading_size="lg",
                            )
                        ),
                    ],
                ),
            ],
            content_width="full",
            padding="lg",
            background="navy",
            text_color="inverse",
        ),
        # 8. Featured partners
        row(
            [
                heading("Featured partners"),
                widget(
                    "anything_carousel",
                    navigation="thumbnails",
                    autoplay_seconds=0,
                    items=[
                        dict(
                            id=uid("partner"),
                            children=[
                                widget("image", **asset(key), style=dict(image_fit="contain", image_height="compact")),
                                heading(title),
                                widget("editor", html=f"<p>{blurb}</p>"),
                                widget("button", label=label, href=href, variant="outline"),
                            ],
                        )
                        for key, title, blurb, label, href in [
                            (
                                "partner1",
                                "Mastercard Foundation",
                                "A ten-year partnership with Queen’s University for inclusive higher education.",
                                "Scholars Program",
                                "https://uogqueensmcf.com/",
                            ),
                            (
                                "partner2",
                                "The Ohio State University",
                                "Academic collaboration featured in the University of Gondar partner network.",
                                "Visit Ohio State",
                                "https://www.osu.edu/",
                            ),
                            (
                                "partner5",
                                "Queen’s University",
                                "Partner in disability-inclusive higher education and the Scholars Program.",
                                "Visit Queen’s",
                                "https://www.queensu.ca/",
                            ),
                            (
                                "partner4",
                                "University of Maryland",
                                "International partnership supporting teaching and research exchange.",
                                "Visit Maryland",
                                "https://www.umd.edu/",
                            ),
                            (
                                "partner3",
                                "Leipzig University",
                                "European partnership supporting academic exchange and research.",
                                "Visit Leipzig",
                                "https://www.uni-leipzig.de/",
                            ),
                        ]
                    ],
                ),
            ],
            background="mist",
        ),
        # 9. Unique initiatives
        row(
            [
                heading("Unique initiatives"),
                widget(
                    "features",
                    presentation="showcase",
                    design="icon",
                    display="grid",
                    preset="mist",
                    columns=3,
                    tablet_columns=2,
                    mobile_columns=1,
                    show_cta=True,
                    cta_style="outline",
                    icon_shape="circle",
                    spacing=24,
                    padding=24,
                    items=[
                        dict(
                            id=uid("item"),
                            title="Gondar Family Project",
                            text="Local families welcome first-year students as they settle into life in Gondar.",
                            icon="people",
                            label="Explore the project",
                            href="/gondar-family-project",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="Community-based rehabilitation",
                            text="One of the country’s longest-running CBR programmes.",
                            icon="info",
                            label="Explore rehabilitation",
                            href="https://uog.edu.et/cbr/",
                            enabled=True,
                        ),
                        dict(
                            id=uid("item"),
                            title="Mastercard Foundation",
                            text="Inclusive higher education with Queen’s University.",
                            icon="globe",
                            label="Scholars Program",
                            href="https://uogqueensmcf.com/",
                            enabled=True,
                        ),
                    ],
                ),
            ]
        ),
        # 10. Resources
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
                        link("Journals", "https://journal.uog.edu.et/"),
                        link("Events", "https://uog.edu.et/all-events/"),
                        link("Announcements", "https://uog.edu.et/announcements/"),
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
    help = "Replace the MAIN homepage with an AAU-like layout using UoG content."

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
            comment="Homepage polish: What's New as third row after impact",
        )
        self.stdout.write(f"MAIN homepage {page.pk} rev={page.revision_number} rows={len(layout['rows'])}")
        if not options["apply"]:
            transaction.set_rollback(True)
            self.stdout.write("Dry run rolled back")
