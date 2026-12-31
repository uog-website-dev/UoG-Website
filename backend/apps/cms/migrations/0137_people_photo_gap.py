"""Accept Profile / People spacing between the photo and the details."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0136_people_transparent_background")
old_schema = Path(__file__).with_name("0136_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0137_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [("cms", "0136_people_transparent_background")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
