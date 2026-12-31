"""Accept Profile / People photograph frame options."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0134_people_profile_fields")
old_schema = Path(__file__).with_name("0134_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0135_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [("cms", "0134_people_profile_fields")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
