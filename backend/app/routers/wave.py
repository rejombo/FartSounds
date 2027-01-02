import asyncio
from collections import Counter, OrderedDict
import logging
import random
import time
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.entities import Playlist, PlaylistTrack, Track, User, UserLibrary
from app.services.deezer_client import fetch_deezer_artist_wave
from app.services.track_matching import compute_track_hash, normalize_text

router = APIRouter(prefix="/api/wave", tags=["wave"])
logger = logging.getLogger("fartsounds.wave")

WaveMood = Literal["all", "liked", "discover", "energy", "chill"]

_WAVE_CACHE: OrderedDict[tuple[str, str], tuple[float, dict]] = OrderedDict()
_WAVE_TTL_SEC = 180.0
_DEFAULT_SEEDS = ["Twenty One Pilots", "Yung Lean", "Mac DeMarco", "Tame Impala", "The Weeknd"]


class WaveMixCard(BaseModel):
    id: str
    title: str
    subtitle: str
    seed_artist: str
    cover_url: Optional[str] = None
    mood: str = "all"


class WaveTrackItem(BaseModel):
    title: str
    artist: str
    album: Optional[str] = None
    duration_sec: int = 0
    cover_url: Optional[str] = None
    preview_url: Optional[str] = None
    track_hash: str
    reason: Optional[str] = None
    state: Literal["in_library", "in_shared_catalog", "needs_fetch"] = "needs_fetch"
    existing_track_id: Optional[str] = None
    stream_url: Optional[str] = None


class WaveResponse(BaseModel):
    mood: str
    seed_summary: str
    seed_artists: list[str]
    mixes: list[WaveMixCard]
    items: list[WaveTrackItem]


@router.get("", response_model=WaveResponse)
async def get_my_wave(
    mood: WaveMood = Query(default="all"),
    refresh: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    cache_key = (current_user.id, mood)
    if not refresh and cache_key in _WAVE_CACHE:
        ts, payload = _WAVE_CACHE[cache_key]
        if time.monotonic() - ts < _WAVE_TTL_SEC:
            _WAVE_CACHE.move_to_end(cache_key)
            return WaveResponse(**payload)

    # 1. Inspect user's library (ready tracks, likes, play counts)
    lib_rows = (
        await db.execute(
            select(Track, UserLibrary)
            .join(UserLibrary, UserLibrary.track_id == Track.id)
            .where(UserLibrary.user_id == current_user.id, Track.status == "ready")
            .order_by(desc(UserLibrary.is_liked), desc(UserLibrary.play_count), desc(UserLibrary.added_at))
        )
    ).all()

    # 2. Inspect user's playlists and their tracks
    pl_rows = (
        await db.execute(
            select(Playlist).where(Playlist.user_id == current_user.id).order_by(desc(Playlist.updated_at))
        )
    ).scalars().all()

    pl_tracks_rows = (
        await db.execute(
            select(PlaylistTrack.playlist_id, Track)
            .join(Track, Track.id == PlaylistTrack.track_id)
            .join(Playlist, Playlist.id == PlaylistTrack.playlist_id)
            .where(Playlist.user_id == current_user.id, Track.status == "ready")
        )
    ).all()

    owned_keys: set[tuple[str, str]] = set()
    owned_hashes: set[str] = set()
    artist_weights: Counter[str] = Counter()
    liked_artists: Counter[str] = Counter()

    for tr, ul in lib_rows:
        owned_keys.add((normalize_text(tr.artist), normalize_text(tr.title)))
        owned_hashes.add(tr.track_hash)
        if tr.artist and tr.artist != "Unknown Artist":
            weight = 1 + (4 if ul.is_liked else 0) + min(ul.play_count, 5)
            artist_weights[tr.artist] += weight
            if ul.is_liked:
                liked_artists[tr.artist] += weight

    pl_artist_map: dict[str, Counter[str]] = {}
    for pid, tr in pl_tracks_rows:
        if tr.artist and tr.artist != "Unknown Artist":
            pl_artist_map.setdefault(pid, Counter())[tr.artist] += 1
            artist_weights[tr.artist] += 2

    # Choose seed artists according to mood
    if mood == "liked" and liked_artists:
        top_seeds = [a for a, _ in liked_artists.most_common(6)]
    elif artist_weights:
        top_seeds = [a for a, _ in artist_weights.most_common(6)]
    else:
        top_seeds = list(_DEFAULT_SEEDS)

    # Shuffle slightly when refresh=1 so repeated taps feel alive
    query_seeds = list(top_seeds)
    if refresh and len(query_seeds) > 1:
        random.shuffle(query_seeds)
    active_seeds = query_seeds[:4]

    async def _safe_wave(artist: str, prefix: str) -> list[dict]:
        try:
            return await asyncio.wait_for(
                fetch_deezer_artist_wave(
                    artist,
                    reason_prefix=prefix,
                    include_related=(mood in ("all", "discover", "liked")),
                ),
                timeout=5.5,
            )
        except Exception:
            return []

    prefix = "Вайб любимых:" if mood == "liked" else "Открытие по" if mood == "discover" else "Похоже на"
    batches = await asyncio.gather(*[_safe_wave(a, prefix) for a in active_seeds])

    # Deduplicate and exclude tracks already in user's library
    seen_keys: set[tuple[str, str]] = set()
    candidates: list[dict] = []
    for batch in batches:
        for item in batch:
            key = (normalize_text(item["artist"]), normalize_text(item["title"]))
            if not key[0] or not key[1]:
                continue
            if key in owned_keys or key in seen_keys:
                continue
            # Prefer tracks with playable 30s previews
            if not item.get("preview_url"):
                continue
            seen_keys.add(key)
            candidates.append(item)

    # Mood-based ranking adjustments
    if mood == "energy":
        candidates.sort(key=lambda x: x.get("popularity", 0), reverse=True)
    elif mood == "chill":
        candidates.sort(key=lambda x: (x.get("duration_sec", 0), -x.get("popularity", 0)), reverse=True)
    elif mood == "discover":
        seed_norms = {normalize_text(s) for s in top_seeds}
        candidates.sort(
            key=lambda x: (0 if normalize_text(x["artist"]) in seed_norms else 1, x.get("popularity", 0)),
            reverse=True,
        )
    else:
        # Interleave across seeds + slight randomness on refresh
        if refresh:
            random.shuffle(candidates)
        else:
            candidates.sort(key=lambda x: x.get("popularity", 0), reverse=True)

    candidates = candidates[:45]

    # Reconcile against shared ready catalog
    hashes = [compute_track_hash(i["artist"], i["title"], i.get("duration_sec", 0)) for i in candidates]
    shared_map: dict[str, Track] = {}
    if hashes:
        shared_rows = (
            await db.execute(select(Track).where(Track.track_hash.in_(hashes), Track.status == "ready"))
        ).scalars().all()
        for t in shared_rows:
            shared_map[t.track_hash] = t

    items: list[WaveTrackItem] = []
    for i, h in zip(candidates, hashes):
        existing = shared_map.get(h)
        if h in owned_hashes:
            state = "in_library"
        elif existing:
            state = "in_shared_catalog"
        else:
            state = "needs_fetch"

        items.append(
            WaveTrackItem(
                title=i["title"],
                artist=i["artist"],
                album=i.get("album"),
                duration_sec=i.get("duration_sec", 0),
                cover_url=i.get("cover_url"),
                preview_url=i.get("preview_url"),
                track_hash=h,
                reason=i.get("reason"),
                state=state,
                existing_track_id=existing.id if existing else None,
                stream_url=f"/api/stream/{existing.id}" if existing else None,
            )
        )

    # Build Spotify-style personalized Mix Cards (from playlists + top artists)
    mixes: list[WaveMixCard] = []
    for pl in pl_rows[:2]:
        pl_top = pl_artist_map.get(pl.id)
        seed_a = pl_top.most_common(1)[0][0] if pl_top else (active_seeds[0] if active_seeds else "Mix")
        cover = next((it.cover_url for it in items if it.cover_url), None)
        mixes.append(
            WaveMixCard(
                id=f"pl-{pl.id}",
                title=f"По плейлисту «{pl.name}»",
                subtitle=f"В духе {seed_a}",
                seed_artist=seed_a,
                cover_url=cover,
                mood="all",
            )
        )

    for idx, seed in enumerate(active_seeds[:3]):
        cover = next(
            (it.cover_url for it in items if it.reason and seed.lower() in it.reason.lower() and it.cover_url),
            next((it.cover_url for it in items if it.cover_url), None),
        )
        mixes.append(
            WaveMixCard(
                id=f"artist-{idx}",
                title=f"Волна: {seed}",
                subtitle="Похожие исполнители и радио",
                seed_artist=seed,
                cover_url=cover,
                mood="discover" if idx % 2 == 1 else "all",
            )
        )

    if artist_weights:
        pl_part = f"{len(pl_rows)} плейл. · " if pl_rows else ""
        seed_summary = f"{pl_part}На основе {', '.join(active_seeds[:3])}"
    else:
        seed_summary = "Стартовая волна · добавьте треки для точного вкуса"

    result = WaveResponse(
        mood=mood,
        seed_summary=seed_summary,
        seed_artists=active_seeds,
        mixes=mixes[:5],
        items=items,
    )

    _WAVE_CACHE[cache_key] = (time.monotonic(), result.model_dump())
    while len(_WAVE_CACHE) > 100:
        _WAVE_CACHE.popitem(last=False)

    return result
