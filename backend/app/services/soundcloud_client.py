import logging
import re
import time
from typing import Optional

from app.services.http_client import get_http_client

logger = logging.getLogger(__name__)

SC_SEARCH_URL = "https://api-v2.soundcloud.com/search/tracks"
SC_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/plain, */*",
    "Origin": "https://soundcloud.com",
    "Referer": "https://soundcloud.com/",
}

_cached_client_id: Optional[str] = None
_cached_at: float = 0.0
_CLIENT_ID_TTL_SEC = 6 * 3600.0


def upgrade_soundcloud_artwork(url: Optional[str]) -> Optional[str]:
    if not url:
        return None
    if "-large." in url:
        return url.replace("-large.", "-t500x500.")
    if "-t200x200." in url:
        return url.replace("-t200x200.", "-t500x500.")
    return url


async def _fetch_client_id(force: bool = False) -> Optional[str]:
    global _cached_client_id, _cached_at
    if not force and _cached_client_id and (time.monotonic() - _cached_at < _CLIENT_ID_TTL_SEC):
        return _cached_client_id

    client = get_http_client()
    try:
        home = await client.get("https://soundcloud.com/", headers={"User-Agent": SC_HEADERS["User-Agent"]})
        if home.status_code != 200:
            return _cached_client_id
        js_urls = re.findall(r"https://a-v2\.sndcdn\.com/assets/[0-9]+-[a-z0-9]+\.js", home.text)
        for js_url in reversed(js_urls[-6:]):
            try:
                js_resp = await client.get(js_url, headers={"User-Agent": SC_HEADERS["User-Agent"]})
                if js_resp.status_code != 200:
                    continue
                m = re.search(r'client_id\s*:\s*"([a-zA-Z0-9]{20,44})"', js_resp.text)
                if m:
                    _cached_client_id = m.group(1)
                    _cached_at = time.monotonic()
                    logger.info("SoundCloud client_id refreshed")
                    return _cached_client_id
            except Exception:
                continue
    except Exception as exc:
        logger.warning("SoundCloud client_id fetch failed: %s", exc)
    return _cached_client_id


async def search_soundcloud(query: str, limit: int = 25) -> list[dict]:
    """Key-free public SoundCloud v2 search with cached auto-refreshing client_id."""
    q = (query or "").strip()
    if not q:
        return []

    client = get_http_client()
    data: Optional[dict] = None

    for attempt in range(2):
        cid = await _fetch_client_id(force=(attempt == 1))
        if not cid:
            return []
        try:
            resp = await client.get(
                SC_SEARCH_URL,
                params={"q": q, "client_id": cid, "limit": min(max(limit, 1), 50)},
                headers=SC_HEADERS,
            )
            if resp.status_code in (401, 403) and attempt == 0:
                continue
            if resp.status_code != 200:
                return []
            data = resp.json()
            break
        except Exception as exc:
            logger.warning("SoundCloud search failed: %s", exc)
            return []

    if not data:
        return []

    results: list[dict] = []
    for item in data.get("collection") or []:
        if not isinstance(item, dict):
            continue
        raw_title = (item.get("title") or "").strip()
        user_obj = item.get("user") or {}
        uploader = (user_obj.get("username") or "").strip()
        if not raw_title:
            continue

        # Parse "Artist - Title" when SoundCloud title contains both
        artist = uploader or "SoundCloud"
        title = raw_title
        for sep in (" - ", " – ", " — "):
            if sep in raw_title:
                left, right = raw_title.split(sep, 1)
                if left.strip() and right.strip():
                    artist = left.strip()
                    title = right.strip()
                    break

        art_raw = item.get("artwork_url") or user_obj.get("avatar_url")
        cover_url = upgrade_soundcloud_artwork(art_raw)
        duration_sec = int(round((item.get("duration") or 0) / 1000.0))

        # Keep popularity scaled gently so official Deezer tracks sit slightly higher on ties
        playback_count = int(item.get("playback_count") or 0)
        pop_scaled = min(650_000, playback_count // 10)

        results.append(
            {
                "title": title,
                "artist": artist,
                "album": "SoundCloud",
                "duration_sec": duration_sec,
                "cover_url": cover_url,
                "itunes_id": None,
                "genius_id": None,
                "preview_url": None,
                "popularity": pop_scaled,
                "source": "soundcloud",
                "soundcloud_id": str(item.get("id") or ""),
            }
        )
    return results
