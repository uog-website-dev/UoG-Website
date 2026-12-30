"""Send platform mail with the saved SMTP or Microsoft 365 settings."""
from __future__ import annotations

import json
import smtplib
import urllib.error
import urllib.parse
import urllib.request
from email.message import EmailMessage

from django.core.mail.backends.base import BaseEmailBackend

from apps.cms.assistant_keys import decrypt_key


def current_configuration():
    from apps.core.models import PlatformConfiguration

    row, _created = PlatformConfiguration.objects.get_or_create(pk=1)
    return row


def send_platform_email(*, subject: str, body: str, to: str) -> None:
    config = current_configuration()
    if not to:
        raise ValueError("The signed-in account has no email address for the test message.")
    if config.mail_transport == config.MailTransport.MICROSOFT365:
        _send_microsoft(config, subject, body, to)
        return
    _send_smtp(config, subject, body, to)


def _send_smtp(config, subject: str, body: str, to: str) -> None:
    if not config.smtp_host or not config.mail_from_address:
        raise ValueError("Save the SMTP host and sender address before sending a test message.")
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = f"{config.mail_from_name} <{config.mail_from_address}>" if config.mail_from_name else config.mail_from_address
    message["To"] = to
    if config.mail_reply_to:
        message["Reply-To"] = config.mail_reply_to
    message.set_content(body)
    password = decrypt_key(config.smtp_password)
    if config.smtp_use_ssl:
        client = smtplib.SMTP_SSL(config.smtp_host, config.smtp_port, timeout=20)
    else:
        client = smtplib.SMTP(config.smtp_host, config.smtp_port, timeout=20)
    try:
        if config.smtp_use_tls and not config.smtp_use_ssl:
            client.starttls()
        if config.smtp_username:
            client.login(config.smtp_username, password)
        client.send_message(message)
    finally:
        client.quit()


def _microsoft_token(config) -> str:
    secret = decrypt_key(config.microsoft_client_secret)
    if not config.microsoft_tenant_id or not config.microsoft_client_id or not secret:
        raise ValueError("Save the Microsoft 365 tenant, application ID, and client secret first.")
    form = urllib.parse.urlencode({
        "client_id": config.microsoft_client_id,
        "client_secret": secret,
        "grant_type": "client_credentials",
        "scope": "https://graph.microsoft.com/.default",
    }).encode()
    request = urllib.request.Request(
        f"https://login.microsoftonline.com/{urllib.parse.quote(config.microsoft_tenant_id)}/oauth2/v2.0/token",
        data=form,
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            token = json.load(response).get("access_token")
    except urllib.error.HTTPError as exc:
        raise ValueError("Microsoft 365 did not accept the saved application credentials.") from exc
    if not token:
        raise ValueError("Microsoft 365 did not return an access token.")
    return token


def _send_microsoft(config, subject: str, body: str, to: str) -> None:
    sender = config.microsoft_sender or config.mail_from_address
    if not sender:
        raise ValueError("Save the Microsoft 365 sender mailbox before sending a test message.")
    token = _microsoft_token(config)
    payload = {
        "message": {
            "subject": subject,
            "body": {"contentType": "Text", "content": body},
            "toRecipients": [{"emailAddress": {"address": to}}],
        },
        "saveToSentItems": True,
    }
    request = urllib.request.Request(
        f"https://graph.microsoft.com/v1.0/users/{urllib.parse.quote(sender)}/sendMail",
        data=json.dumps(payload).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=20):
            return
    except urllib.error.HTTPError as exc:
        raise ValueError("Microsoft 365 did not send the test message. Check the sender mailbox and Mail.Send permission.") from exc


class PlatformEmailBackend(BaseEmailBackend):
    """Django mail backend that uses the saved platform transport."""

    def send_messages(self, email_messages):
        sent = 0
        for message in email_messages:
            recipients = list(message.to) + list(message.cc) + list(message.bcc)
            body = message.body
            for address in recipients:
                try:
                    send_platform_email(subject=message.subject, body=body, to=address)
                    sent += 1
                except Exception:
                    if not self.fail_silently:
                        raise
        return sent
