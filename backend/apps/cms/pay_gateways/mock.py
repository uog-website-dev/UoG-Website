"""Simulated checkout used for every gateway while the platform runs UoGPay in test mode."""
from __future__ import annotations

import hashlib
import hmac
import urllib.parse

from django.conf import settings

from .base import CheckoutStart, PaymentGateway, ProviderNotConfigured, ProviderResult, WebhookClaim, WebhookRejected, WebhookRequest


def mock_checkout_token(merchant_reference: str) -> str:
    """Unguessable token that ties a simulated checkout page to one order."""
    return hmac.new(settings.SECRET_KEY.encode(), f"uogpay-mock:{merchant_reference}".encode(), hashlib.sha256).hexdigest()[:40]


class MockGateway(PaymentGateway):
    """Only orders created in test mode (``is_test``) can use it, and their receipts say no money moved.

    The outcome is chosen by the tester on /uogpay/test-checkout/; until then the order stays pending.
    """

    is_mock = True

    def __init__(self, code: str, label: str):
        self.code = code
        self.label = label

    def settings(self) -> dict:
        return {}

    def is_configured(self) -> bool:
        return True

    def missing_settings(self) -> list[str]:
        return []

    def uses_test_environment(self) -> bool:
        return True

    def initiate(self, transaction, *, notify_url: str, return_url: str) -> CheckoutStart:
        if not transaction.is_test:
            raise ProviderNotConfigured("Test checkout is only for orders created in test mode.")
        ref = urllib.parse.quote(transaction.merchant_reference, safe="")
        return CheckoutStart(checkout_url=f"/uogpay/test-checkout/{ref}?t={mock_checkout_token(transaction.merchant_reference)}")

    def query(self, transaction) -> ProviderResult:
        return ProviderResult(merchant_reference=transaction.merchant_reference, status="PENDING", provider_status="TEST_PENDING")

    def parse_webhook(self, request: WebhookRequest) -> WebhookClaim:
        raise WebhookRejected("Real provider notifications are refused in test mode.")
