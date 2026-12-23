"""Allow Features design=campuses for the AAU-style campus coverflow."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0094_features_partners")
old_schema = Path(__file__).with_name("0094_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0095_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [("cms", "0094_features_partners")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
