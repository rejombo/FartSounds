import logging

from app.services.http_client import get_http_client

logger = logging.getLogger(__name__)

DEEZER_SEARCH_URL = "https://api.deezer.com/search"


async def search_deezer(query: str, limit: int = 100) -> list[dict]:
    """Fast, key-free official Deezer catalog search (same catalog as @DeezerMusicBot)."""
    q = (query or "").strip()
    if not q:
        return []

    params = {"q": q, "limit": min(max(limit, 1), 100)}
    try:
        client = get_http_client()
        resp = await client.get(
            DEEZER_SEARCH_URL,
            params=params,
            headers={"User-Agent": "FartSounds/1.0"},
        )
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
        # Medium cover for fast list loading
        cover_url = (
            album_obj.get("cover_medium")
            or album_obj.get("cover_big")
            or artist_obj.get("picture_medium")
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
                "popularity": int(item.get("rank") or 0),
            }
        )
    return results
