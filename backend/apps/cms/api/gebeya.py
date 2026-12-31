"""UoGGebeya public shop, checkout, order access and Site administration."""
from __future__ import annotations

import hashlib
import hmac
import ipaddress
import json
import re
import secrets
import time
from decimal import Decimal, InvalidOperation
from urllib.parse import urlparse

from django.conf import settings as django_settings
from django.core import signing
from django.http import StreamingHttpResponse
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email
from django.db import connection, transaction
from django.utils.crypto import salted_hmac
from django.db.models import Count, Q, Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.text import slugify
from drf_spectacular.utils import extend_schema
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.audit.writer import record_event
from apps.authorization.access import effective_scope_for_site
from apps.authorization.services import permission_granted
from apps.cms.gebeya_models import (
    OPEN_ORDER_STATUSES,
    PAID_ORDER_STATUSES,
    GebeyaAudience,
    GebeyaCategory,
    GebeyaFulfillment,
    GebeyaOrder,
    GebeyaOrderEvent,
    GebeyaOrderItem,
    GebeyaOrderStatus,
    GebeyaProduct,
    GebeyaProductKind,
    GebeyaProductStatus,
    GebeyaSettings,
    GebeyaVariant,
)
from apps.sites.models import Site
from apps.sites.selectors.modules import module_is_available

MODULE = "GEBEYA"
KEY_HEADER = "HTTP_X_UOGGEBEYA_KEY"
STATUS_LABELS = dict(GebeyaOrderStatus.choices)
KIND_LABELS = dict(GebeyaProductKind.choices)
MAX_LINES = 20
MAX_QTY = 20


def _require_module(site):
    if not module_is_available(site.pk, MODULE):
        raise PermissionDenied("UoGGebeya is not enabled for this Site.")


def _grant(user, site, *codes):
    _require_module(site)
    organization = effective_scope_for_site(site.pk)
    for code in ("sites.update", *codes):
        if permission_granted(user, code, site_id=site.pk, organization_id=organization, audit=False):
            return code
    raise PermissionDenied("Your Site role does not allow this UoGGebeya action.")


def _can_view(user, site):
    return _grant(user, site, "gebeya.manage", "gebeya.fulfill", "gebeya.audit", "gebeya.view")


def _can_manage(user, site):
    return _grant(user, site, "gebeya.manage")


def _can_fulfill(user, site):
    return _grant(user, site, "gebeya.fulfill")


def _public_site(request):
    site = getattr(request, "site", None)
    if site is None or not module_is_available(site.pk, MODULE):
        raise NotFound()
    return site


def _visitor(request) -> str:
    from apps.cms.api.widget_runtime import nginx_addresses

    peer = request.META.get("REMOTE_ADDR", "")
    address = request.META.get("HTTP_X_REAL_IP", peer) if peer in nginx_addresses(int(time.monotonic() // 60)) else peer
    try:
        return str(ipaddress.ip_address(address))
    except ValueError:
        return peer or "unknown"


class CheckoutThrottle(SimpleRateThrottle):
    scope = "gebeya_checkout"
    rate = "12/min"

    def get_cache_key(self, request, view):
        site = getattr(request, "site", None)
        visitor = hashlib.sha256(f"{_visitor(request)}:{int(time.monotonic() // 60)}".encode()).hexdigest()
        return f"cms:gebeya:{site.pk if site else 'none'}:{visitor}"


class LookupThrottle(CheckoutThrottle):
    scope = "gebeya_lookup"
    rate = "60/min"

    def get_cache_key(self, request, view):
        return super().get_cache_key(request, view).replace("cms:gebeya:", "cms:gebeya-lookup:")


def _money(value: Decimal) -> str:
    return f"{value:.2f}"


def _hash_key(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def _settings(site) -> GebeyaSettings:
    row, _created = GebeyaSettings.objects.get_or_create(site=site)
    return row


def _unique_slug(model, site, value, *, exclude=None, fallback="item"):
    base = slugify(value)[:120] or fallback
    candidate, index = base, 2
    rows = model.objects.filter(site=site)
    if exclude is not None:
        rows = rows.exclude(pk=exclude)
    while rows.filter(slug=candidate).exists():
        candidate = f"{base}-{index}"
        index += 1
    return candidate


def _audit(action, entity_type, row, before, after):
    record_event(
        action=action, entity_type=entity_type, entity_id=row.pk, before=before, after=after,
        changed_fields=sorted(k for k in (after or {}) if (before or {}).get(k) != (after or {}).get(k)),
    )


def _text(data, key, *, required=False, limit=400, default=""):
    value = data.get(key, default)
    if value is None:
        value = ""
    if not isinstance(value, str):
        raise ValidationError({key: ["Enter text."]})
    value = value.strip()
    if required and not value:
        raise ValidationError({key: ["This field is required."]})
    if len(value) > limit:
        raise ValidationError({key: [f"Use at most {limit} characters."]})
    return value


def _bool(data, key, default=False):
    if key not in data:
        return default
    value = data[key]
    if isinstance(value, bool):
        return value
    raise ValidationError({key: ["Use true or false."]})


def _int(data, key, default=0, *, minimum=0, maximum=1_000_000):
    if key not in data or data[key] in (None, ""):
        return default
    try:
        value = int(data[key])
    except (TypeError, ValueError):
        raise ValidationError({key: ["Enter a whole number."]})
    if value < minimum or value > maximum:
        raise ValidationError({key: [f"Use a number from {minimum} to {maximum}."]})
    return value


def _price(data, key, *, required=True, allow_null=False):
    if key not in data or data[key] in (None, ""):
        if allow_null:
            return None
        if required:
            raise ValidationError({key: ["Enter a price."]})
        return None
    try:
        value = Decimal(str(data[key]))
    except (InvalidOperation, ValueError):
        raise ValidationError({key: ["Enter a valid price."]})
    if not value.is_finite() or value < 0 or value > Decimal("9999999999.99"):
        raise ValidationError({key: ["Enter a price of zero or more."]})
    return value.quantize(Decimal("0.01"))


def _safe_url(value, field, *, required=False):
    value = (value or "").strip()
    if not value:
        if required:
            raise ValidationError({field: ["Enter a link."]})
        return ""
    if "\\" in value or not value.isprintable():
        raise ValidationError({field: ["Enter a valid URL."]})
    if len(value) > 500:
        raise ValidationError({field: ["Use at most 500 characters."]})
    if value.startswith("/") and not value.startswith("//"):
        return value
    parsed = urlparse(value)
    if parsed.scheme in {"http", "https"} and parsed.netloc and not parsed.username:
        return value
    raise ValidationError({field: ["Use an https link or a path on this site."]})


def _gallery(value):
    if value in (None, ""):
        return []
    if not isinstance(value, list) or len(value) > 8:
        raise ValidationError({"gallery": ["Add up to 8 preview links."]})
    return [_safe_url(item, "gallery", required=True) for item in value]


def _variant_price(variant: GebeyaVariant, product: GebeyaProduct) -> Decimal:
    return variant.price if variant.price is not None else product.price


def _available(product: GebeyaProduct, variant: GebeyaVariant | None) -> int | None:
    if variant is None and product.variants.all() and not any(v.is_active for v in product.variants.all()):
        return 0
    if not product.track_stock:
        return None
    if variant is not None:
        return variant.stock
    variants = list(product.variants.all())
    if variants:
        return sum(item.stock for item in variants if item.is_active)
    return product.stock


def serialize_settings(row: GebeyaSettings, *, public=False) -> dict:
    data = {
        "store_name": row.store_name,
        "tagline": row.tagline,
        "currency": row.currency,
        "pickup_enabled": row.pickup_enabled,
        "pickup_instructions": row.pickup_instructions,
        "transfer_enabled": row.transfer_enabled,
        "transfer_account_name": row.transfer_account_name,
        "transfer_account_number": row.transfer_account_number,
        "transfer_instructions": row.transfer_instructions,
        "contact_email": row.contact_email,
        "contact_phone": row.contact_phone,
    }
    if not public:
        data["updated_at"] = row.updated_at.isoformat()
    return data


def serialize_category(row: GebeyaCategory, *, product_count=None, admin=False) -> dict:
    data = {"id": str(row.id), "name": row.name, "slug": row.slug, "description": row.description}
    if product_count is not None:
        data["product_count"] = product_count
    if admin:
        data.update({"is_active": row.is_active, "sort_order": row.sort_order, "updated_at": row.updated_at.isoformat()})
    return data


def serialize_variant(row: GebeyaVariant, product: GebeyaProduct, *, admin=False) -> dict:
    data = {
        "id": str(row.id),
        "name": row.name,
        "color": row.color,
        "size": row.size,
        "image_url": row.image_url,
        "sku": row.sku,
        "price": _money(_variant_price(row, product)),
        "available": None if not product.track_stock else row.stock,
    }
    if admin:
        data.update({
            "price_override": None if row.price is None else _money(row.price),
            "stock": row.stock,
            "is_active": row.is_active,
            "sort_order": row.sort_order,
        })
    return data


def serialize_product(row: GebeyaProduct, *, admin=False, detail=False) -> dict:
    variants = [item for item in row.variants.all() if admin or item.is_active]
    data = {
        "id": str(row.id),
        "name": row.name,
        "slug": row.slug,
        "kind": row.kind,
        "kind_label": KIND_LABELS.get(row.kind, row.kind),
        "summary": row.summary,
        "price": _money(row.price),
        "preview_image_url": row.preview_image_url,
        "preview_video_url": row.preview_video_url,
        "is_featured": row.is_featured,
        "category": {"id": str(row.category_id), "name": row.category.name, "slug": row.category.slug},
        "has_variants": bool(variants),
        "available": _available(row, None),
        "in_stock": _available(row, None) != 0,
    }
    if detail or admin:
        data.update({
            "description": row.description,
            "gallery": row.gallery or [],
            "track_stock": row.track_stock,
            "variants": [serialize_variant(item, row, admin=admin) for item in variants],
        })
    if admin:
        data.update({
            "status": row.status,
            "stock": row.stock,
            "download_url": "" if row.download_url.startswith("private:") else row.download_url,
            "private_file": row.download_url.startswith("private:"),
            "sort_order": row.sort_order,
            "updated_at": row.updated_at.isoformat(),
        })
    return data


def serialize_order(row: GebeyaOrder, *, include_key=None, customer=False) -> dict:
    paid = row.status in PAID_ORDER_STATUSES and not (row.pay_transaction_id and row.pay_transaction.is_test)
    items = []
    for item in row.items.all():
        payload = {
            "product_name": item.product_name,
            "variant_name": item.variant_name,
            "kind": item.kind,
            "quantity": item.quantity,
            "unit_price": _money(item.unit_price),
            "line_total": _money(item.line_total),
        }
        if customer and paid and item.download_url:
            if item.download_url.startswith("private:"):
                token = signing.dumps([row.site_id, str(item.pk)], salt="gebeya-download")
                payload["download_url"] = f"/api/v1/site-context/gebeya/download/{token}/"
            else:
                payload["download_url"] = item.download_url
        items.append(payload)
    data = {
        "id": str(row.id),
        "reference": row.reference,
        "status": row.status,
        "status_label": STATUS_LABELS.get(row.status, row.status),
        "customer_name": row.customer_name,
        "customer_email": row.customer_email,
        "customer_phone": row.customer_phone,
        "audience": row.audience,
        "fulfillment": row.fulfillment,
        "currency": row.currency,
        "total": _money(row.total),
        "note": row.note,
        "submitted_reference": row.submitted_reference,
        "pickup_code": row.pickup_code if (not customer or paid) else "",
        "paid_at": row.paid_at.isoformat() if row.paid_at else None,
        "fulfilled_at": row.fulfilled_at.isoformat() if row.fulfilled_at else None,
        "created_at": row.created_at.isoformat(),
        "items": items,
        "can_cancel": row.status in OPEN_ORDER_STATUSES and (
            not row.pay_transaction_id or (
                row.pay_transaction.status == "PENDING"
                and not row.pay_transaction.checkout_url
                and not row.pay_transaction.initiation_started_at
            )
        ),
        "can_submit_reference": row.pay_transaction_id is None and row.fulfillment == GebeyaFulfillment.TRANSFER and row.status == GebeyaOrderStatus.PENDING,
        "payment": None,
    }
    if row.pay_transaction_id:
        from apps.cms.gebeya_pay import payment_summary
        data["payment"] = payment_summary(row)
    if include_key:
        data["access_key"] = include_key
    if not customer:
        data["events"] = [
            {
                "kind": event.kind, "message": event.message, "from_status": event.from_status,
                "to_status": event.to_status, "actor": event.actor, "created_at": event.created_at.isoformat(),
            }
            for event in row.events.all()
        ]
    return data


def _event(order, kind, message, *, before="", actor=""):
    GebeyaOrderEvent.objects.create(
        order=order, kind=kind, message=message, from_status=before, to_status=order.status, actor=actor,
    )


def _published_products(site):
    return (
        GebeyaProduct.objects.filter(site=site, status=GebeyaProductStatus.PUBLISHED, category__is_active=True)
        .select_related("category")
        .prefetch_related("variants")
    )


def _order_for_key(site, reference, key, *, lock=False):
    rows = GebeyaOrder.objects.prefetch_related("items", "events")
    if lock:
        rows = rows.select_for_update()
    order = get_object_or_404(rows, site=site, reference=reference)
    if not key or not hmac.compare_digest(order.access_key_hash, _hash_key(key)):
        raise NotFound()
    return order


def _new_reference():
    stamp = timezone.localtime().strftime("%y%m%d")
    for _ in range(8):
        reference = f"GBY{stamp}{secrets.token_hex(4).upper()}"
        if not GebeyaOrder.objects.filter(reference=reference).exists():
            return reference
    raise ValidationError({"order": ["Could not allocate an order number. Try again."]})


def _reserve(product, variant, quantity):
    if not product.track_stock:
        return
    if variant is not None:
        locked = GebeyaVariant.objects.select_for_update().get(pk=variant.pk)
        if locked.stock < quantity:
            raise ValidationError({"items": [f"{product.name} ({locked.name}) does not have enough stock."]})
        locked.stock -= quantity
        locked.save(update_fields=["stock"])
        return
    locked = GebeyaProduct.objects.select_for_update().get(pk=product.pk)
    if locked.stock < quantity:
        raise ValidationError({"items": [f"{product.name} does not have enough stock."]})
    locked.stock -= quantity
    locked.save(update_fields=["stock", "updated_at"])


def _restore(order):
    if not order.stock_reserved:
        return
    for item in order.items.filter(reserved=True).order_by("product_id", "variant_id"):
        if item.variant_name and not item.variant_id:
            raise ValidationError({"stock": ["A reserved option is missing. Reconcile the order first."]})
        if item.variant_id:
            GebeyaProduct.objects.select_for_update().get(pk=item.product_id)
            variant = GebeyaVariant.objects.select_for_update().filter(pk=item.variant_id).first()
            if variant is not None:
                variant.stock += item.quantity
                variant.save(update_fields=["stock"])
        elif item.product_id:
            product = GebeyaProduct.objects.select_for_update().filter(pk=item.product_id).first()
            if product is not None:
                product.stock += item.quantity
                product.save(update_fields=["stock", "updated_at"])
    order.stock_reserved = False


class _Public(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        return response


class _Admin(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]


class PublicGebeyaHome(_Public):
    @extend_schema(operation_id="v1_public_gebeya_home", tags=["UoGGebeya"], responses={200: dict})
    def get(self, request):
        site = _public_site(request)
        settings = _settings(site)
        products = _published_products(site)
        counts = dict(
            products.values_list("category_id").annotate(total=Count("id")).values_list("category_id", "total")
        )
        previews: dict = {}
        for row in products:
            if row.preview_image_url and row.category_id not in previews:
                previews[row.category_id] = row.preview_image_url
        categories = []
        for row in GebeyaCategory.objects.filter(site=site, is_active=True):
            if not counts.get(row.pk):
                continue
            item = serialize_category(row, product_count=counts.get(row.pk, 0))
            item["preview_image_url"] = previews.get(row.pk, "")
            categories.append(item)
        featured = [serialize_product(row) for row in products.filter(is_featured=True)[:8]]
        latest = [serialize_product(row) for row in products[:8]]
        methods = []
        if module_is_available(site.pk, "PAYMENTS"):
            from apps.cms.api.pay import _public_methods, serialize_method
            from apps.cms.pay_domain import method_is_test

            methods = [dict(serialize_method(row), is_test=method_is_test(row)) for row in _public_methods(site)]
        return Response({
            "settings": serialize_settings(settings, public=True),
            "categories": categories,
            "featured": featured or latest,
            "pay_methods": methods,
        })


class PublicGebeyaProducts(_Public):
    @extend_schema(operation_id="v1_public_gebeya_products", tags=["UoGGebeya"], responses={200: dict})
    def get(self, request):
        site = _public_site(request)
        rows = _published_products(site)
        query = (request.query_params.get("q") or "").strip()[:100]
        category = (request.query_params.get("category") or "").strip()[:140]
        kind = (request.query_params.get("kind") or "").strip()
        if query:
            rows = rows.filter(Q(name__icontains=query) | Q(summary__icontains=query) | Q(description__icontains=query))
        if category:
            rows = rows.filter(category__slug=category)
        if kind:
            rows = rows.filter(kind=kind)
        sort = request.query_params.get("sort") or "featured"
        if sort == "price_asc":
            rows = rows.order_by("price", "name")
        elif sort == "price_desc":
            rows = rows.order_by("-price", "name")
        elif sort == "name":
            rows = rows.order_by("name")
        else:
            rows = rows.order_by("-is_featured", "sort_order", "name")
        try:
            page = max(1, int(request.query_params.get("page") or 1))
        except ValueError:
            page = 1
        size = 24
        total = rows.count()
        start = (page - 1) * size
        return Response({
            "count": total,
            "page": page,
            "page_size": size,
            "results": [serialize_product(row) for row in rows[start:start + size]],
        })


class PublicGebeyaProductDetail(_Public):
    @extend_schema(operation_id="v1_public_gebeya_product", tags=["UoGGebeya"], responses={200: dict})
    def get(self, request, slug):
        site = _public_site(request)
        row = get_object_or_404(_published_products(site), slug=slug)
        return Response(serialize_product(row, detail=True))


def _lock_payment(rows):
    # Match UoGPay callback lock ordering. A linked payment is immutable after checkout.
    from apps.cms.pay_models import PayTransaction

    payment_id = rows.values_list("pay_transaction_id", flat=True).first()
    if payment_id:
        PayTransaction.objects.select_for_update().get(pk=payment_id)


def _checkout_attempt(request, site, data):
    # The optional high-entropy retry secret stays in a request header.
    token = request.headers.get("X-Gebeya-Attempt", "")
    if not token:
        return None, "", secrets.token_hex(24), secrets.token_hex(24), None
    if not re.fullmatch("[a-f0-9]{64}", token):
        raise ValidationError({"checkout": ["Invalid checkout attempt."]})
    digest = _hash_key(f"{site.pk}:{token}")
    fingerprint = _hash_key(json.dumps(data, sort_keys=True))
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_xact_lock(%s)", [int(digest[:15], 16)])
    existing = GebeyaOrder.objects.filter(site=site, checkout_digest=digest).first()
    order_key, pay_key = [
        salted_hmac(scope, digest, algorithm="sha256").hexdigest()[:48]
        for scope in ("gebeya-order", "gebeya-payment")
    ]
    if not data and not existing:
        raise NotFound()
    if existing and ((data and existing.request_digest != fingerprint) or
                     not hmac.compare_digest(existing.access_key_hash, _hash_key(order_key))):
        raise ValidationError({"checkout": ["Order already submitted. Check My orders before retrying."]})
    return digest, fingerprint, order_key, pay_key, existing


_CHECKOUT_REQUEST = {
    "type": "object", "required": ["customer_name", "fulfillment", "items"],
    "properties": {
        "customer_name": {"type": "string", "maxLength": 160},
        "customer_email": {"type": "string", "format": "email"},
        "customer_phone": {"type": "string", "maxLength": 40},
        "audience": {"type": "string", "enum": list(GebeyaAudience.values)},
        "fulfillment": {"type": "string", "enum": list(GebeyaFulfillment.values)},
        "method": {"type": "string"}, "note": {"type": "string", "maxLength": 400},
        "items": {"type": "array", "minItems": 1, "maxItems": MAX_LINES, "items": {
            "type": "object", "required": ["slug"], "properties": {
                "slug": {"type": "string"}, "quantity": {"type": "integer", "minimum": 1},
                "variant": {"type": "string", "nullable": True}, "price": {"type": "string"},
            },
        }},
    },
}


class PublicGebeyaCheckout(_Public):
    throttle_classes = [CheckoutThrottle]

    @extend_schema(operation_id="v1_public_gebeya_checkout", tags=["UoGGebeya"], request={"application/json": _CHECKOUT_REQUEST}, responses={200: dict, 201: dict})
    @transaction.atomic
    def post(self, request):
        site = _public_site(request)
        settings = _settings(site)
        data = request.data if isinstance(request.data, dict) else {}
        digest, fingerprint, access_key, pay_key, existing = _checkout_attempt(request, site, data)
        if existing:
            payload = serialize_order(existing, include_key=access_key, customer=True)
            if existing.pay_transaction_id:
                payload["payment_access_key"] = pay_key
            return Response(payload)
        if settings.currency != "ETB":
            raise ValidationError({"currency": ["Ask the shop administrator to configure ETB before checkout."]})
        name = _text(data, "customer_name", required=True, limit=160)
        email = _text(data, "customer_email", limit=254)
        phone = _text(data, "customer_phone", limit=40)
        if email:
            try:
                validate_email(email)
            except DjangoValidationError:
                raise ValidationError({"customer_email": ["Enter a valid email address."]})
        if not email and not phone:
            raise ValidationError({"customer_phone": ["Enter an email address or a phone number."]})
        audience = _text(data, "audience", limit=16) or GebeyaAudience.OTHER
        if audience not in GebeyaAudience.values:
            raise ValidationError({"audience": ["Choose student, staff, community or other."]})
        fulfillment = _text(data, "fulfillment", required=True, limit=16)
        pay_methods = []
        if module_is_available(site.pk, "PAYMENTS"):
            from apps.cms.api.pay import _public_methods
            pay_methods = _public_methods(site)
        method = None
        if pay_methods:
            method_id = str(data.get("method") or "")
            method = next((row for row in pay_methods if str(row.pk) == method_id), None)
            if method is None:
                raise ValidationError({"method": ["Choose a UoGPay payment method."]})
            if fulfillment not in {GebeyaFulfillment.PICKUP, GebeyaFulfillment.DIGITAL}:
                raise ValidationError({"fulfillment": ["Choose pickup or digital delivery."]})
            if fulfillment == GebeyaFulfillment.PICKUP and not settings.pickup_enabled:
                raise ValidationError({"fulfillment": ["Campus pickup is unavailable."]})
        else:
            if fulfillment == GebeyaFulfillment.PICKUP and not settings.pickup_enabled:
                raise ValidationError({"fulfillment": ["Campus pickup is not available."]})
            if fulfillment == GebeyaFulfillment.TRANSFER and not settings.transfer_enabled:
                raise ValidationError({"fulfillment": ["Bank transfer is not available."]})
            if fulfillment not in {GebeyaFulfillment.PICKUP, GebeyaFulfillment.TRANSFER}:
                raise ValidationError({"fulfillment": ["Choose campus pickup or bank transfer."]})
        note = _text(data, "note", limit=400)
        lines = data.get("items")
        if not isinstance(lines, list) or not lines or len(lines) > MAX_LINES:
            raise ValidationError({"items": ["Add between 1 and 20 products."]})
        prepared = []
        total = Decimal("0.00")
        slugs = {str(line.get("slug", "")).strip() for line in lines if isinstance(line, dict)}
        locked_products = {
            item.slug: item for item in _published_products(site).filter(slug__in=slugs)
            .order_by("pk").select_for_update(of=("self",))
        }
        seen = set()
        for line in lines:
            if not isinstance(line, dict):
                raise ValidationError({"items": ["Each item needs a product and quantity."]})
            slug = str(line.get("slug") or "").strip()
            quantity = line.get("quantity", 1)
            if isinstance(quantity, (float, bool)):
                raise ValidationError({"items": ["Quantity must be a whole number."]})
            try:
                quantity = int(quantity)
            except (TypeError, ValueError):
                raise ValidationError({"items": ["Quantity must be a whole number."]})
            if quantity < 1 or quantity > MAX_QTY:
                raise ValidationError({"items": [f"Quantity must be from 1 to {MAX_QTY}."]})
            product = locked_products.get(slug)
            if product is None:
                raise ValidationError({"items": ["One of the products is no longer available."]})
            variant = None
            variant_id = line.get("variant")
            active_variants = [option for option in product.variants.all() if option.is_active]
            if product.variants.all() and not active_variants:
                raise ValidationError({"items": [f"No options are currently available for {product.name}."]})
            if active_variants:
                if not variant_id:
                    raise ValidationError({"items": [f"Choose a size or option for {product.name}."]})
                variant = next((item for item in active_variants if str(item.id) == str(variant_id)), None)
                if variant is None:
                    raise ValidationError({"items": [f"That option is not available for {product.name}."]})
            elif variant_id:
                raise ValidationError({"items": [f"{product.name} has no options."]})
            unit = _variant_price(variant, product) if variant else product.price
            identity = (product.pk, variant.pk if variant else None)
            if identity in seen:
                raise ValidationError({"items": ["Combine duplicate items into one quantity."]})
            seen.add(identity)
            if fulfillment == GebeyaFulfillment.DIGITAL and (
                product.kind not in {"IMAGE", "VIDEO", "PUBLICATION"} or not product.download_url
            ):
                raise ValidationError({"fulfillment": ["This cart requires campus pickup."]})
            if "price" in line and _money(unit) != line["price"]:
                raise ValidationError({"items": ["A price changed. Review your cart before paying."]})
            prepared.append((product, variant, quantity, unit))
            total += unit * quantity
        if total > Decimal("9999999999.99"):
            raise ValidationError({"items": ["Order total exceeds the checkout limit."]})
        if method is not None and total <= 0:
            raise ValidationError({"items": ["The order total must be greater than zero to pay with UoGPay."]})
        order = GebeyaOrder.objects.create(
            checkout_digest=digest, request_digest=fingerprint,
            site=site,
            reference=_new_reference(),
            access_key_hash=_hash_key(access_key),
            customer_name=name,
            customer_email=email,
            customer_phone=phone,
            audience=audience,
            fulfillment=fulfillment,
            currency=settings.currency,
            total=total,
            note=note,
            pickup_code=secrets.token_hex(3).upper(),
        )
        for product, variant, quantity, unit in prepared:
            _reserve(product, variant, quantity)
            GebeyaOrderItem.objects.create(
                order=order,
                product=product,
                variant=variant,
                product_name=product.name,
                variant_name=variant.name if variant else "",
                kind=product.kind,
                quantity=quantity,
                unit_price=unit,
                reserved=product.track_stock,
                line_total=unit * quantity,
                download_url=product.download_url if product.kind in {GebeyaProductKind.IMAGE, GebeyaProductKind.VIDEO, GebeyaProductKind.PUBLICATION} else "",
            )
        _event(order, "PLACED", "Order placed.", actor=name)
        payment_key = None
        if method is not None:
            from apps.cms import pay_domain
            from apps.cms.gebeya_pay import shop_service

            if phone and len(phone) > 20:
                raise ValidationError({"customer_phone": ["Use at most 20 characters for the payment phone number."]})
            payment_key = pay_key
            txn, _created = pay_domain.create_transaction(
                site=site, service=shop_service(site), method=method, customer_name=name,
                customer_reference=order.reference, customer_phone=phone[:20], customer_email=email,
                idempotency_key=order.reference, access_key=payment_key,
                amount=total, service_name=f"Shop order {order.reference}", category_name="University shop",
            )
            order.pay_transaction = txn
            order.save(update_fields=["pay_transaction", "updated_at"])
            _event(order, "PAYMENT", f"UoGPay payment {txn.merchant_reference} started.", actor=name)
        order = GebeyaOrder.objects.select_related("pay_transaction", "pay_transaction__method").prefetch_related("items", "events").get(pk=order.pk)
        payload = serialize_order(order, include_key=access_key, customer=True)
        if payment_key:
            payload["payment_access_key"] = payment_key
        return Response(payload, status=201)


class PublicGebeyaDownload(_Public):
    throttle_classes = [LookupThrottle]

    @extend_schema(operation_id="v1_public_gebeya_download", tags=["UoGGebeya"], responses={200: bytes})
    def get(self, request, token):
        from botocore.exceptions import ClientError
        from apps.media.storage import ObjectStorage

        site = _public_site(request)
        try:
            site_id, item_id = signing.loads(token, salt="gebeya-download", max_age=300)
        except signing.BadSignature:
            raise NotFound()
        if site_id != site.pk:
            raise NotFound()
        item = get_object_or_404(
            GebeyaOrderItem.objects.exclude(order__pay_transaction__is_test=True),
            pk=item_id, order__site=site, order__status__in=PAID_ORDER_STATUSES, product__site=site,
        )
        if not re.fullmatch(r"private:[a-f0-9]{32}[.](pdf|jpeg|jpg|png|webp|mp4|webm)", item.download_url):
            raise NotFound()
        filename = item.download_url.removeprefix("private:")
        try:
            result = ObjectStorage().client().get_object(
                Bucket=django_settings.AWS_STORAGE_BUCKET_NAME,
                Key=f"gebeya/{site.pk}/{item.product_id}/{filename}",
            )
        except ClientError:
            raise NotFound()
        stream = result["Body"]

        def chunks():
            try:
                yield from stream.iter_chunks(chunk_size=65536)
            finally:
                stream.close()

        response = StreamingHttpResponse(chunks(), content_type="application/octet-stream")
        response["Content-Disposition"] = f'attachment; filename="purchase.{filename.split(".")[-1]}"'
        response["Referrer-Policy"] = "no-referrer"
        return response


class PublicGebeyaOrder(_Public):
    throttle_classes = [LookupThrottle]

    @extend_schema(operation_id="v1_public_gebeya_order", tags=["UoGGebeya"], responses={200: dict})
    def get(self, request, reference):
        site = _public_site(request)
        order = _order_for_key(site, reference, request.META.get(KEY_HEADER, ""))
        if order.pay_transaction_id:
            from apps.cms.gebeya_pay import sync_order_for_payment
            sync_order_for_payment(order.pay_transaction)
            order = _order_for_key(site, reference, request.META.get(KEY_HEADER, ""))
        return Response(serialize_order(order, customer=True))


class PublicGebeyaOrderReference(_Public):
    throttle_classes = [LookupThrottle]

    @extend_schema(operation_id="v1_public_gebeya_order_reference", request={"application/json": {"type": "object", "required": ["submitted_reference"], "properties": {"submitted_reference": {"type": "string", "maxLength": 80}}}}, tags=["UoGGebeya"], responses={200: dict})
    @transaction.atomic
    def post(self, request, reference):
        site = _public_site(request)
        order = _order_for_key(site, reference, request.META.get(KEY_HEADER, ""), lock=True)
        if order.pay_transaction_id or order.fulfillment != GebeyaFulfillment.TRANSFER or order.status != GebeyaOrderStatus.PENDING:
            raise ValidationError({"reference": ["This order is not waiting for a transfer reference."]})
        data = request.data if isinstance(request.data, dict) else {}
        submitted = _text(data, "submitted_reference", required=True, limit=80)
        before = order.status
        order.submitted_reference = submitted
        order.status = GebeyaOrderStatus.AWAITING_VERIFICATION
        order.save(update_fields=["submitted_reference", "status", "updated_at"])
        _event(order, "REFERENCE", "Customer submitted a transfer reference.", before=before, actor=order.customer_name)
        return Response(serialize_order(order, customer=True))


class PublicGebeyaOrderCancel(_Public):
    throttle_classes = [LookupThrottle]

    @extend_schema(operation_id="v1_public_gebeya_order_cancel", request=None, tags=["UoGGebeya"], responses={200: dict})
    @transaction.atomic
    def post(self, request, reference):
        site = _public_site(request)
        key = request.META.get(KEY_HEADER, "")
        _order_for_key(site, reference, key)
        _lock_payment(GebeyaOrder.objects.filter(site=site, reference=reference))
        order = _order_for_key(site, reference, key, lock=True)
        if order.status not in OPEN_ORDER_STATUSES:
            raise ValidationError({"order": ["This order can no longer be cancelled."]})
        if order.pay_transaction_id:
            from apps.cms import pay_domain
            from apps.cms.gebeya_pay import sync_order_for_payment
            pay_domain.cancel_by_customer(order.pay_transaction)
            order.pay_transaction.refresh_from_db()
            sync_order_for_payment(order.pay_transaction)
            order = GebeyaOrder.objects.prefetch_related("items", "events").select_related("pay_transaction", "pay_transaction__method").get(pk=order.pk)
            return Response(serialize_order(order, customer=True))
        before = order.status
        _restore(order)
        order.status = GebeyaOrderStatus.CANCELLED
        order.cancelled_at = timezone.now()
        order.save(update_fields=["status", "cancelled_at", "stock_reserved", "updated_at"])
        _event(order, "CANCELLED", "Customer cancelled the order.", before=before, actor=order.customer_name)
        order = GebeyaOrder.objects.prefetch_related("items", "events").get(pk=order.pk)
        return Response(serialize_order(order, customer=True))


class SiteGebeyaOverview(_Admin):
    @extend_schema(operation_id="v1_sites_gebeya_overview", tags=["UoGGebeya"], responses={200: dict})
    def get(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        orders = GebeyaOrder.objects.filter(site=site)
        paid = orders.filter(status__in=PAID_ORDER_STATUSES, currency="ETB").exclude(pay_transaction__is_test=True)
        return Response({
            "products": GebeyaProduct.objects.filter(site=site).exclude(status=GebeyaProductStatus.ARCHIVED).count(),
            "published": GebeyaProduct.objects.filter(site=site, status=GebeyaProductStatus.PUBLISHED).count(),
            "open_orders": orders.filter(status__in=OPEN_ORDER_STATUSES).count(),
            "awaiting": orders.filter(status=GebeyaOrderStatus.AWAITING_VERIFICATION).count(),
            "paid_orders": paid.count(),
            "revenue": _money(paid.aggregate(total=Sum("total"))["total"] or Decimal("0")),
            "currency": "ETB",
        })


class SiteGebeyaSettings(_Admin):
    @extend_schema(operation_id="v1_sites_gebeya_settings", tags=["UoGGebeya"], responses={200: dict})
    def get(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        return Response(serialize_settings(_settings(site)))

    @extend_schema(operation_id="v1_sites_gebeya_settings_patch", tags=["UoGGebeya"], request=dict, responses={200: dict})
    @transaction.atomic
    def patch(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_manage(request.user, site)
        row = _settings(site)
        data = request.data if isinstance(request.data, dict) else {}
        before = serialize_settings(row)
        if "store_name" in data:
            row.store_name = _text(data, "store_name", required=True, limit=120)
        if "tagline" in data:
            row.tagline = _text(data, "tagline", limit=240)
        if "currency" in data:
            currency = _text(data, "currency", required=True, limit=3).upper()
            if currency != "ETB":
                raise ValidationError({"currency": ["Shop payments require Ethiopian birr (ETB)."]})
            row.currency = currency
        for field in ("pickup_enabled", "transfer_enabled"):
            if field in data:
                setattr(row, field, _bool(data, field))
        if "pickup_instructions" in data:
            row.pickup_instructions = _text(data, "pickup_instructions", limit=2000)
        if "transfer_account_name" in data:
            row.transfer_account_name = _text(data, "transfer_account_name", limit=160)
        if "transfer_account_number" in data:
            row.transfer_account_number = _text(data, "transfer_account_number", limit=64)
        if "transfer_instructions" in data:
            row.transfer_instructions = _text(data, "transfer_instructions", limit=2000)
        if "contact_email" in data:
            row.contact_email = _text(data, "contact_email", limit=254)
        if "contact_phone" in data:
            row.contact_phone = _text(data, "contact_phone", limit=40)
        if not row.pickup_enabled and not row.transfer_enabled:
            raise ValidationError({"pickup_enabled": ["Keep campus pickup or bank transfer available."]})
        row.save()
        _audit("GEBEYA_SETTINGS_UPDATE", "gebeya_settings", row, before, serialize_settings(row))
        return Response(serialize_settings(row))


def _category_payload(site, data, *, existing=None):
    name = _text(data, "name", required=existing is None, limit=120) if existing is None or "name" in data else existing.name
    description = _text(data, "description", limit=2000) if existing is None or "description" in data else existing.description
    slug_source = _text(data, "slug", limit=140) if "slug" in data else (name if existing is None else existing.slug)
    return {
        "name": name,
        "description": description,
        "slug": _unique_slug(GebeyaCategory, site, slug_source or name, exclude=None if existing is None else existing.pk, fallback="category"),
        "is_active": _bool(data, "is_active", True if existing is None else existing.is_active),
        "sort_order": _int(data, "sort_order", 0 if existing is None else existing.sort_order, maximum=10000),
    }


class SiteGebeyaCategories(_Admin):
    @extend_schema(operation_id="v1_sites_gebeya_categories_get", tags=["UoGGebeya"], responses={200: {"type": "array", "items": {"type": "object"}}})
    def get(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        counts = dict(GebeyaProduct.objects.filter(site=site).values_list("category_id").annotate(total=Count("id")).values_list("category_id", "total"))
        return Response([serialize_category(row, admin=True, product_count=counts.get(row.pk, 0)) for row in GebeyaCategory.objects.filter(site=site)])

    @extend_schema(operation_id="v1_sites_gebeya_categories_post", tags=["UoGGebeya"], request=dict, responses={201: dict})
    @transaction.atomic
    def post(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_manage(request.user, site)
        data = request.data if isinstance(request.data, dict) else {}
        payload = _category_payload(site, data)
        row = GebeyaCategory.objects.create(site=site, **payload)
        _audit("GEBEYA_CATEGORY_CREATE", "gebeya_category", row, None, serialize_category(row, admin=True))
        return Response(serialize_category(row, admin=True, product_count=0), status=201)


class SiteGebeyaCategoryDetail(_Admin):
    @extend_schema(operation_id="v1_sites_gebeya_category_patch", tags=["UoGGebeya"], request=dict, responses={200: dict})
    @transaction.atomic
    def patch(self, request, site_pk, category_id):
        site = get_object_or_404(Site, pk=site_pk)
        _can_manage(request.user, site)
        row = get_object_or_404(GebeyaCategory, site=site, pk=category_id)
        before = serialize_category(row, admin=True)
        payload = _category_payload(site, request.data if isinstance(request.data, dict) else {}, existing=row)
        for key, value in payload.items():
            setattr(row, key, value)
        row.save()
        _audit("GEBEYA_CATEGORY_UPDATE", "gebeya_category", row, before, serialize_category(row, admin=True))
        return Response(serialize_category(row, admin=True, product_count=row.products.count()))

    @extend_schema(operation_id="v1_sites_gebeya_category_delete", tags=["UoGGebeya"], responses={204: None})
    @transaction.atomic
    def delete(self, request, site_pk, category_id):
        site = get_object_or_404(Site, pk=site_pk)
        _can_manage(request.user, site)
        row = get_object_or_404(GebeyaCategory, site=site, pk=category_id)
        if row.products.exists():
            raise ValidationError({"category": ["Move or delete the products in this category first."]})
        _audit("GEBEYA_CATEGORY_DELETE", "gebeya_category", row, serialize_category(row, admin=True), None)
        row.delete()
        return Response(status=204)


def _save_variants(product, variants):
    if variants is None:
        return
    if not isinstance(variants, list) or len(variants) > 60:
        raise ValidationError({"variants": ["Add up to 60 options."]})
    keep = []
    names = set()
    for index, item in enumerate(variants):
        if not isinstance(item, dict):
            raise ValidationError({"variants": ["Each option needs a name, colour or size."]})
        color = _text(item, "color", limit=40)
        size = _text(item, "size", limit=40)
        name = _text(item, "name", limit=80) or " · ".join(part for part in (color, size) if part)
        if not name:
            raise ValidationError({"variants": ["Each option needs a name, colour or size."]})
        if name.lower() in names:
            raise ValidationError({"variants": ["Option names must be unique."]})
        names.add(name.lower())
        variant_id = item.get("id")
        try:
            row = product.variants.filter(pk=variant_id).first() if variant_id else None
        except DjangoValidationError:
            raise ValidationError({"variants": ["Invalid product option."]})
        if variant_id and (not row or row.pk in keep):
            raise ValidationError({"variants": ["Unknown or duplicate option. Refresh this product."]})
        if row is None:
            row = GebeyaVariant(product=product)
        row.name = name
        row.color = color
        row.size = size
        row.image_url = _safe_url(item.get("image_url", row.image_url if row.pk else ""), "image_url")
        row.sku = _text(item, "sku", limit=40)
        row.price = _price(item, "price", required=False, allow_null=True) if "price" in item else row.price
        row.stock = _int(item, "stock", row.stock if row.pk else 0)
        row.is_active = _bool(item, "is_active", True if not row.pk else row.is_active)
        row.sort_order = _int(item, "sort_order", index, maximum=10000)
        row.save()
        keep.append(row.pk)
    removed = product.variants.exclude(pk__in=keep)
    if removed.filter(order_items__reserved=True, order_items__order__stock_reserved=True,
                      order_items__order__status__in=(*OPEN_ORDER_STATUSES, "PAID", "READY", "REVIEW")).exists():
        raise ValidationError({"variants": ["Deactivate options with outstanding orders instead of removing them."]})
    removed.delete()


def _product_fields(site, data, *, existing=None):
    category_id = data.get("category") if "category" in data or existing is None else str(existing.category_id)
    try:
        category = GebeyaCategory.objects.filter(site=site, pk=category_id).first()
    except DjangoValidationError:
        category = None
    if category is None:
        raise ValidationError({"category": ["Choose a category from this Site."]})
    name = _text(data, "name", required=existing is None or "name" in data, limit=160) if existing is None or "name" in data else existing.name
    kind = _text(data, "kind", limit=16) if existing is None or "kind" in data else existing.kind
    if not kind:
        kind = GebeyaProductKind.MERCHANDISE
    if kind not in GebeyaProductKind.values:
        raise ValidationError({"kind": ["Choose a product kind."]})
    status = _text(data, "status", limit=12) if existing is None or "status" in data else existing.status
    if not status:
        status = GebeyaProductStatus.DRAFT
    if status not in GebeyaProductStatus.values:
        raise ValidationError({"status": ["Choose draft, published or archived."]})
    price = _price(data, "price") if existing is None or "price" in data else existing.price
    return {
        "category": category,
        "name": name,
        "slug": _unique_slug(
            GebeyaProduct, site,
            _text(data, "slug", limit=180) if "slug" in data else (name if existing is None else existing.slug or name),
            exclude=None if existing is None else existing.pk, fallback="product",
        ),
        "kind": kind,
        "summary": _text(data, "summary", limit=300) if existing is None or "summary" in data else existing.summary,
        "description": _text(data, "description", limit=8000) if existing is None or "description" in data else existing.description,
        "price": price,
        "preview_image_url": _safe_url(data.get("preview_image_url", "" if existing is None else existing.preview_image_url), "preview_image_url") if existing is None or "preview_image_url" in data else existing.preview_image_url,
        "preview_video_url": _safe_url(data.get("preview_video_url", "" if existing is None else existing.preview_video_url), "preview_video_url") if existing is None or "preview_video_url" in data else existing.preview_video_url,
        "gallery": _gallery(data.get("gallery")) if existing is None or "gallery" in data else existing.gallery,
        "download_url": existing.download_url if existing and (
            "download_url" not in data or (existing.download_url.startswith("private:") and not data["download_url"])
        ) else _safe_url(data.get("download_url", ""), "download_url"),
        "track_stock": _bool(data, "track_stock", True if existing is None else existing.track_stock),
        "stock": _int(data, "stock", 0 if existing is None else existing.stock),
        "status": status,
        "is_featured": _bool(data, "is_featured", False if existing is None else existing.is_featured),
        "sort_order": _int(data, "sort_order", 0 if existing is None else existing.sort_order, maximum=10000),
    }


class SiteGebeyaProducts(_Admin):
    @extend_schema(operation_id="v1_sites_gebeya_products_get", tags=["UoGGebeya"], responses={200: {"type": "array", "items": {"type": "object"}}})
    def get(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        rows = GebeyaProduct.objects.filter(site=site).select_related("category").prefetch_related("variants")
        query = (request.query_params.get("q") or "").strip()[:100]
        status = (request.query_params.get("status") or "").strip()
        if query:
            rows = rows.filter(Q(name__icontains=query) | Q(slug__icontains=query))
        if status:
            rows = rows.filter(status=status)
        return Response([serialize_product(row, admin=True, detail=True) for row in rows])

    @extend_schema(operation_id="v1_sites_gebeya_products_post", tags=["UoGGebeya"], request=dict, responses={201: dict})
    @transaction.atomic
    def post(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_manage(request.user, site)
        data = request.data if isinstance(request.data, dict) else {}
        fields = _product_fields(site, data)
        row = GebeyaProduct.objects.create(site=site, **fields)
        _save_variants(row, data.get("variants"))
        row = GebeyaProduct.objects.select_related("category").prefetch_related("variants").get(pk=row.pk)
        _audit("GEBEYA_PRODUCT_CREATE", "gebeya_product", row, None, {"name": row.name, "status": row.status, "price": _money(row.price)})
        return Response(serialize_product(row, admin=True, detail=True), status=201)


class SiteGebeyaProductDetail(_Admin):
    @extend_schema(operation_id="v1_sites_gebeya_product_get", tags=["UoGGebeya"], responses={200: dict})
    def get(self, request, site_pk, product_id):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        row = get_object_or_404(GebeyaProduct.objects.select_related("category").prefetch_related("variants"), site=site, pk=product_id)
        return Response(serialize_product(row, admin=True, detail=True))

    @extend_schema(operation_id="v1_sites_gebeya_product_patch", tags=["UoGGebeya"], request=dict, responses={200: dict})
    @transaction.atomic
    def patch(self, request, site_pk, product_id):
        site = get_object_or_404(Site, pk=site_pk)
        _can_manage(request.user, site)
        row = get_object_or_404(GebeyaProduct.objects.select_for_update(), site=site, pk=product_id)
        data = request.data if isinstance(request.data, dict) else {}
        before = {"name": row.name, "status": row.status, "price": _money(row.price),
                  "stock": row.stock, "options": {str(v.pk): v.stock for v in row.variants.all()}}
        if "expected_stock" in data:
            stock = {str(pk): qty for pk, qty in row.variants.values_list("pk", "stock")}
            stock["product"] = row.stock
            if stock != data["expected_stock"]:
                raise ValidationError({"stock": ["Stock changed while editing. Reopen this product and check quantities."]})
        fields = _product_fields(site, data, existing=row)
        for key, value in fields.items():
            setattr(row, key, value)
        row.save()
        if "variants" in data:
            _save_variants(row, data.get("variants"))
        row = GebeyaProduct.objects.select_related("category").prefetch_related("variants").get(pk=row.pk)
        _audit("GEBEYA_PRODUCT_UPDATE", "gebeya_product", row, before, {
            "name": row.name, "status": row.status, "price": _money(row.price),
            "stock": row.stock, "options": {str(v.pk): v.stock for v in row.variants.all()},
        })
        return Response(serialize_product(row, admin=True, detail=True))

    @extend_schema(operation_id="v1_sites_gebeya_product_delete", tags=["UoGGebeya"], responses={200: dict, 204: None})
    @transaction.atomic
    def delete(self, request, site_pk, product_id):
        site = get_object_or_404(Site, pk=site_pk)
        _can_manage(request.user, site)
        row = get_object_or_404(GebeyaProduct.objects.select_for_update(), site=site, pk=product_id)
        if row.order_items.exists():
            row.status = GebeyaProductStatus.ARCHIVED
            row.save(update_fields=["status", "updated_at"])
            return Response(serialize_product(
                GebeyaProduct.objects.select_related("category").prefetch_related("variants").get(pk=row.pk),
                admin=True, detail=True,
            ))
        _audit("GEBEYA_PRODUCT_DELETE", "gebeya_product", row, {"name": row.name}, None)
        row.delete()
        return Response(status=204)


def _filtered_orders(request, site):
    rows = GebeyaOrder.objects.filter(site=site).prefetch_related("items", "events")
    params = request.query_params
    query = (params.get("q") or "").strip()[:100]
    status = (params.get("status") or "").strip()
    if query:
        rows = rows.filter(
            Q(reference__icontains=query) | Q(customer_name__icontains=query)
            | Q(customer_email__icontains=query) | Q(customer_phone__icontains=query)
            | Q(submitted_reference__icontains=query)
        )
    if status:
        rows = rows.filter(status=status)
    return rows


class SiteGebeyaOrders(_Admin):
    @extend_schema(operation_id="v1_sites_gebeya_orders_get", tags=["UoGGebeya"], responses={200: dict})
    def get(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        rows = _filtered_orders(request, site)
        try:
            page = max(1, int(request.query_params.get("page") or 1))
            size = min(100, max(1, int(request.query_params.get("page_size") or 25)))
        except ValueError:
            page, size = 1, 25
        total = rows.count()
        start = (page - 1) * size
        return Response({
            "count": total,
            "page": page,
            "page_size": size,
            "results": [serialize_order(row) for row in rows[start:start + size]],
        })


class SiteGebeyaOrderDetail(_Admin):
    @extend_schema(operation_id="v1_sites_gebeya_order_get", tags=["UoGGebeya"], responses={200: dict})
    def get(self, request, site_pk, order_id):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        row = get_object_or_404(GebeyaOrder.objects.prefetch_related("items", "events"), site=site, pk=order_id)
        return Response(serialize_order(row))


class SiteGebeyaOrderAction(_Admin):
    @extend_schema(operation_id="v1_sites_gebeya_order_action_post", tags=["UoGGebeya"], request=dict, responses={200: dict})
    @transaction.atomic
    def post(self, request, site_pk, order_id, action):
        site = get_object_or_404(Site, pk=site_pk)
        _can_fulfill(request.user, site)
        _lock_payment(GebeyaOrder.objects.filter(site=site, pk=order_id))
        order = get_object_or_404(GebeyaOrder.objects.select_for_update().prefetch_related("items"), site=site, pk=order_id)
        if order.pay_transaction_id and order.pay_transaction.is_test and action != "cancel":
            raise ValidationError({"status": ["Test orders cannot be fulfilled."]})
        before = order.status
        actor = request.user.get_username()
        data = request.data if isinstance(request.data, dict) else {}
        note = _text(data, "note", limit=400)
        if action == "verify":
            if order.pay_transaction_id:
                raise ValidationError({"status": ["Confirm this payment in UoGPay. The shop order updates when that payment is paid."]})
            if order.fulfillment == GebeyaFulfillment.TRANSFER and not order.submitted_reference:
                raise ValidationError({"status": ["Wait for a transfer reference before verifying."]})
            if order.status not in OPEN_ORDER_STATUSES:
                raise ValidationError({"status": ["Only an open order can be marked paid."]})
            order.status = GebeyaOrderStatus.PAID
            order.paid_at = timezone.now()
            order.verified_by = request.user
            message = note or "Payment confirmed."
        elif action == "ready":
            if order.status != GebeyaOrderStatus.PAID:
                raise ValidationError({"status": ["Mark the order paid before it is ready."]})
            order.status = GebeyaOrderStatus.READY
            message = note or "Order is ready."
        elif action == "fulfill":
            if order.status not in {GebeyaOrderStatus.PAID, GebeyaOrderStatus.READY}:
                raise ValidationError({"status": ["Only a paid order can be fulfilled."]})
            order.status = GebeyaOrderStatus.FULFILLED
            order.fulfilled_at = timezone.now()
            message = note or "Order fulfilled."
        elif action == "refund":
            if order.status not in {GebeyaOrderStatus.REVIEW, GebeyaOrderStatus.PAID, GebeyaOrderStatus.READY}:
                raise ValidationError({"status": ["Only settled, unfulfilled orders can be reconciled."]})
            if len(note) < 4:
                raise ValidationError({"note": ["Record the completed external refund reference."]})
            _restore(order)
            order.status = GebeyaOrderStatus.REFUNDED
            message = f"External refund confirmed: {note[:350]}"
        elif action == "cancel":
            if order.status not in OPEN_ORDER_STATUSES:
                raise ValidationError({"status": ["This order can no longer be cancelled."]})
            if order.pay_transaction_id:
                from apps.cms.gebeya_pay import close_linked_payment
                close_linked_payment(order, actor=request.user, reason=note or "Shop order cancelled.")
                order = GebeyaOrder.objects.select_for_update().prefetch_related("items").get(pk=order.pk)
                if order.status != GebeyaOrderStatus.CANCELLED:
                    raise ValidationError({"status": ["This order can no longer be cancelled."]})
                message = note or "Order cancelled."
            else:
                _restore(order)
                order.status = GebeyaOrderStatus.CANCELLED
                order.cancelled_at = timezone.now()
                message = note or "Order cancelled."
        else:
            raise NotFound()
        order.save()
        _event(order, action.upper(), message, before=before, actor=actor)
        _audit("GEBEYA_ORDER_" + action.upper(), "gebeya_order", order, {"status": before}, {"status": order.status})
        order = GebeyaOrder.objects.prefetch_related("items", "events").get(pk=order.pk)
        return Response(serialize_order(order))


class SiteGebeyaReport(_Admin):
    @extend_schema(operation_id="v1_sites_gebeya_report_get", tags=["UoGGebeya"], responses={200: dict})
    def get(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        orders = GebeyaOrder.objects.filter(site=site)
        paid = orders.filter(status__in=PAID_ORDER_STATUSES, currency="ETB").exclude(pay_transaction__is_test=True)
        by_status = {row["status"]: row["total"] for row in orders.values("status").annotate(total=Count("id"))}
        products = (
            GebeyaOrderItem.objects.filter(order__in=paid)
            .values("product_name")
            .annotate(quantity=Sum("quantity"), revenue=Sum("line_total"))
            .order_by("-revenue")[:20]
        )
        return Response({
            "currency": "ETB",
            "orders": orders.count(),
            "paid_orders": paid.count(),
            "revenue": _money(paid.aggregate(total=Sum("total"))["total"] or Decimal("0")),
            "by_status": by_status,
            "products": [
                {"name": row["product_name"], "quantity": row["quantity"], "revenue": _money(row["revenue"] or Decimal("0"))}
                for row in products
            ],
        })
