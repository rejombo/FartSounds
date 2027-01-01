from typing import Optional

import httpx

_client: Optional[httpx.AsyncClient] = None


def get_http_client() -> httpx.AsyncClient:
    """Shared process-wide AsyncClient with TCP/TLS keep-alive and connection pooling."""
    global _client
    if _client is None or _client.is_closed:
        _client = httpx.AsyncClient(
            timeout=httpx.Timeout(connect=3.5, read=6.0, write=10.0, pool=4.0),
            limits=httpx.Limits(max_keepalive_connections=40, max_connections=80, keepalive_expiry=60.0),
            follow_redirects=True,
        )
    return _client


async def close_http_client() -> None:
    global _client
    if _client is not None and not _client.is_closed:
        await _client.aclose()
    _client = None
