"""Connected systems that start UoGPay payments, such as the student information system.

A platform administrator registers the system, then shares the app code, API
key, callback secret and endpoint list. The other system creates a payment
and sends the student to the checkout URL. UoGPay still takes the payment,
and it notifies the callback URL when the payment reaches a result.
Direct UoGPay checkout is unchanged.
"""
from __future__ import annotations

import hashlib
import hmac
import ipaddress
import json
import logging
import secrets
import socket
import urllib.parse
import urllib.request
from datetime import timedelta
from decimal import Decimal, InvalidOperation

import urllib3
from django.conf import settings
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import URLValidator
from django.db import transaction
from django.db.models import Count, F, Q
from django.utils import timezone
from django.utils.text import slugify
from rest_framework.exceptions import AuthenticationFailed, NotFound, ValidationError

from apps.audit.writer import record_event
from apps.cms.assistant_keys import decrypt_key, encrypt_key
from apps.cms.pay_domain import checkout_ttl, hash_key, log, new_merchant_reference, normalize_reference
from apps.cms.pay_models import (
    OPEN_STATUSES,
    PayConnectedApp,
    PayFlow,
    PayMethod,
    PayService,
    PayStatus,
    PayTransaction,
)
from apps.sites.models import Site, SiteDomain
from apps.sites.selectors.modules import module_is_available

logger = logging.getLogger(__name__)

NOTIFY_STATUSES = {
    PayStatus.PAID, PayStatus.FAILED, PayStatus.EXPIRED, PayStatus.CANCELLED, PayStatus.AWAITING_VERIFICATION,
}
API_BASE = "/api/v1/uogpay/integrations"


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def validate_https_url(value: str, field: str, *, required: bool = False) -> str:
    text = (value or "").strip()
    if not text:
        if required:
            raise ValidationError({field: ["Enter the address the other system will use."]})
        return ""
    try:
        URLValidator(schemes=["https", "http"])(text)
        parsed = urllib.parse.urlsplit(text)
        host = parsed.hostname or ""
        local = host == "localhost" or host.endswith(".localhost")
        if (parsed.username is not None or parsed.fragment or parsed.port == 0 or "\\" in text
                or len(text) > 500 or (parsed.scheme != "https" and not (settings.DEBUG and local))):
            raise ValueError
        if field == "callback_url":
            if local and not settings.DEBUG:
                raise ValueError
            try:
                address = ipaddress.ip_address(host)
            except ValueError:
                pass
            else:
                if not address.is_global or address.is_multicast:
                    raise ValueError
    except (ValueError, DjangoValidationError):
        raise ValidationError({field: ["Use a public HTTPS URL without credentials or fragments."]})
    return text


def _send_callback(request):
    # Pin the validated address for this connection, preserving TLS SNI and the Host header.
    url = urllib.parse.urlsplit(validate_https_url(request.full_url, "callback_url", required=True))
    host = url.hostname.encode("idna").decode("ascii")
    local = settings.DEBUG and (host == "localhost" or host.endswith(".localhost"))
    port = url.port or (443 if url.scheme == "https" else 80)
    answers = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    addresses = [ipaddress.ip_address(row[4][0]) for row in answers]
    if not addresses or any((not ip.is_global or ip.is_multicast) and not (local and ip.is_loopback)
                            for ip in addresses):
        raise ValueError("Callback address is not allowed.")
    ip = str(addresses[0])
    pool = (urllib3.HTTPSConnectionPool(ip, port, server_hostname=host, assert_hostname=host, cert_reqs="CERT_REQUIRED")
            if url.scheme == "https" else urllib3.HTTPConnectionPool(ip, port))
    path = urllib.parse.urlunsplit(("", "", url.path or "/", url.query, ""))
    with pool:
        response = pool.urlopen("POST", path, body=request.data, headers={**dict(request.header_items()), "Host": url.netloc},
                                timeout=8, retries=False, redirect=False, preload_content=False)
        try:
            return response.status
        finally:
            response.close()


def site_origin(site: Site) -> str:
    domain = SiteDomain.objects.filter(site=site, is_primary=True, status=SiteDomain.Status.ACTIVE).first()
    if domain is None:
        raise ValidationError({"site": ["This Site has no active public address yet."]})
    host = domain.hostname
    scheme = "http" if host == "localhost" or host.endswith(".localhost") else "https"
    return f"{scheme}://{host}"


def checkout_url(site: Site, reference: str, access_key: str) -> str:
    return f"{site_origin(site)}/uogpay/payments/{reference}#k={access_key}"


def serialize_app(app: PayConnectedApp, *, secrets_once: dict | None = None) -> dict:
    data = {
        "id": str(app.id),
        "name": app.name,
        "code": app.code,
        "site": app.site_id,
        "site_code": app.site.code,
        "site_name": app.site.name,
        "api_key_prefix": app.api_key_prefix,
        "sandbox": app.sandbox,
        "service_ids": app.service_ids,
        "key_expires_at": app.key_expires_at.isoformat(),
        "callback_url": app.callback_url,
        "return_url": app.return_url,
        "callback_secret_set": bool(app.callback_secret),
        "is_active": app.is_active,
        "created_at": app.created_at.isoformat(),
        "updated_at": app.updated_at.isoformat(),
        "endpoints": {
            "services": f"{API_BASE}/services/",
            "create_payment": f"{API_BASE}/payments/",
            "payment_status": f"{API_BASE}/payments/{{merchant_reference}}/",
        },
    }
    if secrets_once:
        data.update(secrets_once)
    return data


def list_apps() -> list[dict]:
    recent = Q(transactions__created_at__gte=timezone.now() - timedelta(days=30))
    apps = PayConnectedApp.objects.select_related("site").annotate(
        volume=Count("transactions", filter=recent),
        paid=Count("transactions", filter=recent & Q(transactions__status="PAID")),
        failed=Count("transactions", filter=recent & Q(transactions__status="FAILED")),
        delivered=Count("transactions", filter=recent & Q(transactions__callback_state="DELIVERED")),
        outstanding=Count("transactions", filter=Q(transactions__callback_state="FAILED")),
    )
    return [{**serialize_app(app), "metrics": {
        "volume": app.volume, "paid": app.paid, "failed": app.failed,
        "delivered": app.delivered, "outstanding": app.outstanding,
    }} for app in apps]


def service_options():
    from apps.cms.gebeya_pay import SHOP_SERVICE_SLUG

    return list(PayService.objects.filter(is_active=True, category__is_active=True).exclude(
        slug=SHOP_SERVICE_SLUG,
    ).order_by("name", "pk").values("id", "site_id", "name", "slug"))


def validate_scope(site_id, ids):
    if ids is None:
        return None
    from apps.cms.gebeya_pay import SHOP_SERVICE_SLUG

    selected = sorted({str(value) for value in ids})
    eligible = PayService.objects.filter(site_id=site_id, pk__in=selected, is_active=True,
                                         category__is_active=True).exclude(slug=SHOP_SERVICE_SLUG)
    if eligible.count() != len(selected):
        raise ValidationError({"service_ids": ["Choose active services belonging to this Site."]})
    return selected


def callback_history(app, page):
    rows = app.transactions.filter(site_id=app.site_id).exclude(callback_state="").order_by(
        "-updated_at", "-id",
    ).values("merchant_reference", "status", "callback_state", "callback_attempts", "callback_error", "updated_at")
    offset = (page - 1) * 10
    entries = list(rows[offset:offset + 11])
    results = entries[:10]
    for entry in results:
        entry["events"] = []
    by_ref = {entry["merchant_reference"]: entry for entry in results}
    from apps.cms.pay_models import PayTransactionEvent
    events = PayTransactionEvent.objects.filter(
        transaction__connected_app=app, transaction__merchant_reference__in=list(by_ref),
        kind__in=["CALLBACK_SENT", "CALLBACK_FAILED", "CALLBACK_RETRY"],
    ).order_by("-created_at").values("transaction__merchant_reference", "created_at", "kind")
    for event in events:
        by_ref[event.pop("transaction__merchant_reference")]["events"].append(event)
    return {"results": results, "has_more": len(entries) > 10}


def retry_callback(app, reference, actor):
    if app.site.status != Site.Status.ACTIVE or not app.is_active or not app.callback_url or not module_is_available(app.site_id, "PAYMENTS"):
        raise ValidationError({"detail": "Enable the system and configure its callback first."})
    txn = app.transactions.select_for_update().filter(site_id=app.site_id, merchant_reference=reference).first()
    if txn is None:
        raise NotFound()
    if txn.callback_state != "FAILED" or txn.status not in NOTIFY_STATUSES:
        raise ValidationError({"detail": "Only failed callbacks can be retried."})
    if txn.events.filter(kind="CALLBACK_RETRY", created_at__gte=timezone.now() - timedelta(minutes=2)).exists():
        raise ValidationError({"detail": "Wait two minutes before another manual retry."})
    log(txn, "CALLBACK_RETRY", "Manual callback retry requested.", actor=actor)
    schedule_status_callback(txn)



def _unique_code(name: str, requested: str = "") -> str:
    base = slugify(requested or name)[:56] or "app"
    code = base
    suffix = 2
    while PayConnectedApp.objects.filter(code=code).exists():
        code = f"{base[:50]}-{suffix}"
        suffix += 1
    return code


def create_app(*, name: str, site_id: int, callback_url: str, return_url: str, code: str = "", actor=None, sandbox=None, service_ids=None) -> tuple[PayConnectedApp, dict]:
    name = " ".join((name or "").split())
    if len(name) < 2:
        raise ValidationError({"name": ["Enter the application name."]})
    site = Site.objects.filter(pk=site_id).first()
    if site is None:
        raise ValidationError({"site": ["Choose the Site whose UoGPay services this system may charge."]})
    if sandbox is None:
        from apps.cms import pay_platform
        sandbox = pay_platform.mode() == "MOCK"
    callback_url = validate_https_url(callback_url, "callback_url")
    return_url = validate_https_url(return_url, "return_url")
    api_key = "uogpay_" + secrets.token_urlsafe(32)
    callback_secret = secrets.token_urlsafe(32)
    app = PayConnectedApp.objects.create(
        name=name[:120], code=_unique_code(name, code), site=site,
        sandbox=sandbox, service_ids=validate_scope(site.pk, service_ids),
        key_expires_at=timezone.now() + timedelta(days=180),
        api_key_prefix=api_key[:12], api_key_hash=_hash(api_key),
        callback_url=callback_url, return_url=return_url,
        callback_secret=encrypt_key(callback_secret), created_by=actor,
    )
    record_event(
        action="UOGPAY_CONNECTED_APP_CREATED", entity_type="uogpay_connected_app", entity_id=app.pk,
        after={"name": app.name, "code": app.code, "site": app.site_id, "callback_url": app.callback_url},
    )
    return app, {"api_key": api_key, "callback_secret": callback_secret}


def update_app(app: PayConnectedApp, data: dict) -> PayConnectedApp:
    if "sandbox" in data and data["sandbox"] != app.sandbox:
        raise ValidationError({"sandbox": ["Register another system for a different environment."]})
    if "service_ids" in data:
        app.service_ids = validate_scope(app.site_id, data["service_ids"])
    if "name" in data:
        name = " ".join(str(data.get("name") or "").split())
        if len(name) < 2:
            raise ValidationError({"name": ["Enter the application name."]})
        app.name = name[:120]
    if "callback_url" in data:
        app.callback_url = validate_https_url(data.get("callback_url") or "", "callback_url")
    if "return_url" in data:
        app.return_url = validate_https_url(data.get("return_url") or "", "return_url")
    if "is_active" in data:
        app.is_active = bool(data.get("is_active"))
    if "site" in data and data["site"] != app.site_id:
        raise ValidationError({"site": ["Register a new connected system for a different Site."]})
    app.save()
    record_event(
        action="UOGPAY_CONNECTED_APP_UPDATED", entity_type="uogpay_connected_app", entity_id=app.pk,
        after={"name": app.name, "code": app.code, "site": app.site_id, "is_active": app.is_active, "service_ids": app.service_ids},
    )
    return app


def delete_app(app: PayConnectedApp) -> None:
    if app.transactions.exists():
        raise ValidationError({"detail": ["This system has payments on record and cannot be deleted. Disable it instead."]})
    record_event(
        action="UOGPAY_CONNECTED_APP_DELETED", entity_type="uogpay_connected_app", entity_id=app.pk,
        before={"name": app.name, "code": app.code, "site": app.site_id},
    )
    app.delete()


def rotate_key(app: PayConnectedApp) -> dict:
    api_key = "uogpay_" + secrets.token_urlsafe(32)
    app.api_key_prefix = api_key[:12]
    app.api_key_hash = _hash(api_key)
    app.key_expires_at = timezone.now() + timedelta(days=180)
    app.save(update_fields=["key_expires_at", "api_key_prefix", "api_key_hash", "updated_at"])
    record_event(action="UOGPAY_CONNECTED_APP_KEY_ROTATED", entity_type="uogpay_connected_app", entity_id=app.pk,
                 after={"code": app.code})
    return {"api_key": api_key}


def rotate_callback_secret(app: PayConnectedApp) -> dict:
    secret = secrets.token_urlsafe(32)
    app.callback_secret = encrypt_key(secret)
    app.save(update_fields=["callback_secret", "updated_at"])
    record_event(action="UOGPAY_CONNECTED_APP_CALLBACK_ROTATED", entity_type="uogpay_connected_app",
                 entity_id=app.pk, after={"code": app.code})
    return {"callback_secret": secret}


def request_key(request) -> str:
    """Read the connected-system key. A dedicated header wins over an unrelated bearer token."""
    key = (request.META.get("HTTP_X_UOGPAY_APP_KEY") or "").strip()
    if key:
        return key
    header = request.META.get("HTTP_AUTHORIZATION", "")
    if header.lower().startswith("bearer "):
        return header[7:].strip()
    return ""


def authenticate(request) -> PayConnectedApp:
    key = request_key(request)
    if not key:
        raise AuthenticationFailed("Send the connected-system API key.")
    digest = _hash(key)
    app = PayConnectedApp.objects.select_related("site").filter(api_key_hash=digest, is_active=True, key_expires_at__gt=timezone.now()).first()
    if app is None or not hmac.compare_digest(app.api_key_hash, digest):
        raise AuthenticationFailed("This API key is not valid.")
    if app.site.status != Site.Status.ACTIVE or not module_is_available(app.site_id, "PAYMENTS"):
        raise ValidationError({"site": ["UoGPay is not turned on for this Site."]})
    return app


def _chargeable_services(app: PayConnectedApp):
    from apps.cms.gebeya_pay import SHOP_SERVICE_SLUG

    services = PayService.objects.select_related("category").filter(
        site_id=app.site_id, is_active=True, category__is_active=True,
    ).exclude(slug=SHOP_SERVICE_SLUG)
    return services if app.service_ids is None else services.filter(pk__in=app.service_ids)


def _service_for(app: PayConnectedApp, value: str) -> PayService:
    text = (value or "").strip()
    if not text:
        raise ValidationError({"service": ["Choose the service to pay for."]})
    services = _chargeable_services(app).select_for_update(of=("self",))
    row = services.filter(slug=text).first() or services.filter(code__iexact=text).first()
    if row is None:
        raise ValidationError({"service": ["This service is not available for payment."]})
    return row


def list_services(app: PayConnectedApp) -> list[dict]:
    rows = _chargeable_services(app)
    return [{
        "code": row.code, "slug": row.slug, "name": row.name, "category": row.category.name,
        "amount": f"{row.amount:.2f}", "currency": row.currency,
        "reference_label": row.reference_label, "reference_required": row.reference_required,
    } for row in rows]


def _opened_secret(value: str) -> str:
    """Return a stored secret, or empty when it is missing or cannot be decrypted."""
    if not value:
        return ""
    return decrypt_key(value)


def _replay_payment(app: PayConnectedApp, existing: PayTransaction, *, service, name: str, reference: str, email: str, phone: str) -> dict:
    if (existing.service_id != service.pk or existing.customer_name != name
            or existing.customer_reference != reference
            or existing.customer_email != email
            or existing.customer_phone != phone):
        raise ValidationError({"idempotency_key": ["This key was already used for different payment details."]})
    access = _opened_secret(existing.integration_access_key)
    if not access:
        raise ValidationError({"checkout_url": ["The checkout link for this payment cannot be reopened. Check the payment status."]})
    return _payment_payload(app, existing, access)


def _payment_payload(app: PayConnectedApp, txn: PayTransaction, access_key: str) -> dict:
    return {
        "merchant_reference": txn.merchant_reference,
        "status": txn.status,
        "status_label": txn.get_status_display(),
        "service": txn.service.slug,
        "service_code": txn.service.code,
        "service_name": txn.service_name,
        "amount": f"{txn.amount:.2f}",
        "currency": txn.currency,
        "customer_name": txn.customer_name,
        "customer_reference": txn.customer_reference,
        "receipt_number": txn.receipt_number,
        "paid_at": txn.paid_at.isoformat() if txn.paid_at else None,
        "expires_at": txn.expires_at.isoformat(),
        "is_test": txn.is_test,
        "return_url": txn.return_url,
        **({"checkout_url": checkout_url(app.site, txn.merchant_reference, access_key)} if access_key else {}),
    }


@transaction.atomic
def create_payment(app: PayConnectedApp, data: dict) -> tuple[dict, bool]:
    from apps.cms import pay_platform

    # Serialize retries per app and share the service lock with direct checkout.
    app = PayConnectedApp.objects.select_for_update().filter(
        pk=app.pk, site_id=app.site_id, api_key_hash=app.api_key_hash, is_active=True, key_expires_at__gt=timezone.now(),
    ).first()
    if app is None:
        raise AuthenticationFailed("This API key is no longer valid.")
    service = _service_for(app, data.get("service") or "")
    name = " ".join(str(data.get("customer_name") or "").split())
    if len(name.split()) < 2:
        raise ValidationError({"customer_name": ["Enter the student's full name."]})
    reference = normalize_reference(str(data.get("customer_reference") or ""))
    if service.reference_required and not reference:
        raise ValidationError({"customer_reference": [f"Enter the {service.reference_label or 'reference'}."]})
    if data.get("amount") not in (None, ""):
        try:
            given = Decimal(str(data["amount"])).quantize(Decimal("0.01"))
        except (InvalidOperation, TypeError, ValueError):
            raise ValidationError({"amount": ["The amount must match the UoGPay service price."]})
        if given != service.amount.quantize(Decimal("0.01")):
            raise ValidationError({"amount": ["The amount must match the UoGPay service price. UoGPay does not accept a price from the other system."]})
    idempotency = str(data.get("idempotency_key") or "").strip()
    if not idempotency or len(idempotency) < 8 or len(idempotency) > 64:
        raise ValidationError({"idempotency_key": ["Send an idempotency key of 8 to 64 characters."]})
    stored_key = hash_key(f"{app.id}:{idempotency}")
    phone = str(data.get("customer_phone") or "").strip()[:20]
    email = str(data.get("customer_email") or "").strip()[:254]
    existing = PayTransaction.objects.filter(site_id=app.site_id, idempotency_key=stored_key, connected_app=app).first()
    if existing is not None:
        return _replay_payment(app, existing, service=service, name=name, reference=reference, email=email, phone=phone), False

    if reference and PayTransaction.objects.filter(
        site_id=app.site_id, service=service, customer_reference__iexact=reference, status=PayStatus.PAID,
    ).exists():
        raise ValidationError({"customer_reference": ["A payment for this reference has already been completed."]})
    if reference and PayTransaction.objects.filter(
        site_id=app.site_id, service=service, customer_reference__iexact=reference, status__in=OPEN_STATUSES,
    ).exists():
        raise ValidationError({"customer_reference": ["A payment for this reference is already in progress."]})

    mode = pay_platform.mode()
    if not mode or (mode == "MOCK") != app.sandbox:
        raise ValidationError({"sandbox": ["This key does not match the current platform payment mode."]})
    access_key = secrets.token_urlsafe(32)
    now = timezone.now()
    txn = PayTransaction.objects.create(
        site_id=app.site_id, service=service, method=None, provider="",
        service_name=service.name, category_name=service.category.name,
        amount=service.amount, currency=service.currency,
        customer_name=name[:160], customer_reference=reference,
        customer_phone=phone, customer_email=email,
        merchant_reference=new_merchant_reference(), idempotency_key=stored_key,
        access_key_hash=hash_key(access_key), integration_access_key=encrypt_key(access_key),
        expires_at=now + checkout_ttl(), is_test=app.sandbox,
        connected_app=app, return_url=app.return_url,
    )
    log(txn, "CREATED", f"Payment started by {app.name}.", to_status=PayStatus.PENDING)
    return _payment_payload(app, txn, access_key), True


def payment_status(app: PayConnectedApp, reference: str) -> dict:
    txn = PayTransaction.objects.select_related("service", "site").filter(
        connected_app=app, site_id=app.site_id, merchant_reference=reference,
    ).first()
    if txn is None:
        raise NotFound()
    return _payment_payload(app, txn, "")


@transaction.atomic
def assign_method(txn: PayTransaction, method: PayMethod) -> PayTransaction:
    from apps.cms.pay_domain import method_is_test

    txn = PayTransaction.objects.select_for_update().get(pk=txn.pk)
    if not txn.connected_app_id or txn.expires_at <= timezone.now() or txn.status != PayStatus.PENDING:
        raise ValidationError({"status": ["This payment is no longer waiting for payment."]})
    if txn.method_id and txn.method_id != method.pk:
        raise ValidationError({"method": ["This payment already has a payment method."]})
    if txn.method_id == method.pk:
        return txn
    if method.site_id != txn.site_id or not method.is_active:
        raise ValidationError({"method": ["Choose an available payment method."]})
    if method.flow == PayFlow.OFFLINE and not (method.account_name and method.account_number):
        raise ValidationError({"method": ["This payment method is not ready."]})
    if txn.is_test != method_is_test(method):
        raise ValidationError({"method": ["This method belongs to a different payment environment."]})
    txn.method = method
    txn.provider = method.provider
    txn.method_snapshot = {field: getattr(method, field) for field in (
        "flow", "display_name", "description", "instructions", "account_name", "account_number",
    )}
    txn.save(update_fields=["method", "provider", "method_snapshot", "is_test", "updated_at"])
    log(txn, "METHOD_CHOSEN", f"Customer chose {method.display_name}.")
    return txn


def schedule_status_callback(txn: PayTransaction) -> None:
    if not txn.connected_app_id or txn.status not in NOTIFY_STATUSES:
        return
    PayTransaction.objects.filter(pk=txn.pk).update(callback_state="PENDING", callback_error="", callback_attempts=0, updated_at=timezone.now())
    transaction.on_commit(lambda: _enqueue(str(txn.pk)))


def _enqueue(transaction_id: str) -> None:
    try:
        from apps.cms.tasks import deliver_uogpay_callback
        deliver_uogpay_callback.delay(transaction_id)
    except Exception:  # noqa: BLE001 - a payment result must not fail because the worker is down
        logger.exception("UoGPay could not queue the connected-system callback for %s", transaction_id)
        # The periodic task also picks up pending results when the broker recovers.


def callback_body(txn: PayTransaction) -> dict:
    return {
        "event": f"payment.{txn.status.lower()}",
        "app": txn.connected_app.code if txn.connected_app_id else "",
        "merchant_reference": txn.merchant_reference,
        "status": txn.status,
        "service": txn.service.slug,
        "service_code": txn.service.code,
        "service_name": txn.service_name,
        "customer_reference": txn.customer_reference,
        "amount": f"{txn.amount:.2f}",
        "currency": txn.currency,
        "receipt_number": txn.receipt_number,
        "paid_at": txn.paid_at.isoformat() if txn.paid_at else None,
        "is_test": txn.is_test,
    }


def sign_callback(secret: str, timestamp: str, body: bytes) -> str:
    digest = hmac.new(secret.encode(), timestamp.encode() + b"." + body, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def deliver_callback(transaction_id: str, *, _depth: int = 0) -> str:
    txn = PayTransaction.objects.select_related("connected_app", "service").filter(pk=transaction_id).first()
    if (txn is None or txn.connected_app_id is None or txn.status not in NOTIFY_STATUSES
            or txn.callback_state not in {"PENDING", "FAILED"} or txn.callback_attempts >= 8):
        return "skipped"
    # Claim the result before network I/O so manual and automated retries cannot both send it.
    claimed_at = timezone.now()
    if not PayTransaction.objects.filter(
        pk=txn.pk, status=txn.status, callback_state=txn.callback_state, callback_attempts=txn.callback_attempts,
    ).update(callback_state="SENDING", updated_at=claimed_at):
        return "skipped"
    claim = PayTransaction.objects.filter(
        pk=txn.pk, status=txn.status, callback_state="SENDING", updated_at=claimed_at,
    )
    app = txn.connected_app
    if (not app.callback_url or not app.is_active or app.site_id != txn.site_id
            or app.site.status != Site.Status.ACTIVE or not module_is_available(app.site_id, "PAYMENTS")):
        claim.update(callback_state="SKIPPED", callback_error="")
        return "skipped"
    secret = _opened_secret(app.callback_secret)
    if not secret:
        claim.update(
            callback_state="FAILED", callback_attempts=txn.callback_attempts + 1,
            callback_error="Callback secret could not be read.", updated_at=timezone.now(),
        )
        log(txn, "CALLBACK_FAILED", "Callback secret could not be read.")
        return "failed"
    timestamp = str(int(timezone.now().timestamp()))
    body = json.dumps(callback_body(txn), separators=(",", ":"), sort_keys=True).encode()
    request = urllib.request.Request(
        app.callback_url, data=body, method="POST",
        headers={
            "Content-Type": "application/json",
            "X-UoGPay-App": app.code,
            "X-UoGPay-Timestamp": timestamp,
            "X-UoGPay-Signature": sign_callback(secret, timestamp, body),
        },
    )
    error = ""
    try:
        status = _send_callback(request)
        if not 200 <= status < 300:
            error = f"Callback returned HTTP {status}."
    except Exception:  # Transport errors can contain sensitive URLs.
        error = "Callback failed. Check the destination and TLS configuration."
    attempts = txn.callback_attempts + 1
    if error:
        claim.update(
            callback_state="FAILED", callback_attempts=attempts, callback_error=error[:240], updated_at=timezone.now(),
        )
        log(txn, "CALLBACK_FAILED", error[:300])
        return "failed"
    marked = claim.update(
        callback_state="DELIVERED", callback_attempts=attempts, callback_error="",
    )
    if not marked:
        current = PayTransaction.objects.filter(pk=txn.pk).values("status", "callback_state").first()
        if (current and current["status"] != txn.status and current["callback_state"] in {"PENDING", "FAILED"}
                and _depth < 3):
            return deliver_callback(transaction_id, _depth=_depth + 1)
        return "skipped"
    log(txn, "CALLBACK_SENT", f"Result sent to {app.name}.")
    return "delivered"


def retry_failed_callbacks(limit: int = 50) -> int:
    cutoff = timezone.now() - timedelta(minutes=2)
    # A dead worker may leave an in-flight delivery. Release it after the normal transport timeout.
    PayTransaction.objects.filter(callback_state="SENDING", updated_at__lte=cutoff).update(
        callback_state="FAILED", callback_error="Delivery timed out.", callback_attempts=F("callback_attempts") + 1,
    )
    rows = PayTransaction.objects.filter(
        connected_app__isnull=False, callback_state__in=["FAILED", "PENDING"], callback_attempts__lt=8, updated_at__lte=cutoff,
    ).order_by("updated_at")[:limit]
    sent = 0
    for row in rows:
        if deliver_callback(str(row.pk)) == "delivered":
            sent += 1
    return sent
