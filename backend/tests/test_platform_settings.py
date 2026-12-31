"""Platform settings hide secrets and apply sign-in rules only for platform administrators."""
import pytest
from django.core.management import call_command

from apps.cms.assistant_keys import decrypt_key
from apps.cms.tests.test_assistant import _login
from apps.core.models import PlatformConfiguration

pytestmark = pytest.mark.django_db

URL = "/api/v1/platform/settings/"


def _admin(client, oidc):
    return _login(client, oidc, username="platform-settings-admin", role="platform-administrator")


def test_only_platform_administrators_read_settings(client, oidc):
    call_command("seed_rbac", verbosity=0)
    client.defaults.update(oidc.header(preferred_username="settings-reader", email="settings-reader@uog.edu.et"))
    assert client.get("/api/me/").status_code == 200
    assert client.get(URL).status_code == 403


def test_settings_hide_secrets_and_apply_sign_in(client, oidc, monkeypatch):
    _admin(client, oidc)
    applied = {}

    def fake_apply(config, *, smtp_password="", microsoft_secret=""):
        applied["attempts"] = config.login_max_attempts
        applied["smtp"] = smtp_password
        applied["microsoft"] = microsoft_secret

    monkeypatch.setattr("apps.core.platform_settings.apply_sign_in", fake_apply)
    empty = client.get(URL)
    assert empty.status_code == 200
    assert empty.json()["smtp_password_set"] is False
    assert "smtp_password" not in empty.json()
    assert empty.json()["microsoft_redirect_uri"].endswith("/broker/microsoft/endpoint")

    saved = client.put(
        URL,
        {
            "mail_from_address": "noreply@uog.edu.et",
            "smtp_host": "smtp.uog.edu.et",
            "smtp_password": "mail-secret",
            "login_max_attempts": 4,
            "login_lockout_minutes": 20,
            "session_idle_minutes": 45,
        },
        content_type="application/json",
    )
    assert saved.status_code == 200, saved.content
    body = saved.json()
    assert body["smtp_password_set"] is True
    assert "mail-secret" not in saved.content.decode()
    assert body["login_max_attempts"] == 4
    assert applied["smtp"] == "mail-secret"
    row = PlatformConfiguration.objects.get(pk=1)
    assert decrypt_key(row.smtp_password) == "mail-secret"

    kept = client.put(URL, {"smtp_host": "smtp.uog.edu.et", "smtp_password": ""}, content_type="application/json")
    assert kept.status_code == 200
    row.refresh_from_db()
    assert decrypt_key(row.smtp_password) == "mail-secret"


def test_microsoft_login_requires_university_tenant(client, oidc, monkeypatch):
    _admin(client, oidc)
    monkeypatch.setattr("apps.core.platform_settings.apply_sign_in", lambda *args, **kwargs: None)
    refused = client.put(
        URL,
        {
            "microsoft_login_enabled": True,
            "microsoft_tenant_id": "common",
            "microsoft_client_id": "app-id",
            "microsoft_client_secret": "app-secret",
            "microsoft_allowed_domain": "uog.edu.et",
        },
        content_type="application/json",
    )
    assert refused.status_code == 400
    assert PlatformConfiguration.objects.filter(microsoft_login_enabled=True).count() == 0


def test_failed_identity_apply_does_not_save(client, oidc, monkeypatch):
    _admin(client, oidc)

    def fail(*args, **kwargs):
        from apps.core.platform_identity import IdentitySettingsUnavailable
        raise IdentitySettingsUnavailable()

    monkeypatch.setattr("apps.core.platform_settings.apply_sign_in", fail)
    response = client.put(URL, {"require_tfa": True}, content_type="application/json")
    assert response.status_code == 503
    assert PlatformConfiguration.objects.filter(require_tfa=True).count() == 0
