"""Add Video Showcase (campus footage) widget and inventory its poster image."""
from importlib import import_module
from pathlib import Path

from django.db import migrations

previous = import_module("apps.cms.migrations.0097_collapsible_faq_widgets")
old_schema = Path(__file__).with_name("0097_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
new_schema = Path(__file__).with_name("0098_layout_schema.json").read_text(encoding="utf-8").replace("'", "''")
SQL = previous.SQL.replace(old_schema, new_schema)
assert SQL != previous.SQL

# Rebuild the media inventory function from the 0089/0090 lineage and add video_showcase posters.
base_media = import_module("apps.cms.migrations.0089_features_showcase").new_media
media_after_cards = base_media.replace(
    "  ELSIF node->>'type' IN ('image_slider','image_grid','people','features') THEN",
    """  END IF;
  IF node->>'type' IN ('people','features') THEN
   result:=result||jsonb_build_array(jsonb_build_object(
     'id',node->>'id','type','visual_media_items',
     'items',jsonb_path_query_array(props, '$.items[*] ? (exists(@.asset_id))')));
  ELSIF node->>'type' IN ('image_slider','image_grid') THEN""",
)
assert media_after_cards != base_media
new_media = media_after_cards.replace(
    "IF node->>'type' IN ('image','hero_image') OR (node->>'type'='features' AND props ? 'asset_id') THEN",
    "IF node->>'type' IN ('image','hero_image','video_showcase') OR (node->>'type'='features' AND props ? 'asset_id') THEN",
)
assert new_media != media_after_cards


class Migration(migrations.Migration):
    dependencies = [("cms", "0097_collapsible_faq_widgets")]
    operations = [
        migrations.RunSQL(SQL, previous.SQL),
        migrations.RunSQL(new_media, media_after_cards),
    ]
