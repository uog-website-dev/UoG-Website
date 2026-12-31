"""Seal each audit event to the previous event so a later change can be detected."""
from django.db import migrations, models

FORWARD = r"""
ALTER TABLE audit_auditevent ADD COLUMN IF NOT EXISTS site_id bigint NULL;
ALTER TABLE audit_auditevent ADD COLUMN IF NOT EXISTS prev_hash varchar(64) NOT NULL DEFAULT '';
ALTER TABLE audit_auditevent ADD COLUMN IF NOT EXISTS entry_hash varchar(64) NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS audit_site_time_idx ON audit_auditevent (site_id, timestamp);

CREATE OR REPLACE FUNCTION audit_site_id(event_before jsonb, event_after jsonb) RETURNS bigint
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE raw text;
BEGIN
    raw := NULLIF(current_setting('audit.site_id', true), '');
    IF raw IS NULL AND event_after IS NOT NULL THEN
        raw := COALESCE(NULLIF(event_after->>'site_id', ''), NULLIF(event_after->>'site', ''));
    END IF;
    IF raw IS NULL AND event_before IS NOT NULL THEN
        raw := COALESCE(NULLIF(event_before->>'site_id', ''), NULLIF(event_before->>'site', ''));
    END IF;
    IF raw IS NULL OR raw !~ '^[1-9][0-9]{0,17}$' THEN
        RETURN NULL;
    END IF;
    RETURN raw::bigint;
END;
$$;

CREATE OR REPLACE FUNCTION audit_entry_digest(
    event_id bigint, event_prev text, event_kind text, event_actor text, event_action text,
    event_entity_type text, event_entity_id text, event_timestamp timestamptz, event_request uuid,
    event_ip inet, event_site bigint, event_before jsonb, event_after jsonb, event_changed jsonb
) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT encode(sha256(convert_to(concat_ws(chr(31),
        event_id::text,
        COALESCE(event_prev, ''),
        COALESCE(event_kind, ''),
        COALESCE(event_actor, ''),
        COALESCE(event_action, ''),
        COALESCE(event_entity_type, ''),
        COALESCE(event_entity_id, ''),
        COALESCE(to_char(event_timestamp AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), ''),
        COALESCE(event_request::text, ''),
        COALESCE(event_ip::text, ''),
        COALESCE(event_site::text, ''),
        COALESCE(event_before::text, ''),
        COALESCE(event_after::text, ''),
        COALESCE(event_changed::text, '')
    ), 'UTF8')), 'hex');
$$;

CREATE OR REPLACE FUNCTION audit_record_event(
    event_action text, event_entity_type text, event_entity_id text,
    event_before jsonb, event_after jsonb, event_changed_fields jsonb
) RETURNS bigint LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    event_id bigint;
    kind text;
    identity text;
    stamped timestamptz;
    previous text;
    digest text;
    site bigint;
    clean_before jsonb;
    clean_after jsonb;
    clean_fields jsonb;
BEGIN
    IF event_action IS NULL OR event_action !~ '^[A-Z][A-Z0-9_]{0,99}$'
       OR event_entity_type IS NULL OR event_entity_type !~ '^[a-z][a-z0-9_.]{0,99}$'
       OR event_entity_id IS NULL OR btrim(event_entity_id) = ''
       OR jsonb_typeof(event_changed_fields) IS DISTINCT FROM 'array'
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(event_changed_fields) AS e(value) WHERE jsonb_typeof(value) <> 'string')
       OR (event_before IS NOT NULL AND jsonb_typeof(event_before) NOT IN ('object', 'null'))
       OR (event_after IS NOT NULL AND jsonb_typeof(event_after) NOT IN ('object', 'null'))
       OR octet_length(COALESCE(event_before::text, '') || COALESCE(event_after::text, '') || event_changed_fields::text) > 65536
    THEN
        RAISE EXCEPTION 'Invalid audit event contract.';
    END IF;
    kind := COALESCE(NULLIF(current_setting('audit.actor_kind', true), ''), 'SYSTEM');
    identity := COALESCE(NULLIF(current_setting('audit.actor_id', true), ''), 'system');
    clean_before := audit_sanitize(event_before);
    clean_after := audit_sanitize(event_after);
    clean_fields := audit_sanitize(event_changed_fields);
    site := audit_site_id(clean_before, clean_after);
    PERFORM pg_advisory_xact_lock(88110021);
    SELECT audit_auditevent.entry_hash INTO previous FROM audit_auditevent ORDER BY id DESC LIMIT 1;
    IF previous IS NULL OR previous = '' THEN
        previous := repeat('0', 64);
    END IF;
    event_id := nextval(pg_get_serial_sequence('audit_auditevent', 'id'));
    stamped := clock_timestamp();
    digest := audit_entry_digest(
        event_id, previous, kind, identity, event_action, event_entity_type, event_entity_id,
        stamped, NULLIF(current_setting('audit.request_id', true), '')::uuid,
        NULLIF(current_setting('audit.ip', true), '')::inet, site, clean_before, clean_after, clean_fields
    );
    INSERT INTO audit_auditevent (
        id, actor_kind, actor_id, action, entity_type, entity_id, timestamp,
        request_id, ip, site_id, before, after, changed_fields, prev_hash, entry_hash
    ) VALUES (
        event_id, kind, identity, event_action, event_entity_type, event_entity_id, stamped,
        NULLIF(current_setting('audit.request_id', true), '')::uuid,
        NULLIF(current_setting('audit.ip', true), '')::inet,
        site, clean_before, clean_after, clean_fields, previous, digest
    );
    RETURN event_id;
EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Audit persistence is unavailable.'
        USING ERRCODE = 'P0001', CONSTRAINT = 'audit_write_failed';
END;
$$;

CREATE OR REPLACE FUNCTION audit_verify_chain() RETURNS TABLE(ok boolean, checked bigint, broken_id bigint, detail text)
LANGUAGE plpgsql STABLE AS $$
DECLARE
    row audit_auditevent%ROWTYPE;
    expected_prev text := repeat('0', 64);
    expected_hash text;
    seen bigint := 0;
BEGIN
    FOR row IN SELECT * FROM audit_auditevent ORDER BY id LOOP
        seen := seen + 1;
        expected_hash := audit_entry_digest(
            row.id, row.prev_hash, row.actor_kind, row.actor_id, row.action, row.entity_type, row.entity_id,
            row.timestamp, row.request_id, row.ip, row.site_id, row.before, row.after, row.changed_fields
        );
        IF row.prev_hash IS DISTINCT FROM expected_prev OR row.entry_hash IS DISTINCT FROM expected_hash THEN
            ok := false; checked := seen; broken_id := row.id; detail := 'The audit chain does not match the stored events.';
            RETURN NEXT;
            RETURN;
        END IF;
        expected_prev := row.entry_hash;
    END LOOP;
    ok := true; checked := seen; broken_id := NULL; detail := 'The audit chain is intact.';
    RETURN NEXT;
END;
$$;

DROP TRIGGER IF EXISTS audit_append_only ON audit_auditevent;
UPDATE audit_auditevent SET site_id = audit_site_id(before, after) WHERE site_id IS NULL;
DO $$
DECLARE
    row audit_auditevent%ROWTYPE;
    previous text := repeat('0', 64);
    digest text;
BEGIN
    FOR row IN SELECT * FROM audit_auditevent ORDER BY id LOOP
        digest := audit_entry_digest(
            row.id, previous, row.actor_kind, row.actor_id, row.action, row.entity_type, row.entity_id,
            row.timestamp, row.request_id, row.ip, row.site_id, row.before, row.after, row.changed_fields
        );
        UPDATE audit_auditevent SET prev_hash = previous, entry_hash = digest WHERE id = row.id;
        previous := digest;
    END LOOP;
END;
$$;
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON audit_auditevent
FOR EACH ROW EXECUTE FUNCTION audit_reject_mutation();
"""

REVERSE = r"""
DROP FUNCTION IF EXISTS audit_verify_chain();
DROP TRIGGER IF EXISTS audit_append_only ON audit_auditevent;
CREATE OR REPLACE FUNCTION audit_record_event(
    event_action text, event_entity_type text, event_entity_id text,
    event_before jsonb, event_after jsonb, event_changed_fields jsonb
) RETURNS bigint LANGUAGE plpgsql VOLATILE AS $$
DECLARE event_id bigint; kind text; identity text;
BEGIN
    IF event_action IS NULL OR event_action !~ '^[A-Z][A-Z0-9_]{0,99}$'
       OR event_entity_type IS NULL OR event_entity_type !~ '^[a-z][a-z0-9_.]{0,99}$'
       OR event_entity_id IS NULL OR btrim(event_entity_id) = ''
       OR jsonb_typeof(event_changed_fields) IS DISTINCT FROM 'array'
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(event_changed_fields) AS e(value) WHERE jsonb_typeof(value) <> 'string')
       OR (event_before IS NOT NULL AND jsonb_typeof(event_before) NOT IN ('object', 'null'))
       OR (event_after IS NOT NULL AND jsonb_typeof(event_after) NOT IN ('object', 'null'))
       OR octet_length(COALESCE(event_before::text, '') || COALESCE(event_after::text, '') || event_changed_fields::text) > 65536
    THEN
        RAISE EXCEPTION 'Invalid audit event contract.';
    END IF;
    kind := COALESCE(NULLIF(current_setting('audit.actor_kind', true), ''), 'SYSTEM');
    identity := COALESCE(NULLIF(current_setting('audit.actor_id', true), ''), 'system');
    INSERT INTO audit_auditevent (
        actor_kind, actor_id, action, entity_type, entity_id, timestamp,
        request_id, ip, before, after, changed_fields
    ) VALUES (
        kind, identity, event_action, event_entity_type, event_entity_id, clock_timestamp(),
        NULLIF(current_setting('audit.request_id', true), '')::uuid,
        NULLIF(current_setting('audit.ip', true), '')::inet,
        audit_sanitize(event_before), audit_sanitize(event_after), audit_sanitize(event_changed_fields)
    ) RETURNING id INTO event_id;
    RETURN event_id;
EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Audit persistence is unavailable.'
        USING ERRCODE = 'P0001', CONSTRAINT = 'audit_write_failed';
END;
$$;
ALTER TABLE audit_auditevent DROP COLUMN IF EXISTS entry_hash;
ALTER TABLE audit_auditevent DROP COLUMN IF EXISTS prev_hash;
ALTER TABLE audit_auditevent DROP COLUMN IF EXISTS site_id;
DROP INDEX IF EXISTS audit_site_time_idx;
DROP FUNCTION IF EXISTS audit_entry_digest(bigint, text, text, text, text, text, text, timestamptz, uuid, inet, bigint, jsonb, jsonb, jsonb);
DROP FUNCTION IF EXISTS audit_site_id(jsonb, jsonb);
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON audit_auditevent
FOR EACH ROW EXECUTE FUNCTION audit_reject_mutation();
"""


class Migration(migrations.Migration):
    dependencies = [("audit", "0002_common_writer")]
    operations = [
        migrations.SeparateDatabaseAndState(
            database_operations=[migrations.RunSQL(FORWARD, reverse_sql=REVERSE)],
            state_operations=[
                migrations.AddField(model_name="auditevent", name="site_id", field=models.BigIntegerField(editable=False, null=True)),
                migrations.AddField(model_name="auditevent", name="prev_hash", field=models.CharField(default="", editable=False, max_length=64)),
                migrations.AddField(model_name="auditevent", name="entry_hash", field=models.CharField(default="", editable=False, max_length=64)),
                migrations.AddIndex(model_name="auditevent", index=models.Index(fields=["site_id", "timestamp"], name="audit_site_time_idx")),
            ],
        ),
    ]
