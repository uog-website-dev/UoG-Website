"""Persisted assistant conversations with permission revalidation."""
from uuid import UUID

from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone

from .assistant_domain import plain
from .assistant_models import AssistantConversation, AssistantConversationMessage

SUMMARY_AFTER = 16
MAX_MESSAGES = 40


def conversation_title(message: str) -> str:
    clean = " ".join((message or "").split())
    if not clean:
        return "New conversation"
    return clean if len(clean) <= 42 else f"{clean[:41]}…"


def list_conversations(site, user, query: str = "", *, channel="public") -> list[dict]:
    rows = AssistantConversation.objects.filter(site=site, user=user, channel=channel)
    text = (query or "").strip()
    if text:
        # Search questions only. A hidden answer must not match a history search.
        matches = AssistantConversationMessage.objects.filter(role="user", content__icontains=text)
        rows = rows.filter(Q(title__icontains=text) | Q(pk__in=matches.values("conversation_id")))
    rows = rows.annotate(total_messages=Count("messages")).order_by("-updated_at", "-pk")
    return [_conversation_summary(row) for row in rows[:40]]


def create_conversation(site, user, *, title: str = "", channel: str = "public") -> AssistantConversation:
    return AssistantConversation.objects.create(
        site=site,
        user=user,
        title=(title or "New conversation")[:120],
        channel=channel if channel in {"public", "admin"} else "public",
    )


def _conversation_pk(conversation_id):
    try:
        return UUID(str(conversation_id))
    except (TypeError, ValueError, AttributeError):
        return None


def get_conversation(site, user, conversation_id, *, permissions=None, channel="public") -> dict | None:
    pk = _conversation_pk(conversation_id)
    if pk is None:
        return None
    row = AssistantConversation.objects.filter(site=site, user=user, channel=channel, pk=pk).first()
    if row is None:
        return None
    return _conversation_detail(row, site=site, user=user, permissions=permissions)


def rename_conversation(site, user, conversation_id, title: str, *, channel="public") -> dict | None:
    pk = _conversation_pk(conversation_id)
    if pk is None:
        return None
    row = AssistantConversation.objects.filter(site=site, user=user, channel=channel, pk=pk).first()
    if row is None:
        return None
    clean = " ".join((title or "").split())[:120]
    if not clean:
        raise ValueError("Enter a conversation title.")
    row.title = clean
    row.save(update_fields=["title", "updated_at"])
    return _conversation_summary(row)


def delete_conversation(site, user, conversation_id, *, channel="public") -> bool:
    pk = _conversation_pk(conversation_id)
    if pk is None:
        return False
    deleted, _ = AssistantConversation.objects.filter(site=site, user=user, channel=channel, pk=pk).delete()
    return bool(deleted)


def delete_conversations(site, user, *, channel="public") -> int:
    deleted, _ = AssistantConversation.objects.filter(site=site, user=user, channel=channel).delete()
    return deleted


@transaction.atomic
def remember_turn(*, site, user, conversation_id, channel: str, question: str, answer: str, sources: list[dict], permissions=None, verified_refs=None) -> str:
    if user is None or not getattr(user, "is_authenticated", False):
        return ""
    conversation = None
    pk = _conversation_pk(conversation_id) if conversation_id else None
    if pk:
        conversation = AssistantConversation.objects.select_for_update().filter(site=site, user=user, channel=channel, pk=pk).first()
    if conversation is None:
        conversation = create_conversation(site, user, title=conversation_title(question), channel=channel)
    elif conversation.title == "New conversation":
        conversation.title = conversation_title(question)
    AssistantConversationMessage.objects.create(
        conversation=conversation, role="user", content=plain(question)[:4000], sources=[],
    )
    AssistantConversationMessage.objects.create(
        conversation=conversation,
        role="assistant",
        content=plain(answer)[:8000],
        sources=verified_refs if verified_refs is not None else _source_refs(site, user, permissions, sources or []),
    )
    _trim_and_summarize(conversation)
    conversation.updated_at = timezone.now()
    conversation.save(update_fields=["title", "summary", "updated_at"])
    return str(conversation.pk)


def history_for_prompt(site, user, conversation_id, client_history: list[dict], *, permissions=None, channel="public") -> list[dict]:
    if user is None or not getattr(user, "is_authenticated", False) or not conversation_id:
        return client_history
    detail = get_conversation(site, user, conversation_id, permissions=permissions, channel=channel)
    if detail is None:
        return []
    history = []
    if detail.get("summary"):
        history.append({"role": "user", "content": f"Earlier questions: {detail['summary']}"})
    for message in detail["messages"]:
        if message["role"] == "user":
            history.append({"role": "user", "content": message["content"]})
    return history


def _trim_and_summarize(conversation: AssistantConversation) -> None:
    messages = list(conversation.messages.all())
    if len(messages) <= SUMMARY_AFTER:
        return
    older = messages[:-8]
    user_bits = [plain(row.content) for row in older if row.role == "user" and plain(row.content)]
    conversation.summary = " ".join(user_bits)[:1500]
    keep_ids = [row.id for row in messages[-MAX_MESSAGES:]]
    conversation.messages.exclude(id__in=keep_ids).delete()


def _conversation_summary(row: AssistantConversation) -> dict:
    return {
        "id": str(row.pk),
        "title": row.title,
        "updated_at": row.updated_at.isoformat(),
        "message_count": row.total_messages if hasattr(row, "total_messages") else row.messages.count(),
    }


def _source_refs(site, user, permissions, sources):
    from .assistant_embeddings import content_hash, live_records

    keys = {(item["kind"], str(item["object_key"])) for item in sources if item.get("object_key")}
    current = live_records(site, keys, permissions, user)
    refs = []
    for item in sources:
        kind, key = item.get("kind"), str(item.get("object_key") or "")
        if kind == "inventory" and item.get("title") and item.get("text"):
            refs.append({
                "kind": kind, "title": item["title"],
                "fingerprint": content_hash(item["title"], item["text"]),
            })
            continue
        record = current.get((kind, key))
        # Legacy citations cannot establish row identity.
        if not record:
            refs.append({"unverified": True})
            continue
        refs.append({
            "kind": kind, "object_key": key, "title": record["title"],
            "href": item.get("href", ""), "published": record["published"],
            "fingerprint": content_hash(record["title"], record["body"]),
        })
    return refs


def _current_inventory(site, user, permissions, channel, title):
    """Re-run only known read-only lookups, never a stored prompt or URL."""
    from .assistant_domain import _inventory_sources
    from .assistant_tools import admin_tool_sources

    admin = channel == "admin"
    if title in {"Published pages", "Published posts", "Site users"}:
        sources = _inventory_sources(site, title, permissions=permissions, user=user, admin_links=admin)
    elif admin and title in {"Your Site permissions", "Enabled Site modules", "Unpublished pages", "Unpublished posts"}:
        query = "my permissions" if title == "Your Site permissions" else title
        sources = admin_tool_sources(site, query, permissions=permissions, modules=None, user=user, admin_links=True)
    else:
        return None
    return next((item for item in sources if item["title"] == title), None)


_ACCESS_INVENTORIES = frozenset({"Your Site permissions", "Enabled Site modules", "Site users"})
_STALE_NOTE = "Note: content this answer relied on has been updated since, so parts of it may be out of date."


def _conversation_detail(row: AssistantConversation, *, site, user, permissions) -> dict:
    from .assistant_domain import _hidden_markers, _public_sources
    from .assistant_embeddings import content_hash, live_records

    history = list(row.messages.all())
    keys = {(s["kind"], s["object_key"]) for msg in history for s in msg.sources if s.get("object_key")}
    current = live_records(site, keys, permissions, user)
    markers = [m.lower() for m in _hidden_markers(site, permissions, user) if m]
    inventories = {}
    messages = []
    for message in history:
        sources = []
        blocked = False
        stale = False
        # Revalidate on access and publication state only. A cited record the
        # caller can still read keeps the answer visible even if it was edited
        # since (inventory lists change whenever anything is published); that
        # is only flagged as stale. Text the caller can no longer see is still
        # caught by the hidden-marker check below.
        for source in message.sources or []:
            if source.get("kind") == "inventory":
                title = source.get("title")
                if title not in inventories:
                    inventories[title] = _current_inventory(site, user, permissions, row.channel, title)
                fresh = inventories[title]
                changed = not fresh or source.get("fingerprint") != content_hash(title, fresh["text"])
                # Inventories that describe the caller's own access block on any
                # change; content lists and counts are only marked stale.
                if not fresh or (changed and title in _ACCESS_INVENTORIES):
                    blocked = True
                    break
                stale = stale or changed
                sources.extend(_public_sources([fresh]))
                continue
            record = current.get((source.get("kind"), source.get("object_key")))
            if not record or record["published"] != source.get("published"):
                blocked = True
                break
            stale = stale or source.get("fingerprint") != content_hash(record["title"], record["body"])
            sources.extend(_public_sources([{**source, "title": record["title"]}]))
        content = message.content
        if message.role == "assistant" and stale and not blocked:
            content = f"{content}\n\n{_STALE_NOTE}"
        if message.role == "assistant" and (blocked or any(marker in content.lower() for marker in markers)):
            content = "This earlier answer is no longer available because content it relied on was removed, unpublished, or is no longer visible to you."
            sources = []
            stale = False
        messages.append({
            "id": str(message.pk),
            "role": message.role,
            "content": content,
            "sources": sources,
            "stale": stale,
        })
    summary = row.summary
    if summary and any(marker in summary.lower() for marker in markers):
        summary = ""
    return {
        **_conversation_summary(row),
        "summary": summary,
        "messages": messages,
    }
