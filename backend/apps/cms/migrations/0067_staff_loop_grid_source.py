"""Allow approved Loop Grid widgets to use source=staff|leadership without new widget types."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0056_events_loop_grid_source")
old_schema = Path(__file__).with_name("0056_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0067_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [("cms", "0066_staff_menu_destination")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
