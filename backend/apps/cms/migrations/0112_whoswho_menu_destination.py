from django.db import migrations, models

FORWARD = r"""
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE cms_menuitem DROP CONSTRAINT menu_item_type;
ALTER TABLE cms_menuitem ADD CONSTRAINT menu_item_type
CHECK (item_type IN ('page','post','external','custom','news','category','docs','events','staff','jobs','jobcat','whoswho'));
CREATE OR REPLACE FUNCTION cms_menu_item_write() RETURNS trigger LANGUAGE plpgsql VOLATILE AS $$
DECLARE target_site bigint; host text; port text;
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM cms_require_menus(OLD.site_id);
        RETURN OLD;
    END IF;
    PERFORM cms_require_menus(NEW.site_id);
    IF TG_OP = 'UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.menu_id IS DISTINCT FROM OLD.menu_id OR NEW.site_id IS DISTINCT FROM OLD.site_id) THEN
        RAISE EXCEPTION 'Menu item identity and ownership are immutable.' USING ERRCODE='23514', CONSTRAINT='menu_item_identity';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM cms_menu WHERE id=NEW.menu_id AND site_id=NEW.site_id) THEN
        RAISE EXCEPTION 'A menu item must belong to its menu Site.' USING ERRCODE='23514', CONSTRAINT='menu_item_owner';
    END IF;
    IF btrim(NEW.label) = '' OR NEW.label <> btrim(NEW.label) THEN
        RAISE EXCEPTION 'A normalized label is required.' USING ERRCODE='23514', CONSTRAINT='menu_item_label';
    END IF;
    IF NEW.item_type IN ('news','category') THEN
        IF NEW.page_id IS NOT NULL OR NEW.post_id IS NOT NULL OR NEW.target<>''
           OR (NEW.item_type='news' AND NEW.category_id IS NOT NULL)
           OR (NEW.item_type='category' AND NOT EXISTS(SELECT 1 FROM api_category a JOIN cms_sitecontent c ON c.id=a.sitecontent_ptr_id WHERE a.sitecontent_ptr_id=NEW.category_id AND c.site_id=NEW.site_id)) THEN
            RAISE EXCEPTION 'News destinations must belong to the menu Site.' USING ERRCODE='23514', CONSTRAINT='menu_item_target_site';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.item_type = 'jobcat' THEN
        IF NEW.page_id IS NOT NULL OR NEW.post_id IS NOT NULL OR NEW.target<>''
           OR NEW.category_id IS NULL
           OR NOT EXISTS(
                SELECT 1 FROM api_category a
                JOIN cms_sitecontent c ON c.id=a.sitecontent_ptr_id
                WHERE a.sitecontent_ptr_id=NEW.category_id
                  AND c.site_id=NEW.site_id
                  AND a.kind='JOBS'
           ) THEN
            RAISE EXCEPTION 'Job category destinations must belong to the menu Site.' USING ERRCODE='23514', CONSTRAINT='menu_item_target_site';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.item_type IN ('docs','events','staff','jobs','whoswho') THEN
        IF NEW.page_id IS NOT NULL OR NEW.post_id IS NOT NULL OR NEW.category_id IS NOT NULL OR NEW.target<>'' THEN
            RAISE EXCEPTION 'Module destinations use this Site public path.' USING ERRCODE='23514', CONSTRAINT='menu_item_target';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.category_id IS NOT NULL THEN
        RAISE EXCEPTION 'Only category items can reference a category.' USING ERRCODE='23514', CONSTRAINT='menu_item_target';
    END IF;
    IF NEW.item_type IN ('page', 'post') THEN
        IF NEW.target <> '' OR (NEW.item_type='page' AND (NEW.page_id IS NULL OR NEW.post_id IS NOT NULL))
           OR (NEW.item_type='post' AND (NEW.post_id IS NULL OR NEW.page_id IS NOT NULL)) THEN
            RAISE EXCEPTION 'Choose exactly one target of the selected type.' USING ERRCODE='23514', CONSTRAINT='menu_item_target';
        END IF;
        IF NEW.item_type='page' THEN
            SELECT c.site_id INTO target_site FROM cms_page p JOIN cms_sitecontent c ON c.id=p.sitecontent_ptr_id WHERE p.sitecontent_ptr_id=NEW.page_id;
        ELSE
            SELECT c.site_id INTO target_site FROM api_post p
              JOIN cms_sitecontent c ON c.id=p.sitecontent_ptr_id
             WHERE p.sitecontent_ptr_id=NEW.post_id;
        END IF;
        IF target_site IS NULL OR target_site <> NEW.site_id THEN
            RAISE EXCEPTION 'The target must belong to the same Site.' USING ERRCODE='23514', CONSTRAINT='menu_item_target_site';
        END IF;
    ELSE
        IF NEW.page_id IS NOT NULL OR NEW.post_id IS NOT NULL THEN
            RAISE EXCEPTION 'Only internal items can reference content.' USING ERRCODE='23514', CONSTRAINT='menu_item_target';
        END IF;
        IF NEW.item_type='custom' AND NEW.target !~ '^/([a-z0-9][a-z0-9-]{0,63}(/[a-z0-9][a-z0-9-]{0,63})*)?$' THEN
            RAISE EXCEPTION 'Custom targets must be same-site paths.' USING ERRCODE='23514', CONSTRAINT='menu_custom_target';
        END IF;
        IF NEW.item_type='external' THEN
            IF NEW.target ~ '[[:cntrl:][:space:]]' OR position(chr(92) in NEW.target)>0
               OR NEW.target ~* '%(0[0-9a-f]|1[0-9a-f]|7f|5c|25)' OR NEW.target ~ '%([^0-9A-Fa-f]|[0-9A-Fa-f]([^0-9A-Fa-f]|$)|$)'
               OR NEW.target !~* '^https?://(\[[0-9a-f:.]+\]|[a-z0-9]([a-z0-9.-]*[a-z0-9])?)(:[0-9]{1,5})?([/?#][^[:space:]]*)?$' THEN
                RAISE EXCEPTION 'External targets must be safe http(s) URLs without credentials.' USING ERRCODE='23514', CONSTRAINT='menu_external_url';
            END IF;
            host := split_part(substring(NEW.target from '(?i)^https?://([^/?#]+)'), '/', 1);
            port := substring(host from ':([0-9]+)$');
            IF port IS NOT NULL AND port::integer > 65535 THEN
                RAISE EXCEPTION 'Invalid external URL port.' USING ERRCODE='23514', CONSTRAINT='menu_external_url';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END $$;
"""

REVERSE = r"""
SET CONSTRAINTS ALL IMMEDIATE;
DO $$ BEGIN
IF EXISTS(SELECT 1 FROM cms_menuitem WHERE item_type='whoswho') THEN
RAISE EXCEPTION 'Reconcile Who''s Who menu items before rollback';
END IF; END $$;
ALTER TABLE cms_menuitem DROP CONSTRAINT menu_item_type;
ALTER TABLE cms_menuitem ADD CONSTRAINT menu_item_type
CHECK (item_type IN ('page','post','external','custom','news','category','docs','events','staff','jobs','jobcat'));
CREATE OR REPLACE FUNCTION cms_menu_item_write() RETURNS trigger LANGUAGE plpgsql VOLATILE AS $$
DECLARE target_site bigint; host text; port text;
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM cms_require_menus(OLD.site_id);
        RETURN OLD;
    END IF;
    PERFORM cms_require_menus(NEW.site_id);
    IF TG_OP = 'UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.menu_id IS DISTINCT FROM OLD.menu_id OR NEW.site_id IS DISTINCT FROM OLD.site_id) THEN
        RAISE EXCEPTION 'Menu item identity and ownership are immutable.' USING ERRCODE='23514', CONSTRAINT='menu_item_identity';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM cms_menu WHERE id=NEW.menu_id AND site_id=NEW.site_id) THEN
        RAISE EXCEPTION 'A menu item must belong to its menu Site.' USING ERRCODE='23514', CONSTRAINT='menu_item_owner';
    END IF;
    IF btrim(NEW.label) = '' OR NEW.label <> btrim(NEW.label) THEN
        RAISE EXCEPTION 'A normalized label is required.' USING ERRCODE='23514', CONSTRAINT='menu_item_label';
    END IF;
    IF NEW.item_type IN ('news','category') THEN
        IF NEW.page_id IS NOT NULL OR NEW.post_id IS NOT NULL OR NEW.target<>''
           OR (NEW.item_type='news' AND NEW.category_id IS NOT NULL)
           OR (NEW.item_type='category' AND NOT EXISTS(SELECT 1 FROM api_category a JOIN cms_sitecontent c ON c.id=a.sitecontent_ptr_id WHERE a.sitecontent_ptr_id=NEW.category_id AND c.site_id=NEW.site_id)) THEN
            RAISE EXCEPTION 'News destinations must belong to the menu Site.' USING ERRCODE='23514', CONSTRAINT='menu_item_target_site';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.item_type = 'jobcat' THEN
        IF NEW.page_id IS NOT NULL OR NEW.post_id IS NOT NULL OR NEW.target<>''
           OR NEW.category_id IS NULL
           OR NOT EXISTS(
                SELECT 1 FROM api_category a
                JOIN cms_sitecontent c ON c.id=a.sitecontent_ptr_id
                WHERE a.sitecontent_ptr_id=NEW.category_id
                  AND c.site_id=NEW.site_id
                  AND a.kind='JOBS'
           ) THEN
            RAISE EXCEPTION 'Job category destinations must belong to the menu Site.' USING ERRCODE='23514', CONSTRAINT='menu_item_target_site';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.item_type IN ('docs','events','staff','jobs') THEN
        IF NEW.page_id IS NOT NULL OR NEW.post_id IS NOT NULL OR NEW.category_id IS NOT NULL OR NEW.target<>'' THEN
            RAISE EXCEPTION 'Module destinations use this Site public path.' USING ERRCODE='23514', CONSTRAINT='menu_item_target';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.category_id IS NOT NULL THEN
        RAISE EXCEPTION 'Only category items can reference a category.' USING ERRCODE='23514', CONSTRAINT='menu_item_target';
    END IF;
    IF NEW.item_type IN ('page', 'post') THEN
        IF NEW.target <> '' OR (NEW.item_type='page' AND (NEW.page_id IS NULL OR NEW.post_id IS NOT NULL))
           OR (NEW.item_type='post' AND (NEW.post_id IS NULL OR NEW.page_id IS NOT NULL)) THEN
            RAISE EXCEPTION 'Choose exactly one target of the selected type.' USING ERRCODE='23514', CONSTRAINT='menu_item_target';
        END IF;
        IF NEW.item_type='page' THEN
            SELECT c.site_id INTO target_site FROM cms_page p JOIN cms_sitecontent c ON c.id=p.sitecontent_ptr_id WHERE p.sitecontent_ptr_id=NEW.page_id;
        ELSE
            SELECT c.site_id INTO target_site FROM api_post p
              JOIN cms_sitecontent c ON c.id=p.sitecontent_ptr_id
             WHERE p.sitecontent_ptr_id=NEW.post_id;
        END IF;
        IF target_site IS NULL OR target_site <> NEW.site_id THEN
            RAISE EXCEPTION 'The target must belong to the same Site.' USING ERRCODE='23514', CONSTRAINT='menu_item_target_site';
        END IF;
    ELSE
        IF NEW.page_id IS NOT NULL OR NEW.post_id IS NOT NULL THEN
            RAISE EXCEPTION 'Only internal items can reference content.' USING ERRCODE='23514', CONSTRAINT='menu_item_target';
        END IF;
        IF NEW.item_type='custom' AND NEW.target !~ '^/([a-z0-9][a-z0-9-]{0,63}(/[a-z0-9][a-z0-9-]{0,63})*)?$' THEN
            RAISE EXCEPTION 'Custom targets must be same-site paths.' USING ERRCODE='23514', CONSTRAINT='menu_custom_target';
        END IF;
        IF NEW.item_type='external' THEN
            IF NEW.target ~ '[[:cntrl:][:space:]]' OR position(chr(92) in NEW.target)>0
               OR NEW.target ~* '%(0[0-9a-f]|1[0-9a-f]|7f|5c|25)' OR NEW.target ~ '%([^0-9A-Fa-f]|[0-9A-Fa-f]([^0-9A-Fa-f]|$)|$)'
               OR NEW.target !~* '^https?://(\[[0-9a-f:.]+\]|[a-z0-9]([a-z0-9.-]*[a-z0-9])?)(:[0-9]{1,5})?([/?#][^[:space:]]*)?$' THEN
                RAISE EXCEPTION 'External targets must be safe http(s) URLs without credentials.' USING ERRCODE='23514', CONSTRAINT='menu_external_url';
            END IF;
            host := split_part(substring(NEW.target from '(?i)^https?://([^/?#]+)'), '/', 1);
            port := substring(host from ':([0-9]+)$');
            IF port IS NOT NULL AND port::integer > 65535 THEN
                RAISE EXCEPTION 'Invalid external URL port.' USING ERRCODE='23514', CONSTRAINT='menu_external_url';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END $$;
"""


class Migration(migrations.Migration):
    dependencies = [("cms", "0111_whoswho_profile")]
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
                            ("whoswho", "Who's Who"),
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
                                "jobs", "jobcat", "whoswho",
                            ]
                        ),
                        name="menu_item_type",
                    ),
                ),
            ],
        ),
    ]
