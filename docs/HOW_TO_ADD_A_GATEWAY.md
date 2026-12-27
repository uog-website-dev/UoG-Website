# How to add a UoGPay payment gateway

A gateway is one adapter class plus one line of configuration. The payment core (checkout, status page, notifications, reconcile job, admin screens and reports) is generic and needs no changes.

## The pieces

| File | What it is |
| --- | --- |
| `backend/apps/cms/pay_gateways/base.py` | `PaymentGateway` (the contract), the shared models (`CheckoutStart`, `ProviderResult`, `WebhookRequest`, `WebhookClaim`, `RefundResult`, `SettingField`), the errors (`ProviderError`, `ProviderNotConfigured`, `WebhookRejected`, `RefundNotSupported`) and `http_json` |
| `backend/apps/cms/pay_gateways/registry.py` | Loads `settings.UOGPAY_GATEWAYS` and answers `get(code)`, `online(code)` (the simulated adapter in test mode), `provider_choices()` and `readiness()` |
| `backend/apps/cms/pay_gateways/mock.py` | The simulated checkout every gateway uses in platform test mode |
| `backend/apps/cms/pay_gateways/telebirr.py`, `chapa.py`, `santimpay.py` | The built-in adapters. Use `santimpay.py` as the reference for a new one |
| `backend/config/settings.py` | `UOGPAY_GATEWAYS`: the dotted path of every installed adapter |

## What the core guarantees, whatever the adapter does

- A notification is only a hint. After `parse_webhook` accepts one, the core always calls `query`, and `pay_domain.apply_provider_result` marks the order paid only if the merchant reference, the amount and the currency all match, and the gateway's reference is not already used by another order.
- A browser redirect never changes an order's status.
- In platform test mode the adapter is replaced by `MockGateway`, and real notifications are refused.
- An order is settled only by the adapter for its own environment (`settles`): sandbox orders by a sandbox, live orders by live.
- Settings marked `secret` are encrypted at rest and never returned by any API.

## Steps

### 1. Write the adapter

Create `backend/apps/cms/pay_gateways/<name>.py`. This example is for a made-up gateway called "Birr Pay":

```python
"""Birr Pay hosted checkout. API reference: https://docs.birrpay.example/v1"""
from __future__ import annotations

import hashlib
import hmac

from . import base
from .base import (
    CheckoutStart, PaymentGateway, ProviderNotConfigured, ProviderResult,
    SettingField, WebhookClaim, WebhookRejected, WebhookRequest,
)

API = {"SANDBOX": "https://sandbox.birrpay.example/v1", "LIVE": "https://api.birrpay.example/v1"}


class BirrPayGateway(PaymentGateway):
    code = "BIRRPAY"            # upper case, at most 16 characters; stored on methods and payments
    label = "Birr Pay"
    settings_fields = (         # the admin form is built from this, with no frontend code
        SettingField("environment", "Environment", kind="choice", default="SANDBOX",
                     choices=(("SANDBOX", "Sandbox (test payments)"), ("LIVE", "Live")), locks_open_checkouts=True),
        SettingField("api_key", "API key", secret=True),
        SettingField("webhook_secret", "Webhook secret", secret=True),
    )

    def uses_test_environment(self) -> bool:
        return self.settings()["environment"] != "LIVE"      # sandbox payments get TEST receipts

    def _headers(self) -> dict:
        return {"Authorization": f"Bearer {self.settings()['api_key']}"}

    def initiate(self, transaction, *, notify_url: str, return_url: str) -> CheckoutStart:
        if not self.is_configured():
            raise ProviderNotConfigured("Birr Pay is not configured on this server.")
        reply = base.http_json(f"{API[self.settings()['environment']]}/checkouts", {
            "reference": transaction.merchant_reference,
            "amount": f"{transaction.amount:.2f}",
            "currency": transaction.currency,
            "notify_url": notify_url,       # /api/v1/uogpay/callbacks/birrpay/
            "return_url": return_url,       # the customer's status page; never trusted
        }, self._headers())
        return CheckoutStart(checkout_url=str(reply.get("checkout_url") or ""))

    def query(self, transaction) -> ProviderResult:
        reply = base.http_json(f"{API[self.settings()['environment']]}/checkouts/{transaction.merchant_reference}",
                               None, self._headers(), method="GET")
        state = str(reply.get("state") or "").upper()
        return ProviderResult(
            merchant_reference=str(reply.get("reference") or ""),
            status={"PAID": "PAID", "FAILED": "FAILED", "CANCELLED": "CANCELLED"}.get(state, "PENDING"),
            provider_reference=str(reply.get("id") or ""),
            provider_status=state[:40],
            amount=base.money(reply.get("amount")),             # major units, e.g. Decimal("250.00")
            currency=str(reply.get("currency") or ""),
        )

    def parse_webhook(self, request: WebhookRequest) -> WebhookClaim:
        expected = hmac.new(self.settings()["webhook_secret"].encode(), request.body, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, request.header("X-BirrPay-Signature")):
            raise WebhookRejected("Invalid Birr Pay signature.")                          # answered with 401
        payload = request.json() or {}
        if payload.get("type") != "checkout":
            return WebhookClaim(ignored=True)                                             # genuine, not a payment
        return WebhookClaim(merchant_reference=str(payload.get("reference") or ""), status=str(payload.get("state") or ""))
```

Rules for adapters:

- **Map every status to PAID, PENDING, FAILED, CANCELLED or EXPIRED.** Map anything unknown or not final to `PENDING`. Closing an order too early can lead a customer to pay twice.
- **Return amounts in major units.** If the gateway uses cents, convert, and return `None` for anything that is not a whole number of cents.
- **Call HTTP only through `base.http_json`.** It always returns a dict or raises `ProviderError` with `status_code`. Tests replace it.
- **Verify the signature over the raw bytes.** Use `request.body`. Never verify over re-serialised JSON.
- **Never put credentials in exception messages or logs.**
- **Optional overrides:**
  - `validate_settings`: reject malformed keys when they are saved.
  - `check_connection`: used by "Test connection"; return a message or raise `ProviderError`.
  - `refund`: also set `supports_refund = True`.
  - `webhook_reply`: for gateways that need a particular acknowledgement body, like Telebirr's `{"code": "0"}`.

### 2. Register it

Add the class to `UOGPAY_GATEWAYS` in `backend/config/settings.py`:

```python
UOGPAY_GATEWAYS = [
    "apps.cms.pay_gateways.telebirr.TelebirrGateway",
    "apps.cms.pay_gateways.chapa.ChapaGateway",
    "apps.cms.pay_gateways.santimpay.SantimPayGateway",
    "apps.cms.pay_gateways.birrpay.BirrPayGateway",
]
```

Nothing else needs to change:

- **No migration.** Provider choices are a callable over the registry.
- **No frontend code.**
  - The platform settings screen renders the gateway's `settings_fields`.
  - The method editor and the transaction filter read `GET /api/v1/sites/{id}/pay/providers/`.
- **No new route.** The notification URL is `/api/v1/uogpay/callbacks/birrpay/`, handled by `GatewayCallback`.

### 3. Test it

Copy the SantimPay tests in `backend/apps/cms/tests/test_uogpay_gateways.py`:

- Patch `apps.cms.pay_gateways.base.http_json`.
- Check that a forged notification gets 401.
- Check that a genuine notification only leads to a paid order when `query` confirms it with the same amount.
- Check that sandbox orders get `TEST-` receipts.

`test_a_gateway_is_added_by_configuration_alone` shows the whole flow for an adapter defined only in a test module.

### 4. Go live

1. Enter the credentials in **Modules → UoGPay settings**, using the sandbox environment first.
2. Give the gateway the notification URL shown there.
3. Add a payment method on a site, make a sandbox payment and check that it produces a TEST receipt.
4. Switch the gateway to live.
