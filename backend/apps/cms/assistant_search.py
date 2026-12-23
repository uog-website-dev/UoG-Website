"""Lexical ranking for assistant retrieval: tokens, synonyms, and trigram similarity."""
from __future__ import annotations

import re

SYNONYMS = {
    "postgraduate": ("graduate", "masters", "master"),
    "graduate": ("postgraduate",),
    "undergraduate": ("bachelor",),
    "faculty": ("staff",),
    "staff": ("faculty",),
    "admission": ("admissions",),
    "admissions": ("admission",),
    "programme": ("program",),
    "program": ("programme",),
    "programmes": ("programs",),
    "programs": ("programmes",),
}


def expand_tokens(tokens: list[str]) -> list[str]:
    expanded: list[str] = []
    for token in tokens:
        expanded.append(token)
        expanded.extend(SYNONYMS.get(token, ()))
    return list(dict.fromkeys(expanded))


def _trigrams(value: str) -> set[str]:
    text = re.sub(r"\s+", " ", (value or "").lower()).strip()
    if not text:
        return set()
    padded = f"  {text} "
    return {padded[index:index + 3] for index in range(len(padded) - 2)}


def trigram_similarity(left: str, right: str) -> float:
    first = _trigrams(left)
    second = _trigrams(right)
    if not first or not second:
        return 0.0
    return len(first & second) / len(first | second)


def near_token(token: str, text: str) -> bool:
    if len(token) < 4:
        return False
    words = re.findall(r"[a-z0-9]{4,}", (text or "").lower())
    return any(trigram_similarity(token, word) >= 0.72 for word in words)


def title_boost(query: str, title: str) -> int:
    return int(trigram_similarity(query, title) * 20)
