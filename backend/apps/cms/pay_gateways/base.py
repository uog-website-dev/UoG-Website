"""The UoGPay payment-gateway contract.

Every online gateway (Telebirr, Chapa, SantimPay, ...) is one adapter class
that subclasses :class:`PaymentGateway`. The payment core only ever talks to
this interface, so it never contains gateway-specific code:

* ``initiate``      - create the order with the gateway, return its checkout URL;
* ``query``         - ask the gateway for the authoritative order status;
* ``parse_webhook`` - authenticate a gateway notification and say which order it is about;
* ``refund``        - optional; raises :class:`RefundNotSupported` by default.

Safety rules the core enforces for every gateway (adapters cannot bypass them):

* a notification is only a hint. The core always calls ``query`` before any
  status change, and ``pay_domain.apply_provider_result`` marks an order paid
  only when the merchant reference, amount and currency all match;
* a browser redirect never changes an order's status;
* in platform test mode (MOCK) every gateway is replaced by a simulated
  checkout, and real notifications are refused.

Adding a gateway: see docs/HOW_TO_ADD_A_GATEWAY.md.
"""
from __future__ import annotations

import json
import logging
import urllib.error
import urllib.request
from abc import ABC, abstractmethod
from collections.abc import Mapping
from dataclasses import dataclass
from decimal import Decimal
from typing import ClassVar

logger = logging.getLogger("apps.cms.pay_gateways")


# --------------------------------------------------------------------------- errors

class ProviderError(Exception):
    """The gateway refused the request or could not be reached.

    ``status_code`` is the HTTP status the gateway answered with, if any.
    Messages must never contain credentials.
    """

    def __init__(self, message: str = "The payment provider could not be reached.", *, status_code: int | None = None):
        super().__init__(message)
        self.status_code = status_code


class ProviderNotConfigured(ProviderError):
    """Credentials for this gateway are not configured on the server."""


class WebhookRejected(ProviderError):
    """A notification failed authentication or could not be read. Answered with 4xx."""


class RefundNotSupported(ProviderError):
    """This gateway has no refund API (or it is switched off for the merchant)."""


# --------------------------------------------------------------------------- unified models

@dataclass(frozen=True)
class CheckoutStart:
    checkout_url: str
    provider_reference: str = ""


@dataclass(frozen=True)
class ProviderResult:
    """A gateway's answer about one order, in UoGPay terms.

    ``status`` is PAID | PENDING | FAILED | EXPIRED | CANCELLED. ``amount`` is in
    major units (e.g. 250.00 ETB), whatever unit the gateway itself uses.
    """

    merchant_reference: str
    status: str
    provider_reference: str = ""
    provider_status: str = ""
    amount: Decimal | None = None
    currency: str = ""
    payload: dict | None = None


@dataclass(frozen=True)
class RefundResult:
    status: str  # PENDING | SUCCESS | FAILED
    provider_reference: str = ""
    amount: Decimal | None = None


@dataclass(frozen=True)
class WebhookRequest:
    """What the core hands an adapter: the raw bytes, so signatures over the exact body can be checked."""

    body: bytes
    headers: Mapping[str, str]

    def header(self, name: str) -> str:
        # Django's request.headers is already case-insensitive; plain dicts (tests) are matched loosely.
        value = self.headers.get(name)
        if value is None:
            lowered = name.lower()
            value = next((v for k, v in self.headers.items() if k.lower() == lowered), "")
        return str(value or "")

    def json(self) -> dict | None:
        try:
            data = json.loads(self.body.decode() or "{}")
        except (UnicodeDecodeError, ValueError):
            return None
        return data if isinstance(data, dict) else None


@dataclass(frozen=True)
class WebhookClaim:
    """An authenticated notification. ``ignored`` means it is genuine but not about a payment (e.g. a payout)."""

    merchant_reference: str = ""
    status: str = ""
    ignored: bool = False


@dataclass(frozen=True)
class SettingField:
    """One credential or option a platform administrator enters for a gateway.

    Generic gateways store these in ``PayPlatformConfig.gateway_settings``; secret
    values are encrypted at rest and never returned by any API. The admin screen
    renders the form from this description, so a new gateway needs no UI code.
    """

    key: str
    label: str
    secret: bool = False
    required: bool = True
    kind: str = "text"  # text | textarea | choice
    choices: tuple[tuple[str, str], ...] = ()
    default: str = ""
    help: str = ""
    max_length: int = 500
    # Changing this value (e.g. sandbox -> live) is refused while checkouts with this gateway are open.
    locks_open_checkouts: bool = False

    def describe(self) -> dict:
        return {
            "key": self.key, "label": self.label, "secret": self.secret, "required": self.required, "kind": self.kind,
            "choices": [{"value": value, "label": label} for value, label in self.choices], "default": self.default,
            "help": self.help, "max_length": self.max_length,
        }


# --------------------------------------------------------------------------- HTTP

def http_json(url: str, body: dict | None, headers: dict, timeout: int = 20, method: str = "POST", context=None) -> dict:
    """JSON request to a gateway. Always returns a dict or raises ProviderError.

    The gateway's own error code/message (never our credentials) is kept in the
    exception message so administrators can see why a request was refused.
    """
    data = None if body is None else json.dumps(body).encode()
    request_headers = {"Content-Type": "application/json", "Accept": "application/json", **headers} if data is not None else {"Accept": "application/json", **headers}
    # urllib's default User-Agent is refused by some gateway edges (Cloudflare 1010).
    request_headers.setdefault("User-Agent", "UoGPay")
    request = urllib.request.Request(url, data=data, method=method, headers=request_headers)
    try:
        with urllib.request.urlopen(request, timeout=timeout, context=context) as response:  # noqa: S310 - fixed https base URLs only
            raw = response.read(1_000_000)
    except urllib.error.HTTPError as error:
        detail = _error_detail(error)
        raise ProviderError(f"Provider returned HTTP {error.code}{detail}.", status_code=error.code) from error
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        raise ProviderError("The payment provider could not be reached.") from error
    try:
        reply = json.loads(raw.decode() or "{}")
    except (UnicodeDecodeError, ValueError) as error:
        raise ProviderError("The payment provider sent a reply that is not JSON.") from error
    if not isinstance(reply, dict):
        raise ProviderError("The payment provider sent an unexpected reply.")
    return reply


def _error_detail(error: urllib.error.HTTPError) -> str:
    try:
        reply = json.loads(error.read(20_000).decode() or "{}")
    except Exception:  # noqa: BLE001 - best effort only
        return ""
    if not isinstance(reply, dict):
        return ""
    data = reply.get("data") if isinstance(reply.get("data"), dict) else {}
    parts = [str(value)[:120] for value in (reply.get("code") or data.get("code"), reply.get("message") or reply.get("reason") or reply.get("Reason") or reply.get("msg")) if value]
    return f" ({': '.join(parts)})" if parts else ""


def money(value) -> Decimal | None:
    """Parse a gateway amount in major units. None when missing or not a finite number."""
    if value in (None, "") or isinstance(value, bool):
        return None
    try:
        amount = Decimal(str(value).strip())
    except ArithmeticError:
        return None
    return amount if amount.is_finite() else None


def pem(value: str, kind: str) -> str:
    """Accept a PEM block, a PEM with literal \\n escapes, or bare base64."""
    text = (value or "").strip().replace("\\n", "\n")
    if "-----BEGIN" in text:
        return text
    body = "\n".join(text[i:i + 64] for i in range(0, len(text), 64))
    return f"-----BEGIN {kind}-----\n{body}\n-----END {kind}-----\n"


# --------------------------------------------------------------------------- the contract

WEBHOOK_STATUS = {"accepted": 200, "ignored": 200, "rejected": 401, "unknown_order": 404, "retry": 503, "unavailable": 503}


class PaymentGateway(ABC):
    """Base class for every online payment gateway adapter.

    Subclasses set ``code`` (upper case, at most 16 characters, stored on each
    payment method and transaction), ``label`` and ``settings_fields``, and
    implement ``initiate``, ``query`` and ``parse_webhook``.
    """

    code: ClassVar[str]
    label: ClassVar[str]
    settings_fields: ClassVar[tuple[SettingField, ...]] = ()
    # True for Telebirr and Chapa, whose settings predate the generic store and live in their own columns.
    dedicated_settings: ClassVar[bool] = False
    supports_refund: ClassVar[bool] = False
    is_mock: ClassVar[bool] = False

    # -- settings
    def settings(self) -> dict:
        """Effective settings (secrets decrypted). Server-side use only."""
        from apps.cms import pay_platform

        return pay_platform.gateway_values(self)

    def missing_in(self, values: dict) -> list[str]:
        """Labels of required settings that are still empty."""
        return [item.label for item in self.settings_fields if item.required and not str(values.get(item.key) or "").strip()]

    def validate_settings(self, values: dict) -> dict[str, list[str]]:
        """Field-level errors for complete or partial settings, e.g. a malformed key. Called before saving."""
        return {}

    def has_settings(self) -> bool:
        return not self.missing_in(self.settings())

    def is_configured(self) -> bool:
        """Ready to take real payments: platform in live mode and every required setting present."""
        from apps.cms import pay_platform

        return pay_platform.mode() == "LIVE" and self.has_settings()

    def missing_settings(self) -> list[str]:
        from apps.cms import pay_platform

        current = pay_platform.mode()
        if current == "OFFLINE":
            return [f"{self.label} is switched off: the platform is set to bank transfers only."]
        if current is None:
            return ["UoGPay settings have not been saved by a platform administrator."]
        if current == "MOCK":
            return []
        return self.missing_in(self.settings())

    # -- test vs live
    def uses_test_environment(self) -> bool:
        """True when live mode talks to the gateway's sandbox (e.g. a Chapa test key).

        Orders created then are marked as tests, so their receipts are never official.
        """
        return False

    def settles(self, transaction) -> bool:
        """Whether this adapter may confirm ``transaction``: a sandbox settles only test orders, live only real ones."""
        return bool(transaction.is_test) == self.uses_test_environment()

    # -- operations
    @abstractmethod
    def initiate(self, transaction, *, notify_url: str, return_url: str) -> CheckoutStart:
        """Create the order with the gateway. Raise ProviderNotConfigured or ProviderError."""

    @abstractmethod
    def query(self, transaction) -> ProviderResult:
        """The gateway's authoritative status for ``transaction``. Raise ProviderError when unknown."""

    @abstractmethod
    def parse_webhook(self, request: WebhookRequest) -> WebhookClaim:
        """Authenticate a notification. Raise WebhookRejected when it is not genuine."""

    def refund(self, transaction, *, amount: Decimal | None = None, reason: str = "") -> RefundResult:
        raise RefundNotSupported(f"{self.label} refunds are not available through UoGPay.")

    def check_connection(self) -> str:
        """Prove the saved credentials work without creating a payment. Returns a short message or raises ProviderError."""
        raise ProviderError(f"{self.label} has no connection test.")

    def webhook_reply(self, outcome: str) -> tuple[dict, int]:
        """Body and HTTP status for a notification outcome (accepted, ignored, rejected, unknown_order, retry, unavailable)."""
        return {"status": outcome}, WEBHOOK_STATUS.get(outcome, 400)

    def mock(self) -> PaymentGateway:
        """The simulated adapter used for this gateway in platform test mode."""
        from .mock import MockGateway

        cached = getattr(self, "_mock", None)
        if cached is None:
            cached = MockGateway(self.code, self.label)
            self._mock = cached
        return cached

    def __repr__(self) -> str:
        return f"<{type(self).__name__} {self.code}>"
