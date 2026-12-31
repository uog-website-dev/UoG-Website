"""Tamper-evident audit history, module enablement and read access."""
import pytest
from django.core.management import call_command
from django.db import connection
from django.contrib.auth import get_user_model

from apps.audit.models import AuditEvent
from apps.audit.writer import record_event
from apps.authorization.models import AuthorizationAuditEvent, Role, UserRoleAssignment
from apps.organizations.models import OrganizationType, OrganizationUnit
from apps.sites.models import Module, SiteModule
from apps.sites.services.templates import provision_site

pytestmark = pytest.mark.django_db
User = get_user_model()


def _chain():
    with connection.cursor() as cursor:
        cursor.execute("SELECT ok, checked, broken_id FROM audit_verify_chain()")
        return cursor.fetchone()


def test_each_event_is_sealed_to_the_previous_event():
    first = record_event(action="EXAMPLE_CREATED", entity_type="example.record", entity_id="1", after={"site_id": 9, "name": "One"}, changed_fields=["name"])
    second = record_event(action="EXAMPLE_UPDATED", entity_type="example.record", entity_id="1", before={"name": "One"}, after={"site_id": 9, "name": "Two"}, changed_fields=["name"])
    earlier = AuditEvent.objects.get(pk=first)
    later = AuditEvent.objects.get(pk=second)
    assert earlier.site_id == 9
    assert len(earlier.entry_hash) == 64
    assert later.prev_hash == earlier.entry_hash
    ok, checked, broken = _chain()
    assert ok and checked >= 2 and broken is None


def test_a_changed_snapshot_breaks_the_chain():
    event_id = record_event(action="EXAMPLE_CREATED", entity_type="example.record", entity_id="2", after={"name": "Original"}, changed_fields=["name"])
    with connection.cursor() as cursor:
        cursor.execute("ALTER TABLE audit_auditevent DISABLE TRIGGER audit_append_only")
        cursor.execute("UPDATE audit_auditevent SET after = %s::jsonb WHERE id = %s", ['{"name": "Changed"}', event_id])
        cursor.execute("ALTER TABLE audit_auditevent ENABLE TRIGGER audit_append_only")
    ok, _checked, broken = _chain()
    assert ok is False
    assert broken == event_id


def test_access_decisions_are_sealed():
    call_command("seed_rbac", verbosity=0)
    user = User.objects.create(username="audit-actor")
    AuthorizationAuditEvent.objects.create(actor=user, action="PERMISSION_CHECKED", outcome="DENY", permission_code="audit.logs.view")
    row = AuthorizationAuditEvent.objects.latest("id")
    assert len(row.entry_hash) == 64
    with connection.cursor() as cursor:
        cursor.execute("SELECT ok FROM authorization_audit_verify_chain()")
        assert cursor.fetchone()[0] is True


def test_new_sites_receive_the_audit_module():
    university, _ = OrganizationType.objects.get_or_create(code="UNIVERSITY", defaults={"name": "University"})
    owner = OrganizationUnit.objects.create(code="AUDIT-ORG", name="Audit Org", organization_type=university)
    site = provision_site(organization_unit=owner, code="AUDIT-SITE", name="Audit Site")
    module = Module.objects.get(code="AUDIT")
    assert module.status == "IMPLEMENTED" and module.is_enabled is True
    assert SiteModule.objects.get(site=site, module=module).is_enabled is True


def test_platform_administrator_can_read_and_export_history(client, oidc):
    call_command("seed_rbac", verbosity=0)
    client.get("/api/me/", **oidc.header())
    client.defaults.update(oidc.header())
    user = User.objects.get(username="devuser")
    UserRoleAssignment.objects.create(user=user, role=Role.objects.get(code="platform-administrator"), scope=UserRoleAssignment.Scope.PLATFORM)
    record_event(action="EXAMPLE_CREATED", entity_type="example.record", entity_id="3", after={"name": "Listed"}, changed_fields=["name"])
    listing = client.get("/api/v1/audit/events/")
    assert listing.status_code == 200, listing.content
    assert listing.json()["count"] >= 1
    integrity = client.get("/api/v1/audit/integrity/")
    assert integrity.status_code == 200
    assert integrity.json()["ok"] is True
    exported = client.get("/api/v1/audit/export/")
    assert exported.status_code == 200
    assert exported["Content-Type"].startswith("text/csv")
    assert AuditEvent.objects.filter(action="AUDIT_EXPORTED").exists()


def test_site_administrator_reads_only_that_site(client, oidc):
    call_command("seed_rbac", verbosity=0)
    university, _ = OrganizationType.objects.get_or_create(code="UNIVERSITY", defaults={"name": "University"})
    owner = OrganizationUnit.objects.create(code="AUDIT-SITE-ORG", name="Site Org", organization_type=university)
    site = provision_site(organization_unit=owner, code="AUDIT-READ", name="Audit Read")
    other = provision_site(organization_unit=owner, code="AUDIT-OTHER", name="Audit Other")
    client.get("/api/me/", **oidc.header())
    client.defaults.update(oidc.header())
    user = User.objects.get(username="devuser")
    UserRoleAssignment.objects.create(
        user=user, role=Role.objects.get(code="site-administrator"), scope=UserRoleAssignment.Scope.SITE,
        organization=owner, site=site,
    )
    record_event(action="EXAMPLE_CREATED", entity_type="example.record", entity_id="mine", after={"site_id": site.pk}, changed_fields=["name"])
    record_event(action="EXAMPLE_CREATED", entity_type="example.record", entity_id="theirs", after={"site_id": other.pk}, changed_fields=["name"])
    listing = client.get(f"/api/v1/sites/{site.pk}/audit/events/")
    assert listing.status_code == 200, listing.content
    ids = {row["entity_id"] for row in listing.json()["results"]}
    assert "mine" in ids
    assert "theirs" not in ids
    mine = next(row for row in listing.json()["results"] if row["entity_id"] == "mine")
    assert mine["site_name"] == "Audit Read"
    denied = client.get(f"/api/v1/sites/{other.pk}/audit/events/")
    assert denied.status_code == 403
    assert client.get("/api/v1/audit/integrity/").status_code == 403
    assert client.get("/api/v1/audit/events/").status_code == 403
    assert client.get(f"/api/v1/sites/{other.pk}/audit/export/").status_code == 403
    for tenant in (site, other):
        AuthorizationAuditEvent.objects.create(actor=user, site_id=str(tenant.pk), action="TEST_SCOPE",
                                               outcome="DENY", subject_user_id=str(user.pk))
    path = f"/api/v1/sites/{site.pk}/audit/"
    decisions = client.get(path + "access/", {"action": "TEST_SCOPE"}).json()
    assert [row["site_id"] for row in decisions["results"]] == [str(site.pk)]
    assert [row["site_name"] for row in decisions["results"]] == ["Audit Read"]
    legacy = client.get("/api/v1/authorization/audit/")
    assert legacy.status_code == 200
    assert all(row["site_id"] == str(site.pk) for row in legacy.json()["results"])
    assert client.get(path + "export/", {"kind": "access"}).status_code == 200
    assert AuditEvent.objects.filter(action="AUDIT_EXPORTED", site_id=site.pk).exists()
    SiteModule.objects.filter(site=site, module__code="AUDIT").update(is_enabled=False)
    for route in ("events/", "access/", "export/"):
        assert client.get(path + route).status_code == 404


def test_nested_secrets_redacted_before_sealing():
    details = {"nested": [{"apiKey": "dont-store", "access_key": "dont-store", "pin": "1234", "safe": "ok"}]}
    pk = record_event(action="KEY_CREATED", entity_type="example", entity_id="1", after=details)
    decision = AuthorizationAuditEvent.objects.create(action="TEST", outcome="DENY", details=details)
    decision.refresh_from_db()
    for data in (AuditEvent.objects.get(pk=pk).after, decision.details):
        assert data["nested"][0] == {"apiKey": "[REDACTED]", "access_key": "[REDACTED]", "pin": "[REDACTED]", "safe": "ok"}
    from apps.audit.query import integrity_report
    assert integrity_report()["ok"]


def test_filters_exports_and_sensitive_response_headers(client, oidc):
    import csv
    import io
    from uuid import uuid4

    call_command("seed_rbac", verbosity=0)
    client.defaults.update(oidc.header())
    client.get("/api/me/")
    user = User.objects.get(username="devuser")
    UserRoleAssignment.objects.create(user=user, role=Role.objects.get(code="platform-administrator"),
                                      scope=UserRoleAssignment.Scope.PLATFORM)
    request_id = uuid4()
    row = AuthorizationAuditEvent.objects.create(actor=user, action="DECISION", outcome="DENY",
                                                request_id=request_id, resource_id="  =1+2", details={"safe": "private"})
    root = "/api/v1/audit/"
    day = row.created_at.date().isoformat()
    filters = {"from": day, "to": day, "request_id": str(request_id), "outcome": "DENY", "actor": str(user.pk)}
    response = client.get(root+"access/", filters)
    assert "no-store" in response["Cache-Control"]
    assert response.json()["count"] == 1
    assert client.get(root+"access/", {**filters, "outcome": "ALLOW"}).json()["count"] == 0
    for params in ({"from": "2026-02-31"}, {"from": "2026-04-02", "to": "2026-04-01"},
                   {"actor": "bad"}, {"outcome": "invalid"}, {"request_id": "invalid"}):
        assert client.get(root+"access/", params).status_code == 400
    exported = client.get(root+"export/", {**filters, "kind": "access"})
    assert "no-store" in exported["Cache-Control"]
    rows = list(csv.DictReader(io.StringIO(exported.content.decode())))
    assert len(rows) == 1 and rows[0]["resource_id"] == "'  =1+2"
    assert "details" not in rows[0]
    assert client.get(root+"export/", {"kind": "unknown"}).status_code == 400


def test_denied_permission_keeps_the_target_site():
    from apps.authorization.services import permission_granted

    user = User.objects.create_user(username="denied-site-access")
    assert not permission_granted(user, "audit.logs.view", site_id=37)
    decision = AuthorizationAuditEvent.objects.get(actor=user, action="PERMISSION_CHECK")
    assert decision.site_id == "37"
    assert decision.outcome == "DENY"
