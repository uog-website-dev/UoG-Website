from importlib import import_module

from django.db import migrations


PREVIOUS = import_module("apps.sites.migrations.0037_public_theme_presets").FORWARD_SQL
# Validate custom fields before checking the remaining v2 schema with the frozen validator.
MARKER = "    IF config->>'schema_version' = '2' THEN"
CHECK = '''
        IF config->'presentation'->>'theme' = 'custom' THEN
            item := config->'presentation'->'colors';
            IF jsonb_typeof(item) IS DISTINCT FROM 'object'
               OR NOT (item ?& ARRAY['primary','dark','accent','background','text'])
               OR (SELECT count(*) FROM jsonb_object_keys(item)) <> 5
               OR EXISTS (SELECT FROM jsonb_each(item) AS c
                          WHERE jsonb_typeof(c.value) <> 'string'
                          OR (c.value #>> '{}') !~ '^#[0-9A-Fa-f]{6}$') THEN
                RAISE EXCEPTION 'Invalid custom colors' USING ERRCODE = '23514';
            END IF;
            config := jsonb_set(config #- '{presentation,colors}', '{presentation,theme}', to_jsonb('institutional'::text));
        END IF;
'''
FORWARD = PREVIOUS.replace(MARKER, MARKER + CHECK)


def forward(apps, schema_editor):
    schema_editor.execute(FORWARD)


def reverse(apps, schema_editor):
    for model, field in (("Site", "configuration"), ("SiteTemplate", "default_configuration")):
        records = apps.get_model("sites", model).objects.using(schema_editor.connection.alias)
        if records.filter(**{field + "__presentation__theme": "custom"}).exists():
            raise RuntimeError("Select a preset for all custom Sites and templates before rollback.")
    schema_editor.execute(PREVIOUS)


class Migration(migrations.Migration):
    dependencies = [("sites", "0037_public_theme_presets")]
    operations = [migrations.RunPython(forward, reverse)]
