import asyncio
import time

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.entities import Track, User, UserLibrary
from app.schemas.dto import SearchResponse, SearchResultItem
from app.services.deezer_client import search_deezer
from app.services.genius_client import search_genius
from app.services.itunes_client import search_itunes
from app.services.track_matching import compute_track_hash, normalize_text

router = APIRouter(prefix="/api/search", tags=["search"])

# Fast in-memory TTL cache for raw aggregated search results
_SEARCH_CACHE: dict[str, tuple[float, list[dict]]] = {}
_CACHE_TTL_SEC = 300.0
_CACHE_MAX_ENTRIES = 250


def _cache_get(key: str) -> list[dict] | None:
    entry = _SEARCH_CACHE.get(key)
    if not entry:
        return None
    ts, data = entry
    if time.monotonic() - ts > _CACHE_TTL_SEC:
        _SEARCH_CACHE.pop(key, None)
        return None
    return [dict(item) for item in data]


def _cache_set(key: str, data: list[dict]) -> None:
    if len(_SEARCH_CACHE) >= _CACHE_MAX_ENTRIES:
        oldest_key = min(_SEARCH_CACHE, key=lambda k: _SEARCH_CACHE[k][0])
        _SEARCH_CACHE.pop(oldest_key, None)
    _SEARCH_CACHE[key] = (time.monotonic(), [dict(item) for item in data])


def _relevance_score(query: str, item: dict) -> float:
    nq = normalize_text(query)
    nt = normalize_text(item.get("title", ""))
    na = normalize_text(item.get("artist", ""))
    combined = f"{na} {nt}".strip()
    if not nq:
        return 0.0

    score = 0.0
    # Exact / prefix matches on title and artist
    if nt == nq or na == nq:
        score += 100.0
    elif nt.startswith(nq) or na.startswith(nq):
        score += 65.0
    elif nq in nt:
        score += 45.0
    elif nq in na:
        score += 40.0
    elif nq in combined:
        score += 30.0

    # Token overlap
    q_tokens = [tok for tok in nq.split() if tok]
    if q_tokens:
        hits = sum(1 for tok in q_tokens if tok in combined)
        score += (hits / len(q_tokens)) * 35.0

    # Metadata completeness quality bonus
    if item.get("cover_url"):
        score += 8.0
    if item.get("duration_sec", 0) > 30:
        score += 6.0
    if item.get("album"):
        score += 5.0
    if item.get("preview_url"):
        score += 5.0
    if item.get("itunes_id"):
        score += 4.0
    if item.get("genius_id"):
        score += 3.0

    return score


def _merge_and_rank(
    query: str,
    itunes_items: list[dict],
    deezer_items: list[dict],
    genius_items: list[dict],
) -> list[dict]:
    merged_map: dict[tuple[str, str], dict] = {}

    def upsert(item: dict) -> None:
        na = normalize_text(item.get("artist", ""))
        nt = normalize_text(item.get("title", ""))
        if not na or not nt:
            return
        key = (na, nt)
        existing = merged_map.get(key)
        if not existing:
            merged_map[key] = dict(item)
            return
        # Enrich existing entry with any missing higher-quality fields
        for field in ("album", "cover_url", "itunes_id", "genius_id", "preview_url"):
            if not existing.get(field) and item.get(field):
                existing[field] = item[field]
        if (existing.get("duration_sec") or 0) <= 0 and (item.get("duration_sec") or 0) > 0:
            existing["duration_sec"] = item["duration_sec"]

    # Prefer iTunes (highest-res canonical album metadata), then Deezer, then Genius
    for item in itunes_items:
        upsert(item)
    for item in deezer_items:
        upsert(item)
    for item in genius_items:
        upsert(item)

    ranked = list(merged_map.values())
    ranked.sort(key=lambda it: _relevance_score(query, it), reverse=True)
    return ranked[:50]


@router.get("", response_model=SearchResponse)
async def search_tracks(
    q: str = Query(min_length=1, max_length=120),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    query = q.strip()
    if not query:
        return SearchResponse(query="", items=[])

    cache_key = normalize_text(query)
    deduped = _cache_get(cache_key) if cache_key else None

    if deduped is None:
        # Query iTunes (RU + US), Deezer (key-free), and Genius (if token set) concurrently
        itunes_items, deezer_items, genius_items = await asyncio.gather(
            search_itunes(query, limit=40),
            search_deezer(query, limit=40),
            search_genius(query, limit=15),
        )
        deduped = _merge_and_rank(query, itunes_items, deezer_items, genius_items)
        if cache_key and deduped:
            _cache_set(cache_key, deduped)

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
    for item in deduped:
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
