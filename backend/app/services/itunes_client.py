import logging
import re
from typing import Optional

import httpx

from app.core.config import get_settings

logger = logging.getLogger(__name__)

ITUNES_SEARCH_URL = "https://itunes.apple.com/search"


def upgrade_itunes_artwork(url: Optional[str], size: int = 600) -> Optional[str]:
    if not url:
        return None
    return re.sub(r"/\d+x\d+bb(\.\w+)$", f"/{size}x{size}bb\\1", url)


async def search_itunes(query: str, limit: Optional[int] = None) -> list[dict]:
    settings = get_settings()
    if not query or not query.strip():
        return []

    params = {
        "term": query.strip(),
        "entity": "song",
        "media": "music",
        "country": settings.ITUNES_COUNTRY,
        "limit": limit or settings.ITUNES_LIMIT,
    }

    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(ITUNES_SEARCH_URL, params=params)
            resp.raise_for_status()
            data = resp.json()
    except Exception as exc:
        logger.warning("iTunes search failed: %s", exc)
        return []

    results: list[dict] = []
    for item in data.get("results", []):
        title = (item.get("trackName") or "").strip()
        artist = (item.get("artistName") or "").strip()
        if not title or not artist:
            continue
        duration_ms = item.get("trackTimeMillis") or 0
        duration_sec = int(round(duration_ms / 1000)) if duration_ms else 0
        raw_cover = item.get("artworkUrl100") or item.get("artworkUrl60")
        cover_url = upgrade_itunes_artwork(raw_cover, size=600)

        results.append(
            {
                "title": title,
                "artist": artist,
                "album": (item.get("collectionName") or "").strip() or None,
                "duration_sec": duration_sec,
                "cover_url": cover_url,
                "itunes_id": str(item["trackId"]) if item.get("trackId") else None,
                "genius_id": None,
                "preview_url": item.get("previewUrl"),
            }
        )
    return results
