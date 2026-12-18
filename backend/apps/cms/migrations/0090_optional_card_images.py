"""Collect optional card images independently of the Features background."""
from importlib import import_module

from django.db import migrations


previous = import_module("apps.cms.migrations.0089_features_showcase").new_media
updated = previous.replace(
    "  ELSIF node->>'type' IN ('image_slider','image_grid','people','features') THEN",
    """  END IF;
  IF node->>'type' IN ('people','features') THEN
   result:=result||jsonb_build_array(jsonb_build_object(
     'id',node->>'id','type','visual_media_items',
     'items',jsonb_path_query_array(props, '$.items[*] ? (exists(@.asset_id))')));
  ELSIF node->>'type' IN ('image_slider','image_grid') THEN""",
)
assert updated != previous


class Migration(migrations.Migration):
    dependencies = [("cms", "0089_features_showcase")]
    operations = [migrations.RunSQL(updated, previous)]
