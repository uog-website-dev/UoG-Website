from django.db import migrations, models


def copy_established_year(apps, schema_editor):
    OrganizationUnit = apps.get_model("organizations", "OrganizationUnit")
    for unit in OrganizationUnit.objects.all().iterator():
        raw = (unit.metadata or {}).get("established")
        year = None
        if isinstance(raw, bool):
            year = None
        elif isinstance(raw, int):
            year = raw
        elif isinstance(raw, str) and raw.isdigit():
            year = int(raw)
        if year is not None and 1000 <= year <= 2100:
            OrganizationUnit.objects.filter(pk=unit.pk).update(established_year=year)


AUDIT_FORWARD = """
CREATE OR REPLACE FUNCTION organizations_audit_snapshot(value jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_build_object(
        'id', value->'id', 'code', value->'code', 'name', value->'name',
        'short_name', value->'short_name', 'organization_type_id', value->'organization_type_id',
        'parent_id', value->'parent_id', 'status', value->'status',
        'established_year', value->'established_year',
        'created_at', value->'created_at', 'updated_at', value->'updated_at'
    );
$$;

CREATE OR REPLACE FUNCTION organizations_audit_changes() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous jsonb; current_value jsonb; changed jsonb; fields text[]; event_action text;
BEGIN
    current_value := to_jsonb(NEW);
    IF TG_OP = 'INSERT' THEN
        PERFORM audit_record_event('ORGANIZATION_CREATED', 'organizations.organizationunit', NEW.id::text,
            NULL, organizations_audit_snapshot(current_value),
            '["code", "name", "short_name", "organization_type_id", "parent_id", "description", "established_year", "status", "metadata"]'::jsonb);
        RETURN NEW;
    END IF;
    previous := to_jsonb(OLD);
    SELECT array_agg(key ORDER BY key) INTO fields FROM jsonb_each(current_value) AS entry(key, value)
        WHERE key NOT IN ('created_at', 'updated_at') AND value IS DISTINCT FROM previous->key;
    IF fields IS NULL THEN RETURN NEW; END IF;
    changed := to_jsonb(fields);
    IF fields && ARRAY['code', 'name', 'short_name', 'organization_type_id', 'description', 'established_year', 'metadata'] THEN
        PERFORM audit_record_event('ORGANIZATION_UPDATED', 'organizations.organizationunit', NEW.id::text,
            organizations_audit_snapshot(previous), organizations_audit_snapshot(current_value), changed);
    END IF;
    IF 'parent_id' = ANY(fields) THEN
        PERFORM audit_record_event('ORGANIZATION_MOVED', 'organizations.organizationunit', NEW.id::text,
            organizations_audit_snapshot(previous), organizations_audit_snapshot(current_value), changed);
    END IF;
    IF 'status' = ANY(fields) THEN
        event_action := CASE NEW.status WHEN 'ACTIVE' THEN 'ORGANIZATION_ACTIVATED'
            WHEN 'INACTIVE' THEN 'ORGANIZATION_DEACTIVATED' WHEN 'ARCHIVED' THEN 'ORGANIZATION_ARCHIVED' END;
        PERFORM audit_record_event(event_action, 'organizations.organizationunit', NEW.id::text,
            organizations_audit_snapshot(previous), organizations_audit_snapshot(current_value), changed);
    END IF;
    RETURN NEW;
END;
$$;
"""

AUDIT_REVERSE = """
CREATE OR REPLACE FUNCTION organizations_audit_snapshot(value jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_build_object(
        'id', value->'id', 'code', value->'code', 'name', value->'name',
        'short_name', value->'short_name', 'organization_type_id', value->'organization_type_id',
        'parent_id', value->'parent_id', 'status', value->'status',
        'created_at', value->'created_at', 'updated_at', value->'updated_at'
    );
$$;

CREATE OR REPLACE FUNCTION organizations_audit_changes() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous jsonb; current_value jsonb; changed jsonb; fields text[]; event_action text;
BEGIN
    current_value := to_jsonb(NEW);
    IF TG_OP = 'INSERT' THEN
        PERFORM audit_record_event('ORGANIZATION_CREATED', 'organizations.organizationunit', NEW.id::text,
            NULL, organizations_audit_snapshot(current_value),
            '["code", "name", "short_name", "organization_type_id", "parent_id", "description", "status", "metadata"]'::jsonb);
        RETURN NEW;
    END IF;
    previous := to_jsonb(OLD);
    SELECT array_agg(key ORDER BY key) INTO fields FROM jsonb_each(current_value) AS entry(key, value)
        WHERE key NOT IN ('created_at', 'updated_at') AND value IS DISTINCT FROM previous->key;
    IF fields IS NULL THEN RETURN NEW; END IF;
    changed := to_jsonb(fields);
    IF fields && ARRAY['code', 'name', 'short_name', 'organization_type_id', 'description', 'metadata'] THEN
        PERFORM audit_record_event('ORGANIZATION_UPDATED', 'organizations.organizationunit', NEW.id::text,
            organizations_audit_snapshot(previous), organizations_audit_snapshot(current_value), changed);
    END IF;
    IF 'parent_id' = ANY(fields) THEN
        PERFORM audit_record_event('ORGANIZATION_MOVED', 'organizations.organizationunit', NEW.id::text,
            organizations_audit_snapshot(previous), organizations_audit_snapshot(current_value), changed);
    END IF;
    IF 'status' = ANY(fields) THEN
        event_action := CASE NEW.status WHEN 'ACTIVE' THEN 'ORGANIZATION_ACTIVATED'
            WHEN 'INACTIVE' THEN 'ORGANIZATION_DEACTIVATED' WHEN 'ARCHIVED' THEN 'ORGANIZATION_ARCHIVED' END;
        PERFORM audit_record_event(event_action, 'organizations.organizationunit', NEW.id::text,
            organizations_audit_snapshot(previous), organizations_audit_snapshot(current_value), changed);
    END IF;
    RETURN NEW;
END;
$$;
"""


class Migration(migrations.Migration):
    dependencies = [("organizations", "0006_audit_events")]
    operations = [
        migrations.AddField(
            model_name="organizationunit",
            name="established_year",
            field=models.PositiveSmallIntegerField(blank=True, help_text="Optional four-digit year the unit was established.", null=True, verbose_name="established year"),
        ),
        migrations.AddConstraint(
            model_name="organizationunit",
            constraint=models.CheckConstraint(
                condition=models.Q(("established_year__isnull", True), models.Q(("established_year__gte", 1000), ("established_year__lte", 2100)), _connector="OR"),
                name="organization_unit_established_year_range",
            ),
        ),
        migrations.RunPython(copy_established_year, migrations.RunPython.noop),
        migrations.RunSQL(AUDIT_FORWARD, reverse_sql=AUDIT_REVERSE),
    ]
