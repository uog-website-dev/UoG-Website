"""Extend the existing Features schema and inventory its background image."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0084_page_content_widths")
old_schema = Path(__file__).with_name("0084_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0085_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


old_media = import_module("apps.cms.migrations.0034_hero_information_cards").NEW_MEDIA
new_media = old_media.replace(
    "IF node->>'type' IN ('image','hero_image') THEN",
    "IF node->>'type' IN ('image','hero_image') OR (node->>'type'='features' AND props ? 'asset_id') THEN",
)
assert new_media != old_media


class Migration(migrations.Migration):
    dependencies = [("cms", "0084_page_content_widths")]
    operations = [migrations.RunSQL(SQL + new_media, previous.SQL + old_media)]
