"""Connect a UoGGebeya order to a UoGPay payment and keep the two statuses aligned."""
from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.cms.gebeya_models import (
    OPEN_ORDER_STATUSES,
    GebeyaOrder,
    GebeyaOrderEvent,
    GebeyaOrderStatus,
)
from apps.cms.pay_models import PayCategory, PayService, PayStatus, PayTransaction
from apps.sites.selectors.modules import module_is_available

SHOP_SERVICE_SLUG = "uoggebeya-order"
SHOP_CATEGORY_SLUG = "university-shop"


def payments_ready(site) -> bool:
    return module_is_available(site.pk, "PAYMENTS")


def shop_service(site) -> PayService:
    category, _created = PayCategory.objects.get_or_create(
        site=site, slug=SHOP_CATEGORY_SLUG,
        defaults={"name": "University shop", "description": "Payments for UoGGebeya orders.", "is_active": True},
    )
    service, _created = PayService.objects.get_or_create(
        site=site, slug=SHOP_SERVICE_SLUG,
        defaults={
            "category": category,
            "name": "University shop order",
            "summary": "Payment for a UoGGebeya order.",
            "amount": Decimal("1.00"),
            "currency": "ETB",
            "reference_label": "Order number",
            "reference_required": True,
            "is_active": True,
            "office": "University shop",
        },
    )
    if service.currency != "ETB":
        raise ValidationError({"currency": ["The shop payment service must use ETB."]})
    if not service.is_active or not category.is_active:
        category.is_active = True
        category.save(update_fields=["is_active", "updated_at"])
        service.is_active = True
        service.save(update_fields=["is_active", "updated_at"])
    return service


@transaction.atomic
def sync_order_for_payment(txn: PayTransaction):
    order = GebeyaOrder.objects.select_for_update().filter(pay_transaction_id=txn.pk, site_id=txn.site_id).prefetch_related("items").first()
    if order is None:
        return None
    if txn.status == PayStatus.PAID and order.status in (*OPEN_ORDER_STATUSES, GebeyaOrderStatus.CANCELLED):
        if txn.is_test or order.status == GebeyaOrderStatus.CANCELLED or (
            txn.amount != order.total or txn.currency != order.currency
        ):
            from apps.cms.api.gebeya import _restore

            before = order.status
            if txn.is_test:
                _restore(order)
                order.status = GebeyaOrderStatus.TEST
                message = "Simulation complete. No goods released."
            else:
                order.status = GebeyaOrderStatus.REVIEW
                message = "Settlement requires manual reconciliation. Do not fulfill."
            order.save(update_fields=["status", "stock_reserved", "updated_at"])
            GebeyaOrderEvent.objects.create(
                order=order, kind=order.status, message=message,
                from_status=before, to_status=order.status, actor="UoGPay",
            )
            return order
        before = order.status
        order.status = GebeyaOrderStatus.PAID
        order.paid_at = txn.paid_at or timezone.now()
        order.save(update_fields=["status", "paid_at", "updated_at"])
        GebeyaOrderEvent.objects.create(
            order=order, kind="PAID", message=f"Paid through UoGPay {txn.merchant_reference}.",
            from_status=before, to_status=order.status, actor="UoGPay",
        )
    elif txn.status == PayStatus.AWAITING_VERIFICATION and order.status == GebeyaOrderStatus.PENDING:
        before = order.status
        order.status = GebeyaOrderStatus.AWAITING_VERIFICATION
        order.submitted_reference = txn.submitted_reference
        order.save(update_fields=["status", "submitted_reference", "updated_at"])
        GebeyaOrderEvent.objects.create(
            order=order, kind="REFERENCE", message="Transfer reference submitted in UoGPay.",
            from_status=before, to_status=order.status, actor=order.customer_name,
        )
    elif txn.status in {PayStatus.FAILED, PayStatus.EXPIRED, PayStatus.CANCELLED} and order.status in OPEN_ORDER_STATUSES:
        from apps.cms.api.gebeya import _restore

        before = order.status
        _restore(order)
        order.status = GebeyaOrderStatus.CANCELLED
        order.cancelled_at = timezone.now()
        order.save(update_fields=["status", "cancelled_at", "stock_reserved", "updated_at"])
        GebeyaOrderEvent.objects.create(
            order=order, kind="CANCELLED", message=f"UoGPay payment {txn.merchant_reference} closed as {txn.status.lower()}.",
            from_status=before, to_status=order.status, actor="UoGPay",
        )
    return order


def close_linked_payment(order: GebeyaOrder, *, actor, reason: str):
    from apps.cms import pay_domain
    from apps.cms.pay_models import OPEN_STATUSES

    txn = PayTransaction.objects.select_for_update().get(pk=order.pay_transaction_id)
    if txn.status == PayStatus.PAID:
        from rest_framework.exceptions import ValidationError
        raise ValidationError({"status": ["A paid shop order cannot be cancelled from payment status."]})
    if txn.status == PayStatus.PENDING and not txn.checkout_url and not txn.initiation_started_at:
        pay_domain.cancel_by_customer(txn)
    elif txn.status in OPEN_STATUSES:
        pay_domain.staff_reject(txn, actor=actor, reason=reason[:240])
    else:
        sync_order_for_payment(txn)
    return txn


def payment_summary(order: GebeyaOrder) -> dict | None:
    txn = order.pay_transaction
    if txn is None:
        return None
    return {
        "merchant_reference": txn.merchant_reference,
        "status": txn.status,
        "amount": f"{txn.amount:.2f}",
        "currency": txn.currency,
        "flow": txn.checkout_method.flow if txn.checkout_method else None,
        "method": txn.checkout_method.display_name if txn.checkout_method else txn.provider,
        "receipt_number": txn.receipt_number,
        "is_test": txn.is_test,
    }
