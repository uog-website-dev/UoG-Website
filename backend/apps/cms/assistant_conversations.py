"""Persisted assistant conversations with permission revalidation."""
from uuid import UUID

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


def list_conversations(site, user, query: str = "") -> list[dict]:
    rows = AssistantConversation.objects.filter(site=site, user=user)
    text = (query or "").strip()
    if text:
        rows = rows.filter(title__icontains=text) | rows.filter(messages__content__icontains=text)
        rows = rows.distinct()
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


def get_conversation(site, user, conversation_id, *, permissions=None) -> dict | None:
    pk = _conversation_pk(conversation_id)
    if pk is None:
        return None
    row = AssistantConversation.objects.filter(site=site, user=user, pk=pk).first()
    if row is None:
        return None
    return _conversation_detail(row, site=site, user=user, permissions=permissions)


def rename_conversation(site, user, conversation_id, title: str) -> dict | None:
    pk = _conversation_pk(conversation_id)
    if pk is None:
        return None
    row = AssistantConversation.objects.filter(site=site, user=user, pk=pk).first()
    if row is None:
        return None
    clean = " ".join((title or "").split())[:120]
    if not clean:
        raise ValueError("Enter a conversation title.")
    row.title = clean
    row.save(update_fields=["title", "updated_at"])
    return _conversation_summary(row)


def delete_conversation(site, user, conversation_id) -> bool:
    pk = _conversation_pk(conversation_id)
    if pk is None:
        return False
    deleted, _ = AssistantConversation.objects.filter(site=site, user=user, pk=pk).delete()
    return bool(deleted)


def remember_turn(*, site, user, conversation_id, channel: str, question: str, answer: str, sources: list[dict]) -> str:
    if user is None or not getattr(user, "is_authenticated", False):
        return ""
    conversation = None
    pk = _conversation_pk(conversation_id) if conversation_id else None
    if pk:
        conversation = AssistantConversation.objects.filter(site=site, user=user, pk=pk).first()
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
        sources=sources or [],
    )
    _trim_and_summarize(conversation)
    conversation.updated_at = timezone.now()
    conversation.save(update_fields=["title", "summary", "updated_at"])
    return str(conversation.pk)


def history_for_prompt(site, user, conversation_id, client_history: list[dict], *, permissions=None) -> list[dict]:
    if user is None or not getattr(user, "is_authenticated", False) or not conversation_id:
        return client_history
    detail = get_conversation(site, user, conversation_id, permissions=permissions)
    if detail is None:
        return client_history
    history = []
    if detail.get("summary"):
        history.append({"role": "user", "content": f"Earlier questions: {detail['summary']}"})
    for message in detail["messages"]:
        if message["role"] == "user":
            history.append({"role": "user", "content": message["content"]})
    return history or client_history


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
        "message_count": row.messages.count(),
    }


def _conversation_detail(row: AssistantConversation, *, site, user, permissions) -> dict:
    allowed_titles = _allowed_titles(site, user, permissions)
    messages = []
    for message in row.messages.all():
        sources = []
        blocked = False
        for source in message.sources or []:
            title = str(source.get("title") or "")
            if title and allowed_titles is not None and title not in allowed_titles and source.get("kind") not in {"inventory"}:
                blocked = True
                continue
            sources.append(source)
        content = message.content
        if message.role == "assistant" and (blocked or _contains_hidden_text(content, site, user, permissions)):
            content = "Some earlier information is no longer available with your current permissions."
            sources = []
            blocked = True
        messages.append({
            "id": str(message.pk),
            "role": message.role,
            "content": content,
            "sources": sources,
        })
    summary = row.summary
    if summary and _contains_hidden_text(summary, site, user, permissions):
        summary = ""
    return {
        **_conversation_summary(row),
        "summary": summary,
        "messages": messages,
    }


def _contains_hidden_text(text: str, site, user, permissions) -> bool:
    from .assistant_domain import _hidden_markers

    lowered = (text or "").lower()
    return any(marker.lower() in lowered for marker in _hidden_markers(site, permissions, user) if marker)


def _allowed_titles(site, user, permissions) -> set[str] | None:
    from .assistant_embeddings import _embedding_allowed, refresh_site_embeddings
    from .assistant_models import AssistantEmbedding

    if not AssistantEmbedding.objects.filter(site_id=site.pk).exists():
        refresh_site_embeddings(site)
    return {
        embedding.title
        for embedding in AssistantEmbedding.objects.filter(site_id=site.pk)
        if _embedding_allowed(embedding, site, permissions=permissions, user=user)
    }
