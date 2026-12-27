"""Resolve the real client address behind the trusted Compose proxies.

Browser traffic reaches Django through nginx and, for some routes, a Next.js
server. Those hops set ``X-Real-IP``; the header is honoured only when the
direct peer is one of the trusted proxies listed in ``settings.TRUSTED_PROXY_HOSTS``
(host names resolved through DNS, or literal IPs / CIDR ranges). Anything else
uses ``REMOTE_ADDR`` so a visitor cannot forge their own throttle key.
"""

from __future__ import annotations

import hashlib
import ipaddress
import socket
import threading
import time

from django.conf import settings

_TTL_SECONDS = 60
_lock = threading.Lock()
_cache: dict = {"at": float("-inf"), "key": None, "networks": ()}


def _resolve(entries) -> tuple:
    networks = []
    for entry in entries:
        entry = str(entry or "").strip()
        if not entry:
            continue
        try:
            networks.append(ipaddress.ip_network(entry, strict=False))
            continue
        except ValueError:
            pass
        try:
            for address in socket.gethostbyname_ex(entry)[2]:
                networks.append(ipaddress.ip_network(address))
        except OSError:
            continue
    return tuple(networks)


def trusted_proxy_networks() -> tuple:
    """Trusted proxy networks, re-resolved at most once a minute.

    An empty result is cached as well, so a deployment where none of the
    configured names resolve does not pay a DNS lookup on every request.
    """
    entries = tuple(getattr(settings, "TRUSTED_PROXY_HOSTS", ()) or ())
    now = time.monotonic()
    with _lock:
        if _cache["key"] == entries and now - _cache["at"] < _TTL_SECONDS:
            return _cache["networks"]
    networks = _resolve(entries)
    with _lock:
        _cache.update(at=now, key=entries, networks=networks)
    return networks


def reset_cache() -> None:
    with _lock:
        _cache.update(at=float("-inf"), key=None, networks=())


def _parse(value: str):
    try:
        return ipaddress.ip_address((value or "").strip())
    except ValueError:
        return None


def is_trusted_proxy(address: str) -> bool:
    parsed = _parse(address)
    return parsed is not None and any(parsed in network for network in trusted_proxy_networks())


def client_address(request) -> str:
    """The visitor's IP: ``X-Real-IP`` from a trusted proxy, else the peer."""
    peer = (request.META.get("REMOTE_ADDR") or "").strip()
    if is_trusted_proxy(peer):
        forwarded = _parse(request.META.get("HTTP_X_REAL_IP") or "")
        if forwarded is not None:
            return str(forwarded)
    parsed = _parse(peer)
    return str(parsed) if parsed is not None else "unknown"


def client_key(request) -> str:
    """A stable, non-reversible per-visitor key for cache and throttle names."""
    return hashlib.sha256(client_address(request).encode()).hexdigest()
