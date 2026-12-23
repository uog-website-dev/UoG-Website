"""Support weighted columns and bounded presentation controls."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0091_features_showcase_options")
old_schema = Path(__file__).with_name("0091_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0092_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [("cms", "0091_features_showcase_options")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
