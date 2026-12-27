"""UoGPay Chapa hosted checkout: signed webhook, server verify, and test keys."""
import hashlib
import hmac
import json
from decimal import Decimal

import pytest

from apps.cms import pay_platform, pay_providers
from apps.cms.pay_gateways import base as gateway_base
from apps.cms.pay_models import PayMethod, PayPlatformConfig, PayStatus, PayTransaction
from apps.cms.tests.test_assistant import _login
from apps.cms.tests.test_uogpay import ACCESS, _catalog, _checkout, _enable
from apps.cms.tests.test_uogpay_platform import URL, _live

pytestmark = pytest.mark.django_db

SECRET = "chapa-webhook-secret"
KEY = "CHAPA_TEST_not-a-real-key"
LIVE_KEY = "CHAPA_LIVE_not-a-real-key"


def _sign(body: bytes) -> str:
    return hmac.new(SECRET.encode(), body, hashlib.sha256).hexdigest()


def _save_chapa(**overrides):
    data = {
        "mode": "LIVE", "chapa_private_key": KEY, "chapa_webhook_secret": SECRET,
        "chapa_environment": "TEST", "callback_origin": "https://www.uog.edu.et",
    }
    data.update(overrides)
    pay_platform.save(data, actor=None)
    return PayPlatformConfig.objects.get()


def test_live_chapa_only_settings_do_not_require_telebirr_and_hide_secrets(client, oidc):
    _login(client, oidc, username="platform-boss", role="platform-administrator")
    saved = client.put(URL, {
        "mode": "LIVE", "chapa_private_key": KEY, "chapa_webhook_secret": SECRET, "chapa_environment": "TEST",
    }, content_type="application/json")
    assert saved.status_code == 200, saved.content
    body = saved.json()
    assert body["ready"] and body["chapa_private_key_set"] and body["chapa_webhook_secret_set"]
    assert body["chapa_environment"] == "TEST"
    text = saved.content.decode()
    assert KEY not in text and SECRET not in text
    row = PayPlatformConfig.objects.get()
    assert row.chapa_private_key.startswith("enc:") and KEY not in row.chapa_private_key
    assert pay_platform.chapa_values()["private_key"] == KEY

    again = client.put(URL, {"mode": "LIVE", "chapa_private_key": "", "expected_updated_at": body["updated_at"]},
                       content_type="application/json")
    assert again.status_code == 200, again.content
    assert pay_platform.chapa_values()["webhook_secret"] == SECRET

    incomplete = client.put(URL, {"mode": "LIVE", "clear_chapa_webhook_secret": True,
                                  "expected_updated_at": again.json()["updated_at"]}, content_type="application/json")
    assert incomplete.status_code == 400


def test_telebirr_live_settings_still_save_without_chapa(client, oidc):
    _login(client, oidc, username="platform-boss", role="platform-administrator")
    saved = client.put(URL, _live(), content_type="application/json")
    assert saved.status_code == 200, saved.content
    assert saved.json()["ready"] is True


def test_chapa_is_paid_only_after_signed_webhook_and_server_verify(client, sites, monkeypatch):
    site, _other = sites
    _save_chapa()
    host = _enable(site)
    _catalog(site)
    method = PayMethod.objects.create(site=site, provider="CHAPA", flow="ONLINE", display_name="Chapa", is_active=True)
    state = {"status": "PENDING", "amount": 25000, "currency": "ETB", "chapa_reference": "CHTEST1"}
    seen = []

    def fake_http(url, body, headers, timeout=20, method="POST"):
        seen.append((method, url, body, headers.get("Authorization"), headers.get("Idempotency-Key")))
        if url.endswith("/v2/payments/hosted"):
            assert method == "POST" and body["amount"] == 25000 and body["currency"] == "ETB"
            assert body["merchant_reference"].startswith("UGP") and len(body["merchant_reference"]) <= 20
            assert headers["Authorization"] == f"Bearer {KEY}"
            return {"status": "success", "data": {"checkout_url": "https://checkout.chapa.global/CHTEST1"}}
        if url.endswith("/verify"):
            ref = url.rstrip("/").split("/")[-2]
            return {"status": "success", "data": {
                "merchant_reference": ref, "chapa_reference": state["chapa_reference"],
                "amount": state["amount"], "currency": state["currency"], "status": state["status"],
                "payment_method": "telebirr", "processor_reference": "TB1",
            }}
        raise AssertionError(url)

    monkeypatch.setattr(gateway_base, "http_json", fake_http)
    created = _checkout(client, host, method, reference="APP-8001").json()
    ref = created["merchant_reference"]
    assert created["is_test"] is True
    start = client.post(f"/api/v1/site-context/pay/payments/{ref}/start/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS).json()
    assert start["checkout_url"] == "https://checkout.chapa.global/CHTEST1"

    status = client.get(f"/api/v1/site-context/pay/payments/{ref}/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS).json()
    assert status["status"] == PayStatus.PENDING

    payload = {
        "webhook_type": "payment", "event": "payment.success", "status": "success", "mode": "test",
        "amount": "25000", "currency": "ETB", "merchant_reference": ref, "chapa_reference": "CHTEST1",
    }
    raw = json.dumps(payload, separators=(",", ":")).encode()
    forged = client.post("/api/v1/uogpay/callbacks/chapa/", raw, content_type="application/json",
                         HTTP_X_CHAPA_SIGNATURE="ab" * 32)
    assert forged.status_code == 401
    assert PayTransaction.objects.get(merchant_reference=ref).status == PayStatus.PENDING

    # A valid webhook is not enough while Chapa still reports the payment pending.
    pending = client.post("/api/v1/uogpay/callbacks/chapa/", raw, content_type="application/json",
                          HTTP_X_CHAPA_SIGNATURE=_sign(raw))
    assert pending.status_code == 200
    assert PayTransaction.objects.get(merchant_reference=ref).status == PayStatus.PENDING

    state["status"] = "SUCCESS"
    state["amount"] = 100
    mismatch = client.post("/api/v1/uogpay/callbacks/chapa/", raw, content_type="application/json",
                           HTTP_X_CHAPA_SIGNATURE=_sign(raw))
    assert mismatch.status_code == 503
    assert PayTransaction.objects.get(merchant_reference=ref).status == PayStatus.PENDING

    state["amount"] = 25000
    paid = client.post("/api/v1/uogpay/callbacks/chapa/", raw, content_type="application/json",
                       HTTP_X_CHAPA_SIGNATURE=_sign(raw))
    assert paid.status_code == 200
    order = PayTransaction.objects.get(merchant_reference=ref)
    assert order.status == PayStatus.PAID and order.is_test and order.receipt_number == f"TEST-{ref}"
    assert order.provider_reference == "CHTEST1"
    receipt = order.receipt_number
    client.post("/api/v1/uogpay/callbacks/chapa/", raw, content_type="application/json", HTTP_X_CHAPA_SIGNATURE=_sign(raw))
    order.refresh_from_db()
    assert order.receipt_number == receipt and order.events.filter(kind="PAID").count() == 1


def test_chapa_live_key_issues_an_official_receipt(client, sites, monkeypatch):
    site, _other = sites
    _save_chapa(chapa_environment="LIVE", chapa_private_key=LIVE_KEY)
    host = _enable(site)
    _catalog(site)
    method = PayMethod.objects.create(site=site, provider="CHAPA", flow="ONLINE", display_name="Chapa", is_active=True)

    def fake_http(url, body, headers, timeout=20, method="POST"):
        if url.endswith("/hosted"):
            return {"status": "success", "data": {"checkout_url": "https://checkout.chapa.global/CHLIVE1"}}
        ref = url.rstrip("/").split("/")[-2]
        return {"status": "success", "data": {
            "merchant_reference": ref, "chapa_reference": "CHLIVE1", "amount": 25000, "currency": "ETB", "status": "SUCCESS",
        }}

    monkeypatch.setattr(gateway_base, "http_json", fake_http)
    created = _checkout(client, host, method, reference="APP-8002").json()
    assert created["is_test"] is False
    ref = created["merchant_reference"]
    client.post(f"/api/v1/site-context/pay/payments/{ref}/start/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS)
    payload = json.dumps({
        "webhook_type": "payment", "event": "payment.success", "status": "success", "mode": "live",
        "merchant_reference": ref, "chapa_reference": "CHLIVE1", "amount": "25000", "currency": "ETB",
    }, separators=(",", ":")).encode()
    assert client.post("/api/v1/uogpay/callbacks/chapa/", payload, content_type="application/json",
                       HTTP_X_CHAPA_SIGNATURE=_sign(payload)).status_code == 200
    order = PayTransaction.objects.get(merchant_reference=ref)
    assert order.status == PayStatus.PAID and not order.is_test and order.receipt_number.startswith("UOG-")


def test_mock_mode_simulates_chapa_and_refuses_real_webhooks(client, sites):
    site, _other = sites
    PayPlatformConfig.objects.create(mode="MOCK")
    host = _enable(site)
    _catalog(site)
    method = PayMethod.objects.create(site=site, provider="CHAPA", flow="ONLINE", display_name="Chapa", is_active=True)
    created = _checkout(client, host, method, reference="APP-8003").json()
    ref = created["merchant_reference"]
    start = client.post(f"/api/v1/site-context/pay/payments/{ref}/start/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS).json()
    assert start["checkout_url"].startswith(f"/uogpay/test-checkout/{ref}?t=")
    payload = json.dumps({"webhook_type": "payment", "merchant_reference": ref}, separators=(",", ":")).encode()
    assert client.post("/api/v1/uogpay/callbacks/chapa/", payload, content_type="application/json",
                       HTTP_X_CHAPA_SIGNATURE=_sign(payload)).status_code == 503


def test_chapa_amount_is_converted_from_cents():
    result = pay_providers.CHAPA._result({
        "merchant_reference": "UGP1", "amount": 25000, "currency": "ETB", "status": "SUCCESS", "chapa_reference": "CH1",
    }, "UGP1")
    assert result.amount == Decimal("250.00") and result.status == "PAID"
