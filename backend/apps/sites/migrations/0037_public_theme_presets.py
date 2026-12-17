"""Expand the approved public palette allowlist; preserve existing Site documents."""
from importlib import import_module

from django.db import migrations


# Reuse the frozen validator from the migration that installed it, not runtime code.
PREVIOUS_SQL = import_module("apps.sites.migrations.0020_banner_hero_patterns").VALIDATE_PATTERNS
FORWARD_SQL = PREVIOUS_SQL.replace(
    "('institutional', 'high-contrast')",
    "('institutional', 'blue', 'navy-blue', 'high-contrast')",
)


def forward(apps, schema_editor):
    schema_editor.execute(FORWARD_SQL)


def reverse(apps, schema_editor):
    Site = apps.get_model("sites", "Site")
    Template = apps.get_model("sites", "SiteTemplate")
    alias = schema_editor.connection.alias
    if (Site.objects.using(alias).filter(configuration__presentation__theme__in=["blue", "navy-blue"]).exists()
        or Template.objects.using(alias).filter(default_configuration__presentation__theme__in=["blue", "navy-blue"]).exists()):
        raise RuntimeError("Select Institutional or High Contrast for Sites and templates using Blue/Navy before rollback.")
    schema_editor.execute(PREVIOUS_SQL)


class Migration(migrations.Migration):
    dependencies = [("sites", "0036_course_catalog_resources")]
    operations = [migrations.RunPython(forward, reverse)]
