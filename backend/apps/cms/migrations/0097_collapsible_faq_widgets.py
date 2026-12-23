"""Add Collapsible Content and FAQ widgets to the visual layout contract."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0095_features_campuses")
old_schema = Path(__file__).with_name("0095_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0097_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [("cms", "0096_multi_menu_header_footer")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
