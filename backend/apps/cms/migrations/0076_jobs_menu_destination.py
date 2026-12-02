from django.db import migrations, models

FORWARD = (
    "SET CONSTRAINTS ALL IMMEDIATE; "
    "ALTER TABLE cms_menuitem DROP CONSTRAINT menu_item_type; "
    "ALTER TABLE cms_menuitem ADD CONSTRAINT menu_item_type "
    "CHECK (item_type IN ('page','post','external','custom','news','category','docs','events','staff','jobs','jobcat'));"
)
REVERSE = (
    "SET CONSTRAINTS ALL IMMEDIATE; "
    "DO $$ BEGIN "
    "IF EXISTS(SELECT 1 FROM cms_menuitem WHERE item_type IN ('jobs','jobcat')) THEN "
    "RAISE EXCEPTION 'Reconcile Job Notice Board menu items before rollback'; "
    "END IF; END $$; "
    "ALTER TABLE cms_menuitem DROP CONSTRAINT menu_item_type; "
    "ALTER TABLE cms_menuitem ADD CONSTRAINT menu_item_type "
    "CHECK (item_type IN ('page','post','external','custom','news','category','docs','events','staff'));"
)


class Migration(migrations.Migration):
    dependencies = [("cms", "0075_vacancy_title_alphabet")]
    operations = [
        migrations.SeparateDatabaseAndState(
            database_operations=[migrations.RunSQL(FORWARD, REVERSE)],
            state_operations=[
                migrations.AlterField(
                    model_name="menuitem",
                    name="item_type",
                    field=models.CharField(
                        max_length=8,
                        choices=[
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
                        ],
                    ),
                ),
                migrations.RemoveConstraint(model_name="menuitem", name="menu_item_type"),
                migrations.AddConstraint(
                    model_name="menuitem",
                    constraint=models.CheckConstraint(
                        condition=models.Q(
                            item_type__in=[
                                "page", "post", "external", "custom",
                                "news", "category", "docs", "events", "staff",
                                "jobs", "jobcat",
                            ]
                        ),
                        name="menu_item_type",
                    ),
                ),
            ],
        ),
    ]
