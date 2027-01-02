import logging
from typing import Optional

import httpx

logger = logging.getLogger(__name__)

LRCLIB_API_URL = "https://lrclib.net/api/get"
LRCLIB_SEARCH_URL = "https://lrclib.net/api/search"
LRCLIB_HEADERS = {"User-Agent": "FartSounds/1.0 (https://fartsounds.onrender.com)"}


async def fetch_lyrics_with_sync_lrclib(
    artist: str, title: str, duration_sec: int = 0
) -> tuple[Optional[str], Optional[str]]:
    """Free, key-free synced (LRC karaoke) + plain lyrics lookup via LRCLIB."""
    a = (artist or "").strip()
    t = (title or "").strip()
    if not a or not t:
        return None, None

    try:
        async with httpx.AsyncClient(timeout=8.0, headers=LRCLIB_HEADERS) as client:
            if duration_sec and duration_sec > 0:
                resp = await client.get(
                    LRCLIB_API_URL,
                    params={"artist_name": a, "track_name": t, "duration": duration_sec},
                )
                if resp.status_code == 200:
                    data = resp.json()
                    plain = (data.get("plainLyrics") or "").strip() or None
                    synced = (data.get("syncedLyrics") or "").strip() or None
                    if synced or plain:
                        return plain, synced

            # Exact field search without strict duration constraint
            for params in (
                {"track_name": t, "artist_name": a},
                {"q": f"{a} {t}"},
            ):
                sresp = await client.get(LRCLIB_SEARCH_URL, params=params)
                if sresp.status_code == 200:
                    items = sresp.json() or []
                    for item in items[:10]:
                        synced = (item.get("syncedLyrics") or "").strip() or None
                        plain = (item.get("plainLyrics") or "").strip() or None
                        if synced:
                            return plain, synced
                    for item in items[:10]:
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
