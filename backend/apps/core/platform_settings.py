"""Read and save platform settings. Secrets are never returned."""
from __future__ import annotations

import re

from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email
from django.db import transaction
from rest_framework.exceptions import ValidationError

from apps.audit.writer import record_event
from apps.cms.assistant_keys import decrypt_key, encrypt_key
from apps.core.models import PlatformConfiguration
from apps.core.platform_identity import apply_sign_in, microsoft_redirect_uri
from apps.core.platform_mail import send_platform_email

DOMAIN = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$")
TENANT = re.compile(r"^[0-9a-fA-F-]{36}$|^[a-z0-9.-]+\.[a-z]{2,}$")
BLOCKED_TENANTS = {"common", "organizations", "consumers"}


def configuration() -> PlatformConfiguration:
    row, _created = PlatformConfiguration.objects.get_or_create(pk=1)
    return row


def public_settings() -> dict:
    row = configuration()
    return {
        "mail_transport": row.mail_transport,
        "mail_from_name": row.mail_from_name,
        "mail_from_address": row.mail_from_address,
        "mail_reply_to": row.mail_reply_to,
        "smtp_host": row.smtp_host,
        "smtp_port": row.smtp_port,
        "smtp_username": row.smtp_username,
        "smtp_password_set": bool(row.smtp_password),
        "smtp_use_tls": row.smtp_use_tls,
        "smtp_use_ssl": row.smtp_use_ssl,
        "microsoft_tenant_id": row.microsoft_tenant_id,
        "microsoft_client_id": row.microsoft_client_id,
        "microsoft_client_secret_set": bool(row.microsoft_client_secret),
        "microsoft_sender": row.microsoft_sender,
        "microsoft_login_enabled": row.microsoft_login_enabled,
        "microsoft_allowed_domain": row.microsoft_allowed_domain,
        "microsoft_redirect_uri": microsoft_redirect_uri(),
        "require_tfa": row.require_tfa,
        "password_reset_enabled": row.password_reset_enabled,
        "login_max_attempts": row.login_max_attempts,
        "login_lockout_minutes": row.login_lockout_minutes,
        "session_idle_minutes": row.session_idle_minutes,
        "mail_ready": _mail_ready(row),
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
        "updated_by": (row.updated_by.get_full_name() or row.updated_by.get_username()) if row.updated_by_id else "",
    }


def _mail_ready(row: PlatformConfiguration) -> bool:
    if row.mail_transport == PlatformConfiguration.MailTransport.MICROSOFT365:
        return bool(row.microsoft_tenant_id and row.microsoft_client_id and row.microsoft_client_secret and (row.microsoft_sender or row.mail_from_address))
    return bool(row.smtp_host and row.mail_from_address)


def _audit(row: PlatformConfiguration) -> dict:
    data = public_settings()
    data.pop("updated_at", None)
    data.pop("updated_by", None)
    return data


def _email(value: str, field: str, *, required: bool = False) -> str:
    text = (value or "").strip()
    if not text:
        if required:
            raise ValidationError({field: ["Enter an email address."]})
        return ""
    try:
        validate_email(text)
    except DjangoValidationError as exc:
        raise ValidationError({field: ["Enter a valid email address."]}) from exc
    return text


def save_settings(payload: dict, *, actor) -> dict:
    row = configuration()
    before = _audit(row)
    transport = str(payload.get("mail_transport", row.mail_transport)).upper()
    if transport not in PlatformConfiguration.MailTransport.values:
        raise ValidationError({"mail_transport": ["Choose SMTP or Microsoft 365."]})
    row.mail_transport = transport
    if "mail_from_name" in payload:
        row.mail_from_name = str(payload.get("mail_from_name") or "").strip()[:120]
    if "mail_from_address" in payload:
        row.mail_from_address = _email(str(payload.get("mail_from_address") or ""), "mail_from_address")
    if "mail_reply_to" in payload:
        row.mail_reply_to = _email(str(payload.get("mail_reply_to") or ""), "mail_reply_to")
    if "smtp_host" in payload:
        row.smtp_host = str(payload.get("smtp_host") or "").strip()[:255]
    if "smtp_port" in payload:
        try:
            port = int(payload.get("smtp_port"))
        except (TypeError, ValueError) as exc:
            raise ValidationError({"smtp_port": ["Enter a port from 1 to 65535."]}) from exc
        if port < 1 or port > 65535:
            raise ValidationError({"smtp_port": ["Enter a port from 1 to 65535."]})
        row.smtp_port = port
    if "smtp_username" in payload:
        row.smtp_username = str(payload.get("smtp_username") or "").strip()[:255]
    if payload.get("clear_smtp_password"):
        row.smtp_password = ""
    elif str(payload.get("smtp_password") or "").strip():
        row.smtp_password = encrypt_key(str(payload.get("smtp_password")).strip())
    if "smtp_use_tls" in payload:
        row.smtp_use_tls = bool(payload.get("smtp_use_tls"))
    if "smtp_use_ssl" in payload:
        row.smtp_use_ssl = bool(payload.get("smtp_use_ssl"))
    if row.smtp_use_tls and row.smtp_use_ssl:
        raise ValidationError({"smtp_use_ssl": ["Choose STARTTLS or SSL, not both."]})
    if "microsoft_tenant_id" in payload:
        row.microsoft_tenant_id = str(payload.get("microsoft_tenant_id") or "").strip()
    if "microsoft_client_id" in payload:
        row.microsoft_client_id = str(payload.get("microsoft_client_id") or "").strip()[:80]
    if payload.get("clear_microsoft_client_secret"):
        row.microsoft_client_secret = ""
    elif str(payload.get("microsoft_client_secret") or "").strip():
        row.microsoft_client_secret = encrypt_key(str(payload.get("microsoft_client_secret")).strip())
    if "microsoft_sender" in payload:
        row.microsoft_sender = _email(str(payload.get("microsoft_sender") or ""), "microsoft_sender")
    if "microsoft_allowed_domain" in payload:
        domain = str(payload.get("microsoft_allowed_domain") or "").strip().lower()
        if domain and not DOMAIN.match(domain):
            raise ValidationError({"microsoft_allowed_domain": ["Enter a domain such as uog.edu.et."]})
        row.microsoft_allowed_domain = domain
    if "microsoft_login_enabled" in payload:
        row.microsoft_login_enabled = bool(payload.get("microsoft_login_enabled"))
    if "require_tfa" in payload:
        row.require_tfa = bool(payload.get("require_tfa"))
    if "password_reset_enabled" in payload:
        row.password_reset_enabled = bool(payload.get("password_reset_enabled"))
    if row.password_reset_enabled and not (row.smtp_host and row.mail_from_address):
        raise ValidationError({"password_reset_enabled": ["Save the SMTP host and sender address before allowing password reset. Sign-in emails are sent through SMTP."]})
    if row.mail_transport == PlatformConfiguration.MailTransport.MICROSOFT365 and not _mail_ready(row):
        raise ValidationError({"mail_transport": ["Save the Microsoft 365 tenant, application, client secret and sender mailbox before using Microsoft 365 for platform email."]})
    row.login_max_attempts = _bounded(payload, "login_max_attempts", row.login_max_attempts, 3, 20)
    row.login_lockout_minutes = _bounded(payload, "login_lockout_minutes", row.login_lockout_minutes, 1, 1440)
    row.session_idle_minutes = _bounded(payload, "session_idle_minutes", row.session_idle_minutes, 15, 720)
    if row.microsoft_login_enabled:
        tenant = row.microsoft_tenant_id.lower()
        if not tenant or tenant in BLOCKED_TENANTS or not TENANT.match(row.microsoft_tenant_id):
            raise ValidationError({"microsoft_tenant_id": ["Enter the University of Gondar Microsoft 365 tenant ID or domain."]})
        if not row.microsoft_client_id or not row.microsoft_client_secret:
            raise ValidationError({"microsoft_client_id": ["Save the Microsoft 365 application ID and client secret before turning on Microsoft sign-in."]})
        if not row.microsoft_allowed_domain:
            raise ValidationError({"microsoft_allowed_domain": ["Enter the university email domain for Microsoft 365 accounts."]})
    row.updated_by = actor
    smtp_password = decrypt_key(row.smtp_password)
    microsoft_secret = decrypt_key(row.microsoft_client_secret)
    apply_sign_in(row, smtp_password=smtp_password, microsoft_secret=microsoft_secret)
    with transaction.atomic():
        row.save()
        record_event(
            action="PLATFORM_SETTINGS_UPDATED",
            entity_type="platform_configuration",
            entity_id=1,
            before=before,
            after=_audit(row),
            changed_fields=sorted(key for key in payload if "password" not in key and "secret" not in key),
        )
    return public_settings()


def _bounded(payload: dict, field: str, current: int, low: int, high: int) -> int:
    if field not in payload:
        return current
    try:
        value = int(payload.get(field))
    except (TypeError, ValueError) as exc:
        raise ValidationError({field: [f"Enter a number from {low} to {high}."]}) from exc
    if value < low or value > high:
        raise ValidationError({field: [f"Enter a number from {low} to {high}."]})
    return value


def send_test_message(actor) -> dict:
    address = (getattr(actor, "email", "") or "").strip()
    send_platform_email(
        subject="University of Gondar platform test message",
        body="This test message confirms that platform email delivery is working.",
        to=address,
    )
    return {"ok": True, "message": f"Test message sent to {address}."}
