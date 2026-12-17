"""Expand Page content-width options used by the Visual Builder.

Adds Compact (960), Standard (1120), Wide (1280), Extra Wide (1440) and keeps
Full Width (100%). The retired Reading token remains accepted so existing
drafts keep validating; the shared resolver maps it onto Compact. Stored
`wide` pages adopt the new 1280 px Wide cap without rewriting append-only
content history (same approach as the bleed settings migration).
"""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0083_hero_image_animation")
old_schema = Path(__file__).with_name("0083_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0084_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [("cms", "0083_hero_image_animation")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
