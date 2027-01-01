import html
import logging
import re
from typing import Optional

import httpx

from app.core.config import get_settings

logger = logging.getLogger(__name__)

GENIUS_API_BASE = "https://api.genius.com"


async def search_genius(query: str, limit: int = 8) -> list[dict]:
    settings = get_settings()
    token = settings.GENIUS_ACCESS_TOKEN.strip()
    if not token or not query or not query.strip():
        return []

    headers = {"Authorization": f"Bearer {token}"}
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                f"{GENIUS_API_BASE}/search",
                params={"q": query.strip()},
                headers=headers,
            )
            resp.raise_for_status()
            data = resp.json()
    except Exception as exc:
        logger.warning("Genius search failed: %s", exc)
        return []

    results: list[dict] = []
    for hit in (data.get("response", {}).get("hits") or [])[:limit]:
        song = hit.get("result") or {}
        if hit.get("type") != "song":
            continue
        title = (song.get("title") or "").strip()
        primary_artist = song.get("primary_artist") or {}
        artist = (primary_artist.get("name") or "").strip()
        if not title or not artist:
            continue
        cover_url = song.get("song_art_image_url") or song.get("header_image_thumbnail_url")
        results.append(
            {
                "title": title,
                "artist": artist,
                "album": None,
                "duration_sec": 0,
                "cover_url": cover_url,
                "itunes_id": None,
                "genius_id": str(song["id"]) if song.get("id") else None,
                "preview_url": None,
            }
        )
    return results


async def fetch_lyrics_for_track(
    artist: str, title: str, genius_id: Optional[str] = None
) -> Optional[str]:
    """Best-effort lyrics retrieval from Genius page metadata if GENIUS_ACCESS_TOKEN is set."""
    settings = get_settings()
    token = settings.GENIUS_ACCESS_TOKEN.strip()
    if not token:
        return None

    headers = {"Authorization": f"Bearer {token}"}
    song_url: Optional[str] = None

    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
            if genius_id:
                resp = await client.get(f"{GENIUS_API_BASE}/songs/{genius_id}", headers=headers)
                if resp.status_code == 200:
                    song_url = resp.json().get("response", {}).get("song", {}).get("url")
            if not song_url:
                resp = await client.get(
                    f"{GENIUS_API_BASE}/search",
                    params={"q": f"{artist} {title}"},
                    headers=headers,
                )
                if resp.status_code == 200:
                    hits = resp.json().get("response", {}).get("hits") or []
                    if hits:
                        song_url = hits[0].get("result", {}).get("url")

            if not song_url:
                return None

            page = await client.get(
                song_url,
                headers={"User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)"},
            )
            if page.status_code != 200:
                return None
            return _extract_lyrics_from_html(page.text)
    except Exception as exc:
        logger.debug("Lyrics fetch skipped: %s", exc)
        return None


def _extract_lyrics_from_html(raw_html: str) -> Optional[str]:
    blocks = re.findall(
        r'<div[^>]*data-lyrics-container="true"[^>]*>(.*?)</div>',
        raw_html,
        flags=re.DOTALL | re.IGNORECASE,
    )
    if not blocks:
        return None

    lines: list[str] = []
    for block in blocks:
        cleaned = re.sub(r"<br\s*/?>", "\n", block, flags=re.IGNORECASE)
        cleaned = re.sub(r"<[^>]+>", "", cleaned)
        cleaned = html.unescape(cleaned).strip()
        if cleaned:
            lines.append(cleaned)

    text = "\n\n".join(lines).strip()
    return text if text else None
