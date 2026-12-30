"""UoGPay: checkout, provider confirmation, verification, receipts and access."""
import re
from decimal import Decimal

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from apps.audit.models import AuditEvent
from apps.cms import pay_platform, pay_providers
from apps.cms.pay_gateways import base as gateway_base
from apps.cms.pay_models import PayCategory, PayMethod, PayPlatformConfig, PayService, PayStatus, PayTransaction
from apps.cms.tests.test_assistant import _login
from apps.sites.models import Module, SiteDomain
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import enable_module_for_site

pytestmark = pytest.mark.django_db


def _enable(site):
    activate_site(site.pk)
    SiteDomain.objects.get_or_create(site=site, hostname=f"site-{site.pk}.uog.edu.et",
                                     defaults={"is_primary": True, "status": SiteDomain.Status.ACTIVE})
    # Transaction tests flush the migration-seeded catalogue between runs.
    module, _ = Module.objects.get_or_create(
        code="PAYMENTS", defaults={"name": "UoGPay", "description": "University payments", "status": "IMPLEMENTED"},
    )
    if not module.is_enabled:
        module.is_enabled = True
        module.save(update_fields=("is_enabled",))
    if not pay_platform.ready():
        PayPlatformConfig.objects.create(mode="OFFLINE")
    enable_module_for_site(site.pk, module.pk)
    return f"site-{site.pk}.uog.edu.et"


def _catalog(site):
    category = PayCategory.objects.create(site=site, name="Admissions", slug="admissions")
    service = PayService.objects.create(
        site=site, category=category, name="Application Fee", slug="application-fee", amount=Decimal("250.00"),
        reference_label="Application ID", reference_required=True, summary="Undergraduate application fee.",
    )
    cbe = PayMethod.objects.create(site=site, provider="CBE", flow="OFFLINE", display_name="CBE Birr", is_active=True,
                                   account_name="University of Gondar", account_number="1000123456789",
                                   instructions="Pay to the account and keep the transaction ID.")
    return category, service, cbe


ACCESS = "access-key-0123456789abcdefghijklmnop"


def _checkout(client, host, method, *, key="key-0000000000000001", reference="APP-1001", name="Abebe Kebede", access=ACCESS):
    return client.post("/api/v1/site-context/pay/checkout/", {
        "service": "application-fee", "method": str(method.pk), "customer_name": name,
        "customer_reference": reference, "idempotency_key": key, "access_key": access,
    }, content_type="application/json", HTTP_HOST=host)


def _keypair():
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    private_pem = private.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    public_pem = private.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo).decode()
    return private_pem, public_pem


@pytest.fixture
def telebirr(settings):
    private_pem, public_pem = _keypair()
    settings.UOGPAY = {
        **settings.UOGPAY,
        "TELEBIRR_BASE_URL": "https://telebirr.test/apiaccess", "TELEBIRR_WEB_CHECKOUT_URL": "https://telebirr.test/checkout",
        "TELEBIRR_FABRIC_APP_ID": "fabric", "TELEBIRR_APP_SECRET": "secret", "TELEBIRR_MERCHANT_APP_ID": "merchant-app",
        "TELEBIRR_SHORT_CODE": "123456", "TELEBIRR_PRIVATE_KEY": private_pem, "TELEBIRR_PUBLIC_KEY": public_pem,
    }
    return settings


def test_offline_payment_is_paid_only_after_finance_verification(client, oidc, sites):
    site, _other = sites
    host = _enable(site)
    _category, service, cbe = _catalog(site)

    home = client.get("/api/v1/site-context/pay/", HTTP_HOST=host).json()
    assert home["categories"][0]["service_count"] == 1
    listing = client.get("/api/v1/site-context/pay/services/?q=application&sort=price_desc", HTTP_HOST=host).json()
    assert listing["count"] == 1 and listing["results"][0]["amount"] == "250.00"
    detail = client.get("/api/v1/site-context/pay/services/application-fee/", HTTP_HOST=host).json()
    assert [row["display_name"] for row in detail["methods"]] == ["CBE Birr"]
    assert "account_number" not in detail["methods"][0]

    started = _checkout(client, host, cbe)
    assert started.status_code == 201
    body = started.json()
    key, ref = ACCESS, body["merchant_reference"]
    assert "access_key" not in body
    assert body["status"] == PayStatus.PENDING and body["offline"]["account_number"] == "1000123456789"

    # Same idempotency key: same payment, no second record, no key re-issued.
    replay = _checkout(client, host, cbe)
    assert replay.status_code == 200 and replay.json()["merchant_reference"] == ref
    assert _checkout(client, host, cbe, reference="APP-9999").status_code == 400
    assert _checkout(client, host, cbe, name="Another Payer").status_code == 400
    assert _checkout(client, host, cbe, name="Abebe   Kebede").status_code == 200
    # Someone who only knows the checkout key learns nothing.
    assert _checkout(client, host, cbe, access="another-access-key-0123456789abcdef").status_code == 400
    assert PayTransaction.objects.filter(site=site).count() == 1

    # The access key is required to see the payment or its receipt.
    assert client.get(f"/api/v1/site-context/pay/payments/{ref}/", HTTP_HOST=host).status_code == 404
    assert client.get(f"/api/v1/site-context/pay/payments/{ref}/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY="wrong").status_code == 404

    reported = client.post(f"/api/v1/site-context/pay/payments/{ref}/reference/", {"reference": "FT26360ABC12"},
                           content_type="application/json", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=key)
    assert reported.status_code == 200 and reported.json()["status"] == PayStatus.AWAITING_VERIFICATION
    # Reporting a transfer never issues a receipt.
    assert client.get(f"/api/v1/site-context/pay/payments/{ref}/receipt/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=key).status_code == 404

    _login(client, oidc, username="pay-officer", role="payments-officer", site=site)
    txn = PayTransaction.objects.get(merchant_reference=ref)
    assert client.post(f"/api/v1/sites/{site.pk}/pay/categories/", {"name": "Library"}, content_type="application/json").status_code == 403
    verified = client.post(f"/api/v1/sites/{site.pk}/pay/transactions/{txn.pk}/verify/",
                           {"provider_reference": "FT26360ABC12", "notes": "Matched on bank statement."}, content_type="application/json")
    assert verified.status_code == 200, verified.content
    data = verified.json()
    assert data["status"] == PayStatus.PAID and data["receipt_number"].startswith("UOG-") and data["verified_by"]
    assert AuditEvent.objects.filter(action="UOGPAY_TRANSACTION_VERIFY", entity_id=str(txn.pk)).exists()
    again = client.post(f"/api/v1/sites/{site.pk}/pay/transactions/{txn.pk}/verify/", {"provider_reference": "FT26360ABC12"}, content_type="application/json")
    assert again.status_code == 400

    client.defaults.pop("HTTP_AUTHORIZATION", None)
    receipt = client.get(f"/api/v1/site-context/pay/payments/{ref}/receipt/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=key).json()
    assert receipt["amount"] == "250.00" and receipt["qr_svg"].startswith("<svg") and "/uogpay/verify/" in receipt["verify_url"]
    token = receipt["verify_url"].rsplit("/", 1)[1]
    public = client.get(f"/api/v1/site-context/pay/verify/{token}/", HTTP_HOST=host).json()
    assert public["valid"] and public["payer"] == "Abebe K." and "customer_reference" not in public
    assert client.get("/api/v1/site-context/pay/verify/not-a-real-token-123456/", HTTP_HOST=host).status_code == 404

    # The printed code verifies too, typed in any case with spaces or dashes; O/I/L read as 0/1.
    code = receipt["verify_code"]
    assert re.fullmatch(r"[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}", code)
    for typed in (code, code.replace("-", "").lower(), code.replace("-", " "), code.replace("0", "o").replace("1", "l")):
        by_code = client.get(f"/api/v1/site-context/pay/verify/{typed}/", HTTP_HOST=host)
        assert by_code.status_code == 200 and by_code.json()["receipt_number"] == public["receipt_number"]
    wrong = "0000-0000-0000" if code != "0000-0000-0000" else "1111-1111-1111"
    assert client.get(f"/api/v1/site-context/pay/verify/{wrong}/", HTTP_HOST=host).status_code == 404
    assert client.get("/api/v1/site-context/pay/verify/ABCD-EFGH-UUUU/", HTTP_HOST=host).status_code == 404

    # A paid reference cannot start a second payment.
    duplicate = _checkout(client, host, cbe, key="key-0000000000000002")
    assert duplicate.status_code == 400 and "already been completed" in str(duplicate.json())


def test_open_reference_cannot_start_a_second_payment(client, sites):
    site, _other = sites
    host = _enable(site)
    _category, _service, cbe = _catalog(site)
    assert _checkout(client, host, cbe).status_code == 201
    again = _checkout(client, host, cbe, key="key-0000000000000002")
    assert again.status_code == 400 and "already in progress" in str(again.json())


def test_validation_and_customer_cancel(client, sites):
    site, _other = sites
    host = _enable(site)
    _category, _service, cbe = _catalog(site)
    missing = _checkout(client, host, cbe, reference="")
    assert missing.status_code == 400 and "customer_reference" in missing.json()["error"]["details"]
    short = _checkout(client, host, cbe, name="Abebe")
    assert short.status_code == 400 and "customer_name" in short.json()["error"]["details"]
    body = _checkout(client, host, cbe).json()
    cancelled = client.post(f"/api/v1/site-context/pay/payments/{body['merchant_reference']}/cancel/", HTTP_HOST=host,
                            HTTP_X_UOGPAY_KEY=ACCESS)
    assert cancelled.json()["status"] == PayStatus.CANCELLED
    late = client.post(f"/api/v1/site-context/pay/payments/{body['merchant_reference']}/reference/", {"reference": "FT1234"},
                       content_type="application/json", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS)
    assert late.status_code == 400


def test_module_must_be_enabled_and_admin_requires_role(client, oidc, sites):
    site, other = sites
    host = _enable(site)
    _catalog(site)
    assert client.get("/api/v1/site-context/pay/", HTTP_HOST=f"site-{other.pk}.uog.edu.et").status_code == 404
    assert client.get(f"/api/v1/sites/{site.pk}/pay/transactions/").status_code in {401, 403}
    _login(client, oidc, username="pay-editor", role="editor", site=site)
    assert client.get(f"/api/v1/sites/{site.pk}/pay/transactions/").status_code == 403
    _login(client, oidc, username="pay-admin", role="payments-administrator", site=site)
    created = client.post(f"/api/v1/sites/{site.pk}/pay/services/", {
        "category": str(PayCategory.objects.get(site=site).pk), "name": "Transcript Fee", "amount": "100.00",
    }, content_type="application/json")
    assert created.status_code == 201 and created.json()["slug"] == "transcript-fee"
    assert client.get(f"/api/v1/site-context/pay/services/?q=transcript", HTTP_HOST=host).json()["count"] == 1
    # Online methods cannot be activated without server credentials.
    online = client.post(f"/api/v1/sites/{site.pk}/pay/methods/", {
        "provider": "TELEBIRR", "flow": "ONLINE", "display_name": "Telebirr", "is_active": True,
    }, content_type="application/json")
    assert online.status_code == 400 and "is_active" in online.json()["error"]["details"]
    methods = client.get(f"/api/v1/sites/{site.pk}/pay/methods/").json()
    assert all("secret" not in str(row).lower() for row in methods)


def test_export_neutralises_spreadsheet_formulas(client, oidc, sites):
    site, _other = sites
    host = _enable(site)
    _category, _service, cbe = _catalog(site)
    _checkout(client, host, cbe, name="=HYPERLINK(evil) Name")
    _login(client, oidc, username="pay-viewer", role="payments-officer", site=site)
    exported = client.get(f"/api/v1/sites/{site.pk}/pay/transactions/export/")
    assert exported.status_code == 200
    assert "'=HYPERLINK" in exported.content.decode()
    report = client.get(f"/api/v1/sites/{site.pk}/pay/report/").json()
    assert report["paid_count"] == 0 and report["by_status"][0]["status"] == PayStatus.PENDING


def test_telebirr_paid_only_after_signed_callback_and_server_query(client, sites, telebirr, monkeypatch):
    site, _other = sites
    host = _enable(site)
    _category, _service, _cbe = _catalog(site)
    method = PayMethod.objects.create(site=site, provider="TELEBIRR", flow="ONLINE", display_name="Telebirr", is_active=True)
    provider_state = {"trade_status": "Paying", "total_amount": "250.00"}
    calls = []

    def fake_http(url, body, headers, timeout=20):
        calls.append(url)
        if url.endswith("/token"):
            return {"token": "Bearer test"}
        biz = body["biz_content"]
        if url.endswith("/preOrder"):
            assert body["sign"] and biz["total_amount"] == "250.00" and biz["merch_order_id"].startswith("UGP")
            return {"result": "SUCCESS", "code": "0", "biz_content": {"prepay_id": "prepay-1"}}
        if url.endswith("/queryOrder"):
            return {"result": "SUCCESS", "code": "0", "biz_content": {
                "merch_order_id": biz["merch_order_id"], "payment_order_id": "TB-0001", "trans_currency": "ETB", **provider_state}}
        raise AssertionError(url)

    monkeypatch.setattr(gateway_base, "http_json", fake_http)
    body = client.post("/api/v1/site-context/pay/checkout/", {
        "service": "application-fee", "method": str(method.pk), "customer_name": "Sara Alemu",
        "customer_reference": "APP-2002", "idempotency_key": "key-tele-000000001", "access_key": ACCESS,
    }, content_type="application/json", HTTP_HOST=host).json()
    ref, key = body["merchant_reference"], ACCESS
    start = client.post(f"/api/v1/site-context/pay/payments/{ref}/start/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=key).json()
    assert start["checkout_url"].startswith("https://telebirr.test/checkout?") and "prepay_id=prepay-1" in start["checkout_url"]

    # Returning from the provider (browser redirect) changes nothing by itself.
    status = client.get(f"/api/v1/site-context/pay/payments/{ref}/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=key).json()
    assert status["status"] == PayStatus.PENDING

    adapter = pay_providers.TELEBIRR
    notice = {"merch_order_id": ref, "payment_order_id": "TB-0001", "trade_status": "Completed", "total_amount": "250.00",
              "trans_currency": "ETB", "notify_time": "1766700000", "appid": "merchant-app"}
    forged = {**notice, "sign": "AAAA", "sign_type": "SHA256WithRSA"}
    assert client.post("/api/v1/uogpay/callbacks/telebirr/", forged, content_type="application/json").status_code == 400

    # Valid signature but the provider still reports the order unpaid: stays pending.
    signed = {**notice, "sign": adapter.sign(notice), "sign_type": "SHA256WithRSA"}
    assert client.post("/api/v1/uogpay/callbacks/telebirr/", signed, content_type="application/json").status_code == 200
    assert PayTransaction.objects.get(merchant_reference=ref).status == PayStatus.PENDING

    # A successful state alone cannot authorize a receipt.
    for field, value in [
        ("total_amount", None), ("total_amount", "bad"), ("total_amount", "NaN"),
        ("total_amount", "250.001"), ("trans_currency", ""), ("trans_currency", "USD"),
        ("merch_order_id", ""), ("payment_order_id", "  "), ("payment_order_id", "X" * 81),
    ]:
        provider_state.update({"trade_status": "Completed", "total_amount": "250.00", field: value})
        rejected = client.post("/api/v1/uogpay/callbacks/telebirr/", signed, content_type="application/json")
        assert rejected.status_code == 503, field
        order = PayTransaction.objects.get(merchant_reference=ref)
        assert order.status == PayStatus.PENDING and not order.receipt_number, field
        provider_state.pop(field)

    # Provider reports a different amount: never marked paid, and Telebirr is asked to retry.
    provider_state.update(trade_status="Completed", total_amount="25.00")
    assert client.post("/api/v1/uogpay/callbacks/telebirr/", signed, content_type="application/json").status_code == 503
    assert PayTransaction.objects.get(merchant_reference=ref).status == PayStatus.PENDING

    provider_state.update(total_amount="250.00")
    client.post("/api/v1/uogpay/callbacks/telebirr/", signed, content_type="application/json")
    paid = PayTransaction.objects.get(merchant_reference=ref)
    assert paid.status == PayStatus.PAID and paid.provider_reference == "TB-0001" and paid.verification_method == "CALLBACK"
    receipt = paid.receipt_number

    # Replayed notification: no second receipt, nothing changes.
    client.post("/api/v1/uogpay/callbacks/telebirr/", signed, content_type="application/json")
    paid.refresh_from_db()
    assert paid.receipt_number == receipt and paid.events.filter(kind="PAID").count() == 1


def _telebirr_http(provider_state, calls, *, fail_query=False):
    def fake_http(url, body, headers, timeout=20):
        calls.append(url)
        if url.endswith("/token"):
            return {"token": "Bearer test"}
        biz = body["biz_content"]
        if url.endswith("/preOrder"):
            return {"result": "SUCCESS", "code": "0", "biz_content": {"prepay_id": "prepay-1"}}
        if url.endswith("/queryOrder"):
            if fail_query:
                raise pay_providers.ProviderError("Telebirr could not be reached.")
            return {"result": "SUCCESS", "code": "0", "biz_content": {
                "merch_order_id": biz["merch_order_id"], "payment_order_id": "TB-LATE", "trans_currency": "ETB", **provider_state}}
        raise AssertionError(url)
    return fake_http


def test_overdue_order_stays_open_when_the_provider_query_fails(client, sites, telebirr, monkeypatch):
    from datetime import timedelta

    from django.utils import timezone

    site, _other = sites
    host = _enable(site)
    _category, _service, _cbe = _catalog(site)
    method = PayMethod.objects.create(site=site, provider="TELEBIRR", flow="ONLINE", display_name="Telebirr", is_active=True)
    monkeypatch.setattr(gateway_base, "http_json", _telebirr_http({"trade_status": "Paying", "total_amount": "250.00"}, [], fail_query=True))
    body = _checkout(client, host, method, reference="APP-3001").json()
    ref = body["merchant_reference"]
    assert client.post(f"/api/v1/site-context/pay/payments/{ref}/start/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS).status_code == 200
    PayTransaction.objects.filter(merchant_reference=ref).update(expires_at=timezone.now() - timedelta(minutes=1))
    status = client.get(f"/api/v1/site-context/pay/payments/{ref}/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS).json()
    assert status["status"] == PayStatus.PENDING
    cancelled = client.post(f"/api/v1/site-context/pay/payments/{ref}/cancel/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS)
    assert cancelled.status_code == 400


def test_late_provider_confirmation_still_issues_a_receipt(client, sites, telebirr, monkeypatch):
    site, _other = sites
    host = _enable(site)
    _category, _service, _cbe = _catalog(site)
    method = PayMethod.objects.create(site=site, provider="TELEBIRR", flow="ONLINE", display_name="Telebirr", is_active=True)
    state = {"trade_status": "Paying", "total_amount": "250.00"}
    monkeypatch.setattr(gateway_base, "http_json", _telebirr_http(state, []))
    ref = _checkout(client, host, method, reference="APP-3002").json()["merchant_reference"]
    assert client.post(f"/api/v1/site-context/pay/payments/{ref}/start/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS).status_code == 200
    PayTransaction.objects.filter(merchant_reference=ref).update(status=PayStatus.EXPIRED)
    state["trade_status"] = "Completed"
    status = client.get(f"/api/v1/site-context/pay/payments/{ref}/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS).json()
    assert status["status"] == PayStatus.PAID and status["receipt_number"].startswith("UOG-")


def test_finance_cannot_verify_an_online_payment(client, oidc, sites, telebirr, monkeypatch):
    site, _other = sites
    host = _enable(site)
    _category, _service, _cbe = _catalog(site)
    method = PayMethod.objects.create(site=site, provider="TELEBIRR", flow="ONLINE", display_name="Telebirr", is_active=True)
    monkeypatch.setattr(gateway_base, "http_json", _telebirr_http({"trade_status": "Paying", "total_amount": "250.00"}, []))
    ref = _checkout(client, host, method, reference="APP-3003").json()["merchant_reference"]
    txn = PayTransaction.objects.get(merchant_reference=ref)
    _login(client, oidc, username="pay-officer-online", role="payments-officer", site=site)
    refused = client.post(f"/api/v1/sites/{site.pk}/pay/transactions/{txn.pk}/verify/",
                          {"provider_reference": "TB-MANUAL"}, content_type="application/json")
    assert refused.status_code == 400
    assert PayTransaction.objects.get(pk=txn.pk).status == PayStatus.PENDING


def test_stored_checkout_is_refused_after_the_mode_changes(client, sites, telebirr, monkeypatch):
    site, _other = sites
    host = _enable(site)
    _category, _service, _cbe = _catalog(site)
    method = PayMethod.objects.create(site=site, provider="TELEBIRR", flow="ONLINE", display_name="Telebirr", is_active=True)
    monkeypatch.setattr(gateway_base, "http_json", _telebirr_http({"trade_status": "Paying", "total_amount": "250.00"}, []))
    ref = _checkout(client, host, method, reference="APP-3004").json()["merchant_reference"]
    started = client.post(f"/api/v1/site-context/pay/payments/{ref}/start/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS)
    assert started.status_code == 200 and started.json()["checkout_url"].startswith("https://")
    PayPlatformConfig.objects.create(mode="MOCK")
    again = client.post(f"/api/v1/site-context/pay/payments/{ref}/start/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS)
    assert again.status_code == 400
    assert "checkout_url" not in again.json() or not again.json().get("checkout_url")


def test_reconcile_does_not_expire_when_the_provider_query_fails(client, sites, telebirr, monkeypatch):
    from datetime import timedelta

    from django.utils import timezone

    from apps.cms.pay_domain import reconcile_pending

    site, _other = sites
    host = _enable(site)
    _category, _service, _cbe = _catalog(site)
    method = PayMethod.objects.create(site=site, provider="TELEBIRR", flow="ONLINE", display_name="Telebirr", is_active=True)
    monkeypatch.setattr(gateway_base, "http_json", _telebirr_http({"trade_status": "Paying", "total_amount": "250.00"}, []))
    ref = _checkout(client, host, method, reference="APP-3005").json()["merchant_reference"]
    client.post(f"/api/v1/site-context/pay/payments/{ref}/start/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS)
    PayTransaction.objects.filter(merchant_reference=ref).update(expires_at=timezone.now() - timedelta(minutes=1))
    monkeypatch.setattr(gateway_base, "http_json", _telebirr_http({}, [], fail_query=True))
    result = reconcile_pending()
    assert result["errors"] >= 1
    assert PayTransaction.objects.get(merchant_reference=ref).status == PayStatus.PENDING


def test_telebirr_sandbox_host_marks_tests_and_builds_one_checkout_query(telebirr, monkeypatch):
    from apps.cms.pay_gateways.telebirr import TelebirrGateway

    adapter = TelebirrGateway()
    values = {
        **adapter.settings(),
        "base_url": "https://developerportal.ethiotelebirr.et:38443/apiaccess/payment/gateway",
        "web_checkout_url": "https://developerportal.ethiotelebirr.et:38443/payment/web/paygate?",
        "padding": "PSS",
    }
    monkeypatch.setattr(adapter, "settings", lambda: values)
    monkeypatch.setattr(adapter, "is_configured", lambda: True)
    monkeypatch.setattr(adapter, "_request", lambda *args, **kwargs: {"biz_content": {"prepay_id": "prepay-sandbox"}})
    assert adapter.uses_test_environment() is True
    order = PayTransaction(merchant_reference="UGP1", amount=Decimal("50.00"), currency="ETB", service_name="Library card replacement")
    started = adapter.initiate(order, notify_url="https://pay.example/notify", return_url="https://pay.example/return")
    assert started.checkout_url.startswith("https://developerportal.ethiotelebirr.et:38443/payment/web/paygate?prepay_id=") or "prepay_id=prepay-sandbox" in started.checkout_url
    assert started.checkout_url.count("?") == 1
    values["base_url"] = "https://superapp.ethiomobilemoney.et:38443/apiaccess/payment/gateway"
    assert adapter.uses_test_environment() is False
    assert adapter._result({"trade_status": "WAIT_PAY"}).status == "PENDING"
    assert adapter._result({"trade_status": "ORDER_CLOSED"}).status == "EXPIRED"


def test_canonical_signing_string_flattens_biz_content():
    text = pay_providers.telebirr_canonical({"method": "payment.preorder", "sign": "x", "sign_type": "y",
                                             "biz_content": {"b": "2", "a": "1", "empty": ""}, "nonce_str": "n"})
    assert text == "a=1&b=2&method=payment.preorder&nonce_str=n"


def test_payment_method_is_frozen(client, sites):
    from apps.cms.api.pay import serialize_customer_txn
    from apps.cms.pay_domain import submit_offline_reference

    site, _ = sites
    host = _enable(site)
    _, _, bank = _catalog(site)
    ref = _checkout(client, host, bank).json()["merchant_reference"]
    PayMethod.objects.filter(pk=bank.pk).update(flow="ONLINE", provider="CHAPA", display_name="Changed", account_number="999")
    order = PayTransaction.objects.get(merchant_reference=ref)
    data = serialize_customer_txn(order)
    assert data["method"]["provider"] == bank.provider
    assert data["method"]["display_name"] == bank.display_name
    assert data["offline"]["account_number"] == bank.account_number
    submit_offline_reference(order, "PAYMENT12345")


@pytest.mark.parametrize("close", [False, True])
def test_overlapping_starts_and_late_response(client, sites, telebirr, monkeypatch, close):
    from rest_framework.exceptions import ValidationError
    from apps.cms.pay_domain import cancel_by_customer
    from apps.cms.pay_gateways.telebirr import TelebirrGateway

    site, _ = sites
    host = _enable(site)
    _catalog(site)
    method = PayMethod.objects.create(site=site, provider="TELEBIRR", flow="ONLINE", display_name="Telebirr", is_active=True)
    ref = _checkout(client, host, method).json()["merchant_reference"]
    monkeypatch.setattr(gateway_base, "http_json", _telebirr_http({"trade_status": "Paying"}, []))
    calls = []

    def start():
        return client.post(f"/api/v1/site-context/pay/payments/{ref}/start/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS)

    def initiate(self, order, **kwargs):
        calls.append(order.pk)
        assert len(calls) == 1
        assert start().status_code == 400
        with pytest.raises(ValidationError):
            cancel_by_customer(order)
        if close:
            PayTransaction.objects.filter(pk=order.pk).update(status=PayStatus.EXPIRED)
        return gateway_base.CheckoutStart(checkout_url="https://example.org/pay", provider_reference="")

    monkeypatch.setattr(TelebirrGateway, "initiate", initiate)
    response = start()
    assert response.status_code == (400 if close else 200)
    assert len(calls) == 1
    assert bool(PayTransaction.objects.get(merchant_reference=ref).checkout_url) == (not close)


def test_reconciliation_rotates_past_failing_and_offline_orders(client, sites, telebirr, monkeypatch):
    from apps.cms.pay_domain import reconcile_pending

    site, _ = sites
    host = _enable(site)
    _, _, bank = _catalog(site)
    _checkout(client, host, bank)
    method = PayMethod.objects.create(site=site, provider="TELEBIRR", flow="ONLINE", display_name="Telebirr", is_active=True)
    for index in range(3):
        ref = _checkout(client, host, method, key=f"new-payment-key-{index:06d}", reference=f"APP-{index}").json()["merchant_reference"]
        if index:
            PayTransaction.objects.filter(merchant_reference=ref).update(checkout_url="https://example.org/pay")
    monkeypatch.setattr(gateway_base, "http_json", _telebirr_http({}, [], fail_query=True))
    assert reconcile_pending(1)["errors"] == 1
    assert reconcile_pending(1)["errors"] == 1
    assert reconcile_pending(1)["checked"] == 0
    assert reconcile_pending(1)["errors"] == 0


def test_overdue_checkout_needs_a_matching_pending_answer(client, sites, telebirr, monkeypatch):
    from datetime import timedelta
    from django.utils import timezone
    from apps.cms.pay_domain import reconcile_pending
    from apps.cms.pay_gateways.telebirr import TelebirrGateway

    site, _ = sites
    host = _enable(site)
    _catalog(site)
    method = PayMethod.objects.create(site=site, provider="TELEBIRR", flow="ONLINE", display_name="Telebirr", is_active=True)
    ref = _checkout(client, host, method).json()["merchant_reference"]
    orders = PayTransaction.objects.filter(merchant_reference=ref)
    past = timezone.now() - timedelta(minutes=10)
    orders.update(checkout_url="https://example.org/pay", expires_at=past)
    for returned, status in [("", "PENDING"), (ref, "PAID"), (ref, "PENDING")]:
        answer = gateway_base.ProviderResult(merchant_reference=returned, status=status)
        monkeypatch.setattr(TelebirrGateway, "query", lambda self, transaction: answer)
        orders.update(next_check_at=past)
        result = reconcile_pending()
        if not returned or status == "PAID":
            assert result["errors"] == 1
            assert orders.get().status == PayStatus.PENDING
        else:
            assert result["expired"] == 1
            assert orders.get().status == PayStatus.EXPIRED


def test_provider_return_opens_the_receipt(client, sites, settings, monkeypatch):
    from urllib.parse import parse_qs, urlsplit

    from apps.cms.pay_gateways.mock import MockGateway

    settings.UOGPAY = {**settings.UOGPAY, "PUBLIC_RETURN_ORIGIN": "https://pay.example"}
    site, _other = sites
    PayPlatformConfig.objects.create(mode="MOCK")
    host = _enable(site)
    _catalog(site)
    method = PayMethod.objects.create(site=site, provider="TELEBIRR", flow="ONLINE", display_name="Telebirr", is_active=True)
    ref = _checkout(client, host, method, reference="APP-4001").json()["merchant_reference"]
    seen = {}
    original = MockGateway.initiate

    def capture(self, transaction, *, notify_url, return_url):
        seen["return_url"] = return_url
        return original(self, transaction, notify_url=notify_url, return_url=return_url)

    monkeypatch.setattr(MockGateway, "initiate", capture)
    started = client.post(f"/api/v1/site-context/pay/payments/{ref}/start/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS)
    assert started.status_code == 200
    order = PayTransaction.objects.get(merchant_reference=ref)
    assert order.return_token
    grant = parse_qs(urlsplit(seen["return_url"]).fragment)["r"][0]
    assert grant != order.return_token
    assert seen["return_url"] == f"https://pay.example/uogpay/payments/{ref}#r={grant}"

    status = client.get(f"/api/v1/site-context/pay/payments/{ref}/", HTTP_HOST=host, HTTP_X_UOGPAY_RETURN=grant)
    assert status.status_code == 200 and status.json()["status"] == PayStatus.PENDING
    assert client.post(f"/api/v1/site-context/pay/payments/{ref}/cancel/", HTTP_HOST=host, HTTP_X_UOGPAY_RETURN=grant).status_code == 404
    assert client.get(f"/api/v1/site-context/pay/payments/{ref}/", HTTP_HOST=host).status_code == 404

    checkout = parse_qs(urlsplit(started.json()["checkout_url"]).query)["t"][0]
    paid = client.post(
        f"/api/v1/site-context/pay/test-checkout/{ref}/",
        {"t": checkout, "outcome": "PAID"}, content_type="application/json", HTTP_HOST=host,
    )
    assert paid.status_code == 200 and f"#r={grant}" in paid.json()["return_url"]
    receipt = client.get(f"/api/v1/site-context/pay/payments/{ref}/receipt/", HTTP_HOST=host, HTTP_X_UOGPAY_RETURN=grant)
    assert receipt.status_code == 200
    body = receipt.json()
    assert body["receipt_number"] and body["issuer"] and body["qr_svg"] and body["verify_code"]

    from datetime import timedelta
    from django.utils import timezone

    url = f"/api/v1/site-context/pay/payments/{ref}/receipt/"
    assert client.get(url, HTTP_HOST=host, HTTP_X_UOGPAY_RETURN=order.return_token).status_code == 404
    PayTransaction.objects.filter(pk=order.pk).update(paid_at=timezone.now() - timedelta(minutes=16))
    assert client.get(url, HTTP_HOST=host, HTTP_X_UOGPAY_RETURN=grant).status_code == 404
    assert client.get(url, HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS).status_code == 200


def test_telebirr_sandbox_loads_certificate(monkeypatch):
    import ssl
    from apps.cms.pay_gateways.telebirr import TelebirrGateway

    def check(url, body, headers, *, context):
        assert context.check_hostname and context.verify_mode == ssl.CERT_REQUIRED
        return {"ok": True}

    monkeypatch.setattr(gateway_base, "http_json", check)
    assert TelebirrGateway()._http("https://developerportal.ethiotelebirr.et/test", {}, {})["ok"]


def test_uncertain_checkout_reconciled_without_duplicate_start(client, sites, telebirr, monkeypatch):
    from datetime import timedelta
    from django.utils import timezone
    from apps.cms.pay_domain import reconcile_pending
    from apps.cms.pay_gateways.telebirr import TelebirrGateway

    site, _ = sites
    host = _enable(site)
    _catalog(site)
    method = PayMethod.objects.create(site=site, provider="TELEBIRR", flow="ONLINE", display_name="Telebirr", is_active=True)
    ref = _checkout(client, host, method).json()["merchant_reference"]
    calls = []

    def timeout(self, order, **kwargs):
        calls.append(order.pk)
        raise gateway_base.ProviderError("Timeout")

    monkeypatch.setattr(TelebirrGateway, "initiate", timeout)
    monkeypatch.setattr(gateway_base, "http_json", _telebirr_http({}, [], fail_query=True))
    url = f"/api/v1/site-context/pay/payments/{ref}/"
    opts = dict(HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS)
    assert client.post(url + "start/", **opts).status_code == 400
    orders = PayTransaction.objects.filter(merchant_reference=ref)
    past = timezone.now() - timedelta(minutes=4)
    orders.update(initiation_started_at=past)
    assert client.post(url + "start/", **opts).status_code == 400
    assert client.post(url + "cancel/", **opts).status_code == 400
    assert len(calls) == 1
    orders.update(expires_at=past)
    assert reconcile_pending()["errors"] == 1
    assert orders.get().status == PayStatus.PENDING
    orders.update(next_check_at=past)
    monkeypatch.setattr(gateway_base, "http_json", _telebirr_http({"trade_status": "Completed", "total_amount": "250.00"}, []))
    assert reconcile_pending()["settled"] == 1
    assert orders.get().receipt_number


def test_closed_checkout_queries_are_throttled(client, sites, telebirr, monkeypatch):
    site, _ = sites
    host = _enable(site)
    _catalog(site)
    method = PayMethod.objects.create(site=site, provider="TELEBIRR", flow="ONLINE", display_name="Telebirr", is_active=True)
    ref = _checkout(client, host, method).json()["merchant_reference"]
    PayTransaction.objects.filter(merchant_reference=ref).update(status=PayStatus.EXPIRED, checkout_url="https://example.org")
    calls = []
    monkeypatch.setattr(gateway_base, "http_json", _telebirr_http({"trade_status": "Paying"}, calls))
    for _ in range(2):
        assert client.get(f"/api/v1/site-context/pay/payments/{ref}/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS).status_code == 200
    assert sum(url.endswith("/queryOrder") for url in calls) == 1
