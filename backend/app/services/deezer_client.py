import logging

import httpx

logger = logging.getLogger(__name__)

DEEZER_SEARCH_URL = "https://api.deezer.com/search"


async def search_deezer(query: str, limit: int = 40) -> list[dict]:
    """Fast, key-free metadata search returning high-res covers, durations, and previews."""
    q = (query or "").strip()
    if not q:
        return []

    params = {"q": q, "limit": limit}
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(DEEZER_SEARCH_URL, params=params)
            resp.raise_for_status()
            data = resp.json()
    except Exception as exc:
        logger.warning("Deezer search failed: %s", exc)
        return []

    results: list[dict] = []
    for item in data.get("data") or []:
        title = (item.get("title") or "").strip()
        artist_obj = item.get("artist") or {}
        artist = (artist_obj.get("name") or "").strip()
        if not title or not artist:
            continue

        album_obj = item.get("album") or {}
        album = (album_obj.get("title") or "").strip() or None
        cover_url = (
            album_obj.get("cover_xl")
            or album_obj.get("cover_big")
            or album_obj.get("cover_medium")
            or artist_obj.get("picture_big")
        )
        duration_sec = int(item.get("duration") or 0)

        results.append(
            {
                "title": title,
                "artist": artist,
                "album": album,
                "duration_sec": duration_sec,
                "cover_url": cover_url,
                "itunes_id": None,
                "genius_id": None,
                "preview_url": item.get("preview") or None,
            }
        )
    return results
