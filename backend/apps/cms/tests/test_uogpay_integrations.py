"""Connected systems can start UoGPay payments and receive a signed result."""
import hashlib
import hmac
import json

import pytest

from apps.cms.pay_integrations import create_app, sign_callback
from apps.cms.pay_models import PayConnectedApp, PayStatus, PayTransaction
from apps.cms.tests.test_assistant import _login
from apps.cms.tests.test_uogpay import _catalog, _checkout, _enable

pytestmark = pytest.mark.django_db

APPS = "/api/v1/uogpay/connected-apps/"


def _admin(client, oidc):
    _login(client, oidc, username="pay-platform-admin", role="platform-administrator")


def test_platform_admin_registers_a_system_and_the_key_is_shown_once(client, oidc, sites):
    site, _other = sites
    _enable(site)
    _catalog(site)
    assert client.get(APPS).status_code in {401, 403}
    _admin(client, oidc)
    created = client.post(APPS, {
        "name": "Student Information System", "site": site.pk,
        "callback_url": "https://sis.example.edu/uogpay/callback",
        "return_url": "https://sis.example.edu/apply/return",
    }, content_type="application/json")
    assert created.status_code == 201, created.content
    body = created.json()
    assert body["api_key"].startswith("uogpay_")
    assert body["callback_secret"]
    listed = client.get(APPS).json()["results"]
    assert listed[0]["code"] == "student-information-system"
    assert "api_key" not in listed[0]
    assert "callback_secret" not in listed[0]
    assert PayConnectedApp.objects.get().api_key_hash != body["api_key"]

    updated = client.patch(f"{APPS}{body['id']}/", {
        "name": "Admissions portal", "callback_url": "https://admissions.example.edu/uogpay",
    }, content_type="application/json")
    assert updated.status_code == 200, updated.content
    assert updated.json()["name"] == "Admissions portal"
    assert updated.json()["code"] == "student-information-system"
    assert "api_key" not in updated.json()

    removed = client.delete(f"{APPS}{body['id']}/")
    assert removed.status_code == 204
    assert PayConnectedApp.objects.count() == 0


def test_connected_system_starts_a_payment_and_uogpay_keeps_the_service_price(client, oidc, sites, monkeypatch):
    site, _other = sites
    host = _enable(site)
    _category, service, method = _catalog(site)
    app, secrets_once = create_app(
        name="SIS", site_id=site.pk, callback_url="https://sis.example.edu/callback",
        return_url="https://sis.example.edu/return",
    )
    refused = client.post("/api/v1/uogpay/integrations/payments/", {
        "service": "application-fee", "customer_name": "Abebe Kebede", "customer_reference": "APP-9",
        "idempotency_key": "sis-app-0001", "amount": "1.00",
    }, content_type="application/json", HTTP_AUTHORIZATION=f"Bearer {secrets_once['api_key']}")
    assert refused.status_code == 400

    created = client.post("/api/v1/uogpay/integrations/payments/", {
        "service": service.code or "application-fee", "customer_name": "Abebe Kebede",
        "customer_reference": "APP-9", "idempotency_key": "sis-app-0001",
    }, content_type="application/json", HTTP_AUTHORIZATION=f"Bearer {secrets_once['api_key']}")
    assert created.status_code == 201, created.content
    payment = created.json()
    assert payment["amount"] == "250.00"
    assert payment["checkout_url"].startswith(f"https://{host}/uogpay/payments/")
    assert "#k=" in payment["checkout_url"]

    replay = client.post("/api/v1/uogpay/integrations/payments/", {
        "service": "application-fee", "customer_name": "Abebe Kebede",
        "customer_reference": "APP-9", "idempotency_key": "sis-app-0001",
    }, content_type="application/json", HTTP_X_UOGPAY_APP_KEY=secrets_once["api_key"])
    assert replay.status_code == 200
    assert replay.json()["merchant_reference"] == payment["merchant_reference"]

    access = payment["checkout_url"].split("#k=", 1)[1]
    opened = client.get(
        f"/api/v1/site-context/pay/payments/{payment['merchant_reference']}/",
        HTTP_HOST=host, HTTP_X_UOGPAY_KEY=access,
    )
    assert opened.status_code == 200
    assert opened.json()["method"] is None
    assert opened.json()["methods"]

    chosen = client.post(
        f"/api/v1/site-context/pay/payments/{payment['merchant_reference']}/method/",
        {"method": str(method.pk)}, content_type="application/json",
        HTTP_HOST=host, HTTP_X_UOGPAY_KEY=access,
    )
    assert chosen.status_code == 200, chosen.content
    assert chosen.json()["method"]["id"] == str(method.pk)

    sent = {}

    def fake_urlopen(request, timeout=8):
        sent["headers"] = dict(request.header_items())
        sent["body"] = request.data
        return 200

    monkeypatch.setattr("apps.cms.pay_integrations._send_callback", fake_urlopen)
    txn = PayTransaction.objects.get(merchant_reference=payment["merchant_reference"])
    submitted = client.post(
        f"/api/v1/site-context/pay/payments/{txn.merchant_reference}/reference/",
        {"reference": "FT123456"}, content_type="application/json",
        HTTP_HOST=host, HTTP_X_UOGPAY_KEY=access,
    )
    assert submitted.status_code == 200, submitted.content
    from apps.cms.pay_integrations import deliver_callback
    assert deliver_callback(str(txn.pk)) == "delivered"
    payload = json.loads(sent["body"])
    assert payload["customer_reference"] == "APP-9"
    assert payload["status"] == PayStatus.AWAITING_VERIFICATION
    headers = {key.lower(): value for key, value in sent["headers"].items()}
    assert headers["x-uogpay-signature"] == sign_callback(secrets_once["callback_secret"], headers["x-uogpay-timestamp"], sent["body"])

    status = client.get(
        f"/api/v1/uogpay/integrations/payments/{payment['merchant_reference']}/",
        HTTP_AUTHORIZATION=f"Bearer {secrets_once['api_key']}",
    )
    assert status.status_code == 200
    assert "checkout_url" not in status.json()
    assert client.get("/api/v1/uogpay/integrations/services/", HTTP_AUTHORIZATION="Bearer wrong").status_code == 401

    direct = _checkout(client, host, method, key="direct-key-00000001", reference="APP-DIRECT")
    assert direct.status_code == 201

    _admin(client, oidc)
    blocked = client.delete(f"{APPS}{app.id}/")
    assert blocked.status_code == 400
    assert PayConnectedApp.objects.filter(pk=app.pk).exists()


def test_callback_signature_covers_the_timestamp_and_body():
    body = b'{"status":"PAID"}'
    signature = sign_callback("secret", "1700000000", body)
    expected = hmac.new(b"secret", b"1700000000." + body, hashlib.sha256).hexdigest()
    assert signature == f"sha256={expected}"

def test_key_lifecycle_site_scope_and_replay(client, oidc, sites):
    site, other = sites
    _enable(site)
    _catalog(site)
    _admin(client, oidc)
    app, keys = create_app(name="Admissions", site_id=site.pk, callback_url="", return_url="")
    detail = f"{APPS}{app.pk}/"
    services = "/api/v1/uogpay/integrations/services/"
    payments = "/api/v1/uogpay/integrations/payments/"
    from django.test import Client
    system = Client()
    old = {"HTTP_X_UOGPAY_APP_KEY": keys["api_key"]}
    assert client.patch(detail, {"site": other.pk}, content_type="application/json").status_code == 400
    for url in ("https://127.0.0.1/", "https://[invalid", "https://user@example.org/"):
        assert client.patch(detail, {"callback_url": url}, content_type="application/json").status_code == 400
    rotated = client.post(detail + "rotate/", {}, content_type="application/json")
    assert rotated.status_code == 200
    assert "no-store" in rotated["Cache-Control"]
    assert system.get(services, **old).status_code == 401
    headers = {"HTTP_X_UOGPAY_APP_KEY": rotated.json()["api_key"]}
    secret = client.post(detail + "rotate/", {"credential": "callback_secret"}, content_type="application/json")
    assert secret.json()["callback_secret"] != keys["callback_secret"]
    assert "api_key" not in secret.json()
    assert system.get(services, **headers).status_code == 200
    data = {"service": "application-fee", "customer_name": "Test Student", "customer_reference": "APP-234",
            "idempotency_key": "admission-234"}
    created = system.post(payments, data, content_type="application/json", **headers)
    assert created.status_code == 201, created.content
    assert "no-store" in created["Cache-Control"]
    for changes in ({"customer_reference": "OTHER"}, {"customer_name": "Different Person"}, {"service": {}},
                    {"customer_email": "invalid"}, {"amount": "250.001"}):
        rejected = system.post(payments, {**data, **changes}, content_type="application/json", **headers)
        assert rejected.status_code == 400
        assert "checkout_url" not in rejected.json()
    assert app.transactions.count() == 1
    status = payments + created.json()["merchant_reference"] + "/"
    for tenant in (site, other):
        if tenant == other:
            _enable(other)
        _, foreign = create_app(name="Another system", site_id=tenant.pk, callback_url="", return_url="")
        assert system.get(status, HTTP_X_UOGPAY_APP_KEY=foreign["api_key"]).status_code == 404
    from apps.sites.models import SiteModule
    assignment = SiteModule.objects.get(site=site, module__code="PAYMENTS")
    assignment.is_enabled = False
    assignment.save(update_fields=["is_enabled"])
    assert system.get(services, **headers).status_code == 400
    assert system.post(payments, data, content_type="application/json", **headers).status_code == 400
    assignment.is_enabled = True
    assignment.save(update_fields=["is_enabled"])
    assert client.patch(detail, {"is_active": False}, content_type="application/json").status_code == 200
    assert system.get(status, **headers).status_code == 401


def test_shop_service_is_hidden_and_phone_retry_matches_the_stored_number(client, sites):
    from apps.cms.gebeya_pay import SHOP_SERVICE_SLUG, shop_service

    site, _other = sites
    _enable(site)
    _catalog(site)
    shop_service(site)
    app, keys = create_app(name="Admissions", site_id=site.pk, callback_url="", return_url="")
    headers = {"HTTP_X_UOGPAY_APP_KEY": keys["api_key"]}
    listed = client.get("/api/v1/uogpay/integrations/services/", **headers).json()["results"]
    assert all(row["slug"] != SHOP_SERVICE_SLUG for row in listed)
    refused = client.post("/api/v1/uogpay/integrations/payments/", {
        "service": SHOP_SERVICE_SLUG, "customer_name": "Test Student", "customer_reference": "SHOP-1",
        "idempotency_key": "shop-order-1",
    }, content_type="application/json", **headers)
    assert refused.status_code == 400
    created = client.post("/api/v1/uogpay/integrations/payments/", {
        "service": "application-fee", "customer_name": "Test Student", "customer_reference": "APP-PHONE",
        "idempotency_key": "admission-phone", "customer_phone": "0911234567",
    }, content_type="application/json", **headers)
    assert created.status_code == 201, created.content
    replay = client.post("/api/v1/uogpay/integrations/payments/", {
        "service": "application-fee", "customer_name": "Test Student", "customer_reference": "APP-PHONE",
        "idempotency_key": "admission-phone", "customer_phone": " 0911234567",
    }, content_type="application/json", **headers)
    assert replay.status_code == 200, replay.content
    assert replay.json()["merchant_reference"] == created.json()["merchant_reference"]
    assert replay.json()["checkout_url"]


def test_unreadable_secrets_do_not_reopen_checkout_or_send_a_callback(client, sites, monkeypatch):
    site, _other = sites
    host = _enable(site)
    _category, _service, method = _catalog(site)
    app, keys = create_app(
        name="Admissions", site_id=site.pk, callback_url="https://sis.example.edu/callback", return_url="",
    )
    headers = {"HTTP_X_UOGPAY_APP_KEY": keys["api_key"]}
    data = {
        "service": "application-fee", "customer_name": "Test Student", "customer_reference": "APP-SECRET",
        "idempotency_key": "admission-secret",
    }
    created = client.post("/api/v1/uogpay/integrations/payments/", data, content_type="application/json", **headers)
    assert created.status_code == 201, created.content
    txn = PayTransaction.objects.get(merchant_reference=created.json()["merchant_reference"])
    PayTransaction.objects.filter(pk=txn.pk).update(integration_access_key="enc:not-a-valid-secret")
    replay = client.post("/api/v1/uogpay/integrations/payments/", data, content_type="application/json", **headers)
    assert replay.status_code == 400
    assert "checkout_url" not in replay.json()

    access = created.json()["checkout_url"].split("#k=", 1)[1]
    chosen = client.post(
        f"/api/v1/site-context/pay/payments/{txn.merchant_reference}/method/",
        {"method": str(method.pk)}, content_type="application/json",
        HTTP_HOST=host, HTTP_X_UOGPAY_KEY=access,
    )
    assert chosen.status_code == 200, chosen.content
    submitted = client.post(
        f"/api/v1/site-context/pay/payments/{txn.merchant_reference}/reference/",
        {"reference": "FT123456"}, content_type="application/json",
        HTTP_HOST=host, HTTP_X_UOGPAY_KEY=access,
    )
    assert submitted.status_code == 200, submitted.content
    PayConnectedApp.objects.filter(pk=app.pk).update(callback_secret="enc:not-a-valid-secret")
    sent = {"called": False}

    def fake_send(request):
        sent["called"] = True
        return 200

    monkeypatch.setattr("apps.cms.pay_integrations._send_callback", fake_send)
    from apps.cms.pay_integrations import deliver_callback
    txn.refresh_from_db()
    assert txn.callback_state in {"PENDING", "FAILED", ""}
    if txn.callback_state == "":
        PayTransaction.objects.filter(pk=txn.pk).update(callback_state="PENDING")
    assert deliver_callback(str(txn.pk)) == "failed"
    assert sent["called"] is False
    txn.refresh_from_db()
    assert txn.callback_state == "FAILED"


def test_callback_sends_the_current_status_when_payment_changes_during_delivery(client, sites, monkeypatch):
    site, _other = sites
    host = _enable(site)
    _category, _service, method = _catalog(site)
    app, keys = create_app(
        name="Admissions", site_id=site.pk, callback_url="https://sis.example.edu/callback", return_url="",
    )
    created = client.post("/api/v1/uogpay/integrations/payments/", {
        "service": "application-fee", "customer_name": "Test Student", "customer_reference": "APP-RACE",
        "idempotency_key": "admission-race",
    }, content_type="application/json", HTTP_X_UOGPAY_APP_KEY=keys["api_key"])
    assert created.status_code == 201, created.content
    access = created.json()["checkout_url"].split("#k=", 1)[1]
    reference = created.json()["merchant_reference"]
    assert client.post(
        f"/api/v1/site-context/pay/payments/{reference}/method/",
        {"method": str(method.pk)}, content_type="application/json",
        HTTP_HOST=host, HTTP_X_UOGPAY_KEY=access,
    ).status_code == 200
    assert client.post(
        f"/api/v1/site-context/pay/payments/{reference}/reference/",
        {"reference": "FT654321"}, content_type="application/json",
        HTTP_HOST=host, HTTP_X_UOGPAY_KEY=access,
    ).status_code == 200
    txn = PayTransaction.objects.get(merchant_reference=reference)
    if txn.callback_state == "":
        PayTransaction.objects.filter(pk=txn.pk).update(callback_state="PENDING")
    sent = []

    def fake_send(request):
        payload = json.loads(request.data)
        sent.append(payload["status"])
        assert deliver_callback(str(txn.pk)) == "skipped"
        if payload["status"] == PayStatus.AWAITING_VERIFICATION:
            PayTransaction.objects.filter(pk=txn.pk).update(
                status=PayStatus.PAID, callback_state="PENDING", callback_attempts=0,
                receipt_number="UOG-2026-000099", paid_at=txn.updated_at,
            )
        return 200

    monkeypatch.setattr("apps.cms.pay_integrations._send_callback", fake_send)
    from apps.cms.pay_integrations import deliver_callback
    assert deliver_callback(str(txn.pk)) == "delivered"
    assert sent == [PayStatus.AWAITING_VERIFICATION, PayStatus.PAID]
    txn.refresh_from_db()
    assert txn.callback_state == "DELIVERED"
    assert app.pk

@pytest.mark.django_db(transaction=True)
def test_concurrent_integration_retries_create_one_payment(sites):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from django.db import connections

    from apps.cms.pay_integrations import create_payment

    site, _ = sites
    _enable(site)
    _catalog(site)
    app, _ = create_app(name="Enrollment", site_id=site.pk, callback_url="", return_url="")
    barrier = Barrier(2)

    def submit():
        try:
            barrier.wait(timeout=10)
            return create_payment(app, {
                "service": "application-fee", "customer_name": "Example Student",
                "customer_reference": "APP-456", "idempotency_key": "enrol-456",
            })
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = [pool.submit(submit) for _ in range(2)]
        outcomes = [future.result(timeout=20) for future in results]
    assert sorted(created for _, created in outcomes) == [False, True]
    assert outcomes[0][0]["checkout_url"] == outcomes[1][0]["checkout_url"]
    assert app.transactions.count() == 1


def test_callback_transport_rejects_private_resolution(monkeypatch):
    from urllib.request import Request

    from apps.cms import pay_integrations as integration

    monkeypatch.setattr(integration.socket, "getaddrinfo", lambda *a, **kw: [(0, 0, 0, "", ("10.0.0.2", 443))])
    with pytest.raises(ValueError, match="not allowed"):
        integration._send_callback(Request("https://sis.example.edu/results", data=b"{}"))


def test_integration_policy_dashboard_and_retry(client, oidc, sites):
    from django.test import Client
    from django.utils import timezone
    from apps.cms.pay_models import PayService

    site, other = sites
    _enable(site)
    _, service, _ = _catalog(site)
    _, foreign, _ = _catalog(other)
    hidden = PayService.objects.create(site=site, category=service.category, name="Other", slug="other", amount=20)
    _admin(client, oidc)
    def post(url, data):
        return client.post(url, data, content_type="application/json")

    config = {"name": "Admissions", "site": site.pk, "sandbox": False, "callback_url": "https://sis.example.org/result"}
    assert post(APPS, {**config, "service_ids": [str(foreign.pk)]}).status_code == 400
    app = post(APPS, {**config, "service_ids": [str(service.pk)]}).json()
    detail = APPS + app["id"] + "/"
    callbacks = detail + "callbacks/"
    assert client.patch(detail, {"sandbox": True}, content_type="application/json").status_code == 400
    assert Client().get(callbacks).status_code in (401, 403)
    api = Client(HTTP_X_UOGPAY_APP_KEY=app["api_key"])
    root = "/api/v1/uogpay/integrations/"
    assert [row["slug"] for row in api.get(root+"services/").json()["results"]] == [service.slug]
    data = {"service": service.slug, "customer_name": "Example Student", "customer_reference": "A-100", "idempotency_key": "app-10000"}
    def pay(system, slug):
        return system.post(root+"payments/", {**data, "service": slug}, content_type="application/json")
    assert pay(api, hidden.slug).status_code == 400
    sandbox = post(APPS, {**config, "sandbox": True}).json()
    test_api = Client(HTTP_X_UOGPAY_APP_KEY=sandbox["api_key"])
    assert pay(test_api, service.slug).status_code == 400
    assert pay(api, service.slug).status_code == 201
    txn = PayTransaction.objects.get(connected_app_id=app["id"])
    txn.status = PayStatus.FAILED
    txn.callback_state = "FAILED"
    txn.save()
    metrics = next(row for row in client.get(APPS).json()["results"] if row["id"] == app["id"])["metrics"]
    assert metrics["failed"] == metrics["outstanding"] == metrics["volume"] == 1
    body = {"merchant_reference": txn.merchant_reference}
    assert post(APPS + sandbox["id"] + "/callbacks/", body).status_code == 404
    assert post(callbacks, body).status_code == 202
    assert post(callbacks, body).status_code == 400
    assert client.get(callbacks).json()["results"][0]["events"][0]["kind"] == "CALLBACK_RETRY"
    PayConnectedApp.objects.filter(pk=app["id"]).update(key_expires_at=timezone.now())
    assert api.get(root+"services/").status_code == 401
    rotated = post(detail+"rotate/", {}).json()
    assert Client(HTTP_X_UOGPAY_APP_KEY=rotated["api_key"]).get(root+"services/").status_code == 200

def test_sandbox_payment_cannot_switch_to_live_method(sites, monkeypatch):
    from django.test import Client
    from rest_framework.exceptions import ValidationError
    from apps.cms import pay_platform
    from apps.cms.pay_integrations import assign_method

    site, _ = sites
    _enable(site)
    _, service, method = _catalog(site)
    monkeypatch.setattr(pay_platform, "mode", lambda: "MOCK")
    _, keys = create_app(name="Sandbox", site_id=site.pk, callback_url="", return_url="", sandbox=True,
                         service_ids=[service.pk])
    api = Client(HTTP_X_UOGPAY_APP_KEY=keys["api_key"])
    data = {"service": service.slug, "customer_name": "Example Student", "customer_reference": "TEST-1",
            "idempotency_key": "sandbox-test-1"}
    response = api.post("/api/v1/uogpay/integrations/payments/", data, content_type="application/json")
    assert response.status_code == 201, response.content
    assert response.json()["is_test"] is True
    txn = PayTransaction.objects.get(merchant_reference=response.json()["merchant_reference"])
    monkeypatch.setattr(pay_platform, "mode", lambda: "OFFLINE")
    with pytest.raises(ValidationError):
        assign_method(txn, method)
    txn.refresh_from_db()
    assert txn.method_id is None
    assert txn.is_test
