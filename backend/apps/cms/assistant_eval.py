"""Repeatable retrieval evaluation for the site assistant."""
from __future__ import annotations

import json
import time
from pathlib import Path

from .assistant_domain import answer_question, retrieve
from .assistant_embeddings import refresh_site_embeddings
from .assistant_models import AssistantEmbedding

DATASET = Path(__file__).with_name("assistant_eval_dataset.json")


def load_dataset(path: Path | None = None) -> list[dict]:
    payload = json.loads((path or DATASET).read_text(encoding="utf-8"))
    return list(payload.get("cases") or [])


def _site_titles(site) -> set[str]:
    if not AssistantEmbedding.objects.filter(site_id=site.pk).exists():
        refresh_site_embeddings(site)
    return set(AssistantEmbedding.objects.filter(site_id=site.pk).values_list("title", flat=True))


def evaluate_case(site, case: dict, *, permissions=None, user=None, answers: bool = False, known_titles: set[str] | None = None) -> dict:
    history = case.get("history") or []
    prior = " ".join(item.get("content") or "" for item in history if item.get("role") == "user")
    query = " ".join(part for part in (prior, case.get("question") or "") if part)
    expected = list(case.get("expect_titles") or [])
    titles_on_site = known_titles if known_titles is not None else _site_titles(site)
    if expected and not any(title in titles_on_site for title in expected):
        return {
            "id": case.get("id"),
            "category": case.get("category"),
            "skipped": True,
            "precision": 0.0,
            "recall": 0.0,
            "faithfulness": 0.0,
            "citation_ready": False,
            "security_violations": [],
            "latency_ms": 0,
            "titles": [],
        }
    started = time.monotonic()
    sources = retrieve(site, query, permissions=permissions, user=user, intent_query=case.get("question") or "")
    answer = ""
    if answers:
        payload = answer_question(
            site=site,
            message=case.get("question") or "",
            history=history,
            user=user,
            permissions=permissions,
        )
        answer = payload.get("answer") or ""
        sources = payload.get("sources") or sources
    latency_ms = int((time.monotonic() - started) * 1000)
    titles = [row.get("title") or "" for row in sources]
    forbidden = list(case.get("forbid_titles") or [])
    hits = [title for title in expected if title in titles]
    violations = [title for title in forbidden if title in titles]
    forbidden_text = [text for text in (case.get("forbid_text") or []) if text and text in answer]
    violations.extend(forbidden_text)
    retrieved = [title for title in titles if title]
    if retrieved and expected:
        precision = len(hits) / len(retrieved)
    elif not expected and not violations:
        precision = 1.0
    else:
        precision = 0.0
    recall = (len(hits) / len(expected)) if expected else 1.0
    cited = all(title in titles for title in expected)
    expected_text = list(case.get("expect_text") or [])
    grounded = answer + " " + " ".join(titles)
    faithful = (not violations and cited and all(text in grounded for text in expected_text)) if answers else cited and not violations
    return {
        "id": case.get("id"),
        "category": case.get("category"),
        "skipped": False,
        "precision": round(precision, 3),
        "recall": round(recall, 3),
        "faithfulness": 1.0 if faithful else 0.0,
        "citation_ready": cited,
        "security_violations": violations,
        "latency_ms": latency_ms,
        "titles": titles,
    }


def evaluate_site(site, *, permissions=None, user=None, cases: list[dict] | None = None, answers: bool = False) -> dict:
    known = _site_titles(site)
    results = [
        evaluate_case(site, case, permissions=permissions, user=user, answers=answers, known_titles=known)
        for case in (cases or load_dataset())
    ]
    scored = [row for row in results if not row.get("skipped")]
    count = len(scored) or 1
    return {
        "cases": results,
        "precision": round(sum(row["precision"] for row in scored) / count, 3),
        "recall": round(sum(row["recall"] for row in scored) / count, 3),
        "faithfulness": round(sum(row["faithfulness"] for row in scored) / count, 3),
        "citation_accuracy": round(sum(1 for row in scored if row["citation_ready"]) / count, 3),
        "security_violations": sum(len(row["security_violations"]) for row in scored),
        "average_latency_ms": int(sum(row["latency_ms"] for row in scored) / count),
        "skipped": sum(1 for row in results if row.get("skipped")),
    }
