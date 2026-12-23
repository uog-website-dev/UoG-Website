"""Construct the AAU comparison using only the shared, versioned widget contract."""


def comparison_layout(manifest, assets):
    serial = 0

    def identity(kind):
        nonlocal serial
        serial += 1
        return f"aau-{kind}-{serial}"

    def node(kind, style=None, **props):
        value = {"id": identity(kind), "type": kind, "props": props}
        if style:
            value["style"] = style
        return value

    def heading(value):
        return node("headline", text=value, level=2, style={"text_size": "md"})

    def button(label, href):
        return node("button", label=label, href=href, variant="solid")

    def section(children, **style):
        return {
            "id": identity("section"),
            "type": "section",
            "ratios": [100],
            "style": {"content_width": "wide", "padding": "md", **style},
            "columns": [{"id": identity("column"), "type": "column", "children": children}],
        }

    def hero(
        key,
        title,
        copy,
        href,
        label,
        *,
        mode="split",
        background="mist",
        heading_level=2,
        height="medium",
        pattern=None,
        panel_tone=None,
        items=None,
        cards_label=None,
        actions=None,
    ):
        props = {
            "asset_id": assets[key],
            "alt": manifest["assets"][key]["alt"],
            "title": title,
            "text": copy,
            "layout": mode,
            "height": height,
            # Live AAU heroes are rectangular; avoid curve masks and gold edge borders.
            "mask": "none",
            "curve_border": "none",
            "heading_level": heading_level,
            "pattern": pattern if pattern is not None else ("heritage" if mode.startswith("split") else "none"),
            "actions": actions
            or [{"id": identity("action"), "label": label, "href": href}],
        }
        if panel_tone:
            props["panel_tone"] = panel_tone
        if cards_label:
            props["cards_label"] = cards_label
        if items:
            props["items"] = items
        inverse = background == "navy" or mode == "overlay"
        return node(
            "hero_image",
            style={
                "background": background,
                "text_color": "inverse" if inverse else "default",
            },
            **props,
        )

    def carousel(children, navigation="overlay", seconds=0):
        return node(
            "layout_slider",
            items=[{"id": identity("slide"), "children": [child]} for child in children],
            navigation=navigation,
            autoplay_seconds=seconds,
        )

    def life_card(image_key, title, text, href, chip_icon="people"):
        return {
            "id": identity("life-card"),
            "asset_id": assets[image_key],
            "alt": manifest["assets"][image_key]["alt"],
            "eyebrow": "EXPLORE LIFE AT AAU",
            "title": title,
            "text": text,
            "label": "View Gallery",
            "href": href,
            "chip_icon": chip_icon,
            "chip_style": "icon_title",
        }

    rows = []
    # Top hero matches live aau.edu.et: image | text panel (split), no curve border.
    rows.append(
        section(
            [
                carousel(
                    [
                        hero(
                            "gate-min",
                            "Seek Wisdom, Elevate Your Intellect and Serve Humanity",
                            "AAU provides an exceptional educational experience to all students that prepares them for successful completion, employability and job creation.",
                            "http://admission.aau.edu.et/",
                            "Study at AAU",
                            mode="split",
                            background="mist",
                            heading_level=1,
                            height="tall",
                            pattern="heritage",
                            panel_tone="light",
                            actions=[
                                {"id": identity("action"), "label": "Study at AAU", "href": "http://admission.aau.edu.et/"},
                                {"id": identity("action"), "label": "Explore AAU", "href": "https://aau.edu.et/aau-at-a-glance"},
                            ],
                        ),
                        hero(
                            "research",
                            "Ethiopia's Premier Flagship Research University",
                            "AAU is a leader in developing transdisciplinary solutions to social, economic, political, and environmental challenges.",
                            "https://aau.edu.et/research",
                            "Research",
                            mode="split",
                            background="mist",
                            height="tall",
                            pattern="heritage",
                            panel_tone="light",
                            actions=[
                                {"id": identity("action"), "label": "Research", "href": "https://aau.edu.et/research"},
                                {"id": identity("action"), "label": "Publications", "href": "https://aau.edu.et/publications"},
                            ],
                        ),
                        hero(
                            "gerdLanding",
                            "Creating Impact through Industry Engagement",
                            "As a dynamic resource with nationally prestigious academic programs and research projects, AAU partners with industry offering numerous solutions to real and pressing problems.",
                            "https://aau.edu.et/publications",
                            "Publications",
                            mode="split",
                            background="mist",
                            height="tall",
                            pattern="heritage",
                            panel_tone="light",
                        ),
                        hero(
                            "tashLight1",
                            "State-of-the-Art Clinical Services",
                            "Tikur Anbessa Specialized Hospital is the largest referral hospital in Ethiopia serving over a million patients from across the country annually.",
                            "https://aau.edu.et/services",
                            "View services",
                            mode="split",
                            background="mist",
                            height="tall",
                            pattern="heritage",
                            panel_tone="light",
                        ),
                    ],
                    seconds=8,
                )
            ],
            content_width="full",
            padding="none",
        )
    )
    rows.append(
        section(
            [
                heading("Our Impact in Numbers"),
                node(
                    "features",
                    columns=4,
                    presentation="statistics",
                    items=[
                        {"id": identity("stat"), "title": "AAU Notable Alumni", "text": "Explore the alumni directory."},
                        {"id": identity("stat"), "title": "#1", "text": "East Africa university ranking\nSource: AAU statistics / QS"},
                        {"id": identity("stat"), "title": "280 K+", "text": "All Time Graduates\nSource: AAU statistics"},
                        {"id": identity("stat"), "title": "12 K+", "text": "Research outputs\nSource: AAU statistics"},
                    ],
                ),
                button("View statistics", "https://aau.edu.et/statistics"),
            ],
            align="center",
        )
    )
    rows.append(
        section(
            [
                node(
                    "button_grid",
                    items=[
                        {"id": identity("quick"), "label": label, "href": href}
                        for label, href in [
                            ("Library", "https://aau.edu.et/library"),
                            ("E-learning", "https://courses.aau.edu.et/"),
                            ("Campus life", "#campus-life"),
                            ("Alumni", "https://alumni.aau.edu.et/"),
                            ("Meet our staff", "https://aau.edu.et/staffs"),
                        ]
                    ],
                )
            ],
            align="center",
        )
    )
    # Campus life: full-bleed overlay with floating info cards (items), matching live AAU.
    rows.append(
        section(
            [
                node("menu_anchor", anchor="campus-life"),
                carousel(
                    [
                        hero(
                            "forumbuilding",
                            "Campus life",
                            "Explore student activities, facilities and the university community.",
                            "https://aau.edu.et/campus_life",
                            "Explore campus life",
                            mode="overlay",
                            background="navy",
                            height="tall",
                            pattern="none",
                            cards_label="Explore",
                            items=[
                                life_card(
                                    "freshers",
                                    "Events and Activities",
                                    "Student events, clubs and gatherings that shape life on campus.",
                                    "https://aau.edu.et/campus_life",
                                    "people",
                                ),
                                life_card(
                                    "recreationAndsports",
                                    "Recreation and Sport",
                                    "Spaces and programmes that keep the university community active.",
                                    "https://aau.edu.et/campus_life",
                                    "sports",
                                ),
                            ],
                        ),
                        hero(
                            "kennedy1-min",
                            "Learning and discovery",
                            "Libraries, museums and spaces for teaching and collaboration.",
                            "https://aau.edu.et/library",
                            "Explore the library",
                            mode="overlay",
                            background="navy",
                            height="tall",
                            pattern="none",
                            cards_label="Explore",
                            items=[
                                life_card(
                                    "alamoudi",
                                    "Learning facilities",
                                    "Study spaces, collections and facilities across campus.",
                                    "https://aau.edu.et/library",
                                    "book",
                                ),
                                life_card(
                                    "freshers",
                                    "Student community",
                                    "Meet the people and programmes that make campus home.",
                                    "https://aau.edu.et/campus_life",
                                    "people",
                                ),
                            ],
                        ),
                    ]
                ),
            ],
            content_width="full",
            padding="none",
        )
    )
    rows.append(
        section(
            [
                heading("What's New"),
                node("loop_grid", source="posts", limit=4, category="news", presentation="featured"),
                button("View more news", "/posts/categories/news"),
            ]
        )
    )
    # Campuses: AAU-style coverflow (caption + portrait fan) on navy.
    campus_items = []
    for campus in manifest["campuses"]:
        campus_items.append(
            {
                "id": identity("campus"),
                "title": campus["name"],
                "text": "Explore this AAU campus for current programmes, facilities and contact details.",
                "asset_id": assets[campus["image"]],
                "alt": manifest["assets"][campus["image"]]["alt"],
                "href": "https://aau.edu.et/campuses",
                "label": "Explore this campus",
                "enabled": True,
                "media_mode": "image",
            }
        )
    rows.append(
        section(
            [
                node(
                    "features",
                    presentation="showcase",
                    design="campuses",
                    heading="Explore our Campuses",
                    heading_align="left",
                    heading_size="lg",
                    heading_weight=700,
                    heading_color="#FFFFFF",
                    preset="navy",
                    background_color="#00325A",
                    label_color="#FFFFFF",
                    number_color="#E57373",
                    show_arrows=True,
                    loop=True,
                    autoplay_seconds=0,
                    padding=48,
                    body_size="md",
                    image_shape="rounded",
                    image_fit="cover",
                    section_label="Explore this campus",
                    section_href="https://aau.edu.et/campuses",
                    items=campus_items,
                )
            ],
            content_width="full",
            background="navy",
            text_color="inverse",
            padding="none",
        )
    )
    partner_blurbs = {
        "Ethio-Telecom": (
            "The Merchant desires to use Ethiotelecom TeleBirr service platform for receiving "
            "payment of goods and/or services from customers. The Merchant desires to use "
            "Ethiotelecom TeleBirr service platform for receiving payment of goods and/or services from customers."
        ),
        "VLIR-UOS": "Sharing minds, changing lives — academic partnership supporting research and capacity building.",
        "Sida": "Swedish International Development Cooperation Agency partnership supporting higher education and research.",
        "the Belgian Development Cooperation": "Partner in development supporting university cooperation and capacity programmes.",
        "Africa Special NEP (RSAS)": "Regional partnership supporting educational and development collaboration across Africa.",
    }
    partner_items = []
    for partner in manifest["partners"]:
        partner_items.append(
            {
                "id": identity("partner"),
                "title": partner["title"],
                "text": partner.get("summary")
                or partner_blurbs.get(
                    partner["title"],
                    f"{partner['title']} partners with Addis Ababa University on education, research and development.",
                ),
                "asset_id": assets[partner["image"]],
                "alt": partner["title"] + " logo",
                "href": "https://aau.edu.et/partners",
                "label": "View partner",
                "enabled": True,
                "media_mode": "image",
            }
        )
    rows.append(
        section(
            [
                node(
                    "features",
                    presentation="showcase",
                    design="partners",
                    heading="FEATURED PARTNERS",
                    subtitle="If you are interested in becoming a partner, please feel free to contact us.",
                    heading_align="center",
                    heading_size="lg",
                    heading_weight=700,
                    heading_color="#102A43",
                    subtitle_color="#465867",
                    section_label="View all",
                    section_href="https://aau.edu.et/partners",
                    preset="mist",
                    background_color="#E9EDF2",
                    label_color="#102A43",
                    show_arrows=True,
                    loop=True,
                    autoplay_seconds=0,
                    padding=48,
                    body_size="md",
                    image_shape="circle",
                    image_fit="contain",
                    items=partner_items,
                )
            ],
            content_width="full",
            background="mist",
            align="center",
            padding="none",
        )
    )
    # Announcements and other non-homepage live blocks are omitted so the
    # comparison mirrors the current aau.edu.et homepage composition.
    return {"schema_version": 1, "settings": {"show_title": False, "content_width": "full"}, "rows": rows}
