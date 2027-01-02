from collections import OrderedDict
import logging
import time
from urllib.parse import urlparse

from fastapi import APIRouter, HTTPException, Query, Response

from app.services.http_client import get_http_client

router = APIRouter(prefix="/api/cover", tags=["cover"])
logger = logging.getLogger(__name__)

# Strict allowlist of trusted music artwork CDNs (prevents SSRF)
ALLOWED_HOST_SUFFIXES = (
    "dzcdn.net",
    "mzstatic.com",
    "sndcdn.com",
    "genius.com",
    "rapgenius.com",
    "scdn.co",
    "googleusercontent.com",
    "ggpht.com",
    "discogs.com",
    "ytimg.com",
)

# Compact in-memory LRU cache (max ~320 covers, ~6-12 MB RAM)
_IMG_CACHE: OrderedDict[str, tuple[float, bytes, str]] = OrderedDict()
_CACHE_TTL_SEC = 6 * 3600.0
_CACHE_MAX_ITEMS = 320
_MAX_IMAGE_BYTES = 2 * 1024 * 1024


def _is_allowed_url(raw_url: str) -> bool:
    try:
        parsed = urlparse(raw_url)
    except Exception:
        return False
    if parsed.scheme not in ("http", "https"):
        return False
    host = (parsed.hostname or "").lower()
    if not host:
        return False
    return any(host == suffix or host.endswith("." + suffix) for suffix in ALLOWED_HOST_SUFFIXES)


def _cache_get(key: str) -> tuple[bytes, str] | None:
    entry = _IMG_CACHE.get(key)
    if not entry:
        return None
    ts, data, ct = entry
    if time.monotonic() - ts > _CACHE_TTL_SEC:
        _IMG_CACHE.pop(key, None)
        return None
    _IMG_CACHE.move_to_end(key)
    return data, ct


def _cache_set(key: str, data: bytes, ct: str) -> None:
    _IMG_CACHE[key] = (time.monotonic(), data, ct)
    _IMG_CACHE.move_to_end(key)
    while len(_IMG_CACHE) > _CACHE_MAX_ITEMS:
        _IMG_CACHE.popitem(last=False)


@router.get("")
async def proxy_cover(url: str = Query(min_length=8, max_length=1024)):
    """Proxies external album artwork through Render so clients blocked from dzcdn/mzstatic load covers cleanly."""
    clean_url = url.strip()
    if not _is_allowed_url(clean_url):
        raise HTTPException(status_code=400, detail="Unsupported cover host")

    headers_out = {
        "Cache-Control": "public, max-age=604800, immutable",
        "X-Content-Type-Options": "nosniff",
    }

    cached = _cache_get(clean_url)
    if cached is not None:
        return Response(content=cached[0], media_type=cached[1], headers=headers_out)

    client = get_http_client()
    try:
        resp = await client.get(
            clean_url,
            headers={
                "User-Agent": (
                    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) "
                    "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
                ),
                "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            },
        )
        if resp.status_code != 200:
            raise HTTPException(status_code=404, detail="Cover unavailable")
        ct = (resp.headers.get("content-type") or "image/jpeg").split(";")[0].strip().lower()
        if not ct.startswith("image/"):
            raise HTTPException(status_code=404, detail="Not an image")
        content = resp.content
        if not content or len(content) > _MAX_IMAGE_BYTES:
            raise HTTPException(status_code=404, detail="Invalid image size")
        _cache_set(clean_url, content, ct)
        return Response(content=content, media_type=ct, headers=headers_out)
    except HTTPException:
        raise
    except Exception as exc:
        logger.debug("Cover proxy failed for %s: %s", clean_url, exc)
        raise HTTPException(status_code=404, detail="Cover fetch error")
