"""Keep MEDIA implemented and drop unused planned registry rows."""
from django.db import migrations

FORWARD = r"""
-- Redefine the guard first so PLANNED rows may be deleted. Deleting through
-- the guard avoids ALTER TABLE ... DISABLE TRIGGER, which PostgreSQL refuses
-- once the UPDATE below has queued deferred foreign-key trigger events in this
-- transaction ("cannot ALTER TABLE because it has pending trigger events").
CREATE OR REPLACE FUNCTION sites_enforce_module() RETURNS trigger LANGUAGE plpgsql VOLATILE AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.status IS DISTINCT FROM 'PLANNED' THEN
            RAISE EXCEPTION 'Modules cannot be deleted. Deprecate them instead.'
                USING ERRCODE = '23514', CONSTRAINT = 'module_no_delete';
        END IF;
        RETURN OLD;
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.code IS DISTINCT FROM OLD.code THEN
        RAISE EXCEPTION 'Module codes cannot be changed.'
            USING ERRCODE = '23514', CONSTRAINT = 'module_immutable_code';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND NOT (
        (OLD.status = 'PLANNED' AND NEW.status IN ('IMPLEMENTED', 'DEPRECATED'))
        OR (OLD.status = 'IMPLEMENTED' AND NEW.status = 'DEPRECATED')
        OR (OLD.status = 'DEPRECATED' AND NEW.status = 'IMPLEMENTED')
    ) THEN
        RAISE EXCEPTION 'That module status change is not allowed.'
            USING ERRCODE = '23514', CONSTRAINT = 'module_status_transition';
    END IF;
    IF NEW.status = 'IMPLEMENTED' AND NOT EXISTS (
        SELECT 1 FROM sites_module_implementation WHERE code = NEW.code
    ) THEN
        RAISE EXCEPTION 'This capability is not implemented.'
            USING ERRCODE = '23514', CONSTRAINT = 'module_requires_shipped_capability';
    END IF;
    IF NEW.is_enabled AND NEW.status IS DISTINCT FROM 'IMPLEMENTED' THEN
        RAISE EXCEPTION 'Only an implemented module can be enabled.'
            USING ERRCODE = '23514', CONSTRAINT = 'module_enabled_requires_implemented';
    END IF;
    PERFORM sites_validate_module_schema(NEW.configuration_schema);
    RETURN NEW;
END;
$$;

INSERT INTO sites_module_implementation(code) VALUES ('MEDIA') ON CONFLICT DO NOTHING;
UPDATE sites_module
   SET status = 'IMPLEMENTED',
       description = 'Site-owned asset metadata and Page revision placement references. Object upload and public delivery remain separate capabilities.',
       updated_at = NOW()
 WHERE code = 'MEDIA'
   AND status = 'PLANNED';

DELETE FROM sites_moduledependency
 WHERE module_id IN (SELECT id FROM sites_module WHERE status = 'PLANNED')
    OR requires_id IN (SELECT id FROM sites_module WHERE status = 'PLANNED');
DELETE FROM sites_module WHERE status = 'PLANNED';
"""

REVERSE = r"""
CREATE OR REPLACE FUNCTION sites_enforce_module() RETURNS trigger LANGUAGE plpgsql VOLATILE AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Modules cannot be deleted. Deprecate them instead.'
            USING ERRCODE = '23514', CONSTRAINT = 'module_no_delete';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.code IS DISTINCT FROM OLD.code THEN
        RAISE EXCEPTION 'Module codes cannot be changed.'
            USING ERRCODE = '23514', CONSTRAINT = 'module_immutable_code';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND NOT (
        (OLD.status = 'PLANNED' AND NEW.status IN ('IMPLEMENTED', 'DEPRECATED'))
        OR (OLD.status = 'IMPLEMENTED' AND NEW.status = 'DEPRECATED')
        OR (OLD.status = 'DEPRECATED' AND NEW.status = 'IMPLEMENTED')
    ) THEN
        RAISE EXCEPTION 'That module status change is not allowed.'
            USING ERRCODE = '23514', CONSTRAINT = 'module_status_transition';
    END IF;
    IF NEW.status = 'IMPLEMENTED' AND NOT EXISTS (
        SELECT 1 FROM sites_module_implementation WHERE code = NEW.code
    ) THEN
        RAISE EXCEPTION 'This capability is not implemented.'
            USING ERRCODE = '23514', CONSTRAINT = 'module_requires_shipped_capability';
    END IF;
    IF NEW.is_enabled AND NEW.status IS DISTINCT FROM 'IMPLEMENTED' THEN
        RAISE EXCEPTION 'Only an implemented module can be enabled.'
            USING ERRCODE = '23514', CONSTRAINT = 'module_enabled_requires_implemented';
    END IF;
    PERFORM sites_validate_module_schema(NEW.configuration_schema);
    RETURN NEW;
END;
$$;

INSERT INTO sites_module (code, name, description, status, is_enabled, configuration_schema, created_at, updated_at)
VALUES
    ('CMS', 'Content management', 'Registered content capability. It is not implemented and cannot be enabled for a Site.', 'PLANNED', FALSE, '{"schema_version":1,"properties":[]}'::jsonb, NOW(), NOW()),
    ('ACADEMICS', 'Academics', 'Registered academic capability. It is not implemented and cannot be enabled for a Site.', 'PLANNED', FALSE, '{"schema_version":1,"properties":[]}'::jsonb, NOW(), NOW()),
    ('NEWS_ANNOUNCEMENTS', 'News and announcements', 'Registered news capability. It is not implemented and cannot be enabled for a Site.', 'PLANNED', FALSE, '{"schema_version":1,"properties":[]}'::jsonb, NOW(), NOW()),
    ('SEARCH', 'Search', 'Registered search capability. It is not implemented and cannot be enabled for a Site.', 'PLANNED', FALSE, '{"schema_version":1,"properties":[]}'::jsonb, NOW(), NOW()),
    ('ANALYTICS', 'Analytics', 'Registered analytics capability. It is not implemented and cannot be enabled for a Site.', 'PLANNED', FALSE, '{"schema_version":1,"properties":[]}'::jsonb, NOW(), NOW())
ON CONFLICT (code) DO NOTHING;
"""


class Migration(migrations.Migration):
    dependencies = [
        ("sites", "0040_header_underline_decorator"),
        ("media", "0002_integrity"),
    ]
    operations = [migrations.RunSQL(FORWARD, reverse_sql=REVERSE)]
