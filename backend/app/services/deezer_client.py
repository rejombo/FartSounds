import logging
import re
from typing import Optional

from app.services.http_client import get_http_client

logger = logging.getLogger(__name__)

DEEZER_SEARCH_URL = "https://api.deezer.com/search"


def _clean_search_term(text: str) -> str:
    s = (text or "").replace("_", " ").strip()
    # Strip noise like (Official Video), [Lyrics], (feat. X), etc.
    s = re.sub(
        r"\s*[\(\[]\s*(?:feat|ft|featuring|official|audio|video|lyrics|lyric|mv|hq|hd|explicit|clean|prod\.?).*?[\)\]]",
        "",
        s,
        flags=re.IGNORECASE,
    )
    s = re.sub(r"\s+", " ", s).strip()
    return s or (text or "").strip()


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
                "source": "deezer",
            }
        )
    return results


async def fetch_deezer_track_metadata(artist: str, title: str) -> Optional[dict]:
    """Fetch rich official track/album info from Deezer with iTunes & Genius fallback for covers."""
    clean_artist = _clean_search_term(artist)
    clean_title = _clean_search_term(title)
    q = f"{clean_artist} {clean_title}".strip()
    if not q or clean_artist.lower() == "unknown artist":
        q = clean_title or f"{artist} {title}".strip()
    if not q:
        return None
    client = get_http_client()
    result: dict = {
        "album": None,
        "release_date": None,
        "label": None,
        "genres": [],
        "bpm": 0,
        "isrc": None,
        "upc": None,
        "track_number": None,
        "total_tracks": None,
        "explicit_lyrics": False,
        "record_type": None,
        "contributors": [],
        "cover_url": None,
    }
    try:
        hits = await search_deezer(q, limit=3)
        if not hits and clean_title and clean_title != q:
            hits = await search_deezer(clean_title, limit=3)
        if hits:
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

            result = {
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

    # Fallback 1: SoundCloud Search API (great for remixes, phonk, underground & crisp t500x500 covers)
    if not result.get("cover_url"):
        try:
            from app.services.soundcloud_client import search_soundcloud

            sc_hits = await search_soundcloud(q, limit=3)
            if sc_hits and sc_hits[0].get("cover_url"):
                result["cover_url"] = sc_hits[0]["cover_url"]
        except Exception:
            pass

    # Fallback 2: iTunes Search API (cover + album + release_date + genre)
    if not result.get("cover_url") or not result.get("album") or not result.get("release_date"):
        try:
            from app.services.itunes_client import search_itunes

            it_hits = await search_itunes(q, limit=3)
            if it_hits:
                it = it_hits[0]
                if not result.get("cover_url") and it.get("cover_url"):
                    result["cover_url"] = it["cover_url"]
                if not result.get("album") and it.get("album"):
                    result["album"] = it["album"]
        except Exception:
            pass

    # Fallback 2: Genius API (cover art if still missing)
    if not result.get("cover_url"):
        try:
            from app.services.genius_client import search_genius

            g_hits = await search_genius(q, limit=2)
            if g_hits and g_hits[0].get("cover_url"):
                result["cover_url"] = g_hits[0]["cover_url"]
        except Exception:
            pass

    has_any = any(
        [
            result.get("cover_url"),
            result.get("album"),
            result.get("label"),
            result.get("release_date"),
            result.get("bpm"),
        ]
    )
    return result if has_any else None


def _serialize_deezer_track(item: dict, reason: Optional[str] = None) -> Optional[dict]:
    title = (item.get("title") or "").strip()
    artist_obj = item.get("artist") or {}
    artist = (artist_obj.get("name") or "").strip()
    if not title or not artist:
        return None
    album_obj = item.get("album") or {}
    cover_url = (
        album_obj.get("cover_medium")
        or album_obj.get("cover_big")
        or artist_obj.get("picture_medium")
    )
    return {
        "title": title,
        "artist": artist,
        "album": (album_obj.get("title") or "").strip() or None,
        "duration_sec": int(item.get("duration") or 0),
        "cover_url": cover_url,
        "preview_url": item.get("preview") or None,
        "popularity": int(item.get("rank") or 0),
        "deezer_id": int(item.get("id") or 0) or None,
        "reason": reason,
    }


async def fetch_deezer_artist_wave(
    artist_name: str, reason_prefix: str = "Похоже на", include_related: bool = True
) -> list[dict]:
    """Uses Deezer's collaborative artist radio & related-artist graph for recommendations."""
    q = (artist_name or "").strip()
    if not q:
        return []
    client = get_http_client()
    headers = {"User-Agent": "FartSounds/1.0"}
    try:
        aresp = await client.get(
            "https://api.deezer.com/search/artist",
            params={"q": q, "limit": 1},
            headers=headers,
        )
        if aresp.status_code != 200:
            return []
        artists = (aresp.json() or {}).get("data") or []
        if not artists:
            return []
        artist_id = artists[0].get("id")
        canonical_name = (artists[0].get("name") or q).strip()
        if not artist_id:
            return []

        items: list[dict] = []

        # 1. Artist Radio (collaborative mix around this artist)
        rresp = await client.get(
            f"https://api.deezer.com/artist/{artist_id}/radio",
            params={"limit": 20},
            headers=headers,
        )
        if rresp.status_code == 200:
            for raw in (rresp.json() or {}).get("data") or []:
                parsed = _serialize_deezer_track(raw, reason=f"{reason_prefix} {canonical_name}")
                if parsed:
                    items.append(parsed)

        # 2. Related Artists -> Top Tracks (discovers genuinely similar artists)
        if include_related:
            rel_resp = await client.get(
                f"https://api.deezer.com/artist/{artist_id}/related",
                params={"limit": 5},
                headers=headers,
            )
            if rel_resp.status_code == 200:
                related = (rel_resp.json() or {}).get("data") or []
                for rel in related[:3]:
                    rid = rel.get("id")
                    rname = (rel.get("name") or "").strip()
                    if not rid:
                        continue
                    top_resp = await client.get(
                        f"https://api.deezer.com/artist/{rid}/top",
                        params={"limit": 5},
                        headers=headers,
                    )
                    if top_resp.status_code == 200:
                        for raw in (top_resp.json() or {}).get("data") or []:
                            parsed = _serialize_deezer_track(
                                raw, reason=f"{reason_prefix} {canonical_name}"
                            )
                            if parsed:
                                items.append(parsed)

        return items
    except Exception as exc:
        logger.warning("Deezer artist wave failed for %r: %s", artist_name, exc)
        return []
