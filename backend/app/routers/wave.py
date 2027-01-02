import asyncio
from collections import Counter, OrderedDict
from datetime import datetime, timezone
import logging
import math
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


def _item_similarity(a: dict, b: dict) -> float:
    """Content/graph similarity used in MMR diversity re-ranking."""
    sim = 0.0
    if normalize_text(a["artist"]) == normalize_text(b["artist"]):
        sim += 0.85
    if a.get("album") and b.get("album") and normalize_text(a["album"]) == normalize_text(b["album"]):
        sim += 0.50
    if a.get("_seed") and b.get("_seed") and a["_seed"] == b["_seed"]:
        sim += 0.25
    return min(1.0, sim)


def _mmr_rerank(candidates: list[dict], top_n: int = 45, lam: float = 0.68) -> list[dict]:
    """Maximal Marginal Relevance (MMR): balances relevance against redundancy/clustering."""
    if not candidates:
        return []
    pool = list(candidates)
    selected: list[dict] = []

    # Start with highest relevance item
    pool.sort(key=lambda x: x.get("_rel", 0.0), reverse=True)
    selected.append(pool.pop(0))

    while pool and len(selected) < top_n:
        best_idx = 0
        best_mmr = -1e9
        for i, cand in enumerate(pool):
            max_sim = max(_item_similarity(cand, s) for s in selected)
            mmr = lam * cand.get("_rel", 0.0) - (1.0 - lam) * max_sim
            if mmr > best_mmr:
                best_mmr = mmr
                best_idx = i
        selected.append(pool.pop(best_idx))

    return selected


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

    now = datetime.now(timezone.utc)

    # 1. Inspect user's library with exponential recency decay taste weights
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
    duration_samples: list[int] = []

    for tr, ul in lib_rows:
        owned_keys.add((normalize_text(tr.artist), normalize_text(tr.title)))
        owned_hashes.add(tr.track_hash)
        if tr.duration_sec and tr.duration_sec > 30:
            duration_samples.append(tr.duration_sec)
        if tr.artist and tr.artist != "Unknown Artist":
            ref_dt = ul.last_played_at or ul.added_at
            if ref_dt is not None:
                if ref_dt.tzinfo is None:
                    ref_dt = ref_dt.replace(tzinfo=timezone.utc)
                age_days = max(0.0, (now - ref_dt).total_seconds() / 86400.0)
            else:
                age_days = 14.0
            decay = math.exp(-age_days / 30.0)
            base_w = 1.0 + (4.0 if ul.is_liked else 0.0) + min(ul.play_count, 5)
            w = base_w * (0.35 + 0.65 * decay)
            artist_weights[tr.artist] += w
            if ul.is_liked:
                liked_artists[tr.artist] += w

    pl_artist_map: dict[str, Counter[str]] = {}
    for pid, tr in pl_tracks_rows:
        if tr.artist and tr.artist != "Unknown Artist":
            pl_artist_map.setdefault(pid, Counter())[tr.artist] += 1
            artist_weights[tr.artist] += 2.5

    avg_duration = sum(duration_samples) / len(duration_samples) if duration_samples else 200.0

    # Choose seed artists according to mood
    if mood == "liked" and liked_artists:
        top_seeds = [a for a, _ in liked_artists.most_common(6)]
    elif artist_weights:
        top_seeds = [a for a, _ in artist_weights.most_common(6)]
    else:
        top_seeds = list(_DEFAULT_SEEDS)

    query_seeds = list(top_seeds)
    if refresh and len(query_seeds) > 1:
        random.shuffle(query_seeds)
    active_seeds = query_seeds[:4]

    max_seed_w = max((artist_weights.get(a, 1.0) for a in active_seeds), default=1.0)

    async def _safe_wave(artist: str, prefix: str) -> tuple[str, list[dict]]:
        try:
            res = await asyncio.wait_for(
                fetch_deezer_artist_wave(
                    artist,
                    reason_prefix=prefix,
                    include_related=(mood in ("all", "discover", "liked")),
                ),
                timeout=5.5,
            )
            return artist, res
        except Exception:
            return artist, []

    prefix = "Вайб любимых:" if mood == "liked" else "Открытие по" if mood == "discover" else "Похоже на"
    batches = await asyncio.gather(*[_safe_wave(a, prefix) for a in active_seeds])

    # Merge candidates and track collaborative consensus (# of distinct seeds recommending a track)
    by_key: dict[tuple[str, str], dict] = {}
    seed_norms = {normalize_text(s) for s in top_seeds}

    for seed_artist, batch in batches:
        seed_norm_w = artist_weights.get(seed_artist, 1.0) / max_seed_w
        for item in batch:
            key = (normalize_text(item["artist"]), normalize_text(item["title"]))
            if not key[0] or not key[1] or key in owned_keys:
                continue
            if not item.get("preview_url"):
                continue

            existing = by_key.get(key)
            if existing:
                existing["_hits"] += 1
                existing["_seed_w"] = max(existing["_seed_w"], seed_norm_w)
            else:
                copy_item = dict(item)
                copy_item["_seed"] = seed_artist
                copy_item["_hits"] = 1
                copy_item["_seed_w"] = seed_norm_w
                by_key[key] = copy_item

    # Compute popularity-smoothed relevance score for each candidate
    scored_candidates: list[dict] = []
    for item in by_key.values():
        pop = max(0, int(item.get("popularity") or 0))
        log_pop = math.log1p(pop) / math.log1p(1_000_000)
        consensus_bonus = min(0.5, (item["_hits"] - 1) * 0.25)
        dur = int(item.get("duration_sec") or 0)
        dur_affinity = math.exp(-abs(dur - avg_duration) / 140.0) if dur > 30 else 0.5

        rel = 0.42 * item["_seed_w"] + 0.30 * log_pop + 0.16 * dur_affinity + consensus_bonus

        if mood == "energy":
            punchy = 1.0 if 110 <= dur <= 240 else 0.55
            rel += 0.22 * punchy + 0.12 * log_pop
        elif mood == "chill":
            mellow = 1.0 if dur >= 200 else 0.5
            rel += 0.22 * mellow + 0.15 * (1.0 - log_pop * 0.5)
        elif mood == "discover":
            if normalize_text(item["artist"]) not in seed_norms:
                rel += 0.35
            rel += 0.1 * (1.0 - log_pop * 0.4)

        if refresh:
            rel += random.uniform(-0.18, 0.18)

        item["_rel"] = rel
        scored_candidates.append(item)

    # Apply MMR diversity re-ranking (Spotify-style no back-to-back artist fatigue)
    lam = 0.55 if mood == "discover" else 0.68
    candidates = _mmr_rerank(scored_candidates, top_n=45, lam=lam)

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
