"""Accept Profile / People email addresses, WhatsApp phones, and presentation fields."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0117_loop_job_sort_orders")
old_schema = Path(__file__).with_name("0117_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0134_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL


class Migration(migrations.Migration):
    dependencies = [("cms", "0133_uogpay_integration_policy")]
    operations = [migrations.RunSQL(SQL, previous.SQL)]
