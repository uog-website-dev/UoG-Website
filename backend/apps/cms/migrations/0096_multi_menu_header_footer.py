"""Allow up to 12 menus on Header and Footer location assignments."""

from django.db import migrations

FORWARD = r"""
CREATE OR REPLACE FUNCTION cms_footer_columns_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ids jsonb; v text; n integer; phase text;
BEGIN
 FOREACH phase IN ARRAY ARRAY['draft','published'] LOOP
  ids:=CASE phase WHEN 'draft' THEN NEW.draft_menus ELSE NEW.published_menus END;
  IF jsonb_typeof(ids)<>'array' OR jsonb_array_length(ids)>12 THEN RAISE EXCEPTION 'At most twelve menus allowed per location' USING ERRCODE='23514'; END IF;
  IF jsonb_array_length(ids)>0 AND NEW.location NOT IN ('footer','header') THEN RAISE EXCEPTION 'Multi-menu assignments require Header or Footer' USING ERRCODE='23514'; END IF;
  SELECT count(DISTINCT value) INTO n FROM jsonb_array_elements(ids);
  IF n<>jsonb_array_length(ids) THEN RAISE EXCEPTION 'Duplicate location menu' USING ERRCODE='23514'; END IF;
  FOR v IN SELECT jsonb_array_elements_text(ids) LOOP
   IF v !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'Invalid location menu ID' USING ERRCODE='23514'; END IF;
   IF NOT EXISTS(SELECT 1 FROM cms_menu WHERE id=v::uuid AND site_id=NEW.site_id AND NOT is_global) THEN RAISE EXCEPTION 'Foreign location menu' USING ERRCODE='23514'; END IF;
   IF phase='published' AND NEW.is_published AND (TG_OP='INSERT' OR ids IS DISTINCT FROM OLD.published_menus OR NOT OLD.is_published) AND NOT EXISTS(SELECT 1 FROM cms_menu WHERE id=v::uuid AND is_active) THEN RAISE EXCEPTION 'Publish assigned menus first' USING ERRCODE='23514'; END IF;
  END LOOP;
  IF jsonb_array_length(ids)>0 AND (ids->>0) IS DISTINCT FROM (CASE phase WHEN 'draft' THEN NEW.draft_menu_id::text ELSE NEW.published_menu_id::text END) THEN RAISE EXCEPTION 'Primary menu must match first assigned menu' USING ERRCODE='23514'; END IF;
 END LOOP;
 RETURN NEW;
END $$;
"""

REVERSE = r"""
CREATE OR REPLACE FUNCTION cms_footer_columns_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ids jsonb; v text; n integer; phase text;
BEGIN
 FOREACH phase IN ARRAY ARRAY['draft','published'] LOOP
  ids:=CASE phase WHEN 'draft' THEN NEW.draft_menus ELSE NEW.published_menus END;
  IF jsonb_typeof(ids)<>'array' OR jsonb_array_length(ids)>4 THEN RAISE EXCEPTION 'At most four footer columns allowed' USING ERRCODE='23514'; END IF;
  IF jsonb_array_length(ids)>0 AND NEW.location<>'footer' THEN RAISE EXCEPTION 'Columns require Footer location' USING ERRCODE='23514'; END IF;
  SELECT count(DISTINCT value) INTO n FROM jsonb_array_elements(ids);
  IF n<>jsonb_array_length(ids) THEN RAISE EXCEPTION 'Duplicate footer menu' USING ERRCODE='23514'; END IF;
  FOR v IN SELECT jsonb_array_elements_text(ids) LOOP
   IF v !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'Invalid footer menu ID' USING ERRCODE='23514'; END IF;
   IF NOT EXISTS(SELECT 1 FROM cms_menu WHERE id=v::uuid AND site_id=NEW.site_id AND NOT is_global) THEN RAISE EXCEPTION 'Foreign footer menu' USING ERRCODE='23514'; END IF;
   IF phase='published' AND NEW.is_published AND (TG_OP='INSERT' OR ids IS DISTINCT FROM OLD.published_menus OR NOT OLD.is_published) AND NOT EXISTS(SELECT 1 FROM cms_menu WHERE id=v::uuid AND is_active) THEN RAISE EXCEPTION 'Publish footer menus first' USING ERRCODE='23514'; END IF;
  END LOOP;
  IF jsonb_array_length(ids)>0 AND (ids->>0) IS DISTINCT FROM (CASE phase WHEN 'draft' THEN NEW.draft_menu_id::text ELSE NEW.published_menu_id::text END) THEN RAISE EXCEPTION 'Primary menu must match first footer column' USING ERRCODE='23514'; END IF;
 END LOOP;
 RETURN NEW;
END $$;
"""


class Migration(migrations.Migration):
    dependencies = [
        ("cms", "0095_features_campuses"),
    ]

    operations = [
        migrations.RunSQL(
            FORWARD,
            REVERSE,
        ),
        migrations.RunSQL(
            migrations.RunSQL.noop,
            "DO $$ BEGIN IF EXISTS(SELECT 1 FROM cms_menulocationassignment WHERE location='header' AND (jsonb_array_length(draft_menus)>0 OR jsonb_array_length(published_menus)>0)) OR EXISTS(SELECT 1 FROM cms_menulocationassignment WHERE jsonb_array_length(draft_menus)>4 OR jsonb_array_length(published_menus)>4) THEN RAISE EXCEPTION 'Reduce multi-menu assignments before rollback'; END IF; END $$;",
        ),
    ]
