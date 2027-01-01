import logging
from typing import Optional

import httpx

logger = logging.getLogger(__name__)

LRCLIB_API_URL = "https://lrclib.net/api/get"
LRCLIB_SEARCH_URL = "https://lrclib.net/api/search"


async def fetch_lyrics_lrclib(
    artist: str, title: str, duration_sec: int = 0
) -> Optional[str]:
    """Free, key-free lyrics lookup via LRCLIB."""
    if not artist or not title:
        return None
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
                text = (data.get("plainLyrics") or "").strip()
                if text:
                    return text

            # Fallback to fuzzy search
            sresp = await client.get(LRCLIB_SEARCH_URL, params={"q": f"{artist} {title}"})
            if sresp.status_code == 200:
                items = sresp.json() or []
                for item in items[:5]:
                    text = (item.get("plainLyrics") or "").strip()
                    if text:
                        return text
    except Exception as exc:
        logger.debug("LRCLIB lookup skipped: %s", exc)
    return None
