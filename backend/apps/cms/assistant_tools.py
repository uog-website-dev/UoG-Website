"""Read-only administration lookups. Each tool rechecks Site permissions."""
from __future__ import annotations

from apps.sites.selectors.modules import enabled_modules_for_site


def classify_intent(query: str) -> dict:
    text = (query or "").lower()
    intent = "search"
    if any(word in text for word in ("how many", "published pages", "published posts", "site users", "what users")):
        intent = "statistics"
    elif any(phrase in text for phrase in ("my permissions", "what can i", "what can my role", "explain my permissions")):
        intent = "permissions"
    elif "module" in text and any(word in text for word in ("enabled", "available", "which")):
        intent = "modules"
    elif any(word in text for word in ("unpublished", "draft pages", "draft posts", "drafts")):
        intent = "unpublished"
    elif any(word in text for word in ("how do i", "how can i", "create a", "publish a")):
        intent = "guidance"
    elif any(word in text for word in ("event", "events", "upcoming")):
        intent = "events"
    elif any(word in text for word in ("staff", "faculty")):
        intent = "staff"
    elif "document" in text:
        intent = "documents"
    elif any(word in text for word in ("news", "latest")):
        intent = "news"
    return {"intent": intent, "query": query}


def admin_tool_sources(site, query: str, *, permissions, modules, user, admin_links: bool) -> list[dict]:
    if not admin_links or user is None or not getattr(user, "is_authenticated", False):
        return []
    intent = classify_intent(query)["intent"]
    perms = set(permissions or [])
    enabled = set(modules or []) or set(enabled_modules_for_site(site.pk).values_list("code", flat=True))
    sources = []
    if intent == "permissions":
        listed = ", ".join(sorted(perms)) or "No Site permissions."
        sources.append({
            "kind": "inventory",
            "title": "Your Site permissions",
            "href": f"/admin/sites/{site.pk}/admin",
            "text": f"Effective permissions on this Site: {listed}.",
            "score": 180,
        })
    if intent == "modules":
        listed = ", ".join(sorted(enabled)) or "No modules are enabled."
        sources.append({
            "kind": "inventory",
            "title": "Enabled Site modules",
            "href": f"/admin/sites/{site.pk}/admin",
            "text": f"Enabled modules on this Site: {listed}.",
            "score": 180,
        })
    if intent == "unpublished":
        sources.extend(_unpublished_sources(site, perms, user, enabled))
    return sources


def _unpublished_sources(site, perms: set[str], user, modules: set[str]) -> list[dict]:
    from .assistant_domain import _can_read_cms, plain
    from .models import Page

    rows = []
    hidden = ~_published_or_archived()
    if _can_read_cms(user, site, "content.pages.view", perms) and "PAGES" in modules:
        pages = Page.objects.filter(hidden, site_id=site.pk).order_by("-updated_at")[:8]
        titles = [plain(page.title) for page in pages if plain(page.title)]
        rows.append({
            "kind": "inventory",
            "title": "Unpublished pages",
            "href": f"/admin/sites/{site.pk}/admin/pages",
            "text": "Unpublished pages you can view: " + ("; ".join(titles) if titles else "none") + ".",
            "score": 180,
        })
    if _can_read_cms(user, site, "content.posts.view", perms) and "POSTS" in modules:
        from apps.api.models import Post

        posts = Post.objects.filter(hidden, site_id=site.pk).order_by("-updated_at")[:8]
        titles = [plain(post.title) for post in posts if plain(post.title)]
        rows.append({
            "kind": "inventory",
            "title": "Unpublished posts",
            "href": f"/admin/sites/{site.pk}/admin/posts",
            "text": "Unpublished posts you can view: " + ("; ".join(titles) if titles else "none") + ".",
            "score": 180,
        })
    return rows


def _published_or_archived():
    from django.db.models import Q
    from .models import ContentStatus

    return Q(status=ContentStatus.PUBLISHED) | Q(status=ContentStatus.ARCHIVED)
