"""Chapa hosted checkout adapter (Chapa API v2, https://docs.chapa.global/docs/v2).

* Create:  POST /v2/payments/hosted  (amount in integer cents, merchant_reference <= 20 chars,
  Idempotency-Key required) -> data.checkout_url
* Verify:  GET  /v2/payments/{reference}/verify -> data.status SUCCESS | PENDING | FAILED |
  CANCELLED | INCOMPLETE | BLOCKED | AUTH_NEEDED, data.amount in cents
* Webhook: x-chapa-signature = lowercase hex HMAC-SHA256 of the raw body, keyed with the
  webhook secret (a separate value from the API key)
* Refund:  POST /v2/refunds (payment_reference = the Chapa reference)

Settings live in the dedicated ``chapa_*`` columns of PayPlatformConfig (pay_platform).
The browser return never marks an order paid.
"""
from __future__ import annotations

import hashlib
import hmac
import urllib.parse
from decimal import Decimal

from . import base
from .base import (
    CheckoutStart,
    PaymentGateway,
    ProviderError,
    ProviderNotConfigured,
    ProviderResult,
    RefundResult,
    WebhookClaim,
    WebhookRejected,
    WebhookRequest,
)

CHAPA_API = "https://api.chapa.global"
CHAPA_PAID = {"SUCCESS"}
CHAPA_FAILED = {"FAILED", "BLOCKED"}
CHAPA_CANCELLED = {"CANCELLED"}
# INCOMPLETE and AUTH_NEEDED are not final: the customer can still finish on Chapa's page.
# UoGPay's own checkout expiry closes the order, after one more verify call.
CHAPA_EXPIRED = {"EXPIRED"}
# v2 keys are CHAPA_TEST_... / CHAPA_LIVE_...; older v1 keys are CHASECK_TEST-... / CHASECK-...
CHAPA_TEST_PREFIXES = ("CHAPA_TEST_", "CHASECK_TEST-")
CHAPA_LIVE_PREFIXES = ("CHAPA_LIVE_", "CHASECK-")
MAX_REFERENCE = 20


def chapa_signature_valid(raw_body: bytes, signature: str, secret: str) -> bool:
    if not secret or not isinstance(signature, str) or not _full_hex(signature):
        return False
    expected = hmac.new(secret.encode(), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature.lower())


def _full_hex(value: str) -> bool:
    return len(value) == 64 and all(char in "0123456789abcdefABCDEF" for char in value)


re_full_hex = _full_hex  # older name


def _chapa_phone(value: str) -> str:
    digits = "".join(char for char in (value or "") if char.isdigit())
    if digits.startswith("0") and len(digits) == 10:
        return "251" + digits[1:]
    if digits.startswith("251") and len(digits) == 12:
        return digits
    return ""


def _cents_to_amount(value) -> Decimal | None:
    """Chapa amounts are integer cents. Anything else (fractions of a cent, NaN, text) is rejected."""
    cents = base.money(value)
    if cents is None or cents != cents.to_integral_value():
        return None
    return (cents / Decimal(100)).quantize(Decimal("0.01"))


class ChapaGateway(PaymentGateway):
    code = "CHAPA"
    label = "Chapa"
    dedicated_settings = True
    supports_refund = True

    def settings(self) -> dict:
        from apps.cms import pay_platform

        return pay_platform.chapa_values()

    config = settings  # older name, kept for callers and tests

    def missing_in(self, values: dict) -> list[str]:
        missing = []
        if not str(values.get("private_key") or "").strip():
            missing.append("Chapa private key")
        if not str(values.get("webhook_secret") or "").strip():
            missing.append("Chapa webhook secret")
        return missing

    def validate_settings(self, values: dict) -> dict[str, list[str]]:
        """A test key with the live environment would issue official receipts for test payments, and the reverse."""
        key = str(values.get("private_key") or "").strip()
        environment = values.get("environment") or "TEST"
        if key.startswith(CHAPA_TEST_PREFIXES) and environment == "LIVE":
            return {"chapa_environment": ["This is a Chapa test key (CHAPA_TEST_…). Choose Test key, or enter the live key."]}
        if key.startswith(CHAPA_LIVE_PREFIXES) and environment == "TEST":
            return {"chapa_environment": ["This is a Chapa live key (CHAPA_LIVE_…). Choose Live key, or enter the test key."]}
        return {}

    def uses_test_environment(self) -> bool:
        values = self.settings()
        return values.get("environment") != "LIVE" or str(values.get("private_key") or "").startswith(CHAPA_TEST_PREFIXES)

    def _headers(self, idempotency: str = "") -> dict:
        headers = {"Authorization": f"Bearer {self.settings()['private_key']}"}
        if idempotency:
            headers["Idempotency-Key"] = idempotency
        return headers

    def initiate(self, transaction, *, notify_url: str, return_url: str) -> CheckoutStart:
        if not self.is_configured():
            raise ProviderNotConfigured("Chapa is not configured on this server.")
        if len(transaction.merchant_reference) > MAX_REFERENCE:
            raise ProviderError("The order reference is too long for Chapa.")
        names = (transaction.customer_name or "").split()
        first = names[0] if names else "Customer"
        last = " ".join(names[1:]) or first
        customer = {"first_name": first[:60], "last_name": last[:60]}
        if transaction.customer_email:
            customer["email"] = transaction.customer_email
        phone = _chapa_phone(transaction.customer_phone)
        if phone:
            customer["phone_number"] = phone
        cents = int((transaction.amount * 100).to_integral_value())
        if cents < 100:
            raise ProviderError("Chapa requires an amount of at least 1.00.")
        # Checkout shows customization.description. meta.payment_reason is stored with the payment for the receipt.
        reason = " ".join((transaction.service_name or "UoGPay payment").split())[:100]
        body = {
            "amount": cents,
            "currency": transaction.currency,
            "merchant_reference": transaction.merchant_reference,
            "customer": customer,
            "customization": {"title": "UoGPay", "description": reason},
            "meta": {"order_id": transaction.merchant_reference, "payment_reason": reason},
        }
        if return_url.startswith("https://"):
            body["return_url"] = return_url
        try:
            reply = base.http_json(f"{CHAPA_API}/v2/payments/hosted", body, self._headers(transaction.merchant_reference))
        except ProviderError as error:
            if error.status_code == 409:
                raise ProviderError("Chapa already has a checkout for this order reference. Start a new payment.", status_code=409) from error
            raise
        if str(reply.get("status", "")).lower() != "success":
            raise ProviderError(str(reply.get("message") or "Chapa refused the checkout.")[:200])
        data = reply.get("data") if isinstance(reply.get("data"), dict) else {}
        checkout_url = str(data.get("checkout_url") or "")
        if not checkout_url.startswith("https://"):
            raise ProviderError("Chapa did not return a checkout link.")
        # The Chapa reference is not in this reply; verify returns it as chapa_reference before the order is paid.
        return CheckoutStart(checkout_url=checkout_url)

    def parse_webhook(self, request: WebhookRequest) -> WebhookClaim:
        signature = request.header("x-chapa-signature")
        if not chapa_signature_valid(request.body, signature, self.settings().get("webhook_secret") or ""):
            raise WebhookRejected("Unsigned or invalid Chapa notification.")
        payload = request.json()
        if payload is None:
            raise WebhookRejected("Chapa notification is not a JSON object.")
        # Genuine, but not ours to act on: payouts, refunds, or events from the other key environment.
        if payload.get("webhook_type") != "payment":
            return WebhookClaim(ignored=True)
        expected_mode = "test" if self.uses_test_environment() else "live"
        if payload.get("mode") and str(payload.get("mode")).lower() != expected_mode:
            return WebhookClaim(ignored=True)
        reference = str(payload.get("merchant_reference") or "")
        if not reference:
            return WebhookClaim(ignored=True)
        return WebhookClaim(merchant_reference=reference, status=str(payload.get("event") or payload.get("status") or "")[:40])

    def webhook_claim(self, raw_body: bytes, signature: str) -> dict | None:
        """Older entry point: the payment payload when the signature is valid and it concerns a payment."""
        try:
            claim = self.parse_webhook(WebhookRequest(body=raw_body, headers={"x-chapa-signature": signature}))
        except WebhookRejected:
            return None
        return None if claim.ignored else base.WebhookRequest(body=raw_body, headers={}).json()

    def query(self, transaction) -> ProviderResult:
        if not self.is_configured():
            raise ProviderNotConfigured("Chapa is not configured on this server.")
        reference = urllib.parse.quote(transaction.merchant_reference, safe="")
        reply = base.http_json(f"{CHAPA_API}/v2/payments/{reference}/verify", None, self._headers(), method="GET")
        if str(reply.get("status", "")).lower() != "success":
            raise ProviderError(str(reply.get("message") or "Chapa could not verify the payment.")[:200])
        return self._result(
            reply.get("data") if isinstance(reply.get("data"), dict) else {},
            transaction.merchant_reference,
            expected_amount=transaction.amount,
        )

    def check_connection(self) -> str:
        """Confirm the private key is accepted: "payment not found" (404) is the expected answer."""
        try:
            base.http_json(f"{CHAPA_API}/v2/payments/uogpay-connection-check/verify", None, self._headers(), method="GET")
        except ProviderError as error:
            if error.status_code == 404:
                return "Chapa accepted the private key."
            raise
        return "Chapa accepted the private key."

    def check_key(self) -> None:  # older name
        self.check_connection()

    def refund(self, transaction, *, amount: Decimal | None = None, reason: str = "") -> RefundResult:
        """Full or partial refund of a paid Chapa order. Chapa answers PENDING; the refund webhook settles it."""
        if not self.is_configured():
            raise ProviderNotConfigured("Chapa is not configured on this server.")
        if not transaction.provider_reference:
            raise ProviderError("This payment has no Chapa reference to refund.")
        body: dict = {"payment_reference": transaction.provider_reference}
        if amount is not None:
            cents = int((amount * 100).to_integral_value())
            if cents < 100:
                raise ProviderError("Chapa refunds must be at least 1.00.")
            body["amount"] = cents
        if reason:
            body["reason"] = reason[:400]
        key = f"refund-{transaction.merchant_reference}-{body.get('amount', 'full')}"
        reply = base.http_json(f"{CHAPA_API}/v2/refunds", body, self._headers(key))
        data = reply.get("data") if isinstance(reply.get("data"), dict) else {}
        status = str(data.get("status") or "").upper()
        return RefundResult(
            status=status if status in {"PENDING", "SUCCESS", "FAILED"} else "PENDING",
            provider_reference=str(data.get("chapa_reference") or "")[:80],
            amount=_cents_to_amount(data.get("amount")),
        )

    def _result(self, data: dict, merchant_reference: str, expected_amount: Decimal | None = None) -> ProviderResult:
        state = str(data.get("status") or "").upper()
        status = (
            "PAID" if state in CHAPA_PAID else "FAILED" if state in CHAPA_FAILED
            else "CANCELLED" if state in CHAPA_CANCELLED else "EXPIRED" if state in CHAPA_EXPIRED else "PENDING"
        )
        reference = data.get("chapa_reference") or ""
        return ProviderResult(
            merchant_reference=str(data.get("merchant_reference") or ""),
            status=status,
            provider_reference=str(reference).strip()[:80] if type(reference) in (str, int) else "",
            provider_status=state[:40],
            amount=self._settled_amount(data, expected_amount),
            currency=str(data.get("currency") or ""),
            payload={key: data.get(key) for key in ("chapa_reference", "merchant_reference", "amount", "service_fee", "currency", "status", "payment_method", "processor_reference") if key in data},
        )

    def _settled_amount(self, data: dict, expected_amount: Decimal | None) -> Decimal | None:
        """Order amount to settle. Docs report the initialized amount; live verify can report that amount plus the customer fee."""
        charged = _cents_to_amount(data.get("amount"))
        if charged is None or expected_amount is None or charged == expected_amount:
            return charged
        fee = _cents_to_amount(data.get("service_fee")) if "service_fee" in data else None
        if fee is not None and charged - fee == expected_amount:
            return expected_amount
        return charged
