"""Allow catalog sources in the existing Loop Grid widget."""
from importlib import import_module
from pathlib import Path
from django.db import migrations

previous = import_module("apps.cms.migrations.0078_jobs_loop_grid_source")
old_schema = Path(__file__).with_name("0078_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0080_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL

class Migration(migrations.Migration):
    dependencies = [("cms", "0079_jobs_menu_category_trigger")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
