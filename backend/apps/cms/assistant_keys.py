"""Encrypt assistant provider keys at rest. Plaintext legacy values still decrypt."""
from __future__ import annotations

import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings

PREFIX = "enc:"


def _fernet() -> Fernet:
    digest = hashlib.sha256(settings.SECRET_KEY.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_key(value: str) -> str:
    text = (value or "").strip()
    if not text:
        return ""
    if text.startswith(PREFIX):
        return text
    return PREFIX + _fernet().encrypt(text.encode()).decode()


def decrypt_key(value: str) -> str:
    text = value or ""
    if not text:
        return ""
    if not text.startswith(PREFIX):
        return text
    try:
        return _fernet().decrypt(text[len(PREFIX):].encode()).decode()
    except InvalidToken:
        return ""
