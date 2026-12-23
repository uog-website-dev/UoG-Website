"""Queue embedding refreshes when assistant source records change."""
from django.db.models.signals import post_delete, post_save


def _enqueue(site_id, kind="", object_key=""):
    if not site_id:
        return
    try:
        from .tasks import refresh_assistant_embedding

        refresh_assistant_embedding.delay(int(site_id), kind, str(object_key or ""))
    except Exception:
        from apps.sites.models import Site

        from .assistant_embeddings import refresh_site_embeddings

        site = Site.objects.filter(pk=site_id).first()
        if site is not None:
            refresh_site_embeddings(site)


def _site_id(instance):
    site_id = getattr(instance, "site_id", None) or getattr(instance, "home_site_id", None)
    if site_id:
        return site_id
    content = getattr(instance, "content", None)
    return getattr(content, "site_id", None)


def _on_save(sender, instance, **kwargs):
    _enqueue(_site_id(instance), sender.__name__.lower(), getattr(instance, "pk", ""))


def _on_delete(sender, instance, **kwargs):
    _enqueue(_site_id(instance), sender.__name__.lower(), getattr(instance, "pk", ""))


def connect_assistant_signals():
    from apps.api.models import Post

    from .assistant_models import KnowledgeArticle
    from .event_models import Event
    from .job_vacancy_models import Vacancy
    from .models import Document, Page, PublishedContentSnapshot
    from .staff_profile_models import StaffProfile

    for model in (Page, Post, Document, StaffProfile, Event, Vacancy, KnowledgeArticle, PublishedContentSnapshot):
        post_save.connect(_on_save, sender=model, dispatch_uid=f"assistant-embed-save-{model.__name__}")
        post_delete.connect(_on_delete, sender=model, dispatch_uid=f"assistant-embed-delete-{model.__name__}")
