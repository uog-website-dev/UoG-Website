"""SantimPay hosted checkout adapter.

Written against SantimPay's gateway documentation (https://santimpay.com/docs/gateway/,
"as of 5 December 2026"). Every call is a JSON POST authenticated by an ES256 JWT
(``signedToken``) signed with the merchant's P-256 private key; SantimPay keeps only
the public key.

* Create: POST {base}/initiate-payment  -> {"url": ...}  (amount in ETB, minimum 5;
  token claims merchantId, amount, paymentReason, generated; valid 60 s)
* Status: POST {base}/fetch-transaction-status  (token claims id, merId)
  Final statuses COMPLETED | FAILED | CANCELLED; anything else is still pending.
* Notify: POST to notifyUrl with header ``Signed-Token``: an ES256 JWT signed with
  SantimPay's *callback* key (Developers -> Callback signing key). The claims carry
  the transaction; ``thirdPartyId`` is our merchant reference. SantimPay does not
  retry callbacks, so the status page and the reconcile job keep querying.
* Refund: the refund endpoint is disabled by SantimPay (403), so refunds are not offered.

Settings are generic (PayPlatformConfig.gateway_settings), described by ``settings_fields``.
"""
from __future__ import annotations

import time

from . import base
from .base import (
    CheckoutStart,
    PaymentGateway,
    ProviderError,
    ProviderNotConfigured,
    ProviderResult,
    SettingField,
    WebhookClaim,
    WebhookRejected,
    WebhookRequest,
)

SANTIMPAY_API = {
    "SANDBOX": "https://sandbox.santimpay.com/api/v1/gateway",
    "LIVE": "https://services.santimpay.com/api/v1/gateway",
}
SANTIMPAY_PAID = {"COMPLETED"}
SANTIMPAY_FAILED = {"FAILED"}
SANTIMPAY_CANCELLED = {"CANCELLED"}
SANTIMPAY_CURRENCIES = {"ETB", "USD", "EUR", "GBP"}
MINIMUM_AMOUNT = 5
TOKEN_LIFETIME = 60


def _load_private_key(value: str):
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    text = (value or "").strip().replace("\\n", "\n")
    key = serialization.load_pem_private_key(text.encode(), password=None)
    if not isinstance(key, ec.EllipticCurvePrivateKey) or key.curve.name != "secp256r1":
        raise ValueError("not a P-256 key")
    return key


def _load_public_key(value: str):
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    key = serialization.load_pem_public_key(base.pem(value, "PUBLIC KEY").encode())
    if not isinstance(key, ec.EllipticCurvePublicKey) or key.curve.name != "secp256r1":
        raise ValueError("not a P-256 key")
    return key


def _phone(value: str) -> str:
    """SantimPay wants +251 followed by 9 digits. Anything else is left out; the customer types it on checkout."""
    digits = "".join(char for char in (value or "") if char.isdigit())
    if digits.startswith("0") and len(digits) == 10:
        digits = "251" + digits[1:]
    elif len(digits) == 9 and digits[0] in "79":
        digits = "251" + digits
    return f"+{digits}" if digits.startswith("251") and len(digits) == 12 else ""


class SantimPayGateway(PaymentGateway):
    code = "SANTIMPAY"
    label = "SantimPay"
    settings_fields = (
        SettingField("environment", "Environment", kind="choice", choices=(("SANDBOX", "Sandbox (test payments)"), ("LIVE", "Live")),
                     default="SANDBOX", locks_open_checkouts=True,
                     help="Sandbox payments are marked as tests and never issue an official receipt."),
        SettingField("merchant_id", "Merchant ID", max_length=100, help="From the SantimPay dashboard, Developers."),
        SettingField("private_key", "Merchant private key", secret=True, kind="textarea", max_length=4000,
                     help="ES256 (P-256) key in PEM format, made with: openssl ecparam -name prime256v1 -genkey -noout. Register its public key with SantimPay."),
        SettingField("callback_public_key", "Callback signing public key", kind="textarea", max_length=2000,
                     help="SantimPay's public key for callbacks: Developers → Live → Callback signing key."),
    )

    # -- settings
    def validate_settings(self, values: dict) -> dict[str, list[str]]:
        errors: dict[str, list[str]] = {}
        if values.get("environment") not in SANTIMPAY_API:
            errors["environment"] = ["Choose Sandbox or Live."]
        if values.get("private_key"):
            try:
                _load_private_key(values["private_key"])
            except (ValueError, TypeError):
                errors["private_key"] = ["This is not an unencrypted P-256 (ES256) private key in PEM format."]
        if values.get("callback_public_key"):
            try:
                _load_public_key(values["callback_public_key"])
            except (ValueError, TypeError):
                errors["callback_public_key"] = ["This is not a P-256 (ES256) public key in PEM format."]
        merchant = str(values.get("merchant_id") or "")
        if merchant and (not merchant.isprintable() or any(char.isspace() for char in merchant)):
            errors["merchant_id"] = ["Enter the merchant ID exactly as SantimPay shows it."]
        return errors

    def uses_test_environment(self) -> bool:
        return self.settings().get("environment") != "LIVE"

    def _base(self) -> str:
        return SANTIMPAY_API.get(self.settings().get("environment") or "SANDBOX", SANTIMPAY_API["SANDBOX"])

    def _token(self, claims: dict) -> str:
        import jwt

        return jwt.encode(claims, _load_private_key(self.settings()["private_key"]), algorithm="ES256", headers={"typ": "JWT"})

    # -- operations
    def initiate(self, transaction, *, notify_url: str, return_url: str) -> CheckoutStart:
        if not self.is_configured():
            raise ProviderNotConfigured("SantimPay is not configured on this server.")
        if transaction.currency not in SANTIMPAY_CURRENCIES:
            raise ProviderError(f"SantimPay does not accept {transaction.currency}.")
        if transaction.amount < MINIMUM_AMOUNT:
            raise ProviderError(f"SantimPay requires an amount of at least {MINIMUM_AMOUNT}.00.")
        if not notify_url.startswith("https://"):
            raise ProviderNotConfigured("SantimPay needs a public https callback address. Set the public callback origin in UoGPay settings.")
        values = self.settings()
        amount = f"{transaction.amount:.2f}"
        reason = " ".join((transaction.service_name or "UoGPay payment").split())[:100]
        token = self._token({"merchantId": values["merchant_id"], "amount": amount, "paymentReason": reason, "generated": int(time.time())})
        body = {
            "id": transaction.merchant_reference,
            "amount": amount,
            "reason": reason,
            "merchantId": values["merchant_id"],
            "signedToken": token,
            "successRedirectUrl": return_url,
            "failureRedirectUrl": return_url,
            "cancelRedirectUrl": return_url,
            "notifyUrl": notify_url,
            "currency": transaction.currency,
        }
        phone = _phone(transaction.customer_phone)
        if phone:
            body["phoneNumber"] = phone
        try:
            reply = base.http_json(f"{self._base()}/initiate-payment", body, {})
        except ProviderError as error:
            if error.status_code == 409:
                raise ProviderError("SantimPay already has a payment for this order reference. Start a new payment.", status_code=409) from error
            raise
        url = str(reply.get("url") or "")
        if not url.startswith("https://"):
            raise ProviderError("SantimPay did not return a checkout link.")
        return CheckoutStart(checkout_url=url)

    def query(self, transaction) -> ProviderResult:
        if not self.is_configured():
            raise ProviderNotConfigured("SantimPay is not configured on this server.")
        values = self.settings()
        now = int(time.time())
        token = self._token({"id": transaction.merchant_reference, "merId": values["merchant_id"], "generated": now, "exp": now + TOKEN_LIFETIME})
        reply = base.http_json(f"{self._base()}/fetch-transaction-status", {
            "id": transaction.merchant_reference, "merchantId": values["merchant_id"], "signedToken": token, "fullParams": True,
        }, {})
        data = reply.get("data") if isinstance(reply.get("data"), dict) else reply
        return self._result(data, transaction.merchant_reference, expected_amount=transaction.amount)

    def parse_webhook(self, request: WebhookRequest) -> WebhookClaim:
        import jwt

        token = request.header("Signed-Token")
        values = self.settings()
        if not token or not values.get("callback_public_key"):
            raise WebhookRejected("SantimPay notification has no Signed-Token.")
        try:
            claims = jwt.decode(token, _load_public_key(values["callback_public_key"]), algorithms=["ES256"], leeway=60)
        except (jwt.PyJWTError, ValueError, TypeError) as error:
            raise WebhookRejected("SantimPay notification signature is not valid.") from error
        if not isinstance(claims, dict) or str(claims.get("merId") or "") != values.get("merchant_id"):
            raise WebhookRejected("SantimPay notification is for another merchant.")
        # Payouts and other transaction types share the notify URL; only payments settle orders.
        if str(claims.get("transactionType") or "") not in {"", "PAYMENT"}:
            return WebhookClaim(ignored=True)
        reference = str(claims.get("thirdPartyId") or "")
        if not reference:
            return WebhookClaim(ignored=True)
        return WebhookClaim(merchant_reference=reference, status=str(claims.get("Status") or "")[:40])

    def check_connection(self) -> str:
        """A status query for an order that does not exist: "record not found" means the key and merchant ID were accepted."""
        values = self.settings()
        now = int(time.time())
        probe = "uogpay-connection-check"
        token = self._token({"id": probe, "merId": values["merchant_id"], "generated": now, "exp": now + TOKEN_LIFETIME})
        try:
            base.http_json(f"{self._base()}/fetch-transaction-status", {"id": probe, "merchantId": values["merchant_id"], "signedToken": token}, {})
        except ProviderError as error:
            if error.status_code == 404:
                return "SantimPay accepted the merchant key."
            raise
        return "SantimPay accepted the merchant key."

    def _result(self, data: dict, merchant_reference: str, expected_amount=None) -> ProviderResult:
        state = str(data.get("Status") or data.get("status") or "").upper()
        status = (
            "PAID" if state in SANTIMPAY_PAID else "FAILED" if state in SANTIMPAY_FAILED
            else "CANCELLED" if state in SANTIMPAY_CANCELLED else "PENDING"
        )
        reference = data.get("santimPayTxnId") or data.get("txnId") or ""
        returned = data.get("thirdPartyId") or data.get("id") or ""
        safe_keys = ("txnId", "santimPayTxnId", "thirdPartyId", "id", "Status", "status", "amount", "totalAmount",
                     "commission", "commissionAmount", "commissionFromCustomer", "currency", "paymentVia", "paymentMethod", "refId")
        return ProviderResult(
            merchant_reference=str(returned),
            status=status,
            provider_reference=str(reference).strip()[:80] if type(reference) in (str, int) else "",
            provider_status=state[:40],
            amount=self._settled_amount(data, expected_amount),
            # SantimPay's default currency is ETB, and the default status reply omits the currency.
            currency=str(data.get("currency") or "ETB"),
            payload={key: data.get(key) for key in safe_keys if key in data},
        )

    def _settled_amount(self, data: dict, expected_amount):
        """Order amount to settle.

        The customer pays ``totalAmount``. When the merchant bears the commission, status
        reports ``amount`` as the net credit and ``totalAmount`` as the order amount.
        """
        charged = base.money(data.get("amount"))
        if charged is None or expected_amount is None or charged == expected_amount:
            return charged
        total = base.money(data.get("totalAmount"))
        commission = base.money(data.get("commission") if "commission" in data else data.get("commissionAmount"))
        if total == expected_amount and commission is not None and charged + commission == expected_amount:
            return expected_amount
        return charged
