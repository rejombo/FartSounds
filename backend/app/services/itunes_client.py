import asyncio
import logging
import re
from typing import Optional

import httpx

from app.core.config import get_settings
from app.services.http_client import get_http_client

logger = logging.getLogger(__name__)

ITUNES_SEARCH_URL = "https://itunes.apple.com/search"


def upgrade_itunes_artwork(url: Optional[str], size: int = 300) -> Optional[str]:
    """Use crisp medium artwork (300x300bb) for fast list rendering."""
    if not url:
        return None
    return re.sub(r"/\d+x\d+bb(\.\w+)$", f"/{size}x{size}bb\\1", url)


async def _fetch_itunes_country(
    client: httpx.AsyncClient, query: str, country: str, limit: int
) -> list[dict]:
    params = {
        "term": query,
        "entity": "song",
        "media": "music",
        "country": country,
        "limit": limit,
    }
    try:
        resp = await client.get(
            ITUNES_SEARCH_URL,
            params=params,
            headers={
                "User-Agent": (
                    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) "
                    "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
                )
            },
        )
        resp.raise_for_status()
        data = resp.json()
    except Exception as exc:
        logger.warning("iTunes search (%s) failed: %s", country, exc)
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
        cover_url = upgrade_itunes_artwork(raw_cover, size=300)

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


async def search_itunes(query: str, limit: Optional[int] = None) -> list[dict]:
    settings = get_settings()
    q = (query or "").strip()
    if not q:
        return []

    per_region_limit = max(limit or settings.ITUNES_LIMIT, 35)
    countries = [settings.ITUNES_COUNTRY.upper()]
    for fallback in ("RU", "US"):
        if fallback not in countries:
            countries.append(fallback)

    client = get_http_client()
    batches = await asyncio.gather(
        *[_fetch_itunes_country(client, q, c, per_region_limit) for c in countries]
    )

    merged: list[dict] = []
    for batch in batches:
        merged.extend(batch)
    return merged
