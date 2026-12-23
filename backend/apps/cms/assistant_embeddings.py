"""Site-scoped embeddings and hybrid retrieval for the assistant."""
from __future__ import annotations

import hashlib
import json
import logging
import math
import re
from urllib.error import HTTPError, URLError
from urllib.request import Request

from django.conf import settings
from django.db import connection

from .assistant_models import AssistantEmbedding
from .assistant_search import expand_tokens, title_boost

logger = logging.getLogger(__name__)

DIMENSIONS = 384


def fusion_weights() -> tuple[float, float]:
    keyword = float(getattr(settings, "ASSISTANT_FUSION_KEYWORD", 0.55))
    semantic = float(getattr(settings, "ASSISTANT_FUSION_SEMANTIC", 0.45))
    total = keyword + semantic
    if total <= 0:
        return 0.55, 0.45
    return keyword / total, semantic / total


def embed_text(text: str) -> list[float]:
    """Return a unit vector. Uses the provider embedding model when configured."""
    remote = _provider_embedding(text)
    if remote:
        return remote
    return _local_embedding(text)


def _local_embedding(text: str) -> list[float]:
    vector = [0.0] * DIMENSIONS
    lowered = (text or "").lower()
    tokens = expand_tokens(re.findall(r"[a-z0-9]{3,}", lowered))
    for token in tokens:
        vector[_bucket(token)] += 1.0
        if len(token) > 4:
            vector[_bucket(token[:4])] += 0.35
    padded = f"  {re.sub(r'\s+', ' ', lowered).strip()} "
    for index in range(max(0, len(padded) - 2)):
        vector[_bucket(padded[index:index + 3])] += 0.15
    return _normalize(vector)


def _bucket(value: str) -> int:
    digest = hashlib.sha256(value.encode()).digest()
    return int.from_bytes(digest[:4], "big") % DIMENSIONS


def _normalize(vector: list[float]) -> list[float]:
    length = math.sqrt(sum(value * value for value in vector)) or 1.0
    return [value / length for value in vector]


def cosine(left: list[float], right: list[float]) -> float:
    if not left or not right or len(left) != len(right):
        return 0.0
    return sum(a * b for a, b in zip(left, right))


def content_hash(title: str, body: str) -> str:
    return hashlib.sha256(f"{title}\n{body}".encode()).hexdigest()


def pgvector_available() -> bool:
    if connection.vendor != "postgresql":
        return False
    with connection.cursor() as cursor:
        cursor.execute("SELECT 1 FROM pg_extension WHERE extname = 'vector'")
        return cursor.fetchone() is not None


def upsert_embedding(*, site, kind: str, object_key: str, title: str, body: str, public_href: str = "", published: bool = True, permission_code: str = "", requires_cms_grant: bool = False) -> None:
    title = (title or "").strip()[:255]
    body = (body or "").strip()
    if not title or not body:
        AssistantEmbedding.objects.filter(site=site, kind=kind, object_key=str(object_key)).delete()
        return
    digest = content_hash(title, body)
    current = AssistantEmbedding.objects.filter(site=site, kind=kind, object_key=str(object_key)).first()
    href = (public_href or "")[:500]
    if current and current.content_hash == digest and current.published == published:
        if (
            current.permission_code != permission_code
            or current.requires_cms_grant != requires_cms_grant
            or current.public_href != href
            or current.title != title
        ):
            current.permission_code = permission_code
            current.requires_cms_grant = requires_cms_grant
            current.public_href = href
            current.title = title
            current.save(update_fields=["permission_code", "requires_cms_grant", "public_href", "title", "updated_at"])
        return
    vector = embed_text(f"{title}. {body}")
    AssistantEmbedding.objects.update_or_create(
        site=site,
        kind=kind,
        object_key=str(object_key),
        defaults={
            "title": title,
            "body": body[:8000],
            "public_href": href,
            "published": published,
            "permission_code": permission_code,
            "requires_cms_grant": requires_cms_grant,
            "content_hash": digest,
            "embedding": vector,
            "dimensions": len(vector),
        },
    )


def delete_embedding(site_id, kind: str, object_key: str) -> None:
    AssistantEmbedding.objects.filter(site_id=site_id, kind=kind, object_key=str(object_key)).delete()


def refresh_site_embeddings(site) -> int:
    """Rebuild eligible embeddings for one Site and drop records that no longer exist."""
    seen: set[tuple[str, str]] = set()
    for row in _eligible_records(site):
        upsert_embedding(site=site, **row)
        seen.add((row["kind"], str(row["object_key"])))
    stale = AssistantEmbedding.objects.filter(site=site)
    removed = 0
    for embedding in stale:
        if (embedding.kind, embedding.object_key) not in seen:
            embedding.delete()
            removed += 1
    return len(seen)


def semantic_candidates(site, query: str, *, permissions=None, user=None, admin_links: bool = False) -> list[dict]:
    if not AssistantEmbedding.objects.filter(site_id=site.pk).exists():
        refresh_site_embeddings(site)
    query_vector = embed_text(query)
    minimum = float(getattr(settings, "ASSISTANT_SEMANTIC_MIN", 0.18))
    rows = []
    embeddings = AssistantEmbedding.objects.filter(site_id=site.pk)
    if not permissions:
        embeddings = embeddings.filter(published=True)
    for embedding in embeddings:
        if not _embedding_allowed(embedding, site, permissions=permissions, user=user):
            continue
        score = cosine(query_vector, embedding.embedding or [])
        if score < minimum:
            continue
        href = embedding.public_href
        if admin_links and not embedding.published:
            href = embedding.public_href
        rows.append({
            "kind": embedding.kind,
            "title": embedding.title,
            "href": href,
            "text": embedding.body[:1400],
            "score": int(score * 100),
            "semantic": score,
            "object_key": embedding.object_key,
        })
    rows.sort(key=lambda row: (-row["semantic"], row["title"]))
    return rows[:12]


def fuse_candidates(lexical: list[dict], semantic: list[dict], query: str) -> list[dict]:
    keyword_weight, semantic_weight = fusion_weights()
    merged: dict[tuple[str, str], dict] = {}
    for row in lexical:
        key = (row.get("kind") or "", row.get("title") or "")
        merged[key] = {**row, "lexical": int(row.get("score") or 0), "semantic": float(row.get("semantic") or 0)}
    for row in semantic:
        key = (row.get("kind") or "", row.get("title") or "")
        current = merged.get(key)
        if current is None:
            merged[key] = {**row, "lexical": 0, "semantic": float(row.get("semantic") or 0)}
        else:
            current["semantic"] = max(float(current.get("semantic") or 0), float(row.get("semantic") or 0))
            if not current.get("text"):
                current["text"] = row.get("text") or ""
    peak = max((int(row.get("lexical") or 0) for row in merged.values()), default=0)
    fused = []
    for row in merged.values():
        lexical_score = (int(row.get("lexical") or 0) / peak) if peak else 0.0
        semantic_score = float(row.get("semantic") or 0)
        fused_score = (keyword_weight * lexical_score) + (semantic_weight * semantic_score)
        row["score"] = int(fused_score * 100) + title_boost(query, row.get("title") or "")
        fused.append(row)
    fused.sort(key=lambda row: (-row["score"], row["title"]))
    return fused


def _embedding_allowed(embedding, site, *, permissions, user) -> bool:
    if embedding.published:
        return True
    perms = set(permissions or [])
    if not perms:
        return False
    if embedding.kind == "knowledge":
        return "sites.view" in perms or "sites.update" in perms
    if embedding.kind == "event":
        if "sites.update" in perms:
            return True
        if user is None or "events.manage_assigned" not in perms:
            return False
        from .event_domain import assigned_event_ids

        return str(embedding.object_key) in {str(item) for item in assigned_event_ids(user, site)}
    if embedding.requires_cms_grant:
        from .assistant_domain import _can_read_cms

        return _can_read_cms(user, site, embedding.permission_code, perms)
    if embedding.permission_code and embedding.permission_code not in perms:
        return False
    return bool(embedding.permission_code)


def _eligible_records(site) -> list[dict]:
    from apps.api.models import Post
    from apps.sites.selectors.modules import module_is_available

    from .assistant_domain import _page_href, _payload_text, _record_text, plain
    from .models import ContentStatus, Document, Page, PublishedContentSnapshot
    from .selectors.pages import homepage_of, public_pages
    from .selectors.posts import published_posts

    rows = []
    locale = (site.default_language or "").strip().lower() or None
    homepage = homepage_of(site.pk)
    homepage_id = homepage.pk if homepage else None
    if module_is_available(site.pk, "PAGES"):
        published_ids = set(public_pages(site.pk, locale).values_list("pk", flat=True))
        for page in Page.objects.filter(site_id=site.pk).exclude(status=ContentStatus.ARCHIVED):
            published = page.pk in published_ids or page.status == ContentStatus.PUBLISHED
            href = "/" if homepage_id and page.pk == homepage_id else _page_href(page.path)
            rows.append({
                "kind": "page",
                "object_key": str(page.pk),
                "title": page.title,
                "body": _record_text(page) or page.title,
                "public_href": href if published else f"/admin/sites/{site.pk}/admin/pages/{page.pk}",
                "published": published,
                "permission_code": "" if published else "content.pages.view",
                "requires_cms_grant": not published,
            })
    if module_is_available(site.pk, "POSTS"):
        published_ids = set(published_posts(site.pk, locale).values_list("pk", flat=True))
        for post in Post.objects.filter(site_id=site.pk).exclude(status=ContentStatus.ARCHIVED):
            published = post.pk in published_ids or post.status == ContentStatus.PUBLISHED
            rows.append({
                "kind": "post",
                "object_key": str(post.pk),
                "title": post.title,
                "body": _record_text(post) or post.title,
                "public_href": f"/posts/{post.slug}" if published else f"/admin/sites/{site.pk}/admin/posts/{post.pk}",
                "published": published,
                "permission_code": "" if published else "content.posts.view",
                "requires_cms_grant": not published,
            })
    if module_is_available(site.pk, "DOCUMENTS"):
        for document in Document.objects.filter(site_id=site.pk).exclude(status=ContentStatus.ARCHIVED):
            published = (
                document.status == ContentStatus.PUBLISHED
                and document.visibility == "PUBLIC"
                and document.visible_to_public
            )
            rows.append({
                "kind": "document",
                "object_key": str(document.pk),
                "title": document.title,
                "body": f"{document.title}. {plain(document.description)}" or document.title,
                "public_href": f"/documents?search={document.title}" if published else f"/admin/sites/{site.pk}/admin/documents/{document.pk}",
                "published": published,
                "permission_code": "" if published else "content.documents.view",
                "requires_cms_grant": False,
            })
    if module_is_available(site.pk, "STAFF_DIRECTORY"):
        from .staff_profile_models import StaffProfile

        for profile in StaffProfile.objects.filter(home_site_id=site.pk).exclude(status="ARCHIVED"):
            published = profile.status == "PUBLISHED"
            name = profile.display_name or profile.full_name
            rows.append({
                "kind": "staff",
                "object_key": str(profile.pk),
                "title": name,
                "body": _record_text(profile) or name,
                "public_href": f"/staff/{profile.slug}" if published else f"/admin/sites/{site.pk}/admin/staff-directory/{profile.pk}",
                "published": published,
                "permission_code": "" if published else "sites.update",
                "requires_cms_grant": False,
            })
    if module_is_available(site.pk, "EVENTS"):
        from .event_models import Event

        for event in Event.objects.filter(site_id=site.pk).exclude(status="ARCHIVED"):
            published = event.status == "PUBLISHED"
            text = " ".join(part for part in (plain(event.title), plain(event.summary), plain(event.description), plain(event.venue)) if part)
            rows.append({
                "kind": "event",
                "object_key": str(event.pk),
                "title": event.title or "Event",
                "body": text or event.title,
                "public_href": f"/events/{event.slug}" if published else f"/admin/sites/{site.pk}/admin/events/{event.pk}",
                "published": published,
                "permission_code": "",
                "requires_cms_grant": False,
            })
    if module_is_available(site.pk, "JOB_NOTICE_BOARD"):
        from .job_vacancy_models import Vacancy

        for vacancy in Vacancy.objects.filter(site_id=site.pk).exclude(status="ARCHIVED"):
            published = vacancy.status == "PUBLISHED"
            rows.append({
                "kind": "job",
                "object_key": str(vacancy.pk),
                "title": vacancy.title,
                "body": " ".join(plain(getattr(vacancy, field, "")) for field in ("summary", "description", "title")),
                "public_href": f"/jobs/{vacancy.slug}" if published else f"/admin/sites/{site.pk}/admin/job-notices/{vacancy.pk}",
                "published": published,
                "permission_code": "" if published else "sites.update",
                "requires_cms_grant": False,
            })
    from .assistant_models import KnowledgeArticle

    for article in KnowledgeArticle.objects.filter(site_id=site.pk).select_related("category"):
        published = article.status == KnowledgeArticle.Status.PUBLISHED
        rows.append({
            "kind": "knowledge",
            "object_key": str(article.pk),
            "title": article.title,
            "body": f"{article.category.name}. {article.body}",
            "public_href": "" if published else f"/admin/sites/{site.pk}/admin/assistant",
            "published": published,
            "permission_code": "" if published else "sites.view",
            "requires_cms_grant": False,
        })
    # Published snapshots remain the public source of truth for page and post wording.
    if module_is_available(site.pk, "PAGES") or module_is_available(site.pk, "POSTS"):
        snapshots = PublishedContentSnapshot.objects.filter(content__site_id=site.pk).order_by("content_id", "-version")
        public_page_ids = set(public_pages(site.pk, locale).values_list("pk", flat=True)) if module_is_available(site.pk, "PAGES") else set()
        public_post_ids = set(published_posts(site.pk, locale).values_list("pk", flat=True)) if module_is_available(site.pk, "POSTS") else set()
        seen = set()
        for snapshot in snapshots:
            if snapshot.content_id in seen:
                continue
            seen.add(snapshot.content_id)
            payload = snapshot.payload or {}
            kind = "post" if payload.get("content_type") == "api.post" else "page"
            if kind == "page" and snapshot.content_id not in public_page_ids:
                continue
            if kind == "post" and snapshot.content_id not in public_post_ids:
                continue
            title = plain(payload.get("title"))
            text = _payload_text(payload) or title
            if title and text:
                rows.append({
                    "kind": kind,
                    "object_key": str(snapshot.content_id),
                    "title": title,
                    "body": text,
                    "public_href": f"/posts/{payload.get('slug')}" if kind == "post" else _page_href(payload.get("path")),
                    "published": True,
                    "permission_code": "",
                    "requires_cms_grant": False,
                })
    return rows


def _provider_embedding(text: str) -> list[float] | None:
    model = str(getattr(settings, "ASSISTANT_EMBEDDING_MODEL", "") or "").strip()
    if not model:
        return None
    from .assistant_domain import _guard_provider, resolved_provider, urlopen

    provider = resolved_provider()
    if not provider.get("configured"):
        return None
    try:
        _guard_provider(provider)
        request = Request(
            f"{provider['base_url']}/embeddings",
            data=json.dumps({"model": model, "input": text[:4000]}).encode(),
            headers={
                "Authorization": f"Bearer {provider['api_key']}",
                "Content-Type": "application/json",
                "User-Agent": "UoG-Site-Assistant/1.0",
            },
            method="POST",
        )
        with urlopen(request, timeout=20) as response:
            body = json.loads(response.read().decode())
        vector = body["data"][0]["embedding"]
        if isinstance(vector, list) and vector:
            return _normalize([float(value) for value in vector])
    except (HTTPError, URLError, TimeoutError, KeyError, IndexError, TypeError, ValueError, json.JSONDecodeError) as exc:
        logger.warning("Assistant embedding request failed: %s", exc.__class__.__name__)
    return None
