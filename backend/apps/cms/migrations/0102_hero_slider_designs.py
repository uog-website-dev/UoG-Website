"""Add Hero Image catalog designs, shaped masks, and media inset."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0100_collapsible_icons")
old_schema = Path(__file__).with_name("0100_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0102_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [("cms", "0101_optional_video_poster")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
