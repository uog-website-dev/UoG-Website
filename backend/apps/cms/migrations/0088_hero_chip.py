"""Add hero information-card chip icon and closed-chip style options."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0087_people_widget")
old_schema = Path(__file__).with_name("0087_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0088_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [("cms", "0087_people_widget")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
