# Who's Who portal menu location.

from django.db import migrations, models


PORTAL = 'whoswho'

# The assignment guard also offers the portal slot while WHO_IS_WHO is enabled for the Site.
GUARD = r"""
CREATE OR REPLACE FUNCTION cms_menu_assignment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE slots jsonb;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retain menu assignment tombstones; publish an unassignment instead'; END IF;
 PERFORM cms_require_menus(NEW.site_id);
 SELECT coalesce(t.menu_locations,'["header","secondary","footer","sidebar"]'::jsonb) INTO slots FROM sites_site s LEFT JOIN sites_sitetemplate t ON t.id=s.template_id WHERE s.id=NEW.site_id;
 IF NOT (slots ? NEW.location OR (NEW.location='whoswho' AND EXISTS(SELECT 1 FROM sites_sitemodule sm JOIN sites_module m ON m.id=sm.module_id JOIN sites_module_implementation shipped ON shipped.code=m.code WHERE sm.site_id=NEW.site_id AND m.code='WHO_IS_WHO' AND m.status='IMPLEMENTED' AND m.is_enabled AND sm.is_enabled))) THEN RAISE EXCEPTION 'Unsupported template menu location' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND (NEW.site_id<>OLD.site_id OR NEW.location<>OLD.location) THEN RAISE EXCEPTION 'Assignment identity is immutable' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM cms_menu m WHERE m.id IN (NEW.draft_menu_id,NEW.published_menu_id) AND (m.site_id<>NEW.site_id OR m.is_global)) THEN RAISE EXCEPTION 'Foreign menu assignment rejected' USING ERRCODE='23514'; END IF;
 IF NEW.is_published AND NEW.published_menu_id IS NOT NULL AND (TG_OP='INSERT' OR NEW.published_menu_id IS DISTINCT FROM OLD.published_menu_id OR NOT OLD.is_published) AND NOT EXISTS(SELECT 1 FROM cms_menu WHERE id=NEW.published_menu_id AND is_active) THEN RAISE EXCEPTION 'Publish the selected menu first' USING ERRCODE='23514'; END IF;
 NEW.version:=CASE WHEN TG_OP='INSERT' THEN 1 ELSE OLD.version+1 END;
 NEW.updated_at:=clock_timestamp();
 RETURN NEW;
END $$;
"""

PREVIOUS_GUARD = r"""
CREATE OR REPLACE FUNCTION cms_menu_assignment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE slots jsonb;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retain menu assignment tombstones; publish an unassignment instead'; END IF;
 PERFORM cms_require_menus(NEW.site_id);
 SELECT coalesce(t.menu_locations,'["header","secondary","footer","sidebar"]'::jsonb) INTO slots FROM sites_site s LEFT JOIN sites_sitetemplate t ON t.id=s.template_id WHERE s.id=NEW.site_id;
 IF NOT slots ? NEW.location THEN RAISE EXCEPTION 'Unsupported template menu location' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND (NEW.site_id<>OLD.site_id OR NEW.location<>OLD.location) THEN RAISE EXCEPTION 'Assignment identity is immutable' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM cms_menu m WHERE m.id IN (NEW.draft_menu_id,NEW.published_menu_id) AND (m.site_id<>NEW.site_id OR m.is_global)) THEN RAISE EXCEPTION 'Foreign menu assignment rejected' USING ERRCODE='23514'; END IF;
 IF NEW.is_published AND NEW.published_menu_id IS NOT NULL AND (TG_OP='INSERT' OR NEW.published_menu_id IS DISTINCT FROM OLD.published_menu_id OR NOT OLD.is_published) AND NOT EXISTS(SELECT 1 FROM cms_menu WHERE id=NEW.published_menu_id AND is_active) THEN RAISE EXCEPTION 'Publish the selected menu first' USING ERRCODE='23514'; END IF;
 NEW.version:=CASE WHEN TG_OP='INSERT' THEN 1 ELSE OLD.version+1 END;
 NEW.updated_at:=clock_timestamp();
 RETURN NEW;
END $$;
"""


def drop_portal_location(apps, schema_editor):
    # Reversal restores constraints that do not know the portal location.
    if apps.get_model('cms', 'MenuLocationAssignment').objects.filter(location=PORTAL).exists():
        raise RuntimeError("Reconcile Who's Who portal menu assignments before rollback.")
    for name in ('MenuInheritance', 'MenuDeliveryVersion'):
        apps.get_model('cms', name).objects.filter(location=PORTAL).delete()
    apps.get_model('cms', 'Menu').objects.filter(location=PORTAL).update(location='')
    # Fire deferred checks now so the constraint changes that follow may alter these tables.
    with schema_editor.connection.cursor() as cursor:
        cursor.execute('SET CONSTRAINTS ALL IMMEDIATE')
        cursor.execute('SET CONSTRAINTS ALL DEFERRED')


class Migration(migrations.Migration):

    dependencies = [
        ('cms', '0115_whoswho_portrait'),
    ]

    operations = [
        migrations.RemoveConstraint(
            model_name='menu',
            name='menu_configured_location',
        ),
        migrations.RemoveConstraint(
            model_name='menudeliveryversion',
            name='menu_delivery_version_location',
        ),
        migrations.RemoveConstraint(
            model_name='menuinheritance',
            name='menu_inheritance_location',
        ),
        migrations.RemoveConstraint(
            model_name='menulocationassignment',
            name='menu_assignment_location',
        ),
        migrations.AlterField(
            model_name='menulocationassignment',
            name='location',
            field=models.CharField(choices=[('header', 'Primary Header'), ('secondary', 'Utility Header'), ('footer', 'Footer'), ('sidebar', 'Page Sidebar'), ('whoswho', "Who's Who Portal")], max_length=16),
        ),
        migrations.AddConstraint(
            model_name='menu',
            constraint=models.CheckConstraint(condition=models.Q(('location__in', ('', 'header', 'footer', 'sidebar', 'secondary', 'whoswho'))), name='menu_configured_location'),
        ),
        migrations.AddConstraint(
            model_name='menudeliveryversion',
            constraint=models.CheckConstraint(condition=models.Q(('location__in', ('header', 'footer', 'sidebar', 'secondary', 'whoswho'))), name='menu_delivery_version_location'),
        ),
        migrations.AddConstraint(
            model_name='menuinheritance',
            constraint=models.CheckConstraint(condition=models.Q(('location__in', ('header', 'footer', 'sidebar', 'secondary', 'whoswho'))), name='menu_inheritance_location'),
        ),
        migrations.AddConstraint(
            model_name='menulocationassignment',
            constraint=models.CheckConstraint(condition=models.Q(('location__in', ('header', 'secondary', 'footer', 'sidebar', 'whoswho'))), name='menu_assignment_location'),
        ),
        migrations.RunSQL(GUARD, PREVIOUS_GUARD),
        migrations.RunPython(migrations.RunPython.noop, drop_portal_location),
    ]
