import logging
from typing import Optional

import httpx

logger = logging.getLogger(__name__)

LRCLIB_API_URL = "https://lrclib.net/api/get"
LRCLIB_SEARCH_URL = "https://lrclib.net/api/search"


async def fetch_lyrics_with_sync_lrclib(
    artist: str, title: str, duration_sec: int = 0
) -> tuple[Optional[str], Optional[str]]:
    """Free, key-free synced (LRC karaoke) + plain lyrics lookup via LRCLIB."""
    if not artist or not title:
        return None, None
    params: dict[str, str | int] = {
        "artist_name": artist.strip(),
        "track_name": title.strip(),
    }
    if duration_sec and duration_sec > 0:
        params["duration"] = duration_sec

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(LRCLIB_API_URL, params=params)
            if resp.status_code == 200:
                data = resp.json()
                plain = (data.get("plainLyrics") or "").strip() or None
                synced = (data.get("syncedLyrics") or "").strip() or None
                if synced or plain:
                    return plain, synced

            # Fallback to fuzzy search
            sresp = await client.get(LRCLIB_SEARCH_URL, params={"q": f"{artist} {title}"})
            if sresp.status_code == 200:
                items = sresp.json() or []
                # Prefer entries with syncedLyrics for karaoke mode
                for item in items[:8]:
                    synced = (item.get("syncedLyrics") or "").strip() or None
                    plain = (item.get("plainLyrics") or "").strip() or None
                    if synced:
                        return plain, synced
                for item in items[:8]:
                    plain = (item.get("plainLyrics") or "").strip() or None
                    if plain:
                        return plain, None
    except Exception as exc:
        logger.debug("LRCLIB lookup skipped: %s", exc)
    return None, None


async def fetch_lyrics_lrclib(
    artist: str, title: str, duration_sec: int = 0
) -> Optional[str]:
    plain, _ = await fetch_lyrics_with_sync_lrclib(artist, title, duration_sec)
    return plain
