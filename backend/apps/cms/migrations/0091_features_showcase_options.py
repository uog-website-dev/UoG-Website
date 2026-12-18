"""Add optional showcase controls (search, filter, load more, new tab, reverse)."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

# Schema still advances from the 0089 Features Showcase contract.
previous = import_module("apps.cms.migrations.0089_features_showcase")
old_schema = Path(__file__).with_name("0089_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0091_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [("cms", "0090_optional_card_images")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
