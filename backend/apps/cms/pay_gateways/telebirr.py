"""Telebirr (Ethio telecom) web checkout adapter.

Settings live in the dedicated ``telebirr_*`` columns of PayPlatformConfig
(or the UOGPAY_TELEBIRR_* environment variables until a platform administrator
saves them), see pay_platform.
"""
from __future__ import annotations

import base64
import logging
import secrets
import ssl
import time
import urllib.parse
from pathlib import Path

from . import base
from .base import CheckoutStart, PaymentGateway, ProviderError, ProviderNotConfigured, ProviderResult, WebhookClaim, WebhookRejected, WebhookRequest

logger = logging.getLogger(__name__)

TELEBIRR_PAID = {"Completed", "SUCCESS", "PAY_SUCCESS"}
TELEBIRR_FAILED = {"Failure", "FAILED", "PAY_FAILED"}
TELEBIRR_CANCELLED = {"Cancelled", "CANCEL"}
TELEBIRR_EXPIRED = {"Expired", "TIMEOUT", "ORDER_CLOSED"}
# Official H5 C2B docs: the test gateway is developerportal.ethiotelebirr.et.
# Production is superapp.ethiomobilemoney.et and must keep issuing official receipts.
TELEBIRR_SANDBOX_HOSTS = {"developerportal.ethiotelebirr.et"}
# The sandbox certificate is issued by GlobalSign, but that host does not send the intermediate.
_SANDBOX_INTERMEDIATE = Path(__file__).with_name("globalsign_gcc_r3_ev_tls_ca_2025.pem")


def telebirr_canonical(fields: dict) -> str:
    """Telebirr signing string: every non-empty field except sign, sign_type and
    biz_content itself (whose members are flattened in), sorted by key."""
    flat: dict[str, str] = {}
    for key, value in fields.items():
        if key in {"sign", "sign_type"}:
            continue
        if key == "biz_content" and isinstance(value, dict):
            for inner_key, inner in value.items():
                if inner not in (None, "") and not isinstance(inner, (dict, list)):
                    flat[inner_key] = str(inner)
            continue
        if value in (None, "") or isinstance(value, (dict, list)):
            continue
        flat[key] = str(value)
    return "&".join(f"{key}={flat[key]}" for key in sorted(flat))


class TelebirrGateway(PaymentGateway):
    code = "TELEBIRR"
    label = "Telebirr"
    dedicated_settings = True

    def settings(self) -> dict:
        from apps.cms import pay_platform

        values = pay_platform.telebirr_values()
        return {**values, "base_url": (values.get("base_url") or "").rstrip("/"), "padding": (values.get("sign_padding") or "PSS").upper()}

    config = settings  # older name, kept for callers and tests

    def missing_in(self, values: dict) -> list[str]:
        from apps.cms import pay_platform

        return pay_platform.missing_live_fields(values)

    def uses_test_environment(self) -> bool:
        host = (urllib.parse.urlsplit(self.settings().get("base_url") or "").hostname or "").lower()
        return host in TELEBIRR_SANDBOX_HOSTS

    def _http(self, url: str, body: dict | None, headers: dict) -> dict:
        host = (urllib.parse.urlsplit(url).hostname or "").lower()
        if host not in TELEBIRR_SANDBOX_HOSTS:
            return base.http_json(url, body, headers)
        context = ssl.create_default_context()
        try:
            context.load_verify_locations(cafile=str(_SANDBOX_INTERMEDIATE))
        except OSError as exc:
            raise ProviderNotConfigured("Telebirr sandbox certificate is unavailable.") from exc
        return base.http_json(url, body, headers, context=context)

    # -- crypto
    def _padding(self, hashes, padding):
        if self.settings()["padding"] == "PKCS1":
            return padding.PKCS1v15()
        return padding.PSS(mgf=padding.MGF1(hashes.SHA256()), salt_length=padding.PSS.DIGEST_LENGTH)

    def sign(self, fields: dict) -> str:
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import padding

        key = serialization.load_pem_private_key(base.pem(self.settings()["private_key"], "PRIVATE KEY").encode(), password=None)
        signature = key.sign(telebirr_canonical(fields).encode(), self._padding(hashes, padding), hashes.SHA256())
        return base64.b64encode(signature).decode()

    def signature_valid(self, fields: dict) -> bool:
        from cryptography.exceptions import InvalidSignature
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import padding

        signature = fields.get("sign")
        if not isinstance(signature, str) or not signature:
            return False
        try:
            key = serialization.load_pem_public_key(base.pem(self.settings()["public_key"], "PUBLIC KEY").encode())
            key.verify(base64.b64decode(signature), telebirr_canonical(fields).encode(), self._padding(hashes, padding), hashes.SHA256())
            return True
        except (InvalidSignature, ValueError, TypeError):
            return False

    # -- API
    def _token(self) -> str:
        config = self.settings()
        reply = self._http(f"{config['base_url']}/payment/v1/token", {"appSecret": config["app_secret"]}, {"X-APP-Key": config["fabric_app_id"]})
        token = reply.get("token")
        if not token:
            raise ProviderError("Telebirr did not issue an access token.")
        return token

    def check_connection(self) -> str:
        self._token()
        return "Telebirr issued an access token."

    def _request(self, path: str, method: str, biz_content: dict) -> dict:
        config = self.settings()
        body = {
            "timestamp": str(int(time.time())),
            "nonce_str": secrets.token_hex(16),
            "method": method,
            "version": "1.0",
            "biz_content": biz_content,
        }
        body["sign"] = self.sign(body)
        body["sign_type"] = "SHA256WithRSA"
        reply = self._http(f"{config['base_url']}{path}", body, {"X-APP-Key": config["fabric_app_id"], "Authorization": self._token()})
        if str(reply.get("result", "")).upper() not in {"SUCCESS", ""} or str(reply.get("code", "0")) not in {"0", ""}:
            logger.warning("Telebirr %s refused: code=%s", method, reply.get("code"))
            raise ProviderError(str(reply.get("msg") or "Telebirr refused the request."))
        # Live query and pre-order replies are trusted only when a signature is present and valid.
        # Older sandboxes omit the signature; those replies still have to match the merchant order later.
        if reply.get("sign") and not self.signature_valid(reply):
            logger.warning("Telebirr %s returned an invalid signature.", method)
            raise ProviderError("Telebirr returned a response that could not be verified.")
        return reply

    def initiate(self, transaction, *, notify_url: str, return_url: str) -> CheckoutStart:
        if not self.is_configured():
            raise ProviderNotConfigured("Telebirr is not configured on this server.")
        config = self.settings()
        reply = self._request("/payment/v1/merchant/preOrder", "payment.preorder", {
            "notify_url": notify_url,
            "redirect_url": return_url,
            "appid": config["merchant_app_id"],
            "merch_code": config["short_code"],
            "merch_order_id": transaction.merchant_reference,
            "trade_type": "Checkout",
            "title": transaction.service_name[:64],
            "total_amount": f"{transaction.amount:.2f}",
            "trans_currency": transaction.currency,
            "timeout_express": "120m",
            "business_type": "BuyGoods",
            "payee_identifier": config["short_code"],
            "payee_identifier_type": "04",
            "payee_type": "5000",
        })
        biz = reply.get("biz_content") if isinstance(reply.get("biz_content"), dict) else {}
        prepay_id = biz.get("prepay_id")
        if not prepay_id:
            raise ProviderError("Telebirr did not return a checkout reference.")
        raw = {
            "appid": config["merchant_app_id"],
            "merch_code": config["short_code"],
            "nonce_str": secrets.token_hex(16),
            "prepay_id": prepay_id,
            "timestamp": str(int(time.time())),
        }
        signature = self.sign(raw)
        query = "&".join(f"{key}={raw[key]}" for key in sorted(raw))
        query += f"&sign={urllib.parse.quote(signature, safe='')}&sign_type=SHA256WithRSA&version=1.0&trade_type=Checkout"
        checkout = config["web_checkout_url"].rstrip("?")
        return CheckoutStart(checkout_url=f"{checkout}?{query}", provider_reference="")

    def parse_webhook(self, request: WebhookRequest) -> WebhookClaim:
        payload = request.json()
        if payload is None:
            # Accept a form-encoded notification as well as JSON.
            try:
                payload = dict(urllib.parse.parse_qsl(request.body.decode(), keep_blank_values=True))
            except UnicodeDecodeError:
                payload = {}
        if not payload or not self.signature_valid(payload):
            raise WebhookRejected("Unsigned or invalid Telebirr notification.")
        reference = str(payload.get("merch_order_id") or "")
        if not reference:
            raise WebhookRejected("Telebirr notification has no merchant order id.")
        return WebhookClaim(merchant_reference=reference, status=str(payload.get("trade_status") or "")[:40])

    def verify_callback(self, payload: dict) -> ProviderResult | None:
        """Older entry point: the notification's claim if its signature is valid, else None."""
        if not self.is_configured() or not isinstance(payload, dict) or not self.signature_valid(payload):
            return None
        return self._result(payload)

    def webhook_reply(self, outcome: str) -> tuple[dict, int]:
        # Telebirr expects {"code": "0"} for success; any other answer is retried by Telebirr.
        messages = {"accepted": ("0", "success", 200), "ignored": ("0", "success", 200),
                    "rejected": ("1", "invalid signature", 400), "unknown_order": ("1", "unknown order", 404)}
        code, msg, status = messages.get(outcome, ("1", "retry", 503))
        return {"code": code, "msg": msg}, status

    def query(self, transaction) -> ProviderResult:
        if not self.is_configured():
            raise ProviderNotConfigured("Telebirr is not configured on this server.")
        config = self.settings()
        reply = self._request("/payment/v1/merchant/queryOrder", "payment.queryorder", {
            "appid": config["merchant_app_id"],
            "merch_code": config["short_code"],
            "merch_order_id": transaction.merchant_reference,
        })
        return self._result(reply.get("biz_content") if isinstance(reply.get("biz_content"), dict) else {})

    def _result(self, data: dict) -> ProviderResult:
        state = str(data.get("trade_status") or data.get("order_status") or "")
        status = (
            "PAID" if state in TELEBIRR_PAID else "FAILED" if state in TELEBIRR_FAILED
            else "CANCELLED" if state in TELEBIRR_CANCELLED else "EXPIRED" if state in TELEBIRR_EXPIRED else "PENDING"
        )
        safe = {key: data.get(key) for key in ("merch_order_id", "payment_order_id", "trade_status", "order_status", "total_amount", "trans_currency", "trans_end_time", "trans_time") if key in data}
        reference = data.get("payment_order_id") or data.get("trans_id")
        return ProviderResult(
            merchant_reference=str(data.get("merch_order_id") or ""),
            status=status,
            provider_reference=str(reference).strip() if type(reference) in (str, int) else "",
            provider_status=state[:40],
            amount=base.money(data.get("total_amount")),
            currency=str(data.get("trans_currency") or ""),
            payload=safe,
        )
