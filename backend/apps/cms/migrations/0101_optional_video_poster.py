"""Only inventory video posters selected from the Media Library."""
from importlib import import_module

from django.db import migrations

previous = import_module("apps.cms.migrations.0098_video_showcase_widget").new_media
updated = previous.replace(
    "IN ('image','hero_image','video_showcase') OR (node->>'type'='features' AND props ? 'asset_id')",
    "IN ('image','hero_image') OR (node->>'type' IN ('features','video_showcase') AND props ? 'asset_id')",
)
assert updated != previous


class Migration(migrations.Migration):
    dependencies = [("cms", "0100_collapsible_icons")]
    operations = [migrations.RunSQL(updated, previous)]
