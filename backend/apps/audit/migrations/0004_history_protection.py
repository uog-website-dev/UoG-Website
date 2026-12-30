"""Redact new snapshots and serialize decision inserts before sequence allocation."""
from importlib import import_module

from django.db import migrations


# Preserve the original recursive implementation, including array order, on rollback.
ORIGINAL = import_module("apps.audit.migrations.0002_common_writer").FORWARD.split(
    "CREATE FUNCTION audit_record_event", 1
)[0].replace("CREATE FUNCTION audit_sanitize", "CREATE OR REPLACE FUNCTION audit_sanitize")

FORWARD = ORIGINAL.replace(
    "private.?key|session)",
    "private.?key|session|api.?key|access.?key|signing.?key|checkout.?url|callback.?url|return.?url|passphrase|(^|_)(otp|pin|cvv)($|_))",
) + """
CREATE FUNCTION authorization_audit_before_statement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(88110022);
    RETURN NULL;
END;
$$;

CREATE TRIGGER authorization_audit_order BEFORE INSERT ON authorization_authorizationauditevent
FOR EACH STATEMENT EXECUTE FUNCTION authorization_audit_before_statement();

CREATE FUNCTION authorization_audit_prepare() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.details := audit_sanitize(NEW.details);
    RETURN NEW;
END;
$$;

-- PostgreSQL orders same-kind triggers alphabetically, prepare runs before seal.
CREATE TRIGGER authorization_audit_prepare BEFORE INSERT ON authorization_authorizationauditevent
FOR EACH ROW EXECUTE FUNCTION authorization_audit_prepare();

CREATE TRIGGER authorization_audit_truncate BEFORE TRUNCATE ON authorization_authorizationauditevent
FOR EACH STATEMENT EXECUTE FUNCTION audit_protect_truncate();
"""

REVERSE = """
DROP TRIGGER authorization_audit_truncate ON authorization_authorizationauditevent;
DROP TRIGGER authorization_audit_prepare ON authorization_authorizationauditevent;
DROP TRIGGER authorization_audit_order ON authorization_authorizationauditevent;
DROP FUNCTION authorization_audit_prepare();
DROP FUNCTION authorization_audit_before_statement();
""" + ORIGINAL


class Migration(migrations.Migration):
    dependencies = [
        ("audit", "0003_tamper_evident_chain"),
        ("authorization", "0004_tamper_evident_audit"),
    ]
    operations = [migrations.RunSQL(FORWARD, reverse_sql=REVERSE)]
