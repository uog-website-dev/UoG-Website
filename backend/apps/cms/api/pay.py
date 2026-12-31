"""UoGPay public portal, checkout, receipts, administration and provider callbacks."""
from __future__ import annotations

import csv
import hashlib
import hmac
import ipaddress
import logging
import secrets
import time
from datetime import datetime, timedelta
from decimal import Decimal

from django.core.cache import cache
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.text import slugify
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView

from apps.accounts.authentication import KeycloakBearerAuthentication
from apps.audit.writer import record_event
from apps.authorization.access import effective_scope_for_site
from apps.authorization.permissions import ManagementPermission
from apps.authorization.services import permission_granted
from apps.cms import pay_domain as domain
from apps.cms.pay_models import (
    OPEN_STATUSES,
    PayCategory,
    PayFlow,
    PayMethod,
    PayService,
    PayStatus,
    PayTransaction,
)
from apps.cms import pay_gateways
from apps.cms.pay_gateways import ProviderError, ProviderNotConfigured, ProviderResult, WebhookRejected, WebhookRequest
from apps.sites.models import Site
from apps.sites.selectors.modules import module_is_available

logger = logging.getLogger(__name__)
MODULE = "PAYMENTS"
KEY_HEADER = "HTTP_X_UOGPAY_KEY"
RETURN_HEADER = "HTTP_X_UOGPAY_RETURN"
QUERY_INTERVAL_SECONDS = 15


# --------------------------------------------------------------------------- access

def _require_module(site):
    if not module_is_available(site.pk, MODULE):
        raise PermissionDenied("UoGPay is not enabled for this Site.")


def _grant(user, site, *codes):
    _require_module(site)
    organization = effective_scope_for_site(site.pk)
    for code in ("sites.update", *codes):
        if permission_granted(user, code, site_id=site.pk, organization_id=organization, audit=False):
            return code
    raise PermissionDenied("Your Site role does not allow this UoGPay action.")


def _can_view(user, site):
    return _grant(user, site, "payments.manage", "payments.verify", "payments.view")


def _can_manage(user, site):
    return _grant(user, site, "payments.manage")


def _can_verify(user, site):
    return _grant(user, site, "payments.verify", "payments.manage")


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
    scope = "uogpay_checkout"
    rate = "12/min"

    def get_cache_key(self, request, view):
        site = getattr(request, "site", None)
        visitor = hashlib.sha256(f"{_visitor(request)}:{int(time.monotonic() // 60)}".encode()).hexdigest()
        return f"cms:uogpay:{site.pk if site else 'none'}:{visitor}"


class LookupThrottle(CheckoutThrottle):
    scope = "uogpay_lookup"
    rate = "60/min"

    def get_cache_key(self, request, view):
        return super().get_cache_key(request, view).replace("cms:uogpay:", "cms:uogpay-lookup:")


# --------------------------------------------------------------------------- serializers

def _money(value: Decimal) -> str:
    return f"{value:.2f}"


def serialize_category(row: PayCategory, *, admin=False, service_count=None) -> dict:
    data = {"id": str(row.id), "name": row.name, "slug": row.slug, "description": row.description}
    if service_count is not None:
        data["service_count"] = service_count
    if admin:
        data.update({"is_active": row.is_active, "sort_order": row.sort_order, "updated_at": row.updated_at.isoformat()})
    return data


def serialize_service(row: PayService, *, admin=False, detail=False) -> dict:
    data = {
        "id": str(row.id), "name": row.name, "slug": row.slug, "code": row.code, "summary": row.summary,
        "amount": _money(row.amount), "currency": row.currency, "office": row.office,
        "category": {"id": str(row.category_id), "name": row.category.name, "slug": row.category.slug},
        "reference_label": row.reference_label, "reference_hint": row.reference_hint,
        "reference_required": row.reference_required, "is_featured": row.is_featured,
    }
    if detail or admin:
        data.update({"description": row.description, "requirements": row.requirements, "instructions": row.instructions})
    if admin:
        data.update({"is_active": row.is_active, "sort_order": row.sort_order, "updated_at": row.updated_at.isoformat()})
    return data


def serialize_method(row: PayMethod, *, admin=False) -> dict:
    readiness = pay_gateways.readiness(row.provider, row.flow)
    data = {
        "id": str(row.id), "provider": row.provider, "provider_label": row.get_provider_display(), "flow": row.flow,
        "display_name": row.display_name, "description": row.description,
    }
    if admin:
        data.update({
            "instructions": row.instructions, "account_name": row.account_name, "account_number": row.account_number,
            "is_active": row.is_active, "sort_order": row.sort_order, "ready": readiness["ready"],
            "missing_settings": readiness["missing"],
        })
    return data


def _offline_details(method: PayMethod | None) -> dict | None:
    if method is None or method.flow != PayFlow.OFFLINE:
        return None
    return {"instructions": method.instructions, "account_name": method.account_name, "account_number": method.account_number}


def serialize_customer_txn(row: PayTransaction) -> dict:
    """What the paying customer (holder of the access key) may see."""
    return {
        "merchant_reference": row.merchant_reference, "status": row.status, "status_label": row.get_status_display(),
        "service_name": row.service_name, "category_name": row.category_name, "service_slug": row.service.slug,
        "amount": _money(row.amount), "currency": row.currency, "customer_name": row.customer_name,
        "customer_reference": row.customer_reference, "reference_label": row.service.reference_label,
        "method": serialize_method(row.checkout_method) if row.checkout_method else None, "flow": row.checkout_method.flow if row.checkout_method else "",
        "offline": _offline_details(row.checkout_method), "submitted_reference": row.submitted_reference,
        "receipt_number": row.receipt_number, "paid_at": row.paid_at.isoformat() if row.paid_at else None,
        "expires_at": row.expires_at.isoformat(), "created_at": row.created_at.isoformat(),
        "failure_reason": row.failure_reason if row.status in {PayStatus.FAILED} else "",
        "is_test": row.is_test,
        "awaiting_provider": row.status == PayStatus.PENDING and row.initiation_started_at is not None and not row.checkout_url,
        "can_cancel": row.status == PayStatus.PENDING and not row.checkout_url and not row.initiation_started_at,
        "return_url": row.return_url,
        "methods": [serialize_method(method) for method in _public_methods(row.site)
                    if not row.connected_app_id or domain.method_is_test(method) == row.is_test] if row.method_id is None and row.status == PayStatus.PENDING else [],
    }


def serialize_admin_txn(row: PayTransaction, *, detail=False) -> dict:
    data = serialize_customer_txn(row)
    data.update({
        "id": str(row.id), "provider": row.provider, "provider_label": row.get_provider_display() if row.provider else "",
        "provider_reference": row.provider_reference, "provider_status": row.provider_status,
        "customer_phone": row.customer_phone, "customer_email": row.customer_email,
        "verification_method": row.verification_method, "failure_reason": row.failure_reason,
        "verified_by": (row.verified_by.get_full_name() or row.verified_by.get_username()) if row.verified_by_id else "",
        "verified_at": row.verified_at.isoformat() if row.verified_at else None,
        "duplicate_of": row.duplicate_of.receipt_number if row.duplicate_of_id else "",
    })
    if detail:
        data["admin_notes"] = row.admin_notes
        data["events"] = [
            {"kind": event.kind, "message": event.message, "from_status": event.from_status, "to_status": event.to_status,
             "actor": (event.actor.get_full_name() or event.actor.get_username()) if event.actor_id else "",
             "created_at": event.created_at.isoformat()}
            for event in row.events.select_related("actor").all()
        ]
    return data


def _verify_url(request, row: PayTransaction) -> str:
    return request.build_absolute_uri(f"/uogpay/verify/{row.verify_token}")


def _issuer(site: Site) -> str:
    from apps.sites.configuration import normalize_site_configuration

    try:
        identity = normalize_site_configuration(site.configuration, default_language=site.default_language)["identity"]
        return identity.get("display_name") or site.name
    except Exception:  # noqa: BLE001 - a receipt must render even with legacy configuration
        return site.name


def serialize_receipt(request, row: PayTransaction, site: Site) -> dict:
    verify_url = _verify_url(request, row)
    return {
        "receipt_number": row.receipt_number, "status": row.status, "status_label": row.get_status_display(),
        "issuer": _issuer(site),
        "customer_name": row.customer_name, "customer_reference": row.customer_reference,
        "reference_label": row.service.reference_label or "Reference",
        "category_name": row.category_name, "service_name": row.service_name,
        "amount": _money(row.amount), "currency": row.currency,
        "method": row.checkout_method.display_name if row.checkout_method else row.get_provider_display(),
        "provider_reference": row.provider_reference, "merchant_reference": row.merchant_reference,
        "paid_at": row.paid_at.isoformat() if row.paid_at else None,
        "verify_url": verify_url, "qr_svg": domain.receipt_qr_svg(verify_url),
        "verify_code": domain.format_verify_code(row.verify_code),
        "is_test": row.is_test,
    }


class CategoryInput(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    slug = serializers.SlugField(max_length=140, required=False, allow_blank=True)
    description = serializers.CharField(required=False, allow_blank=True, max_length=2000)
    is_active = serializers.BooleanField(required=False)
    sort_order = serializers.IntegerField(required=False, min_value=0, max_value=100000)


class ServiceInput(serializers.Serializer):
    category = serializers.UUIDField()
    name = serializers.CharField(max_length=160)
    slug = serializers.SlugField(max_length=180, required=False, allow_blank=True)
    code = serializers.CharField(max_length=40, required=False, allow_blank=True)
    summary = serializers.CharField(max_length=300, required=False, allow_blank=True)
    description = serializers.CharField(required=False, allow_blank=True, max_length=10000)
    requirements = serializers.CharField(required=False, allow_blank=True, max_length=5000)
    instructions = serializers.CharField(required=False, allow_blank=True, max_length=5000)
    office = serializers.CharField(max_length=160, required=False, allow_blank=True)
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0.01"))
    currency = serializers.ChoiceField(choices=["ETB"], required=False)
    reference_label = serializers.CharField(max_length=80, required=False, allow_blank=True)
    reference_hint = serializers.CharField(max_length=200, required=False, allow_blank=True)
    reference_required = serializers.BooleanField(required=False)
    is_active = serializers.BooleanField(required=False)
    is_featured = serializers.BooleanField(required=False)
    sort_order = serializers.IntegerField(required=False, min_value=0, max_value=100000)


class MethodInput(serializers.Serializer):
    provider = serializers.CharField(max_length=16)
    flow = serializers.ChoiceField(choices=PayFlow.choices)
    display_name = serializers.CharField(max_length=80)
    description = serializers.CharField(max_length=240, required=False, allow_blank=True)
    instructions = serializers.CharField(max_length=4000, required=False, allow_blank=True)
    account_name = serializers.CharField(max_length=160, required=False, allow_blank=True)
    account_number = serializers.CharField(max_length=60, required=False, allow_blank=True)
    is_active = serializers.BooleanField(required=False)
    sort_order = serializers.IntegerField(required=False, min_value=0, max_value=100000)

    def validate_provider(self, value):
        if value not in pay_gateways.provider_codes():
            raise serializers.ValidationError("Choose a payment provider that is installed on this server.")
        return value


class CheckoutInput(serializers.Serializer):
    service = serializers.SlugField(max_length=180)
    method = serializers.UUIDField()
    customer_name = serializers.CharField(min_length=3, max_length=160)
    customer_reference = serializers.CharField(max_length=80, required=False, allow_blank=True)
    customer_phone = serializers.RegexField(r"^\+?[0-9 ]{9,16}$", required=False, allow_blank=True,
                                            error_messages={"invalid": "Enter a valid phone number, e.g. 0911 234 567."})
    customer_email = serializers.EmailField(required=False, allow_blank=True)
    idempotency_key = serializers.RegexField(r"^[A-Za-z0-9_-]{16,64}$")
    access_key = serializers.RegexField(r"^[A-Za-z0-9_-]{32,128}$")

    def validate_customer_name(self, value):
        value = " ".join(value.split())
        if len(value.split()) < 2:
            raise serializers.ValidationError("Enter your full name (first and last name).")
        return value


class PayReferenceInput(serializers.Serializer):
    reference = serializers.CharField(max_length=80)


class StaffActionInput(serializers.Serializer):
    provider_reference = serializers.CharField(max_length=80, required=False, allow_blank=True)
    reason = serializers.CharField(max_length=240, required=False, allow_blank=True)
    notes = serializers.CharField(max_length=2000, required=False, allow_blank=True)


# --------------------------------------------------------------------------- helpers

def _page(request, *, default_size=12, max_size=100):
    try:
        page = int(request.query_params.get("page", 1))
        size = int(request.query_params.get("page_size", default_size))
        if not 1 <= page <= 100000 or not 1 <= size <= max_size:
            raise ValueError
    except ValueError:
        raise ValidationError({"page": [f"Choose a positive page and a page size from 1 to {max_size}."]})
    return page, size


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
    record_event(action=action, entity_type=entity_type, entity_id=row.pk, before=before, after=after,
                 changed_fields=sorted(k for k in (after or {}) if (before or {}).get(k) != (after or {}).get(k)))


def _catalog_snapshot(row) -> dict:
    keys = ("name", "slug", "is_active", "sort_order", "amount", "display_name", "provider", "flow", "account_number")
    data = {}
    for key in keys:
        if hasattr(row, key):
            value = getattr(row, key)
            data[key] = _money(value) if isinstance(value, Decimal) else value
    return data


def _public_services(site):
    from apps.cms.gebeya_pay import SHOP_SERVICE_SLUG

    return PayService.objects.filter(site=site, is_active=True, category__is_active=True).exclude(slug=SHOP_SERVICE_SLUG).select_related("category")


def _public_methods(site):
    return [row for row in PayMethod.objects.filter(site=site, is_active=True) if pay_gateways.readiness(row.provider, row.flow)["ready"]]


def _customer_txn(request, site, reference, *, write=False) -> PayTransaction:
    key = request.META.get(KEY_HEADER, "")
    returned = request.META.get(RETURN_HEADER, "")
    row = PayTransaction.objects.select_related("service", "method").filter(site=site, merchant_reference=reference).first()
    if row is None:
        raise NotFound()
    if key and hmac.compare_digest(row.access_key_hash, domain.hash_key(key)):
        return row
    if (not write and returned and returned.isascii() and row.return_token
            and timezone.now() < min(row.paid_at or row.expires_at, row.expires_at) + timedelta(minutes=15)
            and hmac.compare_digest(_return_grant(row), returned)):
        return row
    raise NotFound()


def _return_grant(row: PayTransaction) -> str:
    # The stored random nonce alone cannot be used as a bearer credential.
    from django.utils.crypto import salted_hmac

    return salted_hmac("uogpay.receipt", f"{row.site_id}:{row.pk}:{row.return_token}", algorithm="sha256").hexdigest()


def _customer_return_url(request, reference: str, token: str) -> str:
    """Receipt page the gateway sends the payer back to. Chapa accepts only an https return URL."""
    from django.conf import settings

    path = f"/uogpay/payments/{reference}#r={token}"
    built = request.build_absolute_uri(path)
    if built.startswith("https://"):
        return built
    origin = str(settings.UOGPAY.get("PUBLIC_RETURN_ORIGIN") or "").rstrip("/")
    if origin.startswith("https://"):
        return origin + path
    return built


def _payment_page(row: PayTransaction) -> str:
    path = f"/uogpay/payments/{row.merchant_reference}"
    return f"{path}#r={_return_grant(row)}" if row.return_token else path


def _issue_return_token(row: PayTransaction) -> str:
    if row.return_token:
        return _return_grant(row)
    token = secrets.token_urlsafe(32)
    row.return_token = token
    row.save(update_fields=["return_token", "updated_at"])
    return _return_grant(row)


def _refresh_from_provider(row: PayTransaction) -> tuple[PayTransaction, bool]:
    """Ask an online provider for the order status, at most every 15 seconds.

    The second value is true only for a matching, still-pending order.
    """
    if row.status == PayStatus.PAID or row.checkout_method is None or row.checkout_method.flow != PayFlow.ONLINE:
        return row, False
    if row.status not in {PayStatus.PENDING, PayStatus.EXPIRED, PayStatus.CANCELLED, PayStatus.FAILED}:
        return row, False
    adapter = pay_gateways.online(row.provider)
    if adapter is None or not adapter.is_configured() or not adapter.settles(row):
        return row, False
    if domain.initiation_active(row) or not (row.checkout_url or row.initiation_started_at):
        return row, False
    # Allow one immediate late check on closure, then throttle repeat reads.
    if not cache.add(f"uogpay:query:{row.pk}:{row.status}", 1, QUERY_INTERVAL_SECONDS):
        return row, False
    try:
        result = adapter.query(row)
    except ProviderError as error:
        logger.info("UoGPay status query failed for %s: %s", row.merchant_reference, error)
        return row, False
    confirmed_pending = result.merchant_reference == row.merchant_reference and result.status == "PENDING"
    return domain.apply_provider_result(row, result, source="QUERY"), confirmed_pending


def _advance(row: PayTransaction) -> PayTransaction:
    """Confirm an online order with its provider, then expire it only if still unpaid."""
    row, checked = _refresh_from_provider(row)
    row.refresh_from_db()
    return domain.expire_if_overdue(row, provider_checked=checked)


def _callback_url(request, code: str) -> str:
    from apps.cms import pay_platform

    return pay_platform.callback_url(code, request)


# --------------------------------------------------------------------------- public

class PublicPayHome(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(operation_id="v1_site_context_pay_home", tags=["Public UoGPay"], responses={200: dict},
                   description="UoGPay portal home: active categories with service counts, featured services and available payment methods.")
    def get(self, request):
        site = _public_site(request)
        services = _public_services(site)
        counts = dict(services.values_list("category_id").annotate(total=Count("id")).values_list("category_id", "total"))
        categories = [serialize_category(row, service_count=counts.get(row.pk, 0))
                      for row in PayCategory.objects.filter(site=site, is_active=True) if counts.get(row.pk)]
        featured = services.filter(is_featured=True)[:6] or services[:6]
        return Response({
            "categories": categories,
            "featured": [serialize_service(row) for row in featured],
            "methods": [serialize_method(row) for row in _public_methods(site)],
            "service_count": services.count(),
        })


SORTS = {"name": ("name", "pk"), "price_asc": ("amount", "name", "pk"), "price_desc": ("-amount", "name", "pk"), "category": ("category__sort_order", "category__name", "sort_order", "name", "pk")}


class PublicPayServices(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(operation_id="v1_site_context_pay_services", tags=["Public UoGPay"], responses={200: dict},
                   parameters=[OpenApiParameter("q", str), OpenApiParameter("category", str), OpenApiParameter("sort", str),
                               OpenApiParameter("min", str), OpenApiParameter("max", str), OpenApiParameter("page", int), OpenApiParameter("page_size", int)],
                   description="Search, filter, sort and page the active UoGPay services.")
    def get(self, request):
        site = _public_site(request)
        rows = _public_services(site)
        query = (request.query_params.get("q") or "").strip()[:100]
        if query:
            rows = rows.filter(Q(name__icontains=query) | Q(summary__icontains=query) | Q(code__iexact=query)
                               | Q(description__icontains=query) | Q(category__name__icontains=query) | Q(office__icontains=query))
        category = (request.query_params.get("category") or "").strip()
        if category:
            rows = rows.filter(category__slug=category)
        for param, lookup in (("min", "amount__gte"), ("max", "amount__lte")):
            raw = (request.query_params.get(param) or "").strip()
            if raw:
                try:
                    rows = rows.filter(**{lookup: Decimal(raw)})
                except ArithmeticError:
                    raise ValidationError({param: ["Enter a number."]})
        sort = request.query_params.get("sort") or "category"
        rows = rows.order_by(*SORTS.get(sort, SORTS["category"]))
        page, size = _page(request)
        total = rows.count()
        return Response({"count": total, "page": page, "page_size": size,
                         "results": [serialize_service(row) for row in rows[(page - 1) * size:page * size]]})


class PublicPayServiceDetail(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(operation_id="v1_site_context_pay_service", tags=["Public UoGPay"], responses={200: dict},
                   description="One active UoGPay service with the payment methods available for it.")
    def get(self, request, slug):
        site = _public_site(request)
        row = _public_services(site).filter(slug=slug).first()
        if row is None:
            raise NotFound()
        data = serialize_service(row, detail=True)
        data["methods"] = [serialize_method(method) for method in _public_methods(site)]
        return Response(data)


class PublicPayCheckout(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [CheckoutThrottle]

    @extend_schema(operation_id="v1_site_context_pay_checkout", tags=["Public UoGPay"], request=CheckoutInput, responses={201: dict, 200: dict},
                   description="Start a payment. The browser generates access_key and keeps it; only its hash is stored. Repeating a request with the same idempotency_key and access_key returns the original payment and never creates a second one.")
    def post(self, request):
        site = _public_site(request)
        form = CheckoutInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        service = _public_services(site).filter(slug=data["service"]).first()
        if service is None:
            raise ValidationError({"service": ["This service is not available for payment."]})
        method = next((row for row in _public_methods(site) if row.pk == data["method"]), None)
        if method is None:
            raise ValidationError({"method": ["Choose an available payment method."]})
        txn, created = domain.create_transaction(
            site=site, service=service, method=method, customer_name=data["customer_name"],
            customer_reference=data.get("customer_reference", ""), customer_phone=data.get("customer_phone", ""),
            customer_email=data.get("customer_email", ""), idempotency_key=data["idempotency_key"],
            access_key=data["access_key"],
        )
        return Response(serialize_customer_txn(txn), status=201 if created else 200)


class PublicPayTransaction(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [LookupThrottle]

    @extend_schema(operation_id="v1_site_context_pay_transaction", tags=["Public UoGPay"], responses={200: dict},
                   description="Status of one payment for the holder of its access key (X-UoGPay-Key header). Pending online payments are re-checked with the provider server-side.")
    def get(self, request, reference):
        site = _public_site(request)
        row = _advance(_customer_txn(request, site, reference))
        row.refresh_from_db()
        return Response(serialize_customer_txn(row))


class PublicPayStart(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [CheckoutThrottle]

    @extend_schema(operation_id="v1_site_context_pay_start", tags=["Public UoGPay"], request=None, responses={200: dict},
                   description="Open the provider checkout for an online payment. Returns the provider checkout URL; the payment stays pending until the provider confirms it server-side.")
    def post(self, request, reference):
        site = _public_site(request)
        row = _advance(_customer_txn(request, site, reference, write=True))
        if row.status != PayStatus.PENDING:
            raise ValidationError({"status": ["This payment is no longer waiting for payment."]})
        if row.checkout_method is None:
            raise ValidationError({"method": ["Choose a payment method before paying."]})
        if row.checkout_method.flow != PayFlow.ONLINE:
            return Response({"checkout_url": "", "offline": _offline_details(row.checkout_method)})
        adapter = pay_gateways.online(row.provider)
        if adapter is None:
            raise ValidationError({"method": ["This payment method is not available."]})
        if not adapter.settles(row):
            # A simulated checkout is only for test orders, and a sandbox only for sandbox orders.
            raise ValidationError({"method": ["This payment can no longer be completed because UoGPay's payment mode changed. Start a new payment."]})
        # Claim the attempt before making a remote call. Uncertain attempts
        # must be reconciled before another checkout can be opened.
        with transaction.atomic():
            row = PayTransaction.objects.select_for_update().get(pk=row.pk)
            attempt = timezone.now()
            if row.status != PayStatus.PENDING or row.expires_at <= attempt:
                raise ValidationError({"status": ["This checkout is no longer open."]})
            if row.checkout_url:
                return Response({"checkout_url": row.checkout_url})
            if domain.initiation_active(row):
                raise ValidationError({"status": ["Checkout is already starting. Please wait and retry."]})
            if row.initiation_started_at:
                raise ValidationError({"status": ["Waiting for provider confirmation. Refresh the status or contact finance before retrying."]})
            row.initiation_started_at = attempt
            row.save(update_fields=["initiation_started_at"])
        return_url = _customer_return_url(request, row.merchant_reference, _issue_return_token(row))
        try:
            start = adapter.initiate(row, notify_url=_callback_url(request, adapter.code), return_url=return_url)
        except ProviderNotConfigured:
            PayTransaction.objects.filter(pk=row.pk, initiation_started_at=attempt).update(initiation_started_at=None)
            raise ValidationError({"method": ["This payment method is temporarily unavailable. Choose another method."]})
        except ProviderError as error:
            logger.warning("UoGPay checkout failed for %s: %s", row.merchant_reference, error)
            domain.log(row, "PROVIDER_ERROR", "The provider could not start the checkout.")
            raise ValidationError({"method": ["Checkout could not be confirmed. Check payment status before paying again."]})
        with transaction.atomic():
            locked = PayTransaction.objects.select_for_update().get(pk=row.pk)
            if locked.initiation_started_at != attempt or locked.status != PayStatus.PENDING or locked.expires_at <= timezone.now():
                raise ValidationError({"status": ["This checkout has closed or been replaced. Refresh the payment status."]})
            if not locked.checkout_url:
                locked.initiation_started_at = None
                locked.checkout_url = start.checkout_url
                if start.provider_reference:
                    locked.provider_reference = start.provider_reference
                locked.save(update_fields=["checkout_url", "provider_reference", "initiation_started_at", "updated_at"])
                domain.log(locked, "CHECKOUT_OPENED", f"Redirected to {locked.get_provider_display()}.")
        return Response({"checkout_url": locked.checkout_url})


class PublicPayChooseMethod(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [CheckoutThrottle]

    @extend_schema(operation_id="v1_site_context_pay_choose_method", tags=["Public UoGPay"], request=None, responses={200: dict},
                   description="Choose the payment method for a payment that another system started.")
    def post(self, request, reference):
        from apps.cms.pay_integrations import assign_method

        site = _public_site(request)
        row = _advance(_customer_txn(request, site, reference, write=True))
        method_id = request.data.get("method") if isinstance(request.data, dict) else None
        method = next((item for item in _public_methods(site) if str(item.pk) == str(method_id)), None)
        if method is None:
            raise ValidationError({"method": ["Choose an available payment method."]})
        row = assign_method(row, method)
        row.refresh_from_db()
        return Response(serialize_customer_txn(row))


class PublicPayReference(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [CheckoutThrottle]

    @extend_schema(operation_id="v1_site_context_pay_reference", tags=["Public UoGPay"], request=PayReferenceInput, responses={200: dict},
                   description="Report the bank or mobile-money transaction reference for an offline payment. The finance office verifies it before a receipt is issued.")
    def post(self, request, reference):
        site = _public_site(request)
        row = _advance(_customer_txn(request, site, reference, write=True))
        form = PayReferenceInput(data=request.data)
        form.is_valid(raise_exception=True)
        row = domain.submit_offline_reference(row, form.validated_data["reference"])
        row.refresh_from_db()
        return Response(serialize_customer_txn(row))


class PublicPayCancel(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [CheckoutThrottle]

    @extend_schema(operation_id="v1_site_context_pay_cancel", tags=["Public UoGPay"], request=None, responses={200: dict},
                   description="Cancel a payment that has not been made.")
    def post(self, request, reference):
        site = _public_site(request)
        row = domain.cancel_by_customer(_advance(_customer_txn(request, site, reference, write=True)))
        row.refresh_from_db()
        return Response(serialize_customer_txn(row))


class PublicPayReceipt(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [LookupThrottle]

    @extend_schema(operation_id="v1_site_context_pay_receipt", tags=["Public UoGPay"], responses={200: dict},
                   description="Receipt for a paid payment, for the holder of its access key.")
    def get(self, request, reference):
        site = _public_site(request)
        row = _advance(_customer_txn(request, site, reference))
        if row.status != PayStatus.PAID:
            raise NotFound()
        return Response(serialize_receipt(request, row, site))


class PublicPayVerify(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [LookupThrottle]

    @extend_schema(operation_id="v1_site_context_pay_verify", tags=["Public UoGPay"], responses={200: dict},
                   description="Public receipt verification, from the receipt QR code (link token) or the verification code printed on it. "
                               "Shows only what is needed to confirm the receipt is genuine.")
    def get(self, request, token):
        site = _public_site(request)
        rows = PayTransaction.objects.filter(site=site, status=PayStatus.PAID)
        code = domain.normalize_verify_code(token) if len(token) <= 20 else ""
        if code:
            row = rows.filter(verify_code=code).first()
        elif 16 <= len(token) <= 48:
            row = rows.filter(verify_token=token).first()
        else:
            raise NotFound()
        if row is None:
            raise NotFound()
        return Response({
            "valid": True, "receipt_number": row.receipt_number, "status": row.status, "status_label": row.get_status_display(),
            "payer": domain.mask_name(row.customer_name), "service_name": row.service_name, "category_name": row.category_name,
            "amount": _money(row.amount), "currency": row.currency,
            "paid_at": row.paid_at.isoformat() if row.paid_at else None,
            "method": row.checkout_method.display_name if row.checkout_method else row.get_provider_display(),
            "test": row.is_test,
        })


# --------------------------------------------------------------------------- provider callbacks

class GatewayCallback(APIView):
    """Server-to-server notification from any installed gateway.

    The adapter authenticates the notification (signature over the raw body,
    signed token, ...). It is only a hint: the order status is always confirmed
    with a server-side query, and the order is marked paid only when reference,
    amount and currency match.
    """

    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(operation_id="v1_uogpay_gateway_callback", tags=["UoGPay callbacks"], request=dict, responses={200: dict},
                   description="Payment notification from a gateway (telebirr, chapa, santimpay, ...). Authenticated by the gateway's "
                               "signature; the status is re-confirmed with the gateway before any change.")
    def post(self, request, gateway):
        from apps.cms import pay_platform

        adapter = pay_gateways.get(gateway)
        if adapter is None or gateway != gateway.lower():
            return Response({"status": "unknown gateway"}, status=404)

        def reply(outcome: str):
            body, status = adapter.webhook_reply(outcome)
            return Response(body, status=status)

        # Read the raw bytes before anything parses the body: signatures cover the exact bytes.
        notice = WebhookRequest(body=request.body or b"", headers=request.headers)
        if pay_platform.mode() != "LIVE" or not adapter.is_configured():
            # Test mode or bank transfers only: real notifications are not processed. The gateway may retry later.
            logger.warning("UoGPay refused a %s notification: the gateway is not live.", adapter.code)
            return reply("unavailable")
        try:
            claim = adapter.parse_webhook(notice)
        except WebhookRejected as error:
            logger.warning("UoGPay rejected a %s notification: %s", adapter.code, error)
            return reply("rejected")
        if claim.ignored:
            return reply("ignored")
        row = PayTransaction.objects.select_related("method").filter(
            merchant_reference=claim.merchant_reference, provider=adapter.code,
        ).first()
        if row is None:
            return reply("unknown_order")
        if not adapter.settles(row):
            # e.g. a sandbox notification for an order taken in another environment: genuine, not ours to settle.
            return reply("ignored")
        domain.log(row, "CALLBACK", f"Signed {adapter.label} notification received: {claim.status or 'no status'}.")
        try:
            confirmed = adapter.query(row)
        except ProviderError:
            # Keep the order pending; the customer's status page and the reconcile job will query again.
            return reply("retry")
        settled = domain.apply_provider_result(row, confirmed, source="CALLBACK")
        settled.refresh_from_db()
        if confirmed.status == "PAID" and settled.status != PayStatus.PAID:
            # Ask the gateway to retry. The order stays open so a later confirmation can still issue the receipt.
            return reply("retry")
        return reply("accepted")


# --------------------------------------------------------------------------- test mode checkout

class TestCheckoutInput(serializers.Serializer):
    t = serializers.CharField(max_length=64)
    outcome = serializers.ChoiceField(choices=["PAID", "FAILED", "CANCELLED"])


def _test_order(site, reference: str, token: str) -> PayTransaction:
    from apps.cms import pay_platform
    from apps.cms.pay_gateways.mock import mock_checkout_token

    row = PayTransaction.objects.select_related("method").filter(site=site, merchant_reference=reference, is_test=True).first()
    if (row is None or pay_platform.mode() != "MOCK" or not token
            or not hmac.compare_digest(token, mock_checkout_token(row.merchant_reference))):
        raise NotFound()
    return _advance(row)


class PublicPayTestCheckout(APIView):
    """Simulated Telebirr checkout, available only while the platform runs UoGPay in test mode."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [CheckoutThrottle]

    @extend_schema(operation_id="v1_site_context_pay_test_checkout", tags=["Public UoGPay"], responses={200: dict},
                   parameters=[OpenApiParameter("t", str, required=True)],
                   description="Order shown on the simulated checkout page. Test mode only; 404 otherwise.")
    def get(self, request, reference):
        site = _public_site(request)
        row = _test_order(site, reference, request.query_params.get("t", ""))
        return Response({
            "merchant_reference": row.merchant_reference, "status": row.status, "status_label": row.get_status_display(),
            "service_name": row.service_name, "amount": _money(row.amount), "currency": row.currency,
            "method": row.checkout_method.display_name if row.checkout_method else "Telebirr",
            "return_url": _payment_page(row),
        })

    @extend_schema(operation_id="v1_site_context_pay_test_checkout_complete", tags=["Public UoGPay"], request=TestCheckoutInput, responses={200: dict},
                   description="Choose the simulated outcome of a test-mode payment. The order and its receipt stay marked as a test.")
    def post(self, request, reference):
        site = _public_site(request)
        form = TestCheckoutInput(data=request.data)
        form.is_valid(raise_exception=True)
        row = _test_order(site, reference, form.validated_data["t"])
        if row.status != PayStatus.PENDING:
            raise ValidationError({"status": ["This test payment is no longer waiting for payment."]})
        outcome = form.validated_data["outcome"]
        result = ProviderResult(
            merchant_reference=row.merchant_reference, status=outcome,
            provider_reference=f"TEST-{domain.new_verify_code()[:10]}" if outcome == "PAID" else "",
            provider_status=f"TEST_{outcome}", amount=row.amount if outcome == "PAID" else None,
            currency=row.currency if outcome == "PAID" else "", payload={"test_mode": True, "outcome": outcome},
        )
        domain.log(row, "TEST_OUTCOME", f"Test mode: tester chose {outcome.lower()}. No money moved.")
        row = domain.apply_provider_result(row, result, source="TEST")
        return Response({"status": row.status, "return_url": _payment_page(row)})


# --------------------------------------------------------------------------- platform settings

class PlatformPaySettingsInput(serializers.Serializer):
    mode = serializers.ChoiceField(choices=["LIVE", "MOCK", "OFFLINE"])
    base_url = serializers.CharField(max_length=300, required=False, allow_blank=True)
    web_checkout_url = serializers.CharField(max_length=300, required=False, allow_blank=True)
    fabric_app_id = serializers.CharField(max_length=200, required=False, allow_blank=True)
    app_secret = serializers.CharField(max_length=512, required=False, allow_blank=True, trim_whitespace=True)
    merchant_app_id = serializers.CharField(max_length=200, required=False, allow_blank=True)
    short_code = serializers.CharField(max_length=64, required=False, allow_blank=True)
    private_key = serializers.CharField(max_length=8000, required=False, allow_blank=True)
    public_key = serializers.CharField(max_length=4000, required=False, allow_blank=True)
    sign_padding = serializers.ChoiceField(choices=["PSS", "PKCS1"], required=False)
    callback_origin = serializers.CharField(max_length=300, required=False, allow_blank=True)
    chapa_private_key = serializers.CharField(max_length=500, required=False, allow_blank=True, trim_whitespace=True)
    chapa_webhook_secret = serializers.CharField(max_length=500, required=False, allow_blank=True, trim_whitespace=True)
    chapa_environment = serializers.ChoiceField(choices=["TEST", "LIVE"], required=False)
    clear_app_secret = serializers.BooleanField(required=False, default=False)
    clear_private_key = serializers.BooleanField(required=False, default=False)
    clear_chapa_private_key = serializers.BooleanField(required=False, default=False)
    clear_chapa_webhook_secret = serializers.BooleanField(required=False, default=False)
    # Generic gateways: {"SANTIMPAY": {"merchant_id": "...", "private_key": "...", "clear_private_key": true}}
    gateways = serializers.DictField(child=serializers.DictField(), required=False)
    expected_updated_at = serializers.CharField(max_length=64, required=False, allow_blank=True)


class _PlatformSettingsView(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated, ManagementPermission]
    # Plain APIView: no actions, so the capability is chosen by HTTP method.
    permission_by_action: dict = {}
    permission_by_method = {"GET": "platform.sites.manage_registry", "PUT": "platform.sites.manage_registry",
                            "POST": "platform.sites.manage_registry"}


class PlatformPaySettings(_PlatformSettingsView):
    @extend_schema(operation_id="v1_uogpay_platform_settings", tags=["UoGPay platform"], responses={200: dict},
                   description="Platform UoGPay mode and payment-gateway settings. Secret values are never returned, only whether they are set.")
    def get(self, request):
        from apps.cms import pay_platform

        return Response(pay_platform.public_status())

    @extend_schema(operation_id="v1_uogpay_platform_settings_update", tags=["UoGPay platform"], request=PlatformPaySettingsInput,
                   responses={200: dict},
                   description="Save the platform UoGPay mode and payment-gateway settings. Leave a secret blank to keep the saved value.")
    def put(self, request):
        from apps.cms import pay_platform

        form = PlatformPaySettingsInput(data=request.data)
        form.is_valid(raise_exception=True)
        pay_platform.save(form.validated_data, actor=request.user)
        return Response(pay_platform.public_status())


class PlatformPaySettingsTest(_PlatformSettingsView):
    @extend_schema(operation_id="v1_uogpay_platform_settings_test", tags=["UoGPay platform"], request=None, responses={200: dict},
                   description="Check the saved live gateway credentials (e.g. by requesting an access token). No payment is created.")
    def post(self, request):
        from apps.cms import pay_platform

        if not cache.add("uogpay:platform-test", 1, 10):
            raise ValidationError({"non_field_errors": ["Wait a few seconds before testing again."]})
        return Response(pay_platform.check_connection())


# --------------------------------------------------------------------------- administration

class _Admin(APIView):
    authentication_classes = [KeycloakBearerAuthentication]
    permission_classes = [IsAuthenticated]


class SitePayCategories(_Admin):
    @extend_schema(operation_id="v1_sites_pay_categories", tags=["UoGPay"], responses={200: dict}, description="List UoGPay categories.")
    def get(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        counts = dict(PayService.objects.filter(site=site).values_list("category_id").annotate(total=Count("id")).values_list("category_id", "total"))
        return Response([serialize_category(row, admin=True, service_count=counts.get(row.pk, 0)) for row in PayCategory.objects.filter(site=site)])

    @extend_schema(operation_id="v1_sites_pay_categories_create", tags=["UoGPay"], request=CategoryInput, responses={201: dict}, description="Create a UoGPay category.")
    @transaction.atomic
    def post(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_manage(request.user, site)
        form = CategoryInput(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        row = PayCategory.objects.create(
            site=site, name=data["name"].strip(), description=data.get("description", "").strip(),
            slug=_unique_slug(PayCategory, site, data.get("slug") or data["name"], fallback="category"),
            is_active=data.get("is_active", True), sort_order=data.get("sort_order", 0),
        )
        _audit("UOGPAY_CATEGORY_CREATE", "uogpay_category", row, None, _catalog_snapshot(row))
        return Response(serialize_category(row, admin=True, service_count=0), status=201)


class SitePayCategoryDetail(_Admin):
    @extend_schema(operation_id="v1_sites_pay_category_update", tags=["UoGPay"], request=CategoryInput, responses={200: dict}, description="Update a UoGPay category.")
    @transaction.atomic
    def patch(self, request, site_pk, category_id):
        site = get_object_or_404(Site, pk=site_pk)
        _can_manage(request.user, site)
        row = get_object_or_404(PayCategory.objects.select_for_update(), site=site, pk=category_id)
        before = _catalog_snapshot(row)
        form = CategoryInput(data=request.data, partial=True)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        for field in ("name", "description", "is_active", "sort_order"):
            if field in data:
                setattr(row, field, data[field].strip() if isinstance(data[field], str) else data[field])
        if data.get("slug"):
            row.slug = _unique_slug(PayCategory, site, data["slug"], exclude=row.pk, fallback="category")
        row.save()
        _audit("UOGPAY_CATEGORY_UPDATE", "uogpay_category", row, before, _catalog_snapshot(row))
        return Response(serialize_category(row, admin=True, service_count=row.services.count()))

    @extend_schema(operation_id="v1_sites_pay_category_delete", tags=["UoGPay"], responses={204: None}, description="Delete an empty UoGPay category.")
    @transaction.atomic
    def delete(self, request, site_pk, category_id):
        site = get_object_or_404(Site, pk=site_pk)
        _can_manage(request.user, site)
        row = get_object_or_404(PayCategory, site=site, pk=category_id)
        if row.services.exists():
            raise ValidationError({"category": ["Move or delete this category's services first, or deactivate it instead."]})
        _audit("UOGPAY_CATEGORY_DELETE", "uogpay_category", row, _catalog_snapshot(row), None)
        row.delete()
        return Response(status=204)


def _apply_service(row: PayService, site, data):
    if "category" in data:
        category = PayCategory.objects.filter(site=site, pk=data["category"]).first()
        if category is None:
            raise ValidationError({"category": ["Choose a category from this Site."]})
        row.category = category
    for field in ("name", "code", "summary", "description", "requirements", "instructions", "office",
                  "reference_label", "reference_hint"):
        if field in data:
            setattr(row, field, data[field].strip())
    for field in ("amount", "currency", "reference_required", "is_active", "is_featured", "sort_order"):
        if field in data:
            setattr(row, field, data[field])
    if row.reference_required and not row.reference_label:
        raise ValidationError({"reference_label": ["Name the reference customers must enter, e.g. Application ID."]})


class SitePayServices(_Admin):
    @extend_schema(operation_id="v1_sites_pay_services", tags=["UoGPay"], responses={200: dict}, description="List UoGPay services.")
    def get(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        rows = PayService.objects.filter(site=site).select_related("category").order_by("category__sort_order", "category__name", "sort_order", "name")
        query = (request.query_params.get("q") or "").strip()
        if query:
            rows = rows.filter(Q(name__icontains=query) | Q(code__icontains=query) | Q(category__name__icontains=query))
        if request.query_params.get("category"):
            rows = rows.filter(category_id=request.query_params["category"])
        return Response([serialize_service(row, admin=True) for row in rows[:500]])

    @extend_schema(operation_id="v1_sites_pay_services_create", tags=["UoGPay"], request=ServiceInput, responses={201: dict}, description="Create a UoGPay service.")
    @transaction.atomic
    def post(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_manage(request.user, site)
        form = ServiceInput(data=request.data)
        form.is_valid(raise_exception=True)
        row = PayService(site=site)
        _apply_service(row, site, form.validated_data)
        row.slug = _unique_slug(PayService, site, form.validated_data.get("slug") or row.name, fallback="service")
        row.save()
        _audit("UOGPAY_SERVICE_CREATE", "uogpay_service", row, None, _catalog_snapshot(row))
        return Response(serialize_service(row, admin=True), status=201)


class SitePayServiceDetail(_Admin):
    @extend_schema(operation_id="v1_sites_pay_service", tags=["UoGPay"], responses={200: dict}, description="One UoGPay service.")
    def get(self, request, site_pk, service_id):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        return Response(serialize_service(get_object_or_404(PayService.objects.select_related("category"), site=site, pk=service_id), admin=True))

    @extend_schema(operation_id="v1_sites_pay_service_update", tags=["UoGPay"], request=ServiceInput, responses={200: dict}, description="Update a UoGPay service. Price changes apply to new payments only.")
    @transaction.atomic
    def patch(self, request, site_pk, service_id):
        site = get_object_or_404(Site, pk=site_pk)
        _can_manage(request.user, site)
        row = get_object_or_404(PayService.objects.select_for_update().select_related("category"), site=site, pk=service_id)
        before = _catalog_snapshot(row)
        form = ServiceInput(data=request.data, partial=True)
        form.is_valid(raise_exception=True)
        _apply_service(row, site, form.validated_data)
        if form.validated_data.get("slug"):
            row.slug = _unique_slug(PayService, site, form.validated_data["slug"], exclude=row.pk, fallback="service")
        row.save()
        _audit("UOGPAY_SERVICE_UPDATE", "uogpay_service", row, before, _catalog_snapshot(row))
        return Response(serialize_service(row, admin=True))

    @extend_schema(operation_id="v1_sites_pay_service_delete", tags=["UoGPay"], responses={204: None}, description="Delete a service that has never been paid for.")
    @transaction.atomic
    def delete(self, request, site_pk, service_id):
        site = get_object_or_404(Site, pk=site_pk)
        _can_manage(request.user, site)
        row = get_object_or_404(PayService, site=site, pk=service_id)
        if row.transactions.exists():
            raise ValidationError({"service": ["This service has payments on record. Deactivate it instead."]})
        _audit("UOGPAY_SERVICE_DELETE", "uogpay_service", row, _catalog_snapshot(row), None)
        row.delete()
        return Response(status=204)


def _apply_method(row: PayMethod, data):
    for field in ("provider", "flow", "display_name", "description", "instructions", "account_name", "account_number", "is_active", "sort_order"):
        if field in data:
            setattr(row, field, data[field].strip() if isinstance(data[field], str) else data[field])
    if row.flow == PayFlow.ONLINE and pay_gateways.get(row.provider) is None:
        raise ValidationError({"flow": [f"Online checkout is not available for {row.get_provider_display()} yet. Use transfer and verification."]})
    if row.flow == PayFlow.OFFLINE and row.is_active and not (row.account_name and row.account_number and row.instructions):
        raise ValidationError({"account_number": ["Enter the account name, the account or merchant number, and payment instructions before activating."]})
    if row.is_active and not pay_gateways.readiness(row.provider, row.flow)["ready"]:
        raise ValidationError({"is_active": ["The server credentials for this provider are not configured yet. Save it as inactive."]})


class SitePayProviders(_Admin):
    @extend_schema(operation_id="v1_sites_pay_providers", tags=["UoGPay"], responses={200: dict},
                   description="Payment providers installed on this server: online gateways (with platform readiness) and offline-only providers.")
    def get(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        rows = []
        for code, label in pay_gateways.provider_choices():
            online = pay_gateways.get(code) is not None
            readiness = pay_gateways.readiness(code, "ONLINE") if online else {"ready": False, "missing": []}
            rows.append({"code": code, "label": label, "online": online, "ready": readiness["ready"], "missing": readiness["missing"]})
        return Response(rows)


class SitePayMethods(_Admin):
    @extend_schema(operation_id="v1_sites_pay_methods", tags=["UoGPay"], responses={200: dict}, description="List UoGPay payment methods with readiness (never credentials).")
    def get(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        return Response([serialize_method(row, admin=True) for row in PayMethod.objects.filter(site=site)])

    @extend_schema(operation_id="v1_sites_pay_methods_create", tags=["UoGPay"], request=MethodInput, responses={201: dict}, description="Register a payment method.")
    @transaction.atomic
    def post(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_manage(request.user, site)
        form = MethodInput(data=request.data)
        form.is_valid(raise_exception=True)
        row = PayMethod(site=site)
        _apply_method(row, form.validated_data)
        row.save()
        _audit("UOGPAY_METHOD_CREATE", "uogpay_method", row, None, _catalog_snapshot(row))
        return Response(serialize_method(row, admin=True), status=201)


class SitePayMethodDetail(_Admin):
    @extend_schema(operation_id="v1_sites_pay_method_update", tags=["UoGPay"], request=MethodInput, responses={200: dict}, description="Update a payment method.")
    @transaction.atomic
    def patch(self, request, site_pk, method_id):
        site = get_object_or_404(Site, pk=site_pk)
        _can_manage(request.user, site)
        row = get_object_or_404(PayMethod.objects.select_for_update(), site=site, pk=method_id)
        before = _catalog_snapshot(row)
        form = MethodInput(data=request.data, partial=True)
        form.is_valid(raise_exception=True)
        _apply_method(row, form.validated_data)
        row.save()
        _audit("UOGPAY_METHOD_UPDATE", "uogpay_method", row, before, _catalog_snapshot(row))
        return Response(serialize_method(row, admin=True))

    @extend_schema(operation_id="v1_sites_pay_method_delete", tags=["UoGPay"], responses={204: None}, description="Delete an unused payment method.")
    @transaction.atomic
    def delete(self, request, site_pk, method_id):
        site = get_object_or_404(Site, pk=site_pk)
        _can_manage(request.user, site)
        row = get_object_or_404(PayMethod, site=site, pk=method_id)
        if row.transactions.exists():
            raise ValidationError({"method": ["This method has payments on record. Deactivate it instead."]})
        _audit("UOGPAY_METHOD_DELETE", "uogpay_method", row, _catalog_snapshot(row), None)
        row.delete()
        return Response(status=204)


def _parse_date(value, field):
    if not value:
        return None
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError:
        raise ValidationError({field: ["Use the date format YYYY-MM-DD."]})


def _day_bounds(start, end):
    """Inclusive East Africa Time calendar days, as UTC datetimes."""
    from datetime import time as day_time

    zone = domain.PAY_TIME_ZONE
    lower = datetime.combine(start, day_time.min, tzinfo=zone) if start else None
    upper = datetime.combine(end + timedelta(days=1), day_time.min, tzinfo=zone) if end else None
    return lower, upper


def _filtered_transactions(request, site):
    rows = PayTransaction.objects.filter(site=site).select_related("service", "method", "verified_by", "duplicate_of")
    params = request.query_params
    query = (params.get("q") or "").strip()[:100]
    if query:
        rows = rows.filter(Q(merchant_reference__icontains=query) | Q(receipt_number__icontains=query)
                           | Q(customer_name__icontains=query) | Q(customer_reference__icontains=query)
                           | Q(provider_reference__icontains=query) | Q(submitted_reference__icontains=query)
                           | Q(customer_phone__icontains=query) | Q(customer_email__icontains=query))
    if params.get("status") in PayStatus.values:
        rows = rows.filter(status=params["status"])
    if params.get("provider") in pay_gateways.provider_codes():
        rows = rows.filter(provider=params["provider"])
    if params.get("service"):
        rows = rows.filter(service_id=params["service"])
    if params.get("category"):
        rows = rows.filter(service__category_id=params["category"])
    start, end = _parse_date(params.get("date_from"), "date_from"), _parse_date(params.get("date_to"), "date_to")
    lower, upper = _day_bounds(start, end)
    if lower:
        rows = rows.filter(created_at__gte=lower)
    if upper:
        rows = rows.filter(created_at__lt=upper)
    return rows


class SitePayTransactions(_Admin):
    @extend_schema(operation_id="v1_sites_pay_transactions", tags=["UoGPay"], responses={200: dict},
                   description="Search, filter and page UoGPay transactions.")
    def get(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        rows = _filtered_transactions(request, site)
        page, size = _page(request, default_size=25)
        total = rows.count()
        return Response({"count": total, "page": page, "page_size": size,
                         "results": [serialize_admin_txn(row) for row in rows[(page - 1) * size:page * size]]})


class SitePayTransactionsExport(_Admin):
    @extend_schema(operation_id="v1_sites_pay_transactions_export", tags=["UoGPay"], responses={200: str},
                   description="Download the filtered transactions as CSV.")
    def get(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        rows = _filtered_transactions(request, site)[:20000]
        response = HttpResponse(content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="uogpay-transactions-{domain.pay_today():%Y%m%d}.csv"'
        writer = csv.writer(response)
        writer.writerow(["Created", "Order reference", "Receipt", "Status", "Customer", "Customer reference", "Category", "Service",
                         "Amount", "Currency", "Method", "Provider reference", "Paid at", "Verified by", "Test"])
        for row in rows:
            writer.writerow([
                timezone.localtime(row.created_at, domain.PAY_TIME_ZONE).strftime("%Y-%m-%d %H:%M"), row.merchant_reference, row.receipt_number,
                row.get_status_display(), _csv_safe(row.customer_name), _csv_safe(row.customer_reference), row.category_name,
                row.service_name, _money(row.amount), row.currency, row.checkout_method.display_name if row.checkout_method else row.provider,
                _csv_safe(row.provider_reference), timezone.localtime(row.paid_at, domain.PAY_TIME_ZONE).strftime("%Y-%m-%d %H:%M") if row.paid_at else "",
                (row.verified_by.get_full_name() or row.verified_by.get_username()) if row.verified_by_id else "",
                "Yes" if row.is_test else "",
            ])
        record_event(action="UOGPAY_TRANSACTIONS_EXPORT", entity_type="site", entity_id=site.pk, before=None,
                     after={"rows": len(rows)}, changed_fields=[])
        return response


def _csv_safe(value: str) -> str:
    """Neutralise spreadsheet formula injection in customer-entered text."""
    text = str(value or "")
    return f"'{text}" if text[:1] in {"=", "+", "-", "@", "\t", "\r"} else text


class SitePayTransactionDetail(_Admin):
    @extend_schema(operation_id="v1_sites_pay_transaction", tags=["UoGPay"], responses={200: dict}, description="One transaction with its history.")
    def get(self, request, site_pk, transaction_id):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        row = get_object_or_404(PayTransaction.objects.select_related("service", "method", "verified_by", "duplicate_of"), site=site, pk=transaction_id)
        row = _advance(row)
        data = serialize_admin_txn(row, detail=True)
        if row.status == PayStatus.PAID:
            data["receipt"] = serialize_receipt(request, row, site)
        return Response(data)


class SitePayTransactionAction(_Admin):
    @extend_schema(operation_id="v1_sites_pay_transaction_action", tags=["UoGPay"], request=StaffActionInput, responses={200: dict},
                   description="verify (mark an open payment paid after checking the bank or provider record), reject, note, or recheck (query an online provider).")
    def post(self, request, site_pk, transaction_id, action):
        site = get_object_or_404(Site, pk=site_pk)
        row = get_object_or_404(PayTransaction.objects.select_related("method"), site=site, pk=transaction_id)
        form = StaffActionInput(data=request.data or {})
        form.is_valid(raise_exception=True)
        data = form.validated_data
        if action == "verify":
            _can_verify(request.user, site)
            domain.staff_verify(row, actor=request.user, provider_reference=data.get("provider_reference", ""), notes=data.get("notes", ""))
        elif action == "reject":
            _can_verify(request.user, site)
            domain.staff_reject(row, actor=request.user, reason=data.get("reason", ""))
        elif action == "note":
            _can_verify(request.user, site)
            domain.staff_note(row, actor=request.user, notes=data.get("notes", ""))
        elif action == "recheck":
            _can_verify(request.user, site)
            adapter = pay_gateways.online(row.provider)
            if row.status == PayStatus.PAID or row.checkout_method is None or row.checkout_method.flow != PayFlow.ONLINE or adapter is None:
                raise ValidationError({"status": ["Only an unpaid online payment can be re-checked with the provider."]})
            if not adapter.is_configured() or not adapter.settles(row):
                raise ValidationError({"status": ["This payment cannot be checked because UoGPay's payment mode changed."]})
            try:
                domain.apply_provider_result(row, adapter.query(row), source="QUERY")
            except ProviderError as error:
                raise ValidationError({"provider": [str(error)]})
            domain.log(row, "RECHECK", "Status re-checked with the provider.", actor=request.user)
        else:
            raise NotFound()
        row = PayTransaction.objects.select_related("service", "method", "verified_by", "duplicate_of").get(pk=row.pk)
        result = serialize_admin_txn(row, detail=True)
        if row.status == PayStatus.PAID:
            result["receipt"] = serialize_receipt(request, row, site)
        return Response(result)


class SitePayReport(_Admin):
    @extend_schema(operation_id="v1_sites_pay_report", tags=["UoGPay"], responses={200: dict},
                   parameters=[OpenApiParameter("date_from", str), OpenApiParameter("date_to", str)],
                   description="Payment summary for a date range (default: the last 30 days).")
    def get(self, request, site_pk):
        site = get_object_or_404(Site, pk=site_pk)
        _can_view(request.user, site)
        today = domain.pay_today()
        start = _parse_date(request.query_params.get("date_from"), "date_from") or today - timedelta(days=29)
        end = _parse_date(request.query_params.get("date_to"), "date_to") or today
        if start > end:
            raise ValidationError({"date_from": ["The start date must be on or before the end date."]})
        if (end - start).days > 366:
            raise ValidationError({"date_from": ["Choose a range of at most one year."]})
        lower, upper = _day_bounds(start, end)
        # Test-mode payments moved no money, so they never count in reports.
        rows = PayTransaction.objects.filter(site=site, is_test=False, created_at__gte=lower, created_at__lt=upper)
        paid = PayTransaction.objects.filter(site=site, is_test=False, status=PayStatus.PAID, paid_at__gte=lower, paid_at__lt=upper)
        totals = paid.aggregate(amount=Sum("amount"), count=Count("id"))
        return Response({
            "date_from": start.isoformat(), "date_to": end.isoformat(), "currency": "ETB",
            "paid_amount": _money(totals["amount"] or Decimal("0")), "paid_count": totals["count"] or 0,
            "awaiting_verification": PayTransaction.objects.filter(site=site, status=PayStatus.AWAITING_VERIFICATION).count(),
            "duplicates": paid.filter(duplicate_of__isnull=False).count(),
            "by_status": [{"status": item["status"], "label": PayStatus(item["status"]).label, "count": item["count"]}
                          for item in rows.values("status").annotate(count=Count("id")).order_by("status")],
            "by_service": [{"service": item["service_name"], "category": item["category_name"], "count": item["count"], "amount": _money(item["amount"])}
                           for item in paid.values("service_name", "category_name").annotate(count=Count("id"), amount=Sum("amount")).order_by("-amount")[:50]],
            "by_method": [{"provider": item["provider"], "label": pay_gateways.provider_label(item["provider"]) if item["provider"] else "", "count": item["count"], "amount": _money(item["amount"])}
                          for item in paid.values("provider").annotate(count=Count("id"), amount=Sum("amount")).order_by("-amount")],
            "by_day": [{"date": item["day"].isoformat(), "count": item["count"], "amount": _money(item["amount"])}
                       for item in paid.annotate(day=TruncDate("paid_at", tzinfo=domain.PAY_TIME_ZONE)).values("day").annotate(count=Count("id"), amount=Sum("amount")).order_by("day")],
        })
