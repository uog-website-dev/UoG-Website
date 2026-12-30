import copy
import json
from pathlib import Path
import pytest
from django.core.exceptions import ValidationError
from django.db import connection, IntegrityError, transaction
from apps.cms.layout_contract import validate_layout, REGISTRY
from apps.cms.models import Page

FIXTURES = json.loads((Path(__file__).parents[1] / "schemas/layout/fixtures.json").read_text())


@pytest.mark.parametrize("case", FIXTURES, ids=lambda case: case["name"])
def test_shared_contract_cases(case):
    original = copy.deepcopy(case["layout"])
    if case["valid"]:
        assert validate_layout(original) == original
    else:
        with pytest.raises(ValidationError) as caught:
            validate_layout(original)
        assert all(path.startswith("metadata.visual_layout") for path in caught.value.message_dict)
    assert original == case["layout"]


def test_exact_product_catalog():
    assert len(REGISTRY) == len({entry["type"] for entry in REGISTRY}) == 49


def test_people_contacts_accept_plain_email_and_whatsapp_phone():
    layout = copy.deepcopy(next(case["layout"] for case in FIXTURES if case["name"] == "catalog-people"))
    person = layout["rows"][0]["columns"][0]["children"][0]["props"]["items"][0]
    person.update(
        email="yechale.admasu@uog.edu.et",
        website="uog.edu.et",
        phone="+251 58 114 0000",
        links=[{"id": "wa", "platform": "whatsapp", "url": "+251911234567"}],
    )
    layout["rows"][0]["columns"][0]["children"][0]["props"].update(preset="none", align="center", width="content")
    assert validate_layout(layout)["rows"][0]["columns"][0]["children"][0]["props"]["items"][0]["email"] == "yechale.admasu@uog.edu.et"
    person["email"] = "javascript:alert(1)"
    with pytest.raises(ValidationError) as caught:
        validate_layout(layout)
    assert "email address" in str(caught.value)
    person["email"] = "yechale.admasu@uog.edu.et"
    person["links"] = [{"id": "li", "platform": "linkedin", "url": "+251911234567"}]
    with pytest.raises(ValidationError) as caught:
        validate_layout(layout)
    assert "https profile link" in str(caught.value)


@pytest.mark.django_db
@pytest.mark.parametrize("case", FIXTURES, ids=lambda case: case["name"])
def test_database_contract_cases(case):
    with connection.cursor() as cursor:
        cursor.execute("SELECT cms_layout_shape_valid(%s::jsonb,%s::jsonb)", [json.dumps(case["layout"]), (Path(__file__).parents[1] / "schemas/layout/layout-v1.schema.json").read_text()])
        # Structural rules are shared. Duplicate IDs and column counts are
        # additional document-wide rules in the trigger below.
        if case["name"] not in {"duplicate-id", "ratio-column-mismatch"}:
            assert cursor.fetchone()[0] is case["valid"]


@pytest.mark.django_db
def test_page_round_trip_and_raw_write_guard(sites):
    layout = copy.deepcopy(FIXTURES[0]["layout"])
    layout["rows"][0]["columns"][1]["children"][0]["props"]["items"] = []
    page = Page.objects.create(site=sites[0], title="Visual", slug="visual-contract", metadata={"visual_layout": layout})
    page.refresh_from_db()
    assert page.metadata["visual_layout"] == layout
    assert page.blocks == [] and page.blocks_version == "1"
    bad = copy.deepcopy(layout); bad["rows"][0]["columns"][1]["id"] = "column-1"
    with pytest.raises(IntegrityError) as caught, transaction.atomic():
        from django.db.models import F
        with connection.cursor() as cursor:
            cursor.execute("SELECT set_config('cms.content_revision_write','on',true)")
        Page.objects.filter(pk=page.pk).update(metadata={"visual_layout": bad},revision_number=F("revision_number")+1)
    assert "Visual layout node IDs" in str(caught.value)
    page.refresh_from_db(); assert page.metadata["visual_layout"] == layout
    legacy = Page.objects.create(site=sites[0], title="Legacy", slug="legacy-contract", blocks=[{"type":"heading","level":2,"text":"Still readable"}])
    legacy.refresh_from_db(); assert "visual_layout" not in legacy.metadata


def test_payload_and_total_node_boundaries():
    layout = copy.deepcopy(FIXTURES[0]["layout"])
    layout["rows"] *= 50
    with pytest.raises(ValidationError): validate_layout(layout)
    layout = {"schema_version":1,"rows":[{"id":"r","type":"section","ratios":[100],"columns":[{"id":"c","type":"column","children":[{"id":f"w{i}","type":"editor","props":{"html":"x"*20000}} for i in range(20)]}]}]}
    with pytest.raises(ValidationError, match="bytes"): validate_layout(layout)


def test_responsive_overrides_accept_approved_tokens_and_reject_unknown():
    valid = next(case for case in FIXTURES if case["name"] == "responsive-spacing-stack")
    assert validate_layout(copy.deepcopy(valid["layout"])) == valid["layout"]
    for name in ("unknown-breakpoint", "unknown-responsive-property", "widget-stack-forbidden"):
        bad = next(case for case in FIXTURES if case["name"] == name)
        with pytest.raises(ValidationError) as caught:
            validate_layout(copy.deepcopy(bad["layout"]))
        assert all(path.startswith("metadata.visual_layout") for path in caught.value.message_dict)
    legacy = copy.deepcopy(FIXTURES[0]["layout"])
    assert "responsive" not in legacy["rows"][0]
    assert validate_layout(legacy) == legacy


def test_page_width_and_explicit_bleed_settings():
    for settings in ({}, {"show_title": False, "content_width": "standard"},
                     {"content_width": "full"}, {"content_width": "compact", "bleed": False},
                     {"content_width": "wide"}, {"content_width": "extra_wide"}):
        layout = copy.deepcopy(FIXTURES[0]["layout"])
        layout["settings"] = settings
        assert validate_layout(layout) == layout
    bleeding = copy.deepcopy(FIXTURES[0]["layout"])
    bleeding["settings"] = {"content_width": "standard", "bleed": True}
    assert validate_layout(bleeding) == bleeding
    # Retired Reading remains valid so existing drafts keep validating.
    reading = copy.deepcopy(FIXTURES[0]["layout"])
    reading["settings"] = {"content_width": "reading", "bleed": False}
    assert validate_layout(reading) == reading
    for settings in ({"bleed": "yes"}, {"bleed": 1}, {"content_width": "huge"}, {"full_bleed": True}):
        bad = copy.deepcopy(FIXTURES[0]["layout"])
        bad["settings"] = settings
        with pytest.raises(ValidationError) as caught:
            validate_layout(bad)
        assert all(path.startswith("metadata.visual_layout.settings") for path in caught.value.message_dict)


@pytest.mark.django_db
def test_database_guard_accepts_explicit_bleed(sites):
    layout = {"schema_version": 1, "rows": [],
              "settings": {"content_width": "standard", "bleed": True}}
    page = Page.objects.create(site=sites[0], title="Bleed", slug="bleed-contract",
                               metadata={"visual_layout": layout})
    page.refresh_from_db()
    assert page.metadata["visual_layout"]["settings"]["bleed"] is True


@pytest.mark.django_db(transaction=True)
def test_upgrade_from_pre_visual_contract_preserves_legacy_page():
    from django.db.migrations.executor import MigrationExecutor
    from apps.organizations.models import OrganizationType, OrganizationUnit
    from apps.sites.models import Site
    executor=MigrationExecutor(connection)
    latest=executor.loader.graph.leaf_nodes()
    # Create a complete, revisioned legacy fixture through its domain service
    # before rolling back. Today's Site ORM includes later settings columns.
    kind,_=OrganizationType.objects.get_or_create(code="UNIVERSITY",defaults={"name":"University"})
    owner=OrganizationUnit.objects.create(code="LAYOUT-OWNER",name="Layout owner",organization_type=kind)
    site=Site.objects.create(code="LAYOUT-SITE",name="Layout Site",organization_unit=owner)
    page=Page.objects.create(site=site,title="Legacy upgrade",slug="legacy-upgrade",blocks=[{"type":"heading","level":2,"text":"Preserved"}])
    before=(page.blocks,page.blocks_version,page.metadata,page.revision_number)
    try:
        executor.migrate([("cms","0013_media_repeater_blocks")])
        # Read the downgraded baseline through its historical model only.
        historical=executor.loader.project_state([("cms","0013_media_repeater_blocks")]).apps
        HistoricalPage=historical.get_model("cms","Page")
        baseline=HistoricalPage.objects.get(pk=page.pk)
        assert (baseline.blocks,baseline.blocks_version,baseline.metadata,baseline.revision_number)==before
        MigrationExecutor(connection).migrate(latest)
        page=Page.objects.get(pk=page.pk)
        assert (page.blocks,page.blocks_version,page.metadata,page.revision_number)==before
    finally:
        MigrationExecutor(connection).migrate(latest)


def test_page_chrome_setting_is_explicit_and_bounded():
    base = {"schema_version": 1, "rows": []}
    assert validate_layout({**base, "settings": {"chrome": "none"}})["settings"]["chrome"] == "none"
    assert validate_layout({**base, "settings": {"chrome": "global"}})["settings"]["chrome"] == "global"
    # Existing documents without the key keep the global shell.
    assert "chrome" not in validate_layout({**base, "settings": {"bleed": False}})["settings"]
    with pytest.raises(ValidationError):
        validate_layout({**base, "settings": {"chrome": "hidden"}})


@pytest.mark.django_db
def test_showcase_inventories_background_and_only_existing_card_images():
    from apps.cms.management.commands.seed_builder_showcase import showcase

    images = [dict(asset_id=f"00000000-0000-4000-8000-{i:012}", alt="Campus") for i in range(3)]
    layout = showcase(images)
    cards = next(node for row in layout["rows"] for col in row["columns"]
                 for node in col["children"] if node["props"].get("design") == "image" and node["type"] == "features")
    cards["props"]["asset_id"] = images[0]["asset_id"]
    del cards["props"]["items"][0]["asset_id"]
    validate_layout(layout)
    with connection.cursor() as cursor:
        cursor.execute("SELECT media_effective_blocks(%s::jsonb)",
                       [json.dumps({"site_id": 12, "metadata": {"visual_layout": layout}})])
        blocks = cursor.fetchone()[0]
    if isinstance(blocks, str):
        blocks = json.loads(blocks)
    references = [block for block in blocks if block["id"] == cards["id"]]
    assert references[0]["asset_id"] == images[0]["asset_id"]
    assert [item["asset_id"] for item in references[1]["items"]] == [image["asset_id"] for image in images[1:]]


def test_showcase_has_working_section_links_and_all_widgets():
    from apps.cms.layout_contract import iter_nodes
    from apps.cms.management.commands.seed_builder_showcase import showcase

    images = [dict(asset_id=f"00000000-0000-4000-8000-{i:012}", alt="Campus") for i in range(3)]
    nodes = [node for node, _ in iter_nodes(showcase(images))]
    assert {entry["type"] for entry in REGISTRY if entry["type"] != "accordion"} <= {node["type"] for node in nodes}
    assert all(node["type"] != "accordion" for node in nodes)
    anchors = [node["props"]["anchor"] for node in nodes if node["type"] == "menu_anchor"]
    assert len(set(anchors)) == len(anchors)
    assert {"academics", "news", "overview", "media", "community"} <= set(anchors)

    def check_links(value):
        if isinstance(value, list):
            for item in value:
                check_links(item)
        elif isinstance(value, dict):
            for key, item in value.items():
                if key in {"href", "detail_href"} and item.startswith("#"):
                    assert item[1:] in anchors
                check_links(item)

    check_links(nodes)


@pytest.mark.django_db
def test_video_poster_inventory_and_validation(monkeypatch):
    from apps.cms.layout_contract import validate_layout_media

    layout = copy.deepcopy(next(case["layout"] for case in FIXTURES if case["name"] == "catalog-video_showcase"))
    props = layout["rows"][0]["columns"][0]["children"][0]["props"]
    asset = "00000000-0000-4000-8000-000000000001"
    calls = []
    monkeypatch.setattr("apps.cms.blocks.check_image_ref", lambda ref, site_id: calls.append((ref, site_id)))

    def inventory():
        validate_layout_media(layout, site_id=17)
        with connection.cursor() as cursor:
            cursor.execute("SELECT media_effective_blocks(%s::jsonb)::text", [json.dumps({"metadata": {"visual_layout": layout}})])
            return json.loads(cursor.fetchone()[0])

    assert inventory() == []
    assert not calls
    props["asset_id"] = asset
    assert [entry["asset_id"] for entry in inventory()] == [asset]
    assert calls == [(f"sites/17/assets/{asset}", 17)]


def test_people_photo_frame_validates_and_preview_can_serve_the_portrait():
    from apps.cms.services.visual_publication import references

    layout = copy.deepcopy(next(case["layout"] for case in FIXTURES if case["name"] == "catalog-people"))
    props = layout["rows"][0]["columns"][0]["children"][0]["props"]
    asset = "00000000-0000-4000-8000-000000000001"
    props["image_frame"] = "gold"
    props["items"][0]["asset_id"] = asset
    props["items"][0]["alt"] = "Portrait"
    assert validate_layout(layout) == layout
    assert any(value == asset and path.endswith(".props.items[0].asset_id") for value, path in references(layout))
