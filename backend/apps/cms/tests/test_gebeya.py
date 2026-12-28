"""UoGGebeya: catalogue visibility, checkout stock, order access and roles."""
from decimal import Decimal

import pytest

from apps.cms.gebeya_models import GebeyaCategory, GebeyaOrder, GebeyaProduct, GebeyaProductStatus, GebeyaSettings, GebeyaVariant
from apps.cms.tests.test_assistant import _login
from apps.sites.models import Module, SiteDomain
from apps.sites.services.lifecycle import activate_site
from apps.sites.services.modules import disable_module_for_site, enable_module_for_site

pytestmark = pytest.mark.django_db


def _enable(site):
    activate_site(site.pk)
    SiteDomain.objects.get_or_create(
        site=site, hostname=f"site-{site.pk}.uog.edu.et",
        defaults={"is_primary": True, "status": SiteDomain.Status.ACTIVE},
    )
    module = Module.objects.get(code="GEBEYA")
    if not module.is_enabled:
        module.is_enabled = True
        module.save(update_fields=("is_enabled",))
    enable_module_for_site(site.pk, module.pk)
    return f"site-{site.pk}.uog.edu.et"


def _catalog(site):
    GebeyaSettings.objects.update_or_create(site=site, defaults={"transfer_account_number": "1000", "pickup_enabled": True, "transfer_enabled": True})
    category = GebeyaCategory.objects.create(site=site, name="Apparel", slug="apparel")
    shirt = GebeyaProduct.objects.create(
        site=site, category=category, name="UoG Shirt", slug="uog-shirt", kind="APPAREL",
        summary="Campus shirt", price=Decimal("450.00"), stock=0, status=GebeyaProductStatus.PUBLISHED,
        preview_image_url="https://example.edu/shirt.jpg", is_featured=True,
    )
    medium = GebeyaVariant.objects.create(product=shirt, name="Navy · M", color="Navy", size="M", stock=2, price=Decimal("450.00"))
    photo = GebeyaProduct.objects.create(
        site=site, category=category, name="Campus photo", slug="campus-photo", kind="IMAGE",
        price=Decimal("50.00"), track_stock=False, status=GebeyaProductStatus.PUBLISHED,
        preview_image_url="https://example.edu/preview.jpg", download_url="https://example.edu/full.jpg",
    )
    draft = GebeyaProduct.objects.create(
        site=site, category=category, name="Hidden scarf", slug="hidden-scarf", kind="APPAREL",
        price=Decimal("200.00"), stock=4, status=GebeyaProductStatus.DRAFT,
    )
    return category, shirt, medium, photo, draft


def test_shop_is_hidden_until_the_module_is_enabled(client, sites):
    site = sites[0]
    activate_site(site.pk)
    SiteDomain.objects.get_or_create(site=site, hostname=f"site-{site.pk}.uog.edu.et", defaults={"is_primary": True, "status": SiteDomain.Status.ACTIVE})
    response = client.get("/api/v1/site-context/gebeya/", HTTP_HOST=f"site-{site.pk}.uog.edu.et")
    assert response.status_code == 404


def test_public_catalogue_shows_published_products_and_hides_drafts_and_downloads(client, sites):
    site = sites[0]
    host = _enable(site)
    _catalog(site)
    home = client.get("/api/v1/site-context/gebeya/", HTTP_HOST=host)
    assert home.status_code == 200
    names = {row["name"] for row in home.json()["featured"]}
    assert "UoG Shirt" in names
    assert "Hidden scarf" not in names
    listing = client.get("/api/v1/site-context/gebeya/products/?q=scarf", HTTP_HOST=host)
    assert listing.json()["count"] == 0
    detail = client.get("/api/v1/site-context/gebeya/products/campus-photo/", HTTP_HOST=host)
    assert detail.status_code == 200
    body = detail.json()
    assert body["preview_image_url"] == "https://example.edu/preview.jpg"
    assert "download_url" not in body
    shirt = client.get("/api/v1/site-context/gebeya/products/uog-shirt/", HTTP_HOST=host).json()
    assert shirt["variants"][0]["color"] == "Navy"
    assert shirt["variants"][0]["size"] == "M"
    assert shirt["variants"][0]["available"] == 2
    assert client.get("/api/v1/site-context/gebeya/products/hidden-scarf/", HTTP_HOST=host).status_code == 404


def test_checkout_reserves_stock_and_order_needs_the_access_key(client, sites):
    site = sites[0]
    host = _enable(site)
    _category, shirt, medium, photo, _draft = _catalog(site)
    placed = client.post(
        "/api/v1/site-context/gebeya/checkout/",
        {
            "customer_name": "Hana Bekele",
            "customer_phone": "0911000000",
            "audience": "STUDENT",
            "fulfillment": "PICKUP",
            "items": [
                {"slug": "uog-shirt", "variant": str(medium.id), "quantity": 1},
                {"slug": "campus-photo", "quantity": 1},
            ],
        },
        content_type="application/json",
        HTTP_HOST=host,
    )
    assert placed.status_code == 201, placed.content
    body = placed.json()
    assert body["reference"].startswith("GBY")
    assert body["total"] == "500.00"
    assert body["access_key"]
    assert all("download_url" not in item for item in body["items"])
    medium.refresh_from_db()
    assert medium.stock == 1
    missing = client.get(f"/api/v1/site-context/gebeya/orders/{body['reference']}/", HTTP_HOST=host)
    assert missing.status_code == 404
    found = client.get(
        f"/api/v1/site-context/gebeya/orders/{body['reference']}/",
        HTTP_HOST=host, HTTP_X_UOGGEBEYA_KEY=body["access_key"],
    )
    assert found.status_code == 200
    cancelled = client.post(
        f"/api/v1/site-context/gebeya/orders/{body['reference']}/cancel/",
        {}, content_type="application/json", HTTP_HOST=host, HTTP_X_UOGGEBEYA_KEY=body["access_key"],
    )
    assert cancelled.status_code == 200
    medium.refresh_from_db()
    assert medium.stock == 2
    again = client.post(
        "/api/v1/site-context/gebeya/checkout/",
        {
            "customer_name": "Hana Bekele", "customer_email": "hana@uog.et", "audience": "STAFF",
            "fulfillment": "TRANSFER",
            "items": [{"slug": "uog-shirt", "variant": str(medium.id), "quantity": 3}],
        },
        content_type="application/json", HTTP_HOST=host,
    )
    assert again.status_code == 400
    medium.refresh_from_db()
    assert medium.stock == 2


def test_paid_digital_order_reveals_download_and_roles_are_separated(client, sites, oidc):
    site = sites[0]
    host = _enable(site)
    _category, _shirt, _medium, photo, _draft = _catalog(site)
    placed = client.post(
        "/api/v1/site-context/gebeya/checkout/",
        {
            "customer_name": "Campus guest", "customer_email": "guest@example.com", "audience": "COMMUNITY",
            "fulfillment": "TRANSFER", "items": [{"slug": photo.slug, "quantity": 1}],
        },
        content_type="application/json", HTTP_HOST=host,
    )
    assert placed.status_code == 201, placed.content
    order = GebeyaOrder.objects.get(reference=placed.json()["reference"])
    key = placed.json()["access_key"]
    submitted = client.post(
        f"/api/v1/site-context/gebeya/orders/{order.reference}/reference/",
        {"submitted_reference": "FT123"},
        content_type="application/json", HTTP_HOST=host, HTTP_X_UOGGEBEYA_KEY=key,
    )
    assert submitted.status_code == 200
    assert submitted.json()["status"] == "AWAITING_VERIFICATION"

    manager = _login(client, oidc, username="gebeya-manager", role="gebeya-product-manager", site=site)
    denied = client.post(f"/api/v1/sites/{site.pk}/gebeya/orders/{order.id}/verify/", {}, content_type="application/json")
    assert denied.status_code == 403
    created = client.post(
        f"/api/v1/sites/{site.pk}/gebeya/products/",
        {
            "category": str(photo.category_id), "name": "Graduation video", "kind": "VIDEO", "price": "80.00",
            "status": "PUBLISHED", "track_stock": False, "preview_video_url": "https://example.edu/clip.mp4",
            "download_url": "https://example.edu/full.mp4",
        },
        content_type="application/json",
    )
    assert created.status_code == 201, created.content

    auditor_client_needed = True
    _login(client, oidc, username="gebeya-auditor", role="gebeya-auditor", site=site)
    assert client.get(f"/api/v1/sites/{site.pk}/gebeya/orders/").status_code == 200
    blocked = client.patch(
        f"/api/v1/sites/{site.pk}/gebeya/products/{created.json()['id']}/",
        {"price": "10.00"}, content_type="application/json",
    )
    assert blocked.status_code == 403
    assert auditor_client_needed and manager.username == "gebeya-manager"

    _login(client, oidc, username="gebeya-admin", role="gebeya-administrator", site=site)
    verified = client.post(f"/api/v1/sites/{site.pk}/gebeya/orders/{order.id}/verify/", {}, content_type="application/json")
    assert verified.status_code == 200, verified.content
    assert verified.json()["status"] == "PAID"
    public = client.get(
        f"/api/v1/site-context/gebeya/orders/{order.reference}/",
        HTTP_HOST=host, HTTP_X_UOGGEBEYA_KEY=key,
    )
    assert public.json()["items"][0]["download_url"] == "https://example.edu/full.jpg"

    disable_module_for_site(site.pk, Module.objects.get(code="GEBEYA").pk)
    assert client.get("/api/v1/site-context/gebeya/", HTTP_HOST=host).status_code == 404


def test_checkout_pays_through_uogpay_and_hidden_shop_service_stays_private(client, oidc, sites):
    from apps.cms.pay_models import PayCategory, PayMethod, PayService, PayStatus, PayTransaction
    from apps.cms.tests.test_uogpay import _enable as enable_pay

    site = sites[0]
    host = _enable(site)
    enable_pay(site)
    _category, _shirt, medium, photo, _draft = _catalog(site)
    method = PayMethod.objects.create(
        site=site, provider="CBE", flow="OFFLINE", display_name="CBE transfer", is_active=True,
        account_name="University", account_number="1000", instructions="Transfer the order total.",
    )
    home = client.get("/api/v1/site-context/gebeya/", HTTP_HOST=host)
    assert home.status_code == 200
    assert any(row["id"] == str(method.pk) for row in home.json()["pay_methods"])
    refused = client.post(
        "/api/v1/site-context/gebeya/checkout/",
        {
            "customer_name": "Hana Bekele", "customer_phone": "0911000000", "audience": "STUDENT",
            "fulfillment": "PICKUP", "items": [{"slug": photo.slug, "quantity": 1}],
        },
        content_type="application/json", HTTP_HOST=host,
    )
    assert refused.status_code == 400
    placed = client.post(
        "/api/v1/site-context/gebeya/checkout/",
        {
            "customer_name": "Hana Bekele", "customer_phone": "0911000000", "audience": "STUDENT",
            "fulfillment": "PICKUP", "method": str(method.pk),
            "items": [{"slug": photo.slug, "quantity": 1}, {"slug": "uog-shirt", "variant": str(medium.id), "quantity": 1}],
        },
        content_type="application/json", HTTP_HOST=host,
    )
    assert placed.status_code == 201, placed.content
    body = placed.json()
    assert body["total"] == "500.00"
    assert body["payment"]["amount"] == "500.00"
    assert body["payment"]["flow"] == "OFFLINE"
    option = next(row for row in home.json()["pay_methods"] if row["id"] == str(method.pk))
    assert option["is_test"] == body["payment"]["is_test"]
    assert body["payment_access_key"]
    assert all("download_url" not in item for item in body["items"])
    txn = PayTransaction.objects.get(merchant_reference=body["payment"]["merchant_reference"])
    assert txn.amount == Decimal("500.00")
    assert txn.customer_reference == body["reference"]
    public_pay = client.get("/api/v1/site-context/pay/", HTTP_HOST=host)
    assert public_pay.status_code == 200
    assert all(row["slug"] != "uoggebeya-order" for row in public_pay.json().get("featured", []))
    assert client.get("/api/v1/site-context/pay/services/uoggebeya-order/", HTTP_HOST=host).status_code == 404

    _login(client, oidc, username="gebeya-admin", role="gebeya-administrator", site=site)
    order = GebeyaOrder.objects.get(reference=body["reference"])
    blocked = client.post(f"/api/v1/sites/{site.pk}/gebeya/orders/{order.id}/verify/", {}, content_type="application/json")
    assert blocked.status_code == 400

    submitted = client.post(
        f"/api/v1/site-context/pay/payments/{txn.merchant_reference}/reference/",
        {"reference": "FTSHOP1"},
        content_type="application/json", HTTP_HOST=host, HTTP_X_UOGPAY_KEY=body["payment_access_key"],
    )
    assert submitted.status_code == 200, submitted.content
    order.refresh_from_db()
    assert order.status == "AWAITING_VERIFICATION"

    _login(client, oidc, username="pay-officer", role="payments-officer", site=site)
    verified = client.post(
        f"/api/v1/sites/{site.pk}/pay/transactions/{txn.pk}/verify/",
        {"provider_reference": "FTSHOP1"},
        content_type="application/json",
    )
    assert verified.status_code == 200, verified.content
    order.refresh_from_db()
    assert order.status == "PAID"
    public = client.get(
        f"/api/v1/site-context/gebeya/orders/{order.reference}/",
        HTTP_HOST=host, HTTP_X_UOGGEBEYA_KEY=body["access_key"],
    )
    assert public.json()["status"] == "PAID"
    assert any(item.get("download_url") == "https://example.edu/full.jpg" for item in public.json()["items"])
    assert PayService.objects.filter(site=site, slug="uoggebeya-order").exists()
    assert PayCategory.objects.filter(site=site, slug="university-shop").exists()
    txn.refresh_from_db()
    assert txn.status == PayStatus.PAID


def test_checkout_retry_variant_guard_and_expiration(client, sites, oidc):
    from datetime import timedelta

    from django.utils import timezone

    from apps.cms.tasks import gebeya_release_unpaid

    site = sites[0]
    host = _enable(site)
    _, shirt, medium, _, _ = _catalog(site)
    url = "/api/v1/site-context/gebeya/checkout/"
    payload = {
        "customer_name": "Guest", "customer_phone": "0911000000", "fulfillment": "PICKUP",
        "items": [{"slug": shirt.slug, "variant": str(medium.id), "quantity": 2}],
    }
    headers = dict(content_type="application/json", HTTP_HOST=host, HTTP_X_GEBEYA_ATTEMPT="a" * 64)
    placed = client.post(url, payload, **headers)
    assert placed.status_code == 201, placed.content
    for retry in [payload, {}]:
        response = client.post(url, retry, **headers)
        assert response.status_code == 200, response.content
        assert response.json()["access_key"] == placed.json()["access_key"]
    assert client.post(url, dict(payload, customer_name="Changed"), **headers).status_code == 400
    orders = GebeyaOrder.objects.filter(site=site)
    assert orders.count() == 1
    medium.refresh_from_db()
    assert medium.stock == 0
    _login(client, oidc, username="manager", role="gebeya-product-manager", site=site)
    for patch in [{"variants": []}, {"stock": 20, "expected_stock": {"product": 0, str(medium.pk): 2}}]:
        response = client.patch(f"/api/v1/sites/{site.pk}/gebeya/products/{shirt.pk}/", patch,
                                content_type="application/json")
        assert response.status_code == 400, response.content
    orders.update(created_at=timezone.now() - timedelta(hours=25))
    assert gebeya_release_unpaid() == 1
    assert gebeya_release_unpaid() == 0
    medium.refresh_from_db()
    assert medium.stock == 2
    assert orders.get().status == "CANCELLED"


@pytest.mark.parametrize("simulation", [True, False])
def test_test_and_late_payments_do_not_release_products(client, sites, oidc, simulation):
    from apps.cms.gebeya_pay import sync_order_for_payment
    from apps.cms.pay_models import PayMethod
    from apps.cms.tests.test_uogpay import _enable as enable_pay

    site = sites[0]
    host = _enable(site)
    enable_pay(site)
    _, shirt, medium, photo, _ = _catalog(site)
    method = PayMethod.objects.create(
        site=site, provider="CBE", flow="OFFLINE", display_name="CBE", is_active=True,
        account_name="University", account_number="1000", instructions="Transfer the order total.",
    )
    payload = {
        "customer_name": "Guest", "customer_phone": "0911000000", "method": str(method.pk),
        "fulfillment": "DIGITAL", "items": [
            {"slug": shirt.slug, "variant": str(medium.id)}, {"slug": photo.slug},
        ],
    }
    url = "/api/v1/site-context/gebeya/checkout/"
    assert client.post(url, payload, content_type="application/json", HTTP_HOST=host).status_code == 400
    assert not GebeyaOrder.objects.filter(site=site).exists()
    payload["fulfillment"] = "PICKUP"
    placed = client.post(url, payload, content_type="application/json", HTTP_HOST=host)
    assert placed.status_code == 201, placed.content
    order = GebeyaOrder.objects.get(site=site)
    txn = order.pay_transaction
    if not simulation:
        txn.status = "EXPIRED"
        txn.save(update_fields=["status"])
        sync_order_for_payment(txn)
    txn.is_test = simulation
    txn.save(update_fields=["is_test"])
    _login(client, oidc, username="finance", role="payments-officer", site=site)
    verified = client.post(f"/api/v1/sites/{site.pk}/pay/transactions/{txn.pk}/verify/",
                           {"provider_reference": "CHECK123"}, content_type="application/json")
    assert verified.status_code == 200, verified.content
    txn.refresh_from_db()
    sync_order_for_payment(txn)
    medium.refresh_from_db()
    assert medium.stock == 2
    public = client.get(f"/api/v1/site-context/gebeya/orders/{order.reference}/",
                        HTTP_HOST=host, HTTP_X_UOGGEBEYA_KEY=placed.json()["access_key"])
    assert public.json()["status"] == ("TEST" if simulation else "REVIEW")
    assert all("download_url" not in item for item in public.json()["items"])
    _login(client, oidc, username="shop-admin", role="gebeya-administrator", site=site)
    base = f"/api/v1/sites/{site.pk}/gebeya/"
    assert client.patch(base + "settings/", {"currency": "USD"}, content_type="application/json").status_code == 400
    assert client.post(base + f"orders/{order.pk}/fulfill/").status_code == 400
    assert client.get(base).json()["paid_orders"] == 0
    if not simulation:
        result = client.post(base + f"orders/{order.pk}/refund/", {"note": "REF-1234"}, content_type="application/json")
        assert result.json()["status"] == "REFUNDED"
        medium.refresh_from_db()
        assert medium.stock == 2


def test_private_download_rechecks_order_site_and_expiry(client, sites, monkeypatch):
    from unittest.mock import MagicMock

    site, other = sites[:2]
    host = _enable(site)
    other_host = _enable(other)
    _, _, _, photo, _ = _catalog(site)
    photo.download_url = "private:" + "a" * 32 + ".jpg"
    photo.save()
    placed = client.post("/api/v1/site-context/gebeya/checkout/", {
        "customer_name": "Buyer", "customer_phone": "0911000000", "fulfillment": "PICKUP",
        "items": [{"slug": photo.slug}],
    }, content_type="application/json", HTTP_HOST=host)
    body = placed.json()
    assert "download_url" not in body["items"][0]
    order = GebeyaOrder.objects.get(reference=body["reference"])
    order.status = "PAID"
    order.save()
    details = client.get(f"/api/v1/site-context/gebeya/orders/{order.reference}/",
                         HTTP_HOST=host, HTTP_X_UOGGEBEYA_KEY=body["access_key"])
    path = details.json()["items"][0]["download_url"]
    assert "private:" not in path
    storage = MagicMock()
    storage.get_object.return_value["Body"].iter_chunks.return_value = [b"private"]
    monkeypatch.setattr("apps.media.storage.ObjectStorage.client", lambda self: storage)
    assert client.get(path, HTTP_HOST=other_host).status_code == 404
    with monkeypatch.context() as patch:
        patch.setattr("django.core.signing.time.time", lambda: 9999999999)
        assert client.get(path, HTTP_HOST=host).status_code == 404
    response = client.get(path, HTTP_HOST=host)
    assert b"".join(response.streaming_content) == b"private"
    order.status = "REFUNDED"
    order.save()
    assert client.get(path, HTTP_HOST=host).status_code == 404
    storage.get_object.assert_called_once()
