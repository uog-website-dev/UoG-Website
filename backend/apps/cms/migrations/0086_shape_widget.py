"""Add the decorative Shape widget to the visual layout contract."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0085_statistics")
old_schema = Path(__file__).with_name("0085_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0086_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [("cms", "0085_statistics")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
