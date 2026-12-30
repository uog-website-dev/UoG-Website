"""Asynchronous assistant embedding updates."""
from celery import shared_task
from django.db import OperationalError


@shared_task(name="cms.refresh_assistant_embedding", soft_time_limit=45, time_limit=60)
def refresh_assistant_embedding(site_id: int, kind: str = "", object_key: str = "") -> int:
    from apps.sites.models import Site

    from .assistant_embeddings import delete_embedding, refresh_site_embeddings

    site = Site.objects.filter(pk=site_id).first()
    if site is None:
        if kind and object_key:
            delete_embedding(site_id, kind, object_key)
        return 0
    return refresh_site_embeddings(site)


@shared_task(
    name="cms.uogpay_reconcile", soft_time_limit=240, time_limit=300,
    autoretry_for=(OperationalError,), retry_backoff=10, retry_backoff_max=60, max_retries=3,
)
def uogpay_reconcile(limit: int = 500) -> dict:
    from .pay_domain import reconcile_pending

    return reconcile_pending(limit)


@shared_task(name="cms.uogpay_connected_callback", bind=True, max_retries=5, default_retry_delay=30)
def deliver_uogpay_callback(self, transaction_id: str) -> str:
    from .pay_integrations import deliver_callback

    result = deliver_callback(transaction_id)
    if result == "failed":
        raise self.retry()
    return result


@shared_task(name="cms.uogpay_connected_callback_retry")
def retry_uogpay_callbacks() -> int:
    from .pay_integrations import retry_failed_callbacks

    return retry_failed_callbacks()


@shared_task(name="cms.gebeya_release_unpaid")
def gebeya_release_unpaid(limit=200):
    """Only unsubmitted standalone orders expire here. UoGPay owns its own window."""
    from datetime import timedelta

    from django.db import transaction
    from django.utils import timezone

    from .api.gebeya import _event, _restore
    from .gebeya_models import GebeyaOrder

    expired = GebeyaOrder.objects.filter(
        pay_transaction__isnull=True, status="PENDING", submitted_reference="",
        created_at__lt=timezone.now() - timedelta(hours=24),
    )
    count = 0
    for pk in expired.order_by("created_at").values_list("pk", flat=True)[:limit]:
        with transaction.atomic():
            order = expired.select_for_update(skip_locked=True).filter(pk=pk).first()
            if not order:
                continue
            _restore(order)
            order.status = "CANCELLED"
            order.cancelled_at = timezone.now()
            order.save()
            _event(order, "EXPIRED", "Unpaid reservation expired after 24 hours.", before="PENDING")
            count += 1
    return count


@shared_task(name="cms.rebuild_assistant_embeddings", soft_time_limit=240, time_limit=300)
def rebuild_assistant_embeddings() -> int:
    from apps.sites.models import Site
    from apps.sites.selectors.modules import module_is_available

    from .assistant_embeddings import refresh_site_embeddings

    total = 0
    for site in Site.objects.all():
        if module_is_available(site.pk, "ASSISTANT"):
            total += refresh_site_embeddings(site)
    return total
