"""Deprecated: UoGPay gateways now live in ``apps.cms.pay_gateways``.

This module only re-exports the old names so existing imports keep working.
New code should use ``pay_gateways`` (``pay_gateways.online(code)``,
``gateway.settles(txn)``, ``pay_gateways.readiness(...)``).
"""
from __future__ import annotations

from .pay_gateways import registry
from .pay_gateways.base import (  # noqa: F401
    CheckoutStart,
    ProviderError,
    ProviderNotConfigured,
    ProviderResult,
    http_json as _http_json,
    pem as _pem,
)
from .pay_gateways.chapa import CHAPA_API, ChapaGateway as ChapaProvider, chapa_signature_valid, re_full_hex  # noqa: F401
from .pay_gateways.mock import MockGateway as MockOnlineProvider, mock_checkout_token  # noqa: F401
from .pay_gateways.telebirr import TelebirrGateway as TelebirrProvider, telebirr_canonical  # noqa: F401


def __getattr__(name: str):
    # Resolved on use so they are always the registered instances.
    if name in {"TELEBIRR", "CHAPA"}:
        return registry.get(name)
    if name in {"MOCK_TELEBIRR", "MOCK_CHAPA"}:
        return registry.get(name.removeprefix("MOCK_")).mock()
    if name == "ONLINE_PROVIDERS":
        return {gateway.code: gateway for gateway in registry.gateways()}
    raise AttributeError(name)


def online_provider(code: str):
    return registry.online(code)


def adapter_matches(adapter, transaction) -> bool:
    return adapter is not None and adapter.settles(transaction)


def provider_readiness(provider: str, flow: str) -> dict:
    return registry.readiness(provider, flow)
