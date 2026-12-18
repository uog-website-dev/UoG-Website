"""Add the Profile / People widget and inventory its profile photos."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0086_shape_widget")
old_schema = Path(__file__).with_name("0086_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0087_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL

# Build on the post-0085 media function so Features background inventory stays intact.
base_media = import_module("apps.cms.migrations.0085_statistics").new_media
new_media = base_media.replace(
    "ELSIF node->>'type' IN ('image_slider','image_grid') THEN",
    "ELSIF node->>'type' IN ('image_slider','image_grid','people') THEN",
)
assert new_media != base_media


class Migration(migrations.Migration):
    dependencies = [("cms", "0086_shape_widget")]
    operations = [migrations.RunSQL(SQL + new_media, previous.SQL + base_media)]
