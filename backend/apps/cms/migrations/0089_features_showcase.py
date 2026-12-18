"""Expand Features into Feature / Content Showcase and inventory card images."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0088_hero_chip")
old_schema = Path(__file__).with_name("0088_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0089_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL

# Keep Features background inventory and also collect per-item card images.
base_media = import_module("apps.cms.migrations.0087_people_widget").new_media
new_media = base_media.replace(
    "ELSIF node->>'type' IN ('image_slider','image_grid','people') THEN",
    "ELSIF node->>'type' IN ('image_slider','image_grid','people','features') THEN",
)
assert new_media != base_media


class Migration(migrations.Migration):
    dependencies = [("cms", "0088_hero_chip")]
    operations = [migrations.RunSQL(SQL + new_media, previous.SQL + base_media)]
