"""X-Real-IP is honoured only from configured proxies, and lookups are cached."""
from django.test import RequestFactory

from apps.core import client_ip


def _request(peer, forwarded=None):
    request = RequestFactory().get("/")
    request.META["REMOTE_ADDR"] = peer
    if forwarded:
        request.META["HTTP_X_REAL_IP"] = forwarded
    return request


def test_forwarded_address_only_from_trusted_proxy(settings):
    client_ip.reset_cache()
    settings.TRUSTED_PROXY_HOSTS = ["10.0.0.8", "172.20.0.0/16"]
    assert client_ip.client_address(_request("10.0.0.8", "198.51.100.1")) == "198.51.100.1"
    assert client_ip.client_address(_request("172.20.3.4", "198.51.100.2")) == "198.51.100.2"
    # A visitor cannot pick their own key by sending the header directly.
    assert client_ip.client_address(_request("203.0.113.9", "198.51.100.1")) == "203.0.113.9"
    # A malformed header from a trusted proxy falls back to the peer.
    assert client_ip.client_address(_request("10.0.0.8", "not-an-ip")) == "10.0.0.8"
    assert client_ip.client_address(_request("", None)) == "unknown"
    assert client_ip.client_key(_request("10.0.0.8", "198.51.100.1")) != client_ip.client_key(_request("10.0.0.8", "198.51.100.3"))


def test_unresolvable_proxy_names_are_cached(settings, monkeypatch):
    client_ip.reset_cache()
    settings.TRUSTED_PROXY_HOSTS = ["no-such-proxy-a", "no-such-proxy-b"]
    calls = []

    def fail(host):
        calls.append(host)
        raise OSError("unresolvable")

    monkeypatch.setattr(client_ip.socket, "gethostbyname_ex", fail)
    for _ in range(5):
        assert client_ip.client_address(_request("10.0.0.8", "198.51.100.1")) == "10.0.0.8"
    # One lookup per name for the whole minute, even though nothing resolved.
    assert calls == ["no-such-proxy-a", "no-such-proxy-b"]
    # Changing the configured list takes effect without waiting for expiry.
    settings.TRUSTED_PROXY_HOSTS = ["10.0.0.8"]
    assert client_ip.client_address(_request("10.0.0.8", "198.51.100.1")) == "198.51.100.1"
