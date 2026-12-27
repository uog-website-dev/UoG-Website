"""Allow the Job Notice Board sort orders (closing soonest, newest) on loop widgets."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0102_hero_slider_designs")
old_schema = Path(__file__).with_name("0102_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0117_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [("cms", "0116_whoswho_portal_menu_location")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
