import asyncio

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.entities import Track, User, UserLibrary
from app.schemas.dto import SearchResponse, SearchResultItem
from app.services.genius_client import search_genius
from app.services.itunes_client import search_itunes
from app.services.track_matching import (
    compute_track_hash,
    dedupe_search_items,
    normalize_text,
)

router = APIRouter(prefix="/api/search", tags=["search"])


@router.get("", response_model=SearchResponse)
async def search_tracks(
    q: str = Query(min_length=1, max_length=120),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    query = q.strip()
    if not query:
        return SearchResponse(query="", items=[])

    # Query iTunes (primary) and Genius (secondary/enrichment) concurrently
    itunes_items, genius_items = await asyncio.gather(
        search_itunes(query),
        search_genius(query),
    )

    # Enrich iTunes items with Genius metadata when matched
    genius_by_key = {
        (normalize_text(g["artist"]), normalize_text(g["title"])): g for g in genius_items
    }
    combined: list[dict] = []
    for item in itunes_items:
        key = (normalize_text(item["artist"]), normalize_text(item["title"]))
        match = genius_by_key.get(key)
        if match:
            item["genius_id"] = match.get("genius_id")
            if not item.get("cover_url") and match.get("cover_url"):
                item["cover_url"] = match["cover_url"]
        combined.append(item)

    # Append unique Genius-only hits
    combined.extend(genius_items)
    deduped = dedupe_search_items(combined)

    # Compute hashes and reconcile against DB
    hashes = []
    for item in deduped:
        h = compute_track_hash(item["artist"], item["title"], item.get("duration_sec", 0))
        item["track_hash"] = h
        hashes.append(h)

    existing_tracks: dict[str, Track] = {}
    if hashes:
        rows = (
            await db.execute(select(Track).where(Track.track_hash.in_(hashes)))
        ).scalars().all()
        for t in rows:
            existing_tracks[t.track_hash] = t

    # Also match by iTunes ID or exact normalized (artist, title) for tracks with duration=0
    itunes_ids = [i["itunes_id"] for i in deduped if i.get("itunes_id")]
    if itunes_ids:
        rows = (
            await db.execute(select(Track).where(Track.itunes_id.in_(itunes_ids)))
        ).scalars().all()
        for t in rows:
            if t.track_hash not in existing_tracks:
                existing_tracks[t.track_hash] = t

    by_itunes_id = {t.itunes_id: t for t in existing_tracks.values() if t.itunes_id}

    # Load user's library track IDs
    lib_ids = set(
        (
            await db.execute(
                select(UserLibrary.track_id).where(UserLibrary.user_id == current_user.id)
            )
        ).scalars().all()
    )

    output: list[SearchResultItem] = []
    for item in deduped[:25]:
        track = existing_tracks.get(item["track_hash"])
        if not track and item.get("itunes_id"):
            track = by_itunes_id.get(item["itunes_id"])

        if track and track.id in lib_ids:
            state = "in_library"
        elif track and track.status == "ready":
            state = "in_shared_catalog"
        else:
            state = "needs_fetch"

        output.append(
            SearchResultItem(
                title=item["title"],
                artist=item["artist"],
                album=item.get("album"),
                duration_sec=item.get("duration_sec", 0),
                cover_url=item.get("cover_url"),
                dominant_color=track.dominant_color if track else None,
                itunes_id=item.get("itunes_id"),
                genius_id=item.get("genius_id"),
                preview_url=item.get("preview_url"),
                track_hash=item["track_hash"],
                state=state,
                existing_track_id=track.id if track else None,
                stream_url=f"/api/stream/{track.id}" if track and track.status == "ready" else None,
            )
        )

    return SearchResponse(query=query, items=output)
