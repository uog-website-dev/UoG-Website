"""Accept a transparent Profile / People background."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0135_people_image_frame")
old_schema = Path(__file__).with_name("0135_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0136_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [("cms", "0135_people_image_frame")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
