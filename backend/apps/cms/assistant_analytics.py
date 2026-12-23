"""Record and summarize assistant usage for one Site."""
from contextvars import ContextVar

from django.db.models import Avg, Count, Q, Sum

from .assistant_models import AssistantFeedback, AssistantTurn

_usage = ContextVar("assistant_usage", default=None)
_provider_failed = ContextVar("assistant_provider_failed", default=False)


def _remember_usage(usage, *, failed: bool = False) -> None:
    _provider_failed.set(failed)
    if not isinstance(usage, dict):
        usage = {}
    _usage.set({
        "prompt_tokens": int(usage.get("prompt_tokens") or usage.get("input_tokens") or 0),
        "completion_tokens": int(usage.get("completion_tokens") or usage.get("output_tokens") or 0),
    })


def current_usage() -> dict:
    return _usage.get() or {"prompt_tokens": 0, "completion_tokens": 0}


def provider_failed() -> bool:
    return bool(_provider_failed.get())


def record_turn(*, site, user, request_id: str, channel: str, provider: dict, outcome: str, duration_ms: int, source_count: int, used_model: bool) -> None:
    usage = current_usage()
    AssistantTurn.objects.create(
        site=site,
        user=user if user is not None and getattr(user, "is_authenticated", False) else None,
        request_id=(request_id or "")[:36],
        channel=channel,
        provider=str(provider.get("provider") or "")[:32],
        model=str(provider.get("model") or "")[:120],
        outcome=outcome[:24],
        duration_ms=max(0, int(duration_ms)),
        prompt_tokens=usage["prompt_tokens"],
        completion_tokens=usage["completion_tokens"],
        source_count=max(0, int(source_count)),
        used_model=used_model,
    )


def analytics_payload(site) -> dict:
    turns = AssistantTurn.objects.filter(site=site)
    totals = turns.aggregate(
        questions=Count("id"),
        average_duration_ms=Avg("duration_ms"),
        prompt_tokens=Sum("prompt_tokens"),
        completion_tokens=Sum("completion_tokens"),
    )
    outcomes = {
        row["outcome"]: row["count"]
        for row in turns.values("outcome").annotate(count=Count("id"))
    }
    models = list(
        turns.exclude(model="")
        .values("provider", "model")
        .annotate(count=Count("id"))
        .order_by("-count")[:8]
    )
    feedback = AssistantFeedback.objects.filter(site=site).aggregate(
        likes=Count("id", filter=Q(rating="like")),
        dislikes=Count("id", filter=Q(rating="dislike")),
    )
    return {
        "questions": totals["questions"] or 0,
        "active_users": turns.exclude(user=None).values("user").distinct().count(),
        "average_duration_ms": int(totals["average_duration_ms"] or 0),
        "prompt_tokens": totals["prompt_tokens"] or 0,
        "completion_tokens": totals["completion_tokens"] or 0,
        "provider_failures": turns.filter(outcome="provider_failure").count(),
        "fallbacks": turns.filter(outcome="fallback").count(),
        "rate_limits": turns.filter(outcome="throttled").count(),
        "outcomes": outcomes,
        "models": models,
        "feedback": feedback,
    }
