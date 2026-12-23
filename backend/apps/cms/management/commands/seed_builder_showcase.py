"""Build an editable development showcase using ordinary CMS publication services."""

from itertools import count

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.cms.api.menus import MenuOutput
from apps.cms.authorization import cms_administrator_allows
from apps.cms.layout_contract import REGISTRY, iter_nodes, validate_layout
from apps.cms.models import Page
from apps.cms.services.menu_locations import location_state
from apps.cms.services.menus import create_menu_item, menu_etag, set_menu_active
from apps.cms.services.pages import create_page
from apps.cms.services.working_drafts import content_etag, save_visual_draft
from apps.cms.services.workflow import transition_content
from apps.media.models import MediaAsset
from apps.sites.models import Site

SLUG = "builder-showcase"


def showcase(images):
    ids = count(1)
    rows = []

    def uid():
        return f"demo-{next(ids)}"

    def widget(kind, /, **props):
        return dict(id=uid(), type=kind, props=props)

    def row(*groups, content_width="wide", padding="md"):
        rows.append(
            dict(
                id=uid(),
                type="section",
                ratios=[100] if len(groups) == 1 else [50, 50],
                style=dict(content_width=content_width, padding=padding),
                columns=[dict(id=uid(), type="column", children=nodes) for nodes in groups],
            )
        )

    def heading(text, level=2):
        return widget("headline", text=text, level=level)

    def chapter(anchor, title):
        row([widget("menu_anchor", anchor=anchor), heading(title)], padding="sm")

    def link(label, href):
        return dict(id=uid(), label=label, href=href)

    def slides(limit=4):
        return [dict(id=uid(), **image, caption=image["alt"]) for image in images[:limit]]

    def feed(kind, **options):
        return widget(kind, source="posts", limit=3, **options)

    def hero_card(title, text, img, *, eyebrow, label, href, chip_icon, chip_style):
        return dict(
            id=uid(),
            **img,
            eyebrow=eyebrow,
            title=title,
            text=text,
            label=label,
            href=href,
            chip_icon=chip_icon,
            chip_style=chip_style,
        )

    # --- Hero ---
    row(
        [
            widget(
                "hero_image",
                **images[0],
                title="Discover campus life",
                text="Explore the campus in pictures, meet the community and browse the latest stories.",
                layout="overlay",
                height="tall",
                mask="none",
                image_position="center",
                image_animation="hover",
                pattern="heritage",
                panel_tone="dark",
                heading_level=2,
                heading_size="display",
                heading_color="white",
                heading_weight="heavy",
                text_align="center",
                body_size="md",
                cards_label="Explore",
                actions=[
                    link("Explore academics", "#academics"),
                    link("Campus news", "#news"),
                ],
                items=[
                    hero_card(
                        "Academic life",
                        "Colleges, schools and programmes for every discipline.",
                        images[1],
                        eyebrow="Academics",
                        label="Programmes",
                        href="#academics",
                        chip_icon="school",
                        chip_style="icon_title",
                    ),
                    hero_card(
                        "Student life",
                        "Societies, sport and spaces that make campus home.",
                        images[2],
                        eyebrow="Campus",
                        label="Community",
                        href="#community",
                        chip_icon="people",
                        chip_style="icon",
                    ),
                ],
            )
        ],
        content_width="full",
        padding="none",
    )

    # --- Intro ---
    row(
        [
            widget("menu_anchor", anchor="overview"),
            widget("breadcrumbs"),
            widget("page_title"),
            widget(
                "editor",
                html=(
                    "<p><strong>Explore the Visual Builder.</strong> Open a hero card, browse the photo gallery, "
                    "search the directory or filter the news by category.</p>"
                    "<p>The statistics, profiles and tour are examples. News and documents come from this Site.</p>"
                ),
            ),
        ],
        [widget("table_of_contents", title="On this page", max_level=2)],
    )

    # --- Statistics ---
    chapter("numbers", "At a glance")
    row(
        [
            widget(
                "features",
                presentation="statistics",
                preset="navy",
                asset_id=images[0]["asset_id"],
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
                overlay_opacity=90,
                overlay_color="#102A43",
                animate=True,
                duration_ms=1400,
                easing="ease-out",
                replay=False,
                dividers=True,
                items=[
                    dict(id=uid(), title=title, value=value, icon=icon, suffix=suffix, href="#academics")
                    for title, value, icon, suffix in [
                        ("Students", "25,000", "people", "+"),
                        ("Programmes", "120", "book", "+"),
                        ("Graduation rate", "92.5", "school", "%"),
                        ("Partners", "48", "globe", "+"),
                    ]
                ],
            )
        ]
    )

    # --- Academics / features (one clear showcase) ---
    chapter("academics", "Academics and opportunity")
    row(
        [
            widget(
                "features",
                presentation="showcase",
                design="icon",
                display="grid",
                preset="mist",
                columns=4,
                tablet_columns=2,
                mobile_columns=1,
                heading="What we offer",
                subtitle="Support for study, research and life beyond the classroom.",
                heading_align="center",
                heading_size="lg",
                heading_weight=700,
                underline=True,
                underline_color="gold",
                underline_width="md",
                underline_thickness="regular",
                header_gap=16,
                spacing=24,
                padding=48,
                icon_shape="circle",
                icon_size="lg",
                icon_background_size="lg",
                show_cta=True,
                cta_style="outline",
                items=[
                    dict(
                        id=uid(),
                        title=title,
                        text=text,
                        icon=icon,
                        label="Learn more",
                        href="#news",
                        enabled=True,
                    )
                    for title, text, icon in [
                        (
                            "Learning support",
                            "Guidance and resources for every stage of study.",
                            "school",
                        ),
                        ("Campus life", "Clubs, events and spaces that help you belong.", "people"),
                        ("Research", "Opportunities to discover and contribute.", "research"),
                        ("Global outlook", "Partnerships and programmes beyond campus.", "globe"),
                    ]
                ],
            )
        ]
    )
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
                heading="Campus highlights",
                subtitle="Colleges, facilities and stories from across the university.",
                heading_align="center",
                underline=True,
                underline_color="gold",
                image_ratio="4:3",
                image_shape="rounded",
                image_hover="zoom",
                image_size="md",
                show_cta=True,
                cta_style="outline",
                spacing=24,
                padding=32,
                items=[
                    dict(
                        id=uid(),
                        title=title,
                        text=text,
                        **img,
                        label="Explore",
                        href="#visit",
                        enabled=True,
                        category="Campus",
                    )
                    for (title, text), img in zip(
                        [
                            ("Teaching spaces", "Lecture halls and studios across campus."),
                            ("Research centres", "Labs and partnerships with lasting impact."),
                            ("Student services", "Support that keeps learning on track."),
                        ],
                        images[:3],
                    )
                ],
            )
        ]
    )

    # --- Media (one primary gallery; other media types nested once) ---
    chapter("media", "Campus media")
    row([widget("image_slider", items=slides(5))])
    row(
        [
            heading("Campus gallery", 3),
            widget("image_grid", items=slides(4)),
        ],
        [
            heading("University of Gondar campus tour", 3),
            widget(
                "video_player",
                provider="youtube",
                video_id="g6_titbqeFg",
                title="University of Gondar campus tour",
            ),
            widget("lottie_player", animation_code="campus", loop=False),
        ],
    )
    # Registry coverage for nested layout widgets — compact, not another gallery chapter
    row(
        [
            widget(
                "layout_slider",
                navigation="thumbnails",
                height="medium",
                autoplay_seconds=0,
                items=[
                    dict(
                        id=uid(),
                        children=[
                            widget(
                                "hero_image",
                                **images[1],
                                title="A place to belong",
                                text="Student life and academic facilities in one home.",
                                layout="split",
                                height="medium",
                                mask="curve",
                                media_ratio=50,
                                curve_border="gold",
                                curve_border_width=8,
                                image_animation="zoom_in",
                                pattern="waves",
                                panel_tone="light",
                                heading_size="lg",
                                heading_color="brand",
                                heading_weight="bold",
                                text_align="left",
                                body_size="md",
                                actions=[link("Meet our people", "#community")],
                                items=[
                                    hero_card(
                                        "Libraries",
                                        "Study spaces and digital collections.",
                                        images[2],
                                        eyebrow="Facilities",
                                        label="Libraries",
                                        href="#visit",
                                        chip_icon="book",
                                        chip_style="icon_title",
                                    ),
                                    hero_card(
                                        "Events",
                                        "Talks, festivals and open days.",
                                        images[3 % len(images)],
                                        eyebrow="Calendar",
                                        label="Events",
                                        href="#news",
                                        chip_icon="calendar",
                                        chip_style="icon",
                                    ),
                                ],
                            )
                        ],
                    ),
                    dict(
                        id=uid(),
                        children=[
                            widget(
                                "hero_image",
                                **images[2],
                                title="Lead and serve",
                                text="Leadership and community engagement across campus.",
                                layout="split_reverse",
                                height="medium",
                                mask="rounded",
                                media_ratio=50,
                                image_animation="hover",
                                pattern="diagonal",
                                panel_tone="mist",
                                heading_size="lg",
                                heading_color="dark",
                                text_align="left",
                                actions=[link("Visit campus", "#visit")],
                                items=[
                                    hero_card(
                                        "People",
                                        "Staff and student leaders.",
                                        images[0],
                                        eyebrow="Community",
                                        label="Profiles",
                                        href="#community",
                                        chip_icon="people",
                                        chip_style="icon_title",
                                    ),
                                    hero_card(
                                        "Research",
                                        "Questions that become impact.",
                                        images[1],
                                        eyebrow="Research",
                                        label="Research",
                                        href="#academics",
                                        chip_icon="research",
                                        chip_style="icon",
                                    ),
                                ],
                            )
                        ],
                    ),
                ],
            )
        ]
    )
    topics = [
        ("Learn", "Study spaces and teaching across campus."),
        ("Discover", "Research with lasting community impact."),
        ("Connect", "People and partnerships that move us forward."),
    ]
    row(
        [
            widget(
                "simple_masonry",
                items=[
                    dict(
                        id=uid(),
                        children=[
                            widget("image", **img),
                            heading(title, 4),
                            widget("editor", html=f"<p>{text}</p>"),
                        ],
                    )
                    for (title, text), img in zip(topics, images[:3])
                ],
            )
        ],
        [
            widget(
                "anything_carousel",
                items=[
                    dict(
                        id=uid(),
                        children=[
                            widget("image", **img),
                            heading(title, 4),
                            widget("editor", html=f"<p>{text}</p>"),
                        ],
                    )
                    for (title, text), img in zip(
                        topics, images[1:4] if len(images) >= 4 else images[:3]
                    )
                ],
            )
        ],
    )

    # --- Community ---
    chapter("community", "People and perspectives")

    def profile(name, title, department, bio, img, *, rank="Staff"):
        return dict(
            id=uid(),
            enabled=True,
            **img,
            name=name,
            title=title,
            rank=rank,
            department=department,
            bio=bio,
            bio_detail=f"{bio} This fictional profile illustrates how the {department} team can introduce its work.",
            qualification="PhD",
            email="mailto:demo@example.invalid",
            office="Room 101",
            building="Main campus",
            detail_href="#community",
            links=[
                dict(id=uid(), platform="linkedin", url="https://www.linkedin.com/", label="LinkedIn"),
                dict(id=uid(), platform="scholar", url="https://scholar.google.com/", label="Scholar"),
            ],
            actions=[
                dict(id=uid(), label="Campus news", href="#news", style="primary", visible=True),
                dict(id=uid(), label="Visit", href="#visit", style="outline", visible=True),
            ],
        )

    profiles = [
        profile(
            "Dr. Amina Hailu",
            "Dean of Learning",
            "College of Education",
            "Leads teaching innovation across the college.",
            images[0],
            rank="Dean",
        ),
        profile(
            "Prof. Daniel Bekele",
            "Director of Research",
            "Research Office",
            "Coordinates partnerships and research centres.",
            images[1],
            rank="Director",
        ),
        profile(
            "Sara Mekonnen",
            "Student President",
            "Student Union",
            "Represents student life and campus societies.",
            images[2],
            rank="Student leader",
        ),
        profile(
            "Yonas Tadesse",
            "Head of Library Services",
            "University Library",
            "Connects collections, study spaces and digital access.",
            images[3 % len(images)],
            rank="Department head",
        ),
        profile(
            "Helen Girma",
            "International Officer",
            "Global Engagement",
            "Supports exchange and visiting scholars.",
            images[4 % len(images)],
            rank="Coordinator",
        ),
        profile(
            "Michael Abebe",
            "Sports Coordinator",
            "Campus Life",
            "Runs intramural leagues and wellness programmes.",
            images[5 % len(images)],
            rank="Coordinator",
        ),
    ]
    row(
        [
            widget(
                "people",
                heading="Leadership and community",
                subtitle="Search these sample profiles by name or department. Open a card for the full biography.",
                layout="vertical",
                display="grid",
                columns=3,
                tablet_columns=2,
                mobile_columns=1,
                preset="mist",
                image_shape="rounded",
                image_ratio="1:1",
                image_fit="cover",
                image_size="md",
                card_radius=12,
                card_shadow="sm",
                gap=24,
                show_images=True,
                show_bio=True,
                show_contact=True,
                show_social=True,
                show_actions=True,
                social_labels=False,
                detail_mode="modal",
                search=True,
                initial_count=3,
                items=profiles,
            )
        ]
    )
    row(
        [
            widget(
                "people",
                heading="Featured voices",
                subtitle="Circular carousel and featured layouts.",
                layout="circular",
                display="carousel",
                carousel_desktop=3,
                carousel_tablet=2,
                carousel_mobile=1,
                show_arrows=True,
                show_dots=True,
                autoplay_seconds=0,
                loop=False,
                preset="light",
                image_shape="circle",
                image_ratio="1:1",
                image_size="lg",
                show_images=True,
                show_bio=False,
                show_contact=False,
                show_social=True,
                show_actions=False,
                detail_mode="none",
                items=profiles[:4],
            )
        ],
        [
            widget(
                "people",
                layout="featured",
                display="list",
                reverse=False,
                preset="navy",
                image_shape="rounded",
                image_ratio="4:3",
                image_size="xl",
                show_images=True,
                show_bio=True,
                show_contact=True,
                show_social=True,
                show_actions=True,
                social_labels=True,
                detail_mode="link",
                items=profiles[:1],
            )
        ],
    )
    row(
        [
            widget(
                "testimonials",
                text="A university grows when every story has a place to be told.",
                attribution="Campus community",
            )
        ],
        [
            widget(
                "author_box",
                title="Editorial office",
                text="Stories from colleges, schools and student life.",
            )
        ],
    )
    row(
        [widget("tabs", items=[dict(id=uid(), title=t, text=s) for t, s in topics])],
        [widget("collapsible", border_style="divider", items=[dict(id=uid(), title=t, text=s) for t, s in topics])],
    )

    row(
        [widget("collapsible", heading="Campus services", border_style="card", open_first=False,
                items=[dict(id=uid(), title=t, text=s, item_icon="school") for t, s in topics])],
        [widget("faq", heading="Frequently asked questions", search=True, category_filter=True,
                items=[dict(id=uid(), title="Where can I find updates?", text="Visit the news section.", category="News"),
                       dict(id=uid(), title="How can I get in touch?", text="Use the contact section below.", category="Contact")])],
    )
    row([widget("video_showcase", provider="youtube", video_id="g6_titbqeFg", title="Campus tour")])

    # --- News (one primary feed; related widgets once) ---
    chapter("news", "News and resources")
    row(
        [
            widget("taxonomy_filter", taxonomy_code="categories", limit=6),
            feed("loop_grid", display="slider", columns=3, image_hover="zoom"),
        ]
    )
    row(
        [
            heading("Featured story", 3),
            widget("featured_image"),
            widget("post_title"),
            widget("post_excerpt"),
            heading("From the archive", 3),
            feed("blog", presentation="list"),
        ],
        [
            heading("Latest updates", 3),
            feed("recent_posts"),
            widget("taxonomy", taxonomy_code="categories", limit=6),
        ],
    )
    row(
        [heading("In the headlines", 3), feed("post_carousel", image_hover="zoom")],
        [heading("More stories", 3), feed("loop_carousel", image_hover="zoom")],
    )
    row(
        [
            widget(
                "document_list",
                categories=[],
                limit=3,
                display="list",
                sort="newest",
                title="Documents and files",
            )
        ]
    )

    # --- Visit ---
    chapter("visit", "Visit and contact")
    row(
        [
            widget("icon", icon="school", label="Open day"),
            widget(
                "price_table",
                title="Campus tour",
                price="Free",
                items=[dict(id=uid(), text=text) for text, _ in topics],
                label="View campus gallery",
                href="#media",
            ),
            widget("countdown", ends_at="2030-01-01T00:00:00Z", label="Countdown to 2030"),
            widget(
                "alert",
                severity="info",
                text="Demonstration page. Contact submissions may reach a live form service.",
            ),
            widget(
                "button_grid",
                items=[
                    link("Campus news", "#news"),
                    link("Directory", "#community"),
                    link("Academics", "#academics"),
                ],
            ),
            widget("button", label="Back to overview", href="#overview"),
        ],
        [
            widget("google_maps", latitude=11.6, longitude=38.5, zoom=6, title="Ethiopia"),
            widget("contact_form", form_code="contact", submit_label="Send message"),
        ],
    )
    row(
        [
            widget("shape", kind="line", width="md", thickness="regular", color="gold"),
            widget(
                "call_to_action",
                title="Continue exploring",
                text="Return to this site’s homepage for the live campus experience.",
                label="Home",
                href="/",
            ),
        ]
    )

    # --- Identity (registry coverage) ---
    chapter("identity", "Site identity")
    row(
        [widget("site_logo"), widget("site_title")],
        [
            widget("menu", menu_code="secondary"),
            widget(
                "social_media_buttons",
                items=[link("YouTube", "https://www.youtube.com/watch?v=g6_titbqeFg")],
            ),
        ],
    )

    # Append before repositioning so existing demo node identities remain stable.
    strip = widget(
        "features", presentation="showcase", design="strip", display="grid",
        columns=3, tablet_columns=3, mobile_columns=1, padding=0, spacing=8,
        card_padding=12, card_radius=0, card_shadow="none", icon_shape="none",
        icon_size="sm", icon_color="#FFCE44", show_cta=True, cta_style="text",
        items=[
            dict(id=uid(), title=title, icon=icon, label=label, href=href)
            for title, icon, label, href in [
                ("Students", "school", "Explore academics", "#academics"),
                ("Campus life", "people", "Meet the community", "#community"),
                ("Library", "book", "Browse resources", "#news"),
            ]
        ],
    )
    strip["style"] = dict(width_percent=94, overlap=60)
    row([strip], content_width="full", padding="none")
    rows.insert(1, rows.pop())
    layout = dict(schema_version=1, settings=dict(show_title=True, content_width="full"), rows=rows)
    missing = {entry["type"] for entry in REGISTRY if entry["type"] != "accordion"} - {n["type"] for n, _ in iter_nodes(layout)}
    if missing:
        raise CommandError(f"Missing widget examples: {missing}")
    validate_layout(layout)
    return layout


class Command(BaseCommand):
    help = "Create a new showcase and append a header link on development Sites only."

    def add_arguments(self, parser):
        parser.add_argument("--actor", required=True)
        parser.add_argument("sites", nargs="+")
        parser.add_argument("--apply", action="store_true")
        parser.add_argument(
            "--refresh",
            action="store_true",
            help="Replace the layout on an existing builder-showcase Page and republish it.",
        )

    @transaction.atomic
    def handle(self, **options):
        if not settings.DEBUG:
            raise CommandError("Development only")
        actor = get_user_model().objects.get(username=options["actor"], is_active=True)
        refresh = options["refresh"]
        for code in options["sites"]:
            site = Site.objects.get(code=code)
            if not cms_administrator_allows(actor, site.pk):
                raise CommandError("Site Administrator required")
            menu_id = next(slot for slot in location_state(site) if slot["location"] == "header")[
                "published_menu"
            ]
            menu = site.menus.select_for_update().get(pk=menu_id, is_active=True)
            existing = Page.objects.filter(site=site, slug=SLUG).first()
            if refresh:
                if not existing:
                    raise CommandError(f"{code}: no existing {SLUG} Page to refresh")
            elif MenuOutput().get_has_unpublished_changes(menu) or existing:
                raise CommandError(f"{code}: review existing Page or menu drafts first")
            qs = MediaAsset.objects.filter(
                site=site, status="READY", deleted_at__isnull=True, detected_mime__startswith="image/"
            )
            preferred = (
                [
                    "UoG-5.jpg",
                    "UoG-4.jpg",
                    "UoG-section40.jpg",
                    "UoG-section41.jpg",
                    "UoG-section42.jpg",
                    "UoG-news0.jpg",
                    "UoG-presidents-message0.jpg",
                    "UoG-section26.jpg",
                ]
                if site.is_main
                else [
                    "AAU comparison - campus-10.jpg",
                    "AAU comparison - campus-9.jpg",
                    "AAU comparison - campus-8.jpg",
                    "AAU comparison - campus-7.jpg",
                    "AAU comparison - campus-6.jpg",
                    "AAU comparison - campus-5.jpg",
                    "AAU comparison - freshers.jpg",
                    "AAU comparison - forumbuilding.jpg",
                ]
            )
            images = []
            seen = set()
            for name in preferred:
                image = qs.filter(original_filename=name).first()
                if image and image.pk not in seen:
                    seen.add(image.pk)
                    images.append(
                        dict(asset_id=str(image.pk), alt=image.alt_text or "Campus photograph")
                    )
            if len(images) < 6:
                for image in qs.exclude(pk__in=seen).order_by("original_filename")[: 6 - len(images)]:
                    seen.add(image.pk)
                    images.append(
                        dict(asset_id=str(image.pk), alt=image.alt_text or "Campus photograph")
                    )
            if len(images) < 3:
                raise CommandError(f"{code}: need at least 3 READY images for the showcase")
            layout = showcase(images)
            if refresh:
                page = existing
            else:
                page = create_page(
                    site=site, title="Visual Builder showcase", slug=SLUG, actor=actor, blocks=[]
                )
            page = save_visual_draft(
                site_id=site.pk,
                page_id=page.pk,
                actor=actor,
                if_match=content_etag(page),
                visual_layout=layout,
            )
            if page.status != "PUBLISHED":
                transition_content(
                    page.pk,
                    action="publish",
                    actor=actor,
                    expected_revision=page.revision_number,
                    comment="Builder demonstration" if not refresh else "Refresh builder demonstration",
                )
            if not refresh:
                create_menu_item(
                    menu.pk,
                    actor=actor,
                    expected=menu_etag(menu),
                    label="Builder demo",
                    item_type="page",
                    page_id=page.pk,
                )
                menu.refresh_from_db()
                set_menu_active(menu.pk, actor=actor, expected=menu_etag(menu), active=True)
            self.stdout.write(
                f"{code} {page.pk} {len(REGISTRY)} widgets{' (refresh)' if refresh else ''}"
            )
        if not options["apply"]:
            transaction.set_rollback(True)
            self.stdout.write("Dry run rolled back")
