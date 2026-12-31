"""Apply sign-in security and Microsoft 365 login to the Keycloak realm."""
from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request

from django.conf import settings
from rest_framework.exceptions import APIException, ValidationError


class IdentitySettingsUnavailable(APIException):
    status_code = 503
    default_detail = "Sign-in settings could not be applied. The identity service is unavailable."


def _secret() -> str:
    secret = getattr(settings, "PLATFORM_SETTINGS_SECRET", "") or ""
    if not secret:
        raise ValidationError({"non_field_errors": ["Sign-in settings cannot be applied until the identity settings service is configured."]})
    return secret


def _realm_name() -> str:
    return settings.OIDC_ISSUER.rstrip("/").split("/")[-1]


def _token() -> str:
    base = settings.ACCOUNT_PROVISIONING_URL.rstrip("/")
    form = urllib.parse.urlencode({
        "grant_type": "client_credentials",
        "client_id": "platform-settings",
        "client_secret": _secret(),
    }).encode()
    try:
        request = urllib.request.Request(f"{base}/realms/{_realm_name()}/protocol/openid-connect/token", data=form)
        with urllib.request.urlopen(request, timeout=10) as response:
            return json.load(response)["access_token"]
    except Exception as exc:
        raise IdentitySettingsUnavailable() from exc


def _call(token: str, method: str, path: str, body=None):
    base = settings.ACCOUNT_PROVISIONING_URL.rstrip("/")
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(
        f"{base}/admin/realms/{_realm_name()}{path}",
        data=data,
        method=method,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            raw = response.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return None
        raise IdentitySettingsUnavailable() from exc
    except Exception as exc:
        raise IdentitySettingsUnavailable() from exc


def microsoft_redirect_uri() -> str:
    public = (getattr(settings, "KEYCLOAK_PUBLIC_URL", "") or "").rstrip("/")
    if not public:
        public = settings.OIDC_ISSUER.rstrip("/").rsplit("/realms/", 1)[0]
    return f"{public}/realms/{_realm_name()}/broker/microsoft/endpoint"


def apply_sign_in(config, *, smtp_password: str = "", microsoft_secret: str = "") -> None:
    """Push login protection, session, two-factor, mail, and Microsoft login to Keycloak."""
    token = _token()
    realm = _call(token, "GET", "")
    if not isinstance(realm, dict):
        raise IdentitySettingsUnavailable()
    realm["bruteForceProtected"] = True
    realm["permanentLockout"] = False
    realm["failureFactor"] = int(config.login_max_attempts)
    realm["maxFailureWaitSeconds"] = int(config.login_lockout_minutes) * 60
    realm["waitIncrementSeconds"] = int(config.login_lockout_minutes) * 60
    realm["ssoSessionIdleTimeout"] = int(config.session_idle_minutes) * 60
    realm["resetPasswordAllowed"] = bool(config.password_reset_enabled)
    if config.smtp_host and config.mail_from_address:
        smtp = {
            "host": config.smtp_host,
            "port": str(config.smtp_port),
            "from": config.mail_from_address,
            "fromDisplayName": config.mail_from_name or "",
            "replyTo": config.mail_reply_to or "",
            "auth": "true" if config.smtp_username else "false",
            "user": config.smtp_username or "",
            "starttls": "true" if config.smtp_use_tls else "false",
            "ssl": "true" if config.smtp_use_ssl else "false",
        }
        if smtp_password:
            smtp["password"] = smtp_password
        realm["smtpServer"] = smtp
    _call(token, "PUT", "", realm)
    _apply_otp(token, config.require_tfa)
    _apply_microsoft(token, config, microsoft_secret)


def _set_requirement(token: str, flow: str, display_name: str, requirement: str) -> None:
    path = f"/authentication/flows/{urllib.parse.quote(flow)}/executions"
    executions = _call(token, "GET", path) or []
    match = next((item for item in executions if item.get("displayName") == display_name), None)
    if match is None:
        raise IdentitySettingsUnavailable()
    if match.get("requirement") == requirement:
        return
    match["requirement"] = requirement
    _call(token, "PUT", path, match)


def _apply_otp(token: str, required: bool) -> None:
    requirement = "REQUIRED" if required else "CONDITIONAL"
    _set_requirement(token, "browser", "Browser - Conditional 2FA", requirement)
    _set_requirement(token, "first broker login", "First broker login - Conditional 2FA", requirement)
    action = _call(token, "GET", "/authentication/required-actions/CONFIGURE_TOTP")
    if not isinstance(action, dict):
        raise IdentitySettingsUnavailable()
    action["enabled"] = True
    action["defaultAction"] = bool(required)
    _call(token, "PUT", "/authentication/required-actions/CONFIGURE_TOTP", action)


def _apply_microsoft(token: str, config, secret: str) -> None:
    existing = _call(token, "GET", "/identity-provider/instances/microsoft")
    if not config.microsoft_login_enabled:
        if isinstance(existing, dict):
            existing["enabled"] = False
            _call(token, "PUT", "/identity-provider/instances/microsoft", existing)
        return
    body = {
        "alias": "microsoft",
        "displayName": "University of Gondar Microsoft 365",
        "providerId": "microsoft",
        "enabled": True,
        "trustEmail": True,
        "storeToken": False,
        "addReadTokenRoleOnCreate": False,
        "authenticateByDefault": False,
        "firstBrokerLoginFlowAlias": "first broker login",
        "config": {
            "clientId": config.microsoft_client_id,
            "clientSecret": secret,
            "tenantId": config.microsoft_tenant_id,
            "defaultScope": "openid profile email",
            "syncMode": "IMPORT",
        },
    }
    if isinstance(existing, dict):
        _call(token, "PUT", "/identity-provider/instances/microsoft", body)
    else:
        _call(token, "POST", "/identity-provider/instances", body)
    # Microsoft sign-in may link an existing account. It must not create one.
    path = "/authentication/flows/first%20broker%20login/executions"
    executions = _call(token, "GET", path) or []
    match = next((item for item in executions if item.get("providerId") == "idp-create-user-if-unique"), None)
    if match is None:
        raise IdentitySettingsUnavailable()
    if match.get("requirement") != "DISABLED":
        match["requirement"] = "DISABLED"
        _call(token, "PUT", path, match)
