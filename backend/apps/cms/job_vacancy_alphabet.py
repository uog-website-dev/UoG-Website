"""Normalize public Vacancy titles for alphabetical Job Notice Board browsing.

Rules (documented for visitors and Site Admins):

* The public browsing key is the Vacancy ``title`` (NFC-normalized).
* Leading punctuation, symbols and whitespace are stripped; internal spacing is
  collapsed. Unicode letters in any script are preserved (NFC normalized,
  casefolded for the sort key).
* The A–Z control uses the first character of the normalized title when that
  character is a Latin letter A–Z (after casefold). Titles whose first letter is
  a non-Latin script character, digit or symbol are grouped under **Other**
  (``letter=OTHER``) and remain discoverable via **All** and keyword/reference
  search (AC05).
* Secondary sort is always the Vacancy UUID for pagination stability.
* Reference-number search is independent of the selected title letter (AC06).
"""
from __future__ import annotations

import re
import unicodedata

LEADING_JUNK_RE = re.compile(r"\A[^\w]+", re.UNICODE)
WHITESPACE_RE = re.compile(r"\s+")

LATIN_LETTERS = frozenset("abcdefghijklmnopqrstuvwxyz")
LATIN_ALPHABET = tuple("ABCDEFGHIJKLMNOPQRSTUVWXYZ")
OTHER_LETTER = "OTHER"


def normalize_vacancy_title_sort_key(title: str) -> str:
    """Return NFC + casefolded sort key after stripping leading junk/punctuation."""
    value = unicodedata.normalize("NFC", title or "")
    value = value.strip()
    value = LEADING_JUNK_RE.sub("", value)
    value = WHITESPACE_RE.sub(" ", value).strip()
    return value.casefold()


def vacancy_title_letter(title: str) -> str:
    """Return ``A``–``Z`` for Latin initials, or ``\"\"`` for Other (non-Latin/digit/symbol)."""
    key = normalize_vacancy_title_sort_key(title)
    if not key:
        return ""
    first = key[0]
    if first in LATIN_LETTERS:
        return first.upper()
    return ""


def vacancy_title_keys(title: str) -> tuple[str, str]:
    """Return ``(title_sort_key, title_letter)`` for denormalized Vacancy columns."""
    return normalize_vacancy_title_sort_key(title), vacancy_title_letter(title)


def parse_vacancy_letter(raw: str | None) -> str | None:
    """Parse ``letter`` query value.

    * ``None`` means All (no letter restriction).
    * ``A``–``Z`` (case-insensitive) selects Latin initial.
    * ``OTHER`` / ``#`` selects the Other grouping (non-Latin / numeral / symbol).
    * Invalid values are treated as All.
    """
    value = (raw or "").strip()
    if not value or value.lower() in {"all", "*"}:
        return None
    upper = value.upper()
    if upper in {"OTHER", "#"}:
        return OTHER_LETTER
    if len(value) == 1 and value.isascii() and value.isalpha():
        return value.upper()
    return None
