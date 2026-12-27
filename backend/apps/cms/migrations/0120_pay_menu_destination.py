"""Add the UoGPay ("pay") module destination to menu items.

Re-creates the menu item type constraint and write trigger from 0112 with
'pay' added to the module destinations that use the Site's public path.
"""
from importlib import import_module

from django.db import migrations, models

_previous = import_module("apps.cms.migrations.0112_whoswho_menu_destination")
_TYPES_OLD = "'jobs','jobcat','whoswho'));"
_TYPES_NEW = "'jobs','jobcat','whoswho','pay'));"
_MODULES_OLD = "IF NEW.item_type IN ('docs','events','staff','jobs','whoswho') THEN"
_MODULES_NEW = "IF NEW.item_type IN ('docs','events','staff','jobs','whoswho','pay') THEN"

assert _TYPES_OLD in _previous.FORWARD and _MODULES_OLD in _previous.FORWARD
FORWARD = _previous.FORWARD.replace(_TYPES_OLD, _TYPES_NEW).replace(_MODULES_OLD, _MODULES_NEW)
REVERSE = r"""
DO $$ BEGIN
IF EXISTS(SELECT 1 FROM cms_menuitem WHERE item_type='pay') THEN
RAISE EXCEPTION 'Remove UoGPay menu items before rollback';
END IF; END $$;
""" + _previous.FORWARD

ITEM_TYPES = [
    ("page", "Page"),
    ("post", "Post"),
    ("external", "External"),
    ("custom", "Custom"),
    ("news", "News listing"),
    ("category", "News category"),
    ("docs", "Documents & Files"),
    ("events", "Events & Calendar"),
    ("staff", "Staff Directory"),
    ("jobs", "Job Notice Board"),
    ("jobcat", "Job category"),
    ("whoswho", "Who's Who"),
    ("pay", "UoGPay"),
]


class Migration(migrations.Migration):
    dependencies = [("cms", "0119_uogpay")]
    operations = [
        migrations.SeparateDatabaseAndState(
            database_operations=[migrations.RunSQL(FORWARD, REVERSE)],
            state_operations=[
                migrations.AlterField(
                    model_name="menuitem",
                    name="item_type",
                    field=models.CharField(max_length=8, choices=ITEM_TYPES),
                ),
                migrations.RemoveConstraint(model_name="menuitem", name="menu_item_type"),
                migrations.AddConstraint(
                    model_name="menuitem",
                    constraint=models.CheckConstraint(
                        condition=models.Q(item_type__in=[code for code, _label in ITEM_TYPES]),
                        name="menu_item_type",
                    ),
                ),
            ],
        ),
    ]
