"""Allow optional leading icons on collapsible items."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0099_video_showcase_external_links")
old_schema = Path(__file__).with_name("0099_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0100_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [("cms", "0099_video_showcase_external_links")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
