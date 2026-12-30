"""Defence in depth for historical snapshots and legacy authorization responses."""
import re


SENSITIVE = re.compile(
    r"password|secret|token|authorization|cookie|credential|private.?key|session|api.?key|"
    r"access.?key|signing.?key|checkout.?url|callback.?url|return.?url|passphrase|(^|_)(otp|pin|cvv)($|_)",
    re.I,
)


def redact(value):
    if isinstance(value, dict):
        return {key: "[REDACTED]" if SENSITIVE.search(key) else redact(item) for key, item in value.items()}
    if isinstance(value, list):
        return [redact(item) for item in value]
    return value
