"""Platform-wide UoGPay provider settings.

A platform administrator chooses how UoGPay runs on every Site:

* ``LIVE``    - real online payments with the gateway credentials saved here;
* ``MOCK``    - test mode: online checkout is simulated, every payment and
  receipt is marked as a test and no money moves;
* ``OFFLINE`` - bank transfers only; online checkout is switched off.

Sites cannot turn UoGPay on until these settings are saved. Before the first
save, complete ``UOGPAY_TELEBIRR_*`` environment variables still count as a
live configuration, so existing deployments keep working.

The app secret, private keys and Chapa webhook secret are encrypted at rest
and never returned by any API: responses only say whether each one is set.

Telebirr and Chapa keep their settings in dedicated columns. Every other
gateway (see pay_gateways) declares ``settings_fields`` and is stored in
``PayPlatformConfig.gateway_settings`` as ``{CODE: {field: value}}``, with
secret fields encrypted. Nothing here names those gateways.
"""
from __future__ import annotations

import hashlib
import urllib.parse

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from rest_framework.exceptions import ValidationError

from apps.audit.writer import record_event

from .assistant_keys import decrypt_key, encrypt_key
from .pay_gateways import registry
from .pay_gateways.base import pem
from .pay_models import PayPlatformConfig, PayPlatformMode

# Field -> (environment variable, label). Order is the order shown to administrators.
TELEBIRR_FIELDS = {
    "base_url": ("UOGPAY_TELEBIRR_BASE_URL", "API base URL"),
    "web_checkout_url": ("UOGPAY_TELEBIRR_WEB_CHECKOUT_URL", "Web checkout URL"),
    "fabric_app_id": ("UOGPAY_TELEBIRR_FABRIC_APP_ID", "Fabric app ID"),
    "app_secret": ("UOGPAY_TELEBIRR_APP_SECRET", "App secret"),
    "merchant_app_id": ("UOGPAY_TELEBIRR_MERCHANT_APP_ID", "Merchant app ID"),
    "short_code": ("UOGPAY_TELEBIRR_SHORT_CODE", "Short code"),
    "private_key": ("UOGPAY_TELEBIRR_PRIVATE_KEY", "Merchant private key"),
    "public_key": ("UOGPAY_TELEBIRR_PUBLIC_KEY", "Telebirr public key"),
}
SECRET_FIELDS = ("app_secret", "private_key")
PLAIN_FIELDS = tuple(key for key in TELEBIRR_FIELDS if key not in SECRET_FIELDS)


def _env(name: str, default: str = "") -> str:
    return str((getattr(settings, "UOGPAY", {}) or {}).get(name, default) or "")


def _env_values() -> dict:
    values = {key: _env(env.removeprefix("UOGPAY_")) for key, (env, _label) in TELEBIRR_FIELDS.items()}
    values["sign_padding"] = (_env("TELEBIRR_SIGN_PADDING", "PSS") or "PSS").upper()
    values["callback_origin"] = _env("PUBLIC_CALLBACK_ORIGIN")
    return values


def stored() -> PayPlatformConfig | None:
    return PayPlatformConfig.objects.filter(singleton=1).first()


def _row_values(row: PayPlatformConfig) -> dict:
    return {
        "base_url": row.telebirr_base_url, "web_checkout_url": row.telebirr_web_checkout_url,
        "fabric_app_id": row.telebirr_fabric_app_id, "app_secret": decrypt_key(row.telebirr_app_secret),
        "merchant_app_id": row.telebirr_merchant_app_id, "short_code": row.telebirr_short_code,
        "private_key": decrypt_key(row.telebirr_private_key), "public_key": row.telebirr_public_key,
        "sign_padding": row.telebirr_sign_padding or "PSS", "callback_origin": row.callback_origin,
    }


def effective() -> tuple[str | None, str, dict]:
    """(mode, source, Telebirr values). ``source`` is "platform", "environment" or "none"."""
    row = stored()
    if row is not None:
        return row.mode, "platform", _row_values(row)
    values = _env_values()
    if not missing_live_fields(values):
        return PayPlatformMode.LIVE, "environment", values
    return None, "none", values


def telebirr_values() -> dict:
    return effective()[2]


def mode() -> str | None:
    return effective()[0]


def _chapa_from_row(row: PayPlatformConfig | None) -> dict:
    if row is None:
        return {"private_key": "", "webhook_secret": "", "environment": "TEST", "callback_origin": _env("PUBLIC_CALLBACK_ORIGIN")}
    environment = row.chapa_environment if row.chapa_environment in {"TEST", "LIVE"} else "TEST"
    return {
        "private_key": decrypt_key(row.chapa_private_key),
        "webhook_secret": decrypt_key(row.chapa_webhook_secret),
        "environment": environment,
        "callback_origin": row.callback_origin,
    }


def chapa_values() -> dict:
    return _chapa_from_row(stored())


def chapa_environment() -> str:
    return chapa_values()["environment"]


def chapa_ready(values: dict | None = None) -> bool:
    current = values if values is not None else chapa_values()
    return bool(str(current.get("private_key") or "").strip()) and bool(str(current.get("webhook_secret") or "").strip())


def chapa_webhook_url(values: dict | None = None) -> str:
    origin = str((values or chapa_values()).get("callback_origin") or "").rstrip("/")
    path = callback_path("CHAPA")
    return f"{origin}{path}" if origin else path


def callback_origin() -> str:
    """Public https origin gateways send notifications to (blank: use the request's own host)."""
    row = stored()
    return str((row.callback_origin if row is not None else _env("PUBLIC_CALLBACK_ORIGIN")) or "").rstrip("/")


def callback_path(code: str) -> str:
    return f"/api/v1/uogpay/callbacks/{code.lower()}/"


def callback_url(code: str, request=None) -> str:
    """Absolute notification URL for a gateway. Without a saved origin, the request's host is used."""
    origin = callback_origin()
    path = callback_path(code)
    if origin:
        return f"{origin}{path}"
    return request.build_absolute_uri(path) if request is not None else path


# --------------------------------------------------------------------------- generic gateway settings


def generic_gateways() -> list:
    return [gateway for gateway in registry.gateways() if not gateway.dedicated_settings]


def _generic_from_row(row: PayPlatformConfig | None, gateway) -> dict:
    saved = ((row.gateway_settings or {}) if row is not None else {}).get(gateway.code) or {}
    values = {}
    for item in gateway.settings_fields:
        raw = saved.get(item.key)
        raw = "" if raw is None else str(raw)
        values[item.key] = (decrypt_key(raw) if item.secret else raw) or item.default
    return values


def gateway_values(gateway) -> dict:
    """Effective settings of a generic gateway, secrets decrypted. Server-side use only."""
    return _generic_from_row(stored(), gateway)


def _generic_started(gateway, values: dict) -> bool:
    return any(str(values.get(item.key) or "").strip() for item in gateway.settings_fields if item.kind != "choice")


def missing_live_fields(values: dict) -> list[str]:
    """Labels of the settings a live Telebirr connection still needs."""
    missing = [label for key, (_env_name, label) in TELEBIRR_FIELDS.items() if not str(values.get(key) or "").strip()]
    for key in ("base_url", "web_checkout_url"):
        value = str(values.get(key) or "")
        if value and not value.startswith("https://"):
            missing.append(f"{TELEBIRR_FIELDS[key][1]} must start with https://")
    return missing


def ready() -> bool:
    """True once a platform administrator has chosen how UoGPay runs."""
    current, _source, values = effective()
    if current is None:
        return False
    if current != PayPlatformMode.LIVE:
        return True
    return any(gateway.has_settings() for gateway in registry.gateways())


def _live_missing(current: str | None, values: dict) -> list[str]:
    """What live mode still needs: every gateway's missing settings, until one gateway is complete."""
    if current not in (None, PayPlatformMode.LIVE):
        return []
    if current is None:
        return missing_live_fields(values)
    every = [gateway.missing_in(gateway.settings()) for gateway in registry.gateways()]
    if any(not missing for missing in every):
        return []
    return [label for missing in every for label in missing]


def not_ready_message() -> str:
    return "Set up UoGPay payment settings in Modules → UoGPay settings before enabling UoGPay for a Site."


# --------------------------------------------------------------------------- reading


def public_status() -> dict:
    """What the platform settings screen shows. Never includes secret values."""
    from apps.sites.models import SiteModule

    from .pay_models import PayTransaction

    row = stored()
    current, source, values = effective()
    data = {
        "mode": current, "source": source, "ready": ready(),
        "telebirr": {key: values.get(key, "") for key in PLAIN_FIELDS},
        "app_secret_set": bool(values.get("app_secret")),
        "private_key_set": bool(values.get("private_key")),
        "sign_padding": values.get("sign_padding") or "PSS",
        "callback_origin": values.get("callback_origin") or "",
        "missing": _live_missing(current, values),
        "chapa_private_key_set": bool(chapa_values().get("private_key")),
        "chapa_webhook_secret_set": bool(chapa_values().get("webhook_secret")),
        "chapa_environment": chapa_environment(),
        "chapa_webhook_url": chapa_webhook_url(),
        "gateways": [_describe_gateway(gateway) for gateway in registry.gateways()],
        "updated_at": row.updated_at.isoformat() if row else None,
        "updated_by": (row.updated_by.get_full_name() or row.updated_by.get_username()) if row and row.updated_by_id else "",
        "sites_enabled": SiteModule.objects.filter(module__code="PAYMENTS", is_enabled=True).count(),
        "test_payments": PayTransaction.objects.filter(is_test=True).count(),
    }
    return data


def _describe_gateway(gateway) -> dict:
    values = gateway.settings()
    data = {
        "code": gateway.code, "label": gateway.label, "dedicated": gateway.dedicated_settings,
        "supports_refund": gateway.supports_refund, "ready": not gateway.missing_in(values),
        "missing": gateway.missing_in(values), "test_environment": gateway.uses_test_environment(),
        "webhook_url": callback_url(gateway.code), "fields": [],
    }
    if not gateway.dedicated_settings:
        for item in gateway.settings_fields:
            value = str(values.get(item.key) or "")
            data["fields"].append({**item.describe(), "value": "" if item.secret else value, "set": bool(value)})
    return data


# --------------------------------------------------------------------------- saving


def _clean_url(value: str, field: str, errors: dict) -> str:
    text = (value or "").strip().rstrip("/") if field == "base_url" else (value or "").strip()
    if not text:
        return ""
    parsed = urllib.parse.urlsplit(text)
    if parsed.scheme != "https" or not parsed.netloc or parsed.username or parsed.password:
        errors[field] = ["Enter an https:// address without a username or password."]
    return text[:300]


def _check_private_key(value: str, errors: dict):
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa

    try:
        key = serialization.load_pem_private_key(pem(value, "PRIVATE KEY").encode(), password=None)
    except (ValueError, TypeError):
        errors["private_key"] = ["This is not a valid unencrypted RSA private key (PEM or base64)."]
        return
    if not isinstance(key, rsa.RSAPrivateKey):
        errors["private_key"] = ["Telebirr needs an RSA private key."]


def _check_public_key(value: str, errors: dict):
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa

    try:
        key = serialization.load_pem_public_key(pem(value, "PUBLIC KEY").encode())
    except (ValueError, TypeError):
        errors["public_key"] = ["This is not a valid RSA public key (PEM or base64)."]
        return
    if not isinstance(key, rsa.RSAPublicKey):
        errors["public_key"] = ["Telebirr's key must be an RSA public key."]


def _audit_view(row: PayPlatformConfig | None) -> dict:
    if row is None:
        return {}
    data = {"mode": row.mode, "telebirr_sign_padding": row.telebirr_sign_padding, "callback_origin": row.callback_origin,
            "chapa_environment": row.chapa_environment}
    for key, stored_value in (("chapa_private_key", row.chapa_private_key), ("chapa_webhook_secret", row.chapa_webhook_secret)):
        data[key] = f"set:{hashlib.sha256(stored_value.encode()).hexdigest()[:8]}" if stored_value else ""
    for key in PLAIN_FIELDS:
        data[f"telebirr_{key}"] = getattr(row, f"telebirr_{key}") if key != "public_key" else ("set" if row.telebirr_public_key else "")
    # Secrets are recorded only as a fingerprint of the stored ciphertext, never their value.
    for key in SECRET_FIELDS:
        stored_value = getattr(row, f"telebirr_{key}")
        data[f"telebirr_{key}"] = _fingerprint(stored_value)
    for gateway in generic_gateways():
        saved = (row.gateway_settings or {}).get(gateway.code) or {}
        for item in gateway.settings_fields:
            value = str(saved.get(item.key) or "")
            data[f"{gateway.code.lower()}_{item.key}"] = _fingerprint(value) if item.secret or item.kind == "textarea" else value
    return data


def _fingerprint(stored_value: str) -> str:
    return f"set:{hashlib.sha256(stored_value.encode()).hexdigest()[:8]}" if stored_value else ""


def save(data: dict, *, actor) -> PayPlatformConfig:
    """Validate and save the platform settings. Blank secrets keep the stored value."""
    new_mode = str(data.get("mode") or "")
    if new_mode not in PayPlatformMode.values:
        raise ValidationError({"mode": ["Choose Live, Test mode or Bank transfers only."]})
    errors: dict = {}
    with transaction.atomic():
        row = PayPlatformConfig.objects.select_for_update().filter(singleton=1).first()
        expected = data.get("expected_updated_at")
        if row is not None and expected and expected != row.updated_at.isoformat():
            raise ValidationError({"non_field_errors": ["These settings were changed by someone else. Reload and try again."]})
        before = _audit_view(row)
        current = _row_values(row) if row else {key: "" for key in TELEBIRR_FIELDS} | {"sign_padding": "PSS", "callback_origin": ""}
        chapa = _chapa_from_row(row)

        values = dict(current)
        for key in PLAIN_FIELDS:
            if key in data:
                values[key] = str(data.get(key) or "").strip()
        for key in ("base_url", "web_checkout_url"):
            values[key] = _clean_url(values[key], key, errors)
        for key in ("fabric_app_id", "merchant_app_id"):
            values[key] = values[key][:200]
        values["short_code"] = values["short_code"][:64]
        replaced: set[str] = set()
        for key in SECRET_FIELDS:
            supplied = str(data.get(key) or "").strip()
            if supplied:
                values[key] = supplied
                replaced.add(key)
            elif data.get(f"clear_{key}"):
                values[key] = ""
                replaced.add(key)
        padding = str(data.get("sign_padding") or values.get("sign_padding") or "PSS").upper()
        if padding not in {"PSS", "PKCS1"}:
            errors["sign_padding"] = ["Choose PSS or PKCS1."]
        values["sign_padding"] = padding
        if "callback_origin" in data:
            origin = str(data.get("callback_origin") or "").strip().rstrip("/")
            if origin:
                parsed = urllib.parse.urlsplit(origin)
                if parsed.scheme != "https" or not parsed.netloc or parsed.path not in ("", "/") or parsed.query:
                    errors["callback_origin"] = ["Enter only the https:// origin, for example https://www.uog.edu.et"]
            values["callback_origin"] = origin[:300]

        if "private_key" in replaced and values["private_key"]:
            _check_private_key(values["private_key"], errors)
        if values["public_key"] and "public_key" in data:
            _check_public_key(values["public_key"], errors)
        chapa_replaced: set[str] = set()
        for key, field in (("private_key", "chapa_private_key"), ("webhook_secret", "chapa_webhook_secret")):
            supplied = str(data.get(field) or "").strip()
            if supplied:
                if len(supplied) > 500:
                    errors[field] = ["This value is too long."]
                chapa[key] = supplied
                chapa_replaced.add(key)
            elif data.get(f"clear_{field}"):
                chapa[key] = ""
                chapa_replaced.add(key)
        if "chapa_environment" in data or row is None:
            environment = str(data.get("chapa_environment") or chapa.get("environment") or "TEST").upper()
            if environment not in {"TEST", "LIVE"}:
                errors["chapa_environment"] = ["Choose the Chapa test key or the Chapa live key."]
            else:
                chapa["environment"] = environment
        errors.update(registry.get("CHAPA").validate_settings(chapa) if registry.get("CHAPA") else {})
        generic, generic_replaced, generic_errors = _generic_input(row, data.get("gateways"))
        if generic_errors:
            errors["gateways"] = generic_errors
        if new_mode == PayPlatformMode.LIVE:
            _require_one_live_gateway(values, chapa, generic, errors)
        if errors:
            raise ValidationError(errors)
        previous_mode = row.mode if row is not None else None
        if previous_mode and previous_mode != new_mode:
            from apps.cms.pay_models import PayFlow, PayStatus, PayTransaction

            open_checkout = PayTransaction.objects.filter(
                Q(checkout_url__gt="") | Q(initiation_started_at__isnull=False),
                status=PayStatus.PENDING, method_snapshot__flow=PayFlow.ONLINE,
            ).exists()
            if open_checkout:
                raise ValidationError({"mode": ["Finish or wait out the open online checkouts before changing the payment mode."]})
        if row is not None and chapa["environment"] != (row.chapa_environment or "TEST"):
            from apps.cms.pay_models import PayStatus, PayTransaction

            open_chapa = PayTransaction.objects.filter(
                Q(checkout_url__gt="") | Q(initiation_started_at__isnull=False),
                status=PayStatus.PENDING, provider="CHAPA",
            ).exists()
            if open_chapa:
                raise ValidationError({"chapa_environment": ["Finish or wait out the open Chapa checkouts before changing the Chapa key environment."]})
        _refuse_locked_changes(row, generic)

        row = row or PayPlatformConfig(singleton=1)
        row.mode = new_mode
        row.telebirr_base_url = values["base_url"]
        row.telebirr_web_checkout_url = values["web_checkout_url"]
        row.telebirr_fabric_app_id = values["fabric_app_id"]
        row.telebirr_merchant_app_id = values["merchant_app_id"]
        row.telebirr_short_code = values["short_code"]
        row.telebirr_public_key = values["public_key"]
        # Re-encrypt only what changed, so an untouched secret keeps its stored ciphertext.
        if "app_secret" in replaced or row.pk is None:
            row.telebirr_app_secret = encrypt_key(values["app_secret"]) if values["app_secret"] else ""
        if "private_key" in replaced or row.pk is None:
            row.telebirr_private_key = encrypt_key(values["private_key"]) if values["private_key"] else ""
        row.telebirr_sign_padding = values["sign_padding"]
        row.callback_origin = values["callback_origin"]
        row.chapa_environment = chapa["environment"]
        if "private_key" in chapa_replaced or row.pk is None:
            row.chapa_private_key = encrypt_key(chapa["private_key"]) if chapa["private_key"] else ""
        if "webhook_secret" in chapa_replaced or row.pk is None:
            row.chapa_webhook_secret = encrypt_key(chapa["webhook_secret"]) if chapa["webhook_secret"] else ""
        settings_by_gateway = dict(row.gateway_settings or {})
        for gateway in generic_gateways():
            saved = dict(settings_by_gateway.get(gateway.code) or {})
            for item in gateway.settings_fields:
                value = generic[gateway.code][item.key]
                if item.secret:
                    # Re-encrypt only what changed, so an untouched secret keeps its stored ciphertext.
                    if item.key in generic_replaced[gateway.code] or item.key not in saved:
                        saved[item.key] = encrypt_key(value) if value else ""
                else:
                    saved[item.key] = value
            settings_by_gateway[gateway.code] = saved
        row.gateway_settings = settings_by_gateway
        row.updated_by = actor
        row.save()
        after = _audit_view(row)
        record_event(
            action="UOGPAY_PLATFORM_SETTINGS_UPDATED", entity_type="uogpay_platform_settings", entity_id=row.pk,
            before=before, after=after, changed_fields=sorted(key for key in after if before.get(key) != after.get(key)),
        )
    return row


def _generic_input(row, supplied) -> tuple[dict, dict, dict]:
    """Merge submitted generic-gateway settings over the stored ones. Blank secrets keep the stored value."""
    supplied = supplied if isinstance(supplied, dict) else {}
    errors: dict = {}
    known = {gateway.code for gateway in generic_gateways()}
    for code in supplied:
        if code not in known:
            errors[str(code)[:20]] = {"non_field_errors": ["This payment gateway is not installed."]}
    merged: dict = {}
    replaced: dict = {}
    for gateway in generic_gateways():
        values = _generic_from_row(row, gateway)
        given = supplied.get(gateway.code) if isinstance(supplied.get(gateway.code), dict) else {}
        changed: set[str] = set()
        problems: dict = {}
        for item in gateway.settings_fields:
            raw = given.get(item.key)
            text = raw.strip() if isinstance(raw, str) else ""
            if raw is not None and not isinstance(raw, str):
                problems[item.key] = ["Enter text."]
                continue
            if item.secret:
                if text:
                    values[item.key] = text
                    changed.add(item.key)
                elif given.get(f"clear_{item.key}") is True:
                    values[item.key] = ""
                    changed.add(item.key)
            elif item.key in given:
                values[item.key] = text or item.default
            if item.kind == "choice" and values[item.key] not in {value for value, _label in item.choices}:
                problems[item.key] = ["Choose one of the listed options."]
            if len(values[item.key]) > item.max_length:
                problems[item.key] = ["This value is too long."]
        for key, messages in gateway.validate_settings(values).items():
            problems.setdefault(key, messages)
        if problems:
            errors[gateway.code] = problems
        merged[gateway.code] = values
        replaced[gateway.code] = changed
    return merged, replaced, errors


def _require_one_live_gateway(values: dict, chapa: dict, generic: dict, errors: dict) -> None:
    """Live mode needs at least one complete gateway, and no half-entered one."""
    telebirr_missing = missing_live_fields(values)
    status = {
        "TELEBIRR": (any(str(values.get(key) or "").strip() for key in TELEBIRR_FIELDS), not telebirr_missing),
        "CHAPA": (bool(chapa.get("private_key") or chapa.get("webhook_secret")), chapa_ready(chapa)),
    }
    for gateway in generic_gateways():
        status[gateway.code] = (_generic_started(gateway, generic[gateway.code]), not gateway.missing_in(generic[gateway.code]))
    any_complete = any(complete for _started, complete in status.values())
    any_started = any(started for started, _complete in status.values())
    if not any_complete and not any_started:
        targets = {"TELEBIRR", "CHAPA"}
    else:
        targets = {code for code, (started, complete) in status.items() if started and not complete}
    if "TELEBIRR" in targets:
        labels = {label: key for key, (_env_name, label) in TELEBIRR_FIELDS.items()}
        message = "Complete every Telebirr field, or leave them all blank to use another gateway." if any_complete else "Required for live payments."
        for label in telebirr_missing:
            key = labels.get(label)
            if key and key not in errors:
                errors[key] = [message]
    if "CHAPA" in targets:
        if not chapa.get("private_key"):
            errors.setdefault("chapa_private_key", ["Required for live Chapa payments."])
        if not chapa.get("webhook_secret"):
            errors.setdefault("chapa_webhook_secret", ["Required for live Chapa payments."])
    for gateway in generic_gateways():
        if gateway.code not in targets:
            continue
        problems = errors.setdefault("gateways", {}).setdefault(gateway.code, {})
        for item in gateway.settings_fields:
            if item.required and not str(generic[gateway.code].get(item.key) or "").strip():
                problems.setdefault(item.key, [f"Required for live {gateway.label} payments."])


def _refuse_locked_changes(row, generic: dict) -> None:
    """Refuse switching a gateway between sandbox and live while its checkouts are open."""
    if row is None:
        return
    from apps.cms.pay_models import PayStatus, PayTransaction

    for gateway in generic_gateways():
        before = _generic_from_row(row, gateway)
        for item in gateway.settings_fields:
            if not item.locks_open_checkouts or before[item.key] == generic[gateway.code][item.key]:
                continue
            if PayTransaction.objects.filter(
                Q(checkout_url__gt="") | Q(initiation_started_at__isnull=False),
                status=PayStatus.PENDING, provider=gateway.code,
            ).exists():
                raise ValidationError({"gateways": {gateway.code: {item.key: [
                    f"Finish or wait out the open {gateway.label} checkouts before changing this setting."]}}})


def check_connection() -> dict:
    """Check saved live credentials of every complete gateway. Sends no payment data."""
    from .pay_gateways import ProviderError

    current, _source, values = effective()
    if current != PayPlatformMode.LIVE:
        return {"ok": False, "message": "The connection test is for live mode. Save live settings first."}
    complete = [gateway for gateway in registry.gateways() if gateway.has_settings()]
    if not complete:
        missing = _live_missing(current, values)
        return {"ok": False, "message": "Complete the live settings first: " + ", ".join(missing) + "."}
    messages = []
    ok = True
    for gateway in complete:
        try:
            messages.append(gateway.check_connection())
        except ProviderError as error:
            ok = False
            messages.append(f"{gateway.label} did not accept the settings: {error}")
    prefix = "Connected. " if ok else ""
    return {"ok": ok, "message": prefix + " ".join(messages)}
