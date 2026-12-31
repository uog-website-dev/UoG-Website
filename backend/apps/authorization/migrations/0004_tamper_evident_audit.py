"""Seal authorization audit events and reject later changes."""
from django.db import migrations, models

FORWARD = r"""
ALTER TABLE authorization_authorizationauditevent ADD COLUMN IF NOT EXISTS prev_hash varchar(64) NOT NULL DEFAULT '';
ALTER TABLE authorization_authorizationauditevent ADD COLUMN IF NOT EXISTS entry_hash varchar(64) NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION authorization_audit_digest(
    event_id bigint, event_prev text, event_actor bigint, event_action text, event_outcome text,
    event_permission text, event_subject text, event_role text, event_scope text,
    event_organization text, event_site text, event_resource_type text, event_resource_id text,
    event_request uuid, event_details jsonb, event_created timestamptz
) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT encode(sha256(convert_to(concat_ws(chr(31),
        event_id::text, COALESCE(event_prev, ''), COALESCE(event_actor::text, ''),
        COALESCE(event_action, ''), COALESCE(event_outcome, ''), COALESCE(event_permission, ''),
        COALESCE(event_subject, ''), COALESCE(event_role, ''), COALESCE(event_scope, ''),
        COALESCE(event_organization, ''), COALESCE(event_site, ''), COALESCE(event_resource_type, ''),
        COALESCE(event_resource_id, ''), COALESCE(event_request::text, ''),
        COALESCE(event_details::text, ''), COALESCE(to_char(event_created AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), '')
    ), 'UTF8')), 'hex');
$$;

CREATE OR REPLACE FUNCTION authorization_audit_seal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous text;
BEGIN
    PERFORM pg_advisory_xact_lock(88110022);
    SELECT entry_hash INTO previous FROM authorization_authorizationauditevent ORDER BY id DESC LIMIT 1;
    IF previous IS NULL OR previous = '' THEN
        previous := repeat('0', 64);
    END IF;
    NEW.prev_hash := previous;
    NEW.entry_hash := authorization_audit_digest(
        NEW.id, previous, NEW.actor_id, NEW.action, NEW.outcome, NEW.permission_code, NEW.subject_user_id,
        NEW.role_code, NEW.scope, NEW.organization_id, NEW.site_id, NEW.resource_type, NEW.resource_id,
        NEW.request_id, NEW.details, NEW.created_at
    );
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION authorization_audit_reject() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Authorization audit records are append-only.' USING ERRCODE = '23514', CONSTRAINT = 'auth_audit_append_only';
END;
$$;

DO $$
DECLARE
    row authorization_authorizationauditevent%ROWTYPE;
    previous text := repeat('0', 64);
    digest text;
BEGIN
    FOR row IN SELECT * FROM authorization_authorizationauditevent ORDER BY id LOOP
        digest := authorization_audit_digest(
            row.id, previous, row.actor_id, row.action, row.outcome, row.permission_code, row.subject_user_id,
            row.role_code, row.scope, row.organization_id, row.site_id, row.resource_type, row.resource_id,
            row.request_id, row.details, row.created_at
        );
        UPDATE authorization_authorizationauditevent SET prev_hash = previous, entry_hash = digest WHERE id = row.id;
        previous := digest;
    END LOOP;
END;
$$;

DROP TRIGGER IF EXISTS authorization_audit_seal ON authorization_authorizationauditevent;
CREATE TRIGGER authorization_audit_seal BEFORE INSERT ON authorization_authorizationauditevent
FOR EACH ROW EXECUTE FUNCTION authorization_audit_seal();
DROP TRIGGER IF EXISTS authorization_audit_append_only ON authorization_authorizationauditevent;
CREATE TRIGGER authorization_audit_append_only BEFORE UPDATE OR DELETE ON authorization_authorizationauditevent
FOR EACH ROW EXECUTE FUNCTION authorization_audit_reject();

CREATE OR REPLACE FUNCTION authorization_audit_verify_chain() RETURNS TABLE(ok boolean, checked bigint, broken_id bigint, detail text)
LANGUAGE plpgsql STABLE AS $$
DECLARE
    row authorization_authorizationauditevent%ROWTYPE;
    expected_prev text := repeat('0', 64);
    expected_hash text;
    seen bigint := 0;
BEGIN
    FOR row IN SELECT * FROM authorization_authorizationauditevent ORDER BY id LOOP
        seen := seen + 1;
        expected_hash := authorization_audit_digest(
            row.id, row.prev_hash, row.actor_id, row.action, row.outcome, row.permission_code, row.subject_user_id,
            row.role_code, row.scope, row.organization_id, row.site_id, row.resource_type, row.resource_id,
            row.request_id, row.details, row.created_at
        );
        IF row.prev_hash IS DISTINCT FROM expected_prev OR row.entry_hash IS DISTINCT FROM expected_hash THEN
            ok := false; checked := seen; broken_id := row.id; detail := 'The access audit chain does not match the stored events.';
            RETURN NEXT;
            RETURN;
        END IF;
        expected_prev := row.entry_hash;
    END LOOP;
    ok := true; checked := seen; broken_id := NULL; detail := 'The access audit chain is intact.';
    RETURN NEXT;
END;
$$;
"""

REVERSE = r"""
DROP TRIGGER IF EXISTS authorization_audit_append_only ON authorization_authorizationauditevent;
DROP TRIGGER IF EXISTS authorization_audit_seal ON authorization_authorizationauditevent;
DROP FUNCTION IF EXISTS authorization_audit_verify_chain();
DROP FUNCTION IF EXISTS authorization_audit_seal();
DROP FUNCTION IF EXISTS authorization_audit_reject();
DROP FUNCTION IF EXISTS authorization_audit_digest(bigint, text, bigint, text, text, text, text, text, text, text, text, text, text, uuid, jsonb, timestamptz);
ALTER TABLE authorization_authorizationauditevent DROP COLUMN IF EXISTS entry_hash;
ALTER TABLE authorization_authorizationauditevent DROP COLUMN IF EXISTS prev_hash;
"""


class Migration(migrations.Migration):
    dependencies = [("authorization", "0003_plain_permission_text")]
    operations = [
        migrations.SeparateDatabaseAndState(
            database_operations=[migrations.RunSQL(FORWARD, reverse_sql=REVERSE)],
            state_operations=[
                migrations.AddField(model_name="authorizationauditevent", name="prev_hash", field=models.CharField(default="", editable=False, max_length=64)),
                migrations.AddField(model_name="authorizationauditevent", name="entry_hash", field=models.CharField(default="", editable=False, max_length=64)),
            ],
        ),
    ]
