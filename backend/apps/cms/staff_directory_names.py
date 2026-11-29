"""Normalize public Staff display names for alphabetical directory browsing.

Rules (documented for visitors and Site Admins):

* Public listing key is ``display_name`` when non-empty, otherwise ``full_name``.
* Leading honorifics (Dr, Prof, Professor, Mr, Mrs, Ms, Miss, Eng, Rev, Sir,
  Lady, Lord, and common variants with optional period) are stripped once.
* Leading punctuation, symbols and whitespace are stripped; internal spacing is
  collapsed. Unicode letters in any script are preserved (NFC normalized,
  casefolded for the sort key).
* The A–Z control uses the first character of the normalized name when that
  character is a Latin letter A–Z (after casefold). Names whose first letter is
  a non-Latin script character, digit or symbol are listed under **All** only
  and do not appear under A–Z letter filters. This avoids assuming every name
  begins with an ASCII letter.
* Secondary sort is always the canonical Staff profile id for stability.
"""
from __future__ import annotations

import re
import unicodedata

HONORIFIC_RE = re.compile(
    r"\A(?:dr|prof|professor|mr|mrs|ms|miss|eng|rev|sir|lady|lord)"
    r"(?:\s|\.|$)",
    re.IGNORECASE,
)
LEADING_JUNK_RE = re.compile(r"\A[^\w]+", re.UNICODE)
WHITESPACE_RE = re.compile(r"\s+")

LATIN_LETTERS = frozenset("abcdefghijklmnopqrstuvwxyz")


def public_directory_source_name(*, display_name: str, full_name: str) -> str:
    primary = (display_name or "").strip()
    if primary:
        return primary
    return (full_name or "").strip()


def normalize_directory_sort_key(name: str) -> str:
    """Return NFC + casefolded sort key after honorific/punctuation stripping."""
    value = unicodedata.normalize("NFC", name or "")
    value = value.strip()
    # Strip repeated leading honorifics (e.g. "Dr. Prof. Ada").
    for _ in range(3):
        match = HONORIFIC_RE.match(value)
        if not match:
            break
        value = value[match.end():].lstrip(" .")
    value = LEADING_JUNK_RE.sub("", value)
    value = WHITESPACE_RE.sub(" ", value).strip()
    return value.casefold()


def directory_letter_for_name(name: str) -> str:
    """Return ``A``–``Z`` or ``\"\"`` when the initial is not a Latin letter."""
    key = normalize_directory_sort_key(name)
    if not key:
        return ""
    first = key[0]
    if first in LATIN_LETTERS:
        return first.upper()
    return ""


def directory_keys_for_profile(*, display_name: str, full_name: str) -> tuple[str, str]:
    source = public_directory_source_name(display_name=display_name, full_name=full_name)
    sort_key = normalize_directory_sort_key(source)
    return sort_key, directory_letter_for_name(source)


def parse_directory_letter(raw: str | None) -> str | None:
    """Parse ``letter`` query value. ``None`` means All; invalid values ignored as All."""
    value = (raw or "").strip()
    if not value or value.lower() in {"all", "*"}:
        return None
    if len(value) == 1 and value.isascii() and value.isalpha():
        return value.upper()
    return None
