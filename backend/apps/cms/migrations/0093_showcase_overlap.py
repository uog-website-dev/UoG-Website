"""Allow mixed feature media, proportional width and bounded overlap."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0092_builder_layout")
old_schema = Path(__file__).with_name("0092_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0093_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [("cms", "0092_builder_layout")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
