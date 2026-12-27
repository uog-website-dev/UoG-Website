"""Asynchronous assistant embedding updates."""
from celery import shared_task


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


@shared_task(name="cms.uogpay_reconcile", soft_time_limit=240, time_limit=300)
def uogpay_reconcile(limit: int = 500) -> dict:
    from .pay_domain import reconcile_pending

    return reconcile_pending(limit)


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
