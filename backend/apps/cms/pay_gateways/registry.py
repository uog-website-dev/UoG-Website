"""Gateway registry, built from ``settings.UOGPAY_GATEWAYS`` (dotted class paths).

Adding a gateway = one adapter module + one entry in that list. Nothing in the
payment core names a gateway.
"""
from __future__ import annotations

from functools import lru_cache

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.signals import setting_changed
from django.dispatch import receiver
from django.utils.module_loading import import_string

from .base import PaymentGateway

DEFAULT_GATEWAYS = (
    "apps.cms.pay_gateways.telebirr.TelebirrGateway",
    "apps.cms.pay_gateways.chapa.ChapaGateway",
    "apps.cms.pay_gateways.santimpay.SantimPayGateway",
)

# Ways to pay that are only ever offline (transfer, then verified by the finance office).
# Online gateways can also be used offline, e.g. a transfer to a Telebirr merchant number.
OFFLINE_PROVIDERS = (("CBE", "CBE (Commercial Bank of Ethiopia)"), ("BANK", "Bank transfer"))


@lru_cache(maxsize=1)
def _gateways() -> dict[str, PaymentGateway]:
    found: dict[str, PaymentGateway] = {}
    offline = {code for code, _label in OFFLINE_PROVIDERS}
    for path in getattr(settings, "UOGPAY_GATEWAYS", DEFAULT_GATEWAYS):
        cls = import_string(path)
        if not (isinstance(cls, type) and issubclass(cls, PaymentGateway)):
            raise ImproperlyConfigured(f"UOGPAY_GATEWAYS: {path} is not a PaymentGateway subclass.")
        gateway = cls()
        code = getattr(gateway, "code", "")
        if not code or code != code.upper() or len(code) > 16 or not code.replace("_", "").isalnum():
            raise ImproperlyConfigured(f"UOGPAY_GATEWAYS: {path} needs an upper-case code of at most 16 letters or digits.")
        if code in found or code in offline:
            raise ImproperlyConfigured(f"UOGPAY_GATEWAYS: the code {code} is used twice.")
        found[code] = gateway
    return found


@receiver(setting_changed)
def _reset(*, setting, **kwargs):
    if setting == "UOGPAY_GATEWAYS":
        _gateways.cache_clear()


def gateways() -> list[PaymentGateway]:
    """Every registered real gateway, in settings order."""
    return list(_gateways().values())


def get(code: str) -> PaymentGateway | None:
    """The real adapter for ``code``, whatever the platform mode."""
    return _gateways().get(str(code or "").upper())


def online(code: str) -> PaymentGateway | None:
    """The adapter to use now: the simulated one in platform test mode, else the real one."""
    from apps.cms import pay_platform

    gateway = get(code)
    if gateway is not None and pay_platform.mode() == "MOCK":
        return gateway.mock()
    return gateway


def provider_choices() -> list[tuple[str, str]]:
    """Choices for PayMethod.provider / PayTransaction.provider: gateways first, then offline-only providers."""
    return [(gateway.code, gateway.label) for gateway in gateways()] + list(OFFLINE_PROVIDERS)


def provider_codes() -> set[str]:
    return {code for code, _label in provider_choices()}


def provider_label(code: str) -> str:
    return dict(provider_choices()).get(code, code or "")


def readiness(provider: str, flow: str) -> dict:
    """Public-safe readiness of one payment method: never includes credential values."""
    if flow == "OFFLINE":
        return {"ready": True, "missing": []}
    gateway = online(provider)
    if gateway is None:
        return {"ready": False, "missing": [f"An online API adapter for {provider_label(provider)} is not available yet."]}
    return {"ready": gateway.is_configured(), "missing": gateway.missing_settings()}
