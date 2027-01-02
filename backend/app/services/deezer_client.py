import logging
from typing import Optional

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
                "deezer_id": int(item.get("id") or 0) or None,
                "album_id": int(album_obj.get("id") or 0) or None,
            }
        )
    return results


async def fetch_deezer_track_metadata(artist: str, title: str) -> Optional[dict]:
    """Fetch rich official track/album info (label, release_date, genres, bpm, isrc, contributors)."""
    q = f"{artist} {title}".strip()
    if not q:
        return None
    client = get_http_client()
    try:
        hits = await search_deezer(q, limit=3)
        if not hits:
            return None
        best = hits[0]
        track_id = best.get("deezer_id")
        album_id = best.get("album_id")

        track_data: dict = {}
        album_data: dict = {}

        if track_id:
            tr_resp = await client.get(
                f"https://api.deezer.com/track/{track_id}",
                headers={"User-Agent": "FartSounds/1.0"},
            )
            if tr_resp.status_code == 200:
                track_data = tr_resp.json() or {}
                if not album_id:
                    album_id = (track_data.get("album") or {}).get("id")

        if album_id:
            al_resp = await client.get(
                f"https://api.deezer.com/album/{album_id}",
                headers={"User-Agent": "FartSounds/1.0"},
            )
            if al_resp.status_code == 200:
                album_data = al_resp.json() or {}

        contributors = [
            f"{c.get('name')} ({c.get('role')})" if c.get("role") else str(c.get("name"))
            for c in (track_data.get("contributors") or [])
            if c.get("name")
        ]
        genres = [
            str(g.get("name"))
            for g in ((album_data.get("genres") or {}).get("data") or [])
            if g.get("name")
        ]

        return {
            "album": album_data.get("title") or best.get("album"),
            "release_date": track_data.get("release_date") or album_data.get("release_date"),
            "label": album_data.get("label") or None,
            "genres": genres,
            "bpm": int(round(float(track_data.get("bpm") or 0))),
            "isrc": track_data.get("isrc") or None,
            "upc": album_data.get("upc") or None,
            "track_number": int(track_data.get("track_position") or 0) or None,
            "total_tracks": int(album_data.get("nb_tracks") or 0) or None,
            "explicit_lyrics": bool(track_data.get("explicit_lyrics")),
            "record_type": album_data.get("record_type") or None,
            "contributors": contributors,
            "cover_url": (
                album_data.get("cover_big")
                or album_data.get("cover_medium")
                or best.get("cover_url")
            ),
        }
    except Exception as exc:
        logger.warning("Deezer track metadata fetch failed: %s", exc)
        return None
