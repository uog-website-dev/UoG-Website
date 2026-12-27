"""Pluggable gateways: config-based registration, SantimPay, and the Chapa audit fixes."""
import hashlib
import hmac
import io
import json
import time
import urllib.error
from decimal import Decimal

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from django.core.exceptions import ImproperlyConfigured

from apps.cms import pay_gateways, pay_platform
from apps.cms.pay_gateways import base as gateway_base
from apps.cms.pay_gateways import registry
from apps.cms.pay_gateways.base import CheckoutStart, PaymentGateway, ProviderError, ProviderResult, SettingField, WebhookClaim, WebhookRejected
from apps.cms.pay_gateways.chapa import ChapaGateway
from apps.cms.pay_models import PayMethod, PayPlatformConfig, PayStatus, PayTransaction
from apps.cms.tests.test_assistant import _login
from apps.cms.tests.test_uogpay import ACCESS, _catalog, _checkout, _enable
from apps.cms.tests.test_uogpay_platform import URL

pytestmark = pytest.mark.django_db

BUILT_IN = list(registry.DEFAULT_GATEWAYS)


# --------------------------------------------------------------------------- a gateway added by configuration only

class EchoGateway(PaymentGateway):
    """A minimal third-party adapter: nothing in the core knows about it."""

    code = "ECHO"
    label = "Echo Pay"
    settings_fields = (
        SettingField("api_key", "API key", secret=True),
        SettingField("shop", "Shop ID"),
    )
    answer = {"status": "PENDING"}

    def initiate(self, transaction, *, notify_url, return_url):
        assert notify_url.endswith("/api/v1/uogpay/callbacks/echo/")
        return CheckoutStart(checkout_url=f"https://echo.test/pay/{transaction.merchant_reference}", provider_reference="")

    def query(self, transaction):
        return ProviderResult(merchant_reference=transaction.merchant_reference, status=self.answer["status"],
                              provider_reference="ECHO-1", provider_status=self.answer["status"],
                              amount=transaction.amount, currency=transaction.currency)

    def parse_webhook(self, request):
        if request.header("X-Echo-Key") != self.settings()["api_key"]:
            raise WebhookRejected("bad key")
        return WebhookClaim(merchant_reference=(request.json() or {}).get("ref", ""))


@pytest.fixture
def echo(settings):
    settings.UOGPAY_GATEWAYS = [*BUILT_IN, "apps.cms.tests.test_uogpay_gateways.EchoGateway"]
    yield registry.get("ECHO")
    registry._gateways.cache_clear()


def test_a_gateway_is_added_by_configuration_alone(client, oidc, sites, echo):
    site, _other = sites
    assert ("ECHO", "Echo Pay") in pay_gateways.provider_choices()
    assert PayMethod._meta.get_field("provider").choices  # callable choices include it, no migration needed

    _login(client, oidc, username="platform-boss", role="platform-administrator")
    status = client.get(URL).json()
    described = next(item for item in status["gateways"] if item["code"] == "ECHO")
    assert [field["key"] for field in described["fields"]] == ["api_key", "shop"]
    assert described["webhook_url"].endswith("/api/v1/uogpay/callbacks/echo/")

    # Half-entered settings are refused in live mode, with errors on the gateway's own fields.
    bad = client.put(URL, {"mode": "LIVE", "gateways": {"ECHO": {"shop": "S1"}}}, content_type="application/json")
    assert bad.status_code == 400
    assert bad.json()["error"]["details"]["gateways"]["ECHO"]["api_key"]
    unknown = client.put(URL, {"mode": "LIVE", "gateways": {"NOPE": {"x": "y"}}}, content_type="application/json")
    assert unknown.status_code == 400

    saved = client.put(URL, {"mode": "LIVE", "gateways": {"ECHO": {"api_key": "echo-secret-1", "shop": "S1"}}},
                       content_type="application/json")
    assert saved.status_code == 200, saved.content
    assert saved.json()["ready"] is True and "echo-secret-1" not in saved.content.decode()
    row = PayPlatformConfig.objects.get()
    assert row.gateway_settings["ECHO"]["api_key"].startswith("enc:") and row.gateway_settings["ECHO"]["shop"] == "S1"
    assert echo.settings() == {"api_key": "echo-secret-1", "shop": "S1"}
    # A blank secret keeps the stored value.
    client.put(URL, {"mode": "LIVE", "gateways": {"ECHO": {"api_key": "", "shop": "S2"}}}, content_type="application/json")
    assert echo.settings() == {"api_key": "echo-secret-1", "shop": "S2"}

    # The whole payment flow runs through the shared core.
    host = _enable(site)
    _catalog(site)
    method = PayMethod.objects.create(site=site, provider="ECHO", flow="ONLINE", display_name="Echo", is_active=True)
    ref = _checkout(client, host, method, reference="APP-9001").json()["merchant_reference"]
    start = client.post(f"/api/v1/site-context/pay/payments/{ref}/start/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS).json()
    assert start["checkout_url"] == f"https://echo.test/pay/{ref}"

    body = json.dumps({"ref": ref})
    assert client.post("/api/v1/uogpay/callbacks/echo/", body, content_type="application/json", HTTP_X_ECHO_KEY="wrong").status_code == 401
    assert client.post("/api/v1/uogpay/callbacks/echo/", body, content_type="application/json", HTTP_X_ECHO_KEY="echo-secret-1").status_code == 200
    assert PayTransaction.objects.get(merchant_reference=ref).status == PayStatus.PENDING
    echo.answer["status"] = "PAID"
    try:
        assert client.post("/api/v1/uogpay/callbacks/echo/", body, content_type="application/json", HTTP_X_ECHO_KEY="echo-secret-1").status_code == 200
    finally:
        echo.answer["status"] = "PENDING"
    order = PayTransaction.objects.get(merchant_reference=ref)
    assert order.status == PayStatus.PAID and order.provider_reference == "ECHO-1" and not order.is_test
    assert order.get_provider_display() == "Echo Pay"


def test_unknown_gateway_callback_is_404(client):
    assert client.post("/api/v1/uogpay/callbacks/nope/", "{}", content_type="application/json").status_code == 404
    assert client.post("/api/v1/uogpay/callbacks/CHAPA/", "{}", content_type="application/json").status_code == 404


def test_misconfigured_gateway_list_fails_loudly(settings):
    settings.UOGPAY_GATEWAYS = [*BUILT_IN, "apps.cms.pay_gateways.telebirr.TelebirrGateway"]
    try:
        with pytest.raises(ImproperlyConfigured):
            registry.gateways()
        settings.UOGPAY_GATEWAYS = ["apps.cms.pay_models.PayMethod"]
        with pytest.raises(ImproperlyConfigured):
            registry.gateways()
    finally:
        settings.UOGPAY_GATEWAYS = BUILT_IN
        registry._gateways.cache_clear()


def test_mock_mode_replaces_every_gateway(echo):
    PayPlatformConfig.objects.create(mode="MOCK")
    for code in ("TELEBIRR", "CHAPA", "SANTIMPAY", "ECHO"):
        adapter = pay_gateways.online(code)
        assert adapter.is_mock and adapter.code == code and adapter.is_configured()


# --------------------------------------------------------------------------- SantimPay

def _ec_pair():
    key = ec.generate_private_key(ec.SECP256R1())
    private = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL, serialization.NoEncryption()).decode()
    public = key.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo).decode()
    return key, private, public


@pytest.fixture
def santimpay():
    merchant_key, merchant_private, merchant_public = _ec_pair()
    callback_key, _callback_private, callback_public = _ec_pair()
    pay_platform.save({"mode": "LIVE", "callback_origin": "https://www.uog.edu.et", "gateways": {"SANTIMPAY": {
        "environment": "SANDBOX", "merchant_id": "MER-1", "private_key": merchant_private, "callback_public_key": callback_public,
    }}}, actor=None)
    return {"merchant_public": merchant_public, "callback_key": callback_key}


def _santim_method(site):
    return PayMethod.objects.create(site=site, provider="SANTIMPAY", flow="ONLINE", display_name="SantimPay", is_active=True)


def test_santimpay_settings_are_validated_and_secret(client, oidc):
    _login(client, oidc, username="platform-boss", role="platform-administrator")
    _key, private, public = _ec_pair()
    bad = client.put(URL, {"mode": "LIVE", "gateways": {"SANTIMPAY": {
        "environment": "MARS", "merchant_id": "MER 1", "private_key": "not a key", "callback_public_key": "nope",
    }}}, content_type="application/json")
    assert bad.status_code == 400
    assert {"environment", "merchant_id", "private_key", "callback_public_key"} <= set(bad.json()["error"]["details"]["gateways"]["SANTIMPAY"])
    rsa_like = client.put(URL, {"mode": "LIVE", "gateways": {"SANTIMPAY": {"private_key": public}}}, content_type="application/json")
    assert rsa_like.status_code == 400

    saved = client.put(URL, {"mode": "LIVE", "gateways": {"SANTIMPAY": {
        "environment": "SANDBOX", "merchant_id": "MER-1", "private_key": private, "callback_public_key": public,
    }}}, content_type="application/json")
    assert saved.status_code == 200, saved.content
    assert private not in saved.content.decode()
    described = next(item for item in saved.json()["gateways"] if item["code"] == "SANTIMPAY")
    secret = next(field for field in described["fields"] if field["key"] == "private_key")
    assert secret["value"] == "" and secret["set"] is True and described["test_environment"] is True


def test_santimpay_pays_only_after_signed_callback_and_status_query(client, sites, monkeypatch, santimpay):
    site, _other = sites
    host = _enable(site)
    _catalog(site)
    method = _santim_method(site)
    state = {"Status": "PENDING_PAYMENT", "amount": "250.00", "currency": "ETB"}
    seen = []

    def fake_http(url, body, headers, timeout=20, method="POST"):
        claims = jwt.decode(body["signedToken"], santimpay["merchant_public"], algorithms=["ES256"])
        seen.append((url, body, claims))
        if url.endswith("/initiate-payment"):
            assert url.startswith("https://sandbox.santimpay.com/api/v1/gateway")
            assert claims["merchantId"] == "MER-1" and claims["amount"] == body["amount"] == "250.00"
            assert claims["paymentReason"] == body["reason"] and abs(claims["generated"] - time.time()) < 30
            assert body["notifyUrl"] == "https://www.uog.edu.et/api/v1/uogpay/callbacks/santimpay/"
            return {"url": "https://sandbox.santimpay.com/?data=abc&m=true"}
        if url.endswith("/fetch-transaction-status"):
            assert claims == {**claims, "id": body["id"], "merId": "MER-1"} and body["fullParams"] is True
            return {"data": {"thirdPartyId": body["id"], "txnId": "SP-TXN-1", **state}}
        raise AssertionError(url)

    monkeypatch.setattr(gateway_base, "http_json", fake_http)
    created = _checkout(client, host, method, reference="APP-9101").json()
    ref = created["merchant_reference"]
    assert created["is_test"] is True  # sandbox
    start = client.post(f"/api/v1/site-context/pay/payments/{ref}/start/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS).json()
    assert start["checkout_url"].startswith("https://sandbox.santimpay.com/")

    def notify(claims, key=santimpay["callback_key"], header="HTTP_SIGNED_TOKEN"):
        token = jwt.encode({"merId": "MER-1", "thirdPartyId": ref, "Status": "COMPLETED", "iat": int(time.time()), **claims}, key, algorithm="ES256")
        return client.post("/api/v1/uogpay/callbacks/santimpay/", json.dumps(claims), content_type="application/json", **{header: token})

    forger, _p, _q = _ec_pair()
    assert notify({}, key=forger).status_code == 401
    assert client.post("/api/v1/uogpay/callbacks/santimpay/", "{}", content_type="application/json").status_code == 401
    assert notify({"merId": "OTHER"}).status_code == 401
    assert notify({"transactionType": "GATEWAY_PAYOUT"}).status_code == 200
    assert PayTransaction.objects.get(merchant_reference=ref).status == PayStatus.PENDING

    # Signed "COMPLETED" claim, but SantimPay still reports the payment pending: nothing changes.
    assert notify({}).status_code == 200
    assert PayTransaction.objects.get(merchant_reference=ref).status == PayStatus.PENDING

    state.update(Status="COMPLETED", amount="25.00")
    assert notify({}).status_code == 503
    assert PayTransaction.objects.get(merchant_reference=ref).status == PayStatus.PENDING

    state.update(amount="250.00")
    assert notify({}).status_code == 200
    order = PayTransaction.objects.get(merchant_reference=ref)
    assert order.status == PayStatus.PAID and order.provider_reference == "SP-TXN-1"
    assert order.is_test and order.receipt_number == f"TEST-{ref}"


def test_santimpay_live_environment_issues_official_receipts_and_maps_statuses(client, sites, monkeypatch, santimpay):
    site, _other = sites
    row = PayPlatformConfig.objects.get()
    pay_platform.save({"mode": "LIVE", "gateways": {"SANTIMPAY": {"environment": "LIVE"}}, "expected_updated_at": row.updated_at.isoformat()}, actor=None)
    adapter = registry.get("SANTIMPAY")
    assert adapter.uses_test_environment() is False
    for status, expected in (("COMPLETED", "PAID"), ("FAILED", "FAILED"), ("CANCELLED", "CANCELLED"),
                             ("PENDING_PIN", "PENDING"), ("SOMETHING_NEW", "PENDING")):
        assert adapter._result({"Status": status, "amount": "5"}, "UGP1").status == expected
    # The default (non-fullParams) reply shape is understood too.
    result = adapter._result({"status": "COMPLETED", "amount": "250.00", "santimPayTxnId": "SP-9", "id": "UGP1"}, "UGP1")
    assert (result.status, result.amount, result.currency, result.provider_reference) == ("PAID", Decimal("250.00"), "ETB", "SP-9")

    host = _enable(site)
    _catalog(site)
    method = _santim_method(site)
    monkeypatch.setattr(gateway_base, "http_json", lambda url, *a, **k: {"url": "https://services.santimpay.com/?data=x"}
                        if url.startswith("https://services.santimpay.com/") else pytest.fail(url))
    created = _checkout(client, host, method, reference="APP-9102").json()
    assert created["is_test"] is False
    ref = created["merchant_reference"]
    assert client.post(f"/api/v1/site-context/pay/payments/{ref}/start/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS).status_code == 200

    # Switching back to the sandbox is refused while that live checkout is open.
    row = PayPlatformConfig.objects.get()
    with pytest.raises(Exception) as refused:
        pay_platform.save({"mode": "LIVE", "gateways": {"SANTIMPAY": {"environment": "SANDBOX"}}}, actor=None)
    assert "open SantimPay checkouts" in str(refused.value.detail)


def test_santimpay_settles_the_order_when_the_merchant_bears_commission(santimpay):
    adapter = registry.get("SANTIMPAY")
    paid = {
        "Status": "COMPLETED", "amount": "98.85", "totalAmount": "100", "commission": "1.15",
        "commissionFromCustomer": False, "txnId": "SP-1", "thirdPartyId": "UGP1",
    }
    assert adapter._result(paid, "UGP1", expected_amount=Decimal("100.00")).amount == Decimal("100.00")
    assert adapter._result({**paid, "amount": "100.00", "totalAmount": "101.15"}, "UGP1", expected_amount=Decimal("100.00")).amount == Decimal("100.00")
    assert adapter._result({**paid, "totalAmount": "90"}, "UGP1", expected_amount=Decimal("100.00")).amount == Decimal("98.85")
    assert adapter._result({**paid, "commission": "2.00"}, "UGP1", expected_amount=Decimal("100.00")).amount == Decimal("98.85")
    assert adapter._result(paid, "UGP1").amount == Decimal("98.85")


def test_santimpay_refuses_small_amounts_and_needs_https_callback(sites, santimpay):
    site, _other = sites
    adapter = registry.get("SANTIMPAY")
    _category, service, _cbe = _catalog(site)
    txn = PayTransaction(merchant_reference="UGP1", amount=Decimal("4.99"), currency="ETB", service_name="Fee", is_test=True)
    with pytest.raises(ProviderError):
        adapter.initiate(txn, notify_url="https://x/api/", return_url="https://x/")
    txn.amount = Decimal("10.00")
    with pytest.raises(ProviderError):
        adapter.initiate(txn, notify_url="http://localhost/api/", return_url="https://x/")
    assert adapter.refund is not None and adapter.supports_refund is False
    with pytest.raises(pay_gateways.RefundNotSupported):
        adapter.refund(txn)


# --------------------------------------------------------------------------- Chapa fixes

def test_chapa_connection_check_only_treats_not_found_as_success(monkeypatch):
    pay_platform.save({"mode": "LIVE", "chapa_private_key": "CHAPA_TEST_x", "chapa_webhook_secret": "s", "chapa_environment": "TEST"}, actor=None)
    adapter = registry.get("CHAPA")

    def answer(code):
        def fake(*args, **kwargs):
            raise ProviderError(f"Provider returned HTTP {code}.", status_code=code)
        return fake

    monkeypatch.setattr(gateway_base, "http_json", answer(404))
    assert pay_platform.check_connection()["ok"] is True
    for code in (400, 401, 403):
        monkeypatch.setattr(gateway_base, "http_json", answer(code))
        assert pay_platform.check_connection()["ok"] is False


def test_chapa_statuses_and_amounts_are_strict():
    adapter = ChapaGateway()
    assert adapter._result({"status": "INCOMPLETE", "amount": 25000}, "UGP1").status == "PENDING"
    assert adapter._result({"status": "AUTH_NEEDED"}, "UGP1").status == "PENDING"
    assert adapter._result({"status": "success", "amount": 25000, "chapa_reference": "C1"}, "UGP1").status == "PAID"
    assert adapter._result({"status": "SUCCESS", "amount": 25000.5}, "UGP1").amount is None
    assert adapter._result({"status": "SUCCESS", "amount": "NaN"}, "UGP1").amount is None
    # processor_reference (e.g. a Telebirr id) is not a Chapa reference: a payment without one is reconciled by hand.
    assert adapter._result({"status": "SUCCESS", "amount": 100, "processor_reference": "TB1"}, "UGP1").provider_reference == ""
    # Docs: amount is the initialized total. Live verify: amount includes the customer service fee.
    assert adapter._result({"status": "SUCCESS", "amount": 10000, "service_fee": 250}, "UGP1", expected_amount=Decimal("100.00")).amount == Decimal("100.00")
    assert adapter._result({"status": "SUCCESS", "amount": 10250, "service_fee": 250}, "UGP1", expected_amount=Decimal("100.00")).amount == Decimal("100.00")
    assert adapter._result({"status": "SUCCESS", "amount": 10250, "service_fee": 250}, "UGP1", expected_amount=Decimal("90.00")).amount == Decimal("102.50")


def test_chapa_key_must_match_its_environment():
    with pytest.raises(Exception) as live_with_test_key:
        pay_platform.save({"mode": "LIVE", "chapa_private_key": "CHAPA_TEST_x", "chapa_webhook_secret": "s", "chapa_environment": "LIVE"}, actor=None)
    assert "chapa_environment" in live_with_test_key.value.detail
    with pytest.raises(Exception):
        pay_platform.save({"mode": "LIVE", "chapa_private_key": "CHAPA_LIVE_x", "chapa_webhook_secret": "s", "chapa_environment": "TEST"}, actor=None)
    pay_platform.save({"mode": "LIVE", "chapa_private_key": "CHAPA_LIVE_x", "chapa_webhook_secret": "s", "chapa_environment": "LIVE"}, actor=None)
    assert registry.get("CHAPA").uses_test_environment() is False


def test_chapa_webhook_from_the_other_environment_is_acknowledged_not_applied(client, sites, monkeypatch):
    site, _other = sites
    pay_platform.save({"mode": "LIVE", "chapa_private_key": "CHAPA_TEST_x", "chapa_webhook_secret": "whsec", "chapa_environment": "TEST"}, actor=None)
    monkeypatch.setattr(gateway_base, "http_json", lambda *a, **k: pytest.fail("no verify call expected"))
    raw = json.dumps({"webhook_type": "payment", "mode": "live", "merchant_reference": "UGP1"}).encode()
    signature = hmac.new(b"whsec", raw, hashlib.sha256).hexdigest()
    assert client.post("/api/v1/uogpay/callbacks/chapa/", raw, content_type="application/json", HTTP_X_CHAPA_SIGNATURE=signature).status_code == 200
    payout = json.dumps({"webhook_type": "payout"}).encode()
    assert client.post("/api/v1/uogpay/callbacks/chapa/", payout, content_type="application/json",
                       HTTP_X_CHAPA_SIGNATURE=hmac.new(b"whsec", payout, hashlib.sha256).hexdigest()).status_code == 200
    # The static "chapa-signature" header alone is not accepted: it does not cover the body.
    assert client.post("/api/v1/uogpay/callbacks/chapa/", raw, content_type="application/json", HTTP_CHAPA_SIGNATURE=signature).status_code == 401


def test_chapa_checkout_sends_the_service_as_the_payment_reason(monkeypatch):
    pay_platform.save({"mode": "LIVE", "chapa_private_key": "CHAPA_TEST_x", "chapa_webhook_secret": "s", "chapa_environment": "TEST"}, actor=None)
    sent = {}

    def fake(url, body, headers, timeout=20, method="POST"):
        sent.update(url=url, body=body)
        return {"status": "success", "data": {"checkout_url": "https://checkout.chapa.global/CHTEST1"}}

    monkeypatch.setattr(gateway_base, "http_json", fake)
    txn = PayTransaction(merchant_reference="UGP1", amount=Decimal("50.00"), currency="ETB", customer_name="Abebe Kebede", service_name="Library card replacement")
    started = registry.get("CHAPA").initiate(txn, notify_url="https://x/api/", return_url="http://aau-review.localhost/uogpay")
    assert started.checkout_url == "https://checkout.chapa.global/CHTEST1"
    assert sent["url"].endswith("/v2/payments/hosted")
    assert sent["body"]["customization"]["description"] == "Library card replacement"
    assert sent["body"]["meta"] == {"order_id": "UGP1", "payment_reason": "Library card replacement"}
    assert "return_url" not in sent["body"]


def test_chapa_refund_request(monkeypatch):
    pay_platform.save({"mode": "LIVE", "chapa_private_key": "CHAPA_LIVE_x", "chapa_webhook_secret": "s", "chapa_environment": "LIVE"}, actor=None)
    sent = {}

    def fake(url, body, headers, timeout=20, method="POST"):
        sent.update(url=url, body=body, key=headers.get("Idempotency-Key"))
        return {"status": "success", "data": {"chapa_reference": "RF1", "status": "PENDING", "amount": 15000}}

    monkeypatch.setattr(gateway_base, "http_json", fake)
    txn = PayTransaction(merchant_reference="UGP1", provider_reference="CH1", amount=Decimal("250.00"))
    result = registry.get("CHAPA").refund(txn, amount=Decimal("150.00"), reason="Duplicate payment")
    assert sent["url"].endswith("/v2/refunds") and sent["body"] == {"payment_reference": "CH1", "amount": 15000, "reason": "Duplicate payment"}
    assert sent["key"] == "refund-UGP1-15000" and result.status == "PENDING" and result.amount == Decimal("150.00")


def test_http_helper_always_returns_a_dict_or_raises(monkeypatch):
    class Reply(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

    monkeypatch.setattr(gateway_base.urllib.request, "urlopen", lambda *a, **k: Reply(b"[1, 2]"))
    with pytest.raises(ProviderError):
        gateway_base.http_json("https://x.test/", {}, {})
    monkeypatch.setattr(gateway_base.urllib.request, "urlopen", lambda *a, **k: Reply(b"<html>"))
    with pytest.raises(ProviderError):
        gateway_base.http_json("https://x.test/", {}, {})

    def refused(*args, **kwargs):
        raise urllib.error.HTTPError("https://x.test/", 409, "Conflict", {}, io.BytesIO(b'{"message": "Merchant reference has been used before"}'))

    monkeypatch.setattr(gateway_base.urllib.request, "urlopen", refused)
    with pytest.raises(ProviderError) as error:
        gateway_base.http_json("https://x.test/", {}, {})
    assert error.value.status_code == 409 and "used before" in str(error.value)


def test_paid_results_never_invent_missing_merchant_reference():
    from apps.cms.pay_gateways.santimpay import SantimPayGateway

    assert not ChapaGateway()._result({"status": "SUCCESS", "chapa_reference": "C1"}, "UGP1").merchant_reference
    assert not SantimPayGateway()._result({"Status": "COMPLETED", "txnId": "S1"}, "UGP1").merchant_reference
