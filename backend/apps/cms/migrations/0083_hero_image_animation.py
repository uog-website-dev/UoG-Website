"""Add Hero Image animation options (zoom in/out/hover)."""
from importlib import import_module
from pathlib import Path
from django.db import migrations

previous = import_module("apps.cms.migrations.0080_layout_schema")
old_schema = Path(__file__).with_name("0080_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0083_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [
        ("cms", "0081_remove_eventregistration_event_reg_active_email_uniq_and_more"),
        ("cms", "0082_menuitem_presentation"),
    ]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
