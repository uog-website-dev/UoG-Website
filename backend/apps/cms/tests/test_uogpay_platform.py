"""UoGPay platform settings: who may change them, secret handling, the Site
enable gate, test mode and bank-transfers-only mode."""
from decimal import Decimal

import pytest
from django.core.exceptions import ValidationError as DjangoValidationError

from apps.audit.models import AuditEvent
from apps.cms import pay_platform
from apps.cms.pay_models import PayMethod, PayPlatformConfig, PayStatus, PayTransaction
from apps.cms.pay_gateways.mock import mock_checkout_token
from apps.cms.tests.test_assistant import _login
from apps.cms.tests.test_uogpay import ACCESS, _catalog, _checkout, _keypair
from apps.sites.models import Module, SiteDomain
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.module_bulk import Registry
from apps.sites.services.modules import enable_module_for_site

pytestmark = pytest.mark.django_db

URL = "/api/v1/uogpay/platform-settings/"


def _host(site):
    activate_site(site.pk)
    SiteDomain.objects.get_or_create(site=site, hostname=f"site-{site.pk}.uog.edu.et",
                                     defaults={"is_primary": True, "status": SiteDomain.Status.ACTIVE})
    module = Module.objects.get(code="PAYMENTS")
    if not module.is_enabled:
        module.is_enabled = True
        module.save(update_fields=("is_enabled",))
    return module, f"site-{site.pk}.uog.edu.et"


def _live(**overrides):
    private_pem, public_pem = _keypair()
    data = {
        "mode": "LIVE", "base_url": "https://telebirr.test/apiaccess/", "web_checkout_url": "https://telebirr.test/checkout",
        "fabric_app_id": "fabric-1", "app_secret": "very-secret-value", "merchant_app_id": "merchant-1",
        "short_code": "123456", "private_key": private_pem, "public_key": public_pem,
    }
    data.update(overrides)
    return data


def test_only_platform_administrators_manage_settings_and_secrets_never_leave(client, oidc, sites):
    site, _other = sites
    _login(client, oidc, username="site-editor", role="editor", site=site)
    assert client.get(URL).status_code == 403
    assert client.put(URL, {"mode": "MOCK"}, content_type="application/json").status_code == 403

    _login(client, oidc, username="platform-boss", role="platform-administrator")
    status = client.get(URL).json()
    assert status["mode"] is None and status["ready"] is False and status["source"] == "none"

    bad = client.put(URL, _live(base_url="http://telebirr.test", private_key="not a key", short_code=""), content_type="application/json")
    assert bad.status_code == 400
    errors = bad.json()["error"]["details"]
    assert {"base_url", "private_key", "short_code"} <= set(errors)

    saved = client.put(URL, _live(), content_type="application/json")
    assert saved.status_code == 200, saved.content
    body = saved.json()
    assert body["mode"] == "LIVE" and body["ready"] and body["app_secret_set"] and body["private_key_set"]
    assert body["telebirr"]["base_url"] == "https://telebirr.test/apiaccess"
    text = saved.content.decode()
    assert "very-secret-value" not in text and "PRIVATE KEY" not in text

    row = PayPlatformConfig.objects.get()
    assert row.telebirr_app_secret.startswith("enc:") and "very-secret-value" not in row.telebirr_app_secret
    assert row.telebirr_private_key.startswith("enc:")
    assert pay_platform.telebirr_values()["app_secret"] == "very-secret-value"

    event = AuditEvent.objects.filter(action="UOGPAY_PLATFORM_SETTINGS_UPDATED").latest("pk")
    assert "very-secret-value" not in str(event.after) and "PRIVATE KEY" not in str(event.after)

    # Blank secrets keep what is stored, without re-encrypting it.
    ciphertext = row.telebirr_app_secret
    again = client.put(URL, {"mode": "LIVE", "short_code": "654321", "app_secret": "", "private_key": "",
                             "expected_updated_at": body["updated_at"]}, content_type="application/json")
    assert again.status_code == 200, again.content
    row.refresh_from_db()
    assert row.telebirr_short_code == "654321" and row.telebirr_app_secret == ciphertext

    stale = client.put(URL, {"mode": "MOCK", "expected_updated_at": body["updated_at"]}, content_type="application/json")
    assert stale.status_code == 400


def test_sites_cannot_enable_uogpay_until_the_platform_is_set_up(sites, settings):
    site, _other = sites
    settings.UOGPAY = {**settings.UOGPAY, "TELEBIRR_BASE_URL": ""}
    module, _host_name = _host(site)
    assert not pay_platform.ready()
    with pytest.raises(DjangoValidationError, match="UoGPay settings"):
        enable_module_for_site(site.pk, module.pk)
    assert Registry.load().enable_blockers(module) == ["payments_setup_required"]

    PayPlatformConfig.objects.create(mode="OFFLINE")
    assert pay_platform.ready() and Registry.load().enable_blockers(module) == []
    enable_module_for_site(site.pk, module.pk)


def test_test_mode_simulates_telebirr_and_marks_everything_as_a_test(client, sites):
    site, _other = sites
    PayPlatformConfig.objects.create(mode="MOCK")
    module, host = _host(site)
    enable_module_for_site(site.pk, module.pk)
    _category, _service, _cbe = _catalog(site)
    telebirr = PayMethod.objects.create(site=site, provider="TELEBIRR", flow="ONLINE", display_name="Telebirr", is_active=True)

    home = client.get("/api/v1/site-context/pay/", HTTP_HOST=host).json()
    assert any(method["provider"] == "TELEBIRR" for method in home["methods"])
    created = _checkout(client, host, telebirr, reference="APP-7001").json()
    ref = created["merchant_reference"]
    assert created["is_test"] is True
    start = client.post(f"/api/v1/site-context/pay/payments/{ref}/start/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS).json()
    assert start["checkout_url"].startswith(f"/uogpay/test-checkout/{ref}?t=")

    token = mock_checkout_token(ref)
    page = f"/api/v1/site-context/pay/test-checkout/{ref}/"
    assert client.get(page, {"t": "wrong"}, HTTP_HOST=host).status_code == 404
    order = client.get(page, {"t": token}, HTTP_HOST=host).json()
    assert order["amount"] == "250.00" and order["status"] == "PENDING"

    done = client.post(page, {"t": token, "outcome": "PAID"}, content_type="application/json", HTTP_HOST=host)
    assert done.status_code == 200 and done.json()["status"] == "PAID"
    txn = PayTransaction.objects.get(merchant_reference=ref)
    assert txn.is_test and txn.receipt_number == f"TEST-{ref}" and txn.verification_method == "TEST"
    receipt = client.get(f"/api/v1/site-context/pay/payments/{ref}/receipt/", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=ACCESS).json()
    assert receipt["is_test"] is True
    verify = client.get(f"/api/v1/site-context/pay/verify/{receipt['verify_code']}/", HTTP_HOST=host).json()
    assert verify["valid"] and verify["test"] is True
    assert client.post(page, {"t": token, "outcome": "FAILED"}, content_type="application/json", HTTP_HOST=host).status_code == 400

    # Real provider notifications are refused in test mode.
    assert client.post("/api/v1/uogpay/callbacks/telebirr/", {"merch_order_id": ref, "sign": "x"},
                       content_type="application/json").status_code == 503

    # Going live closes the simulated checkout, and a pending test order can't reach the real provider.
    pending = _checkout(client, host, telebirr, key="key-0000000000000009", reference="APP-7002").json()["merchant_reference"]
    PayPlatformConfig.objects.filter(singleton=1).update(mode="OFFLINE")
    assert client.get(f"/api/v1/site-context/pay/test-checkout/{pending}/", {"t": mock_checkout_token(pending)}, HTTP_HOST=host).status_code == 404


def test_test_payments_stay_out_of_reports(client, oidc, sites):
    site, _other = sites
    PayPlatformConfig.objects.create(mode="MOCK")
    module, host = _host(site)
    enable_module_for_site(site.pk, module.pk)
    _catalog(site)
    telebirr = PayMethod.objects.create(site=site, provider="TELEBIRR", flow="ONLINE", display_name="Telebirr", is_active=True)
    ref = _checkout(client, host, telebirr, reference="APP-7101").json()["merchant_reference"]
    client.post(f"/api/v1/site-context/pay/test-checkout/{ref}/", {"t": mock_checkout_token(ref), "outcome": "PAID"},
                content_type="application/json", HTTP_HOST=host)
    assert PayTransaction.objects.get(merchant_reference=ref).status == PayStatus.PAID

    _login(client, oidc, username="pay-admin-2", role="payments-administrator", site=site)
    report = client.get(f"/api/v1/sites/{site.pk}/pay/report/").json()
    assert report["paid_count"] == 0 and Decimal(report["paid_amount"]) == 0


def test_test_mode_marks_bank_transfers_as_tests(client, sites):
    site, _other = sites
    PayPlatformConfig.objects.create(mode="MOCK")
    module, host = _host(site)
    enable_module_for_site(site.pk, module.pk)
    _category, _service, cbe = _catalog(site)
    created = _checkout(client, host, cbe, reference="APP-7201").json()
    assert created["is_test"] is True


def test_bank_transfers_only_switches_telebirr_off(client, sites):
    site, _other = sites
    PayPlatformConfig.objects.create(mode="OFFLINE")
    module, host = _host(site)
    enable_module_for_site(site.pk, module.pk)
    _catalog(site)
    PayMethod.objects.create(site=site, provider="TELEBIRR", flow="ONLINE", display_name="Telebirr", is_active=False)
    from apps.cms.pay_gateways import readiness as provider_readiness

    readiness = provider_readiness("TELEBIRR", "ONLINE")
    assert readiness["ready"] is False and "bank transfers only" in readiness["missing"][0]
    methods = client.get("/api/v1/site-context/pay/", HTTP_HOST=host).json()["methods"]
    assert [method["provider"] for method in methods] == ["CBE"]
