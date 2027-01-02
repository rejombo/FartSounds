from datetime import datetime, timezone
import html
from typing import Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import desc, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.entities import Track, TrackJob, User, UserLibrary
from app.schemas.dto import (
    AddTrackRequest,
    AddTrackResponse,
    TrackJobOut,
    TrackLyricsOut,
    TrackMetadataOut,
    TrackOut,
)
from app.services import telegram_service
from app.services.deezer_client import fetch_deezer_track_metadata
from app.services.genius_client import fetch_lyrics_for_track
from app.services.lrclib_client import fetch_lyrics_with_sync_lrclib
from app.services.track_matching import compute_track_hash

router = APIRouter(prefix="/api/tracks", tags=["tracks"])


def serialize_track(track: Track, lib: Optional[UserLibrary] = None) -> TrackOut:
    return TrackOut(
        id=track.id,
        track_hash=track.track_hash,
        title=track.title,
        artist=track.artist,
        album=track.album,
        duration_sec=track.duration_sec,
        cover_url=track.cover_url,
        dominant_color=track.dominant_color,
        status=track.status,
        has_lyrics=bool(track.lyrics_text),
        is_liked=lib.is_liked if lib else False,
        play_count=lib.play_count if lib else 0,
        last_played_at=lib.last_played_at if lib else None,
        added_at=lib.added_at if lib else None,
        in_library=lib is not None,
        stream_url=f"/api/stream/{track.id}" if track.status == "ready" else None,
    )


def _serialize_job(job: TrackJob, track: Optional[Track] = None) -> TrackJobOut:
    return TrackJobOut(
        id=job.id,
        track_id=job.track_id,
        status=job.status,
        progress_pct=job.progress_pct,
        error_message=job.error_message,
        title=track.title if track else None,
        artist=track.artist if track else None,
        cover_url=track.cover_url if track else None,
        created_at=job.created_at,
        updated_at=job.updated_at,
    )


@router.get("/library", response_model=list[TrackOut])
async def get_library(
    filter: Literal["all", "liked", "recent"] = Query(default="all"),
    q: Optional[str] = Query(default=None, max_length=100),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(Track, UserLibrary)
        .join(UserLibrary, UserLibrary.track_id == Track.id)
        .where(UserLibrary.user_id == current_user.id)
    )

    if filter == "liked":
        stmt = stmt.where(UserLibrary.is_liked.is_(True))
    elif filter == "recent":
        stmt = stmt.where(UserLibrary.last_played_at.is_not(None)).order_by(
            desc(UserLibrary.last_played_at)
        )

    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Track.title.ilike(pattern),
                Track.artist.ilike(pattern),
                Track.album.ilike(pattern),
            )
        )

    if filter != "recent":
        stmt = stmt.order_by(desc(UserLibrary.added_at))

    rows = (await db.execute(stmt)).all()
    return [serialize_track(track, lib) for track, lib in rows]


@router.get("/shared", response_model=list[TrackOut])
async def get_shared_catalog(
    q: Optional[str] = Query(default=None, max_length=100),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(Track).where(Track.status == "ready")
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Track.title.ilike(pattern),
                Track.artist.ilike(pattern),
                Track.album.ilike(pattern),
            )
        )
    stmt = stmt.order_by(desc(Track.created_at)).limit(200)
    tracks = (await db.execute(stmt)).scalars().all()

    lib_rows = (
        await db.execute(
            select(UserLibrary).where(UserLibrary.user_id == current_user.id)
        )
    ).scalars().all()
    lib_map = {l.track_id: l for l in lib_rows}

    return [serialize_track(t, lib_map.get(t.id)) for t in tracks]


@router.get("/jobs", response_model=list[TrackJobOut])
async def list_my_jobs(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    # Clean up any legacy stuck background jobs from the removed downloader worker
    stale = (
        await db.execute(
            select(TrackJob).where(
                TrackJob.user_id == current_user.id,
                TrackJob.status.in_(["queued", "matching", "processing"]),
            )
        )
    ).scalars().all()
    if stale:
        for job in stale:
            await db.delete(job)
        await db.commit()
    return []


@router.post("/add", response_model=AddTrackResponse)
async def add_track(
    payload: AddTrackRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    track: Optional[Track] = None
    if payload.existing_track_id:
        track = (
            await db.execute(select(Track).where(Track.id == payload.existing_track_id))
        ).scalar_one_or_none()

    track_hash = compute_track_hash(payload.artist, payload.title, payload.duration_sec)
    if not track:
        track = (
            await db.execute(select(Track).where(Track.track_hash == track_hash))
        ).scalar_one_or_none()
    if not track and payload.itunes_id:
        track = (
            await db.execute(select(Track).where(Track.itunes_id == payload.itunes_id))
        ).scalar_one_or_none()

    created_new = False
    if not track:
        track = Track(
            track_hash=track_hash,
            title=payload.title.strip(),
            artist=payload.artist.strip(),
            album=payload.album.strip() if payload.album else None,
            duration_sec=payload.duration_sec,
            cover_url=payload.cover_url,
            dominant_color=payload.dominant_color,
            itunes_id=payload.itunes_id,
            genius_id=payload.genius_id,
            status="queued",
        )
        db.add(track)
        await db.flush()
        created_new = True

    # Ensure link in current user's library
    lib = (
        await db.execute(
            select(UserLibrary).where(
                UserLibrary.user_id == current_user.id,
                UserLibrary.track_id == track.id,
            )
        )
    ).scalar_one_or_none()
    if not lib:
        lib = UserLibrary(user_id=current_user.id, track_id=track.id)
        db.add(lib)

    # If already ready in shared catalog — instant add without reprocessing
    if track.status == "ready" and not created_new:
        await db.commit()
        await db.refresh(track)
        await db.refresh(lib)
        # Instantly forward to user's Telegram DM if linked and backed up in Telegram
        if current_user.telegram_chat_id and track.telegram_file_id:
            background_tasks.add_task(
                telegram_service.resend_audio_by_file_id,
                current_user.telegram_chat_id,
                track.telegram_file_id,
                track.title,
                track.artist,
                track.duration_sec,
            )
        return AddTrackResponse(state="added", track=serialize_track(track, lib))

    # Avoid duplicate active jobs for this track/user
    active_job = (
        await db.execute(
            select(TrackJob).where(
                TrackJob.user_id == current_user.id,
                TrackJob.track_id == track.id,
                TrackJob.status.in_(["queued", "matching", "processing"]),
            )
        )
    ).scalar_one_or_none()

    if active_job:
        await db.commit()
        return AddTrackResponse(
            state="processing",
            track=serialize_track(track, lib),
            job=_serialize_job(active_job, track),
        )

    if not current_user.telegram_chat_id:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Сначала привяжи Telegram в разделе «Профиль», чтобы переносить треки через бота",
        )

    track.status = "queued"
    job = TrackJob(
        user_id=current_user.id,
        track_id=track.id,
        status="queued",
        progress_pct=5,
    )
    db.add(job)
    await db.commit()
    await db.refresh(track)
    await db.refresh(lib)
    await db.refresh(job)

    inline_query = f"@DeezerMusicBot {track.artist} {track.title}".strip()
    msg_text = (
        "Скопируй, выбери трек и отправь мне:\n"
        f"<code>{html.escape(inline_query)}</code>"
    )
    background_tasks.add_task(
        telegram_service.send_text_message,
        current_user.telegram_chat_id,
        msg_text,
        None,
        "HTML",
    )

    return AddTrackResponse(
        state="processing",
        track=serialize_track(track, lib),
        job=_serialize_job(job, track),
    )


@router.get("/{track_id}", response_model=TrackOut)
async def get_track(
    track_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    track = (await db.execute(select(Track).where(Track.id == track_id))).scalar_one_or_none()
    if not track:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Трек не найден")
    lib = (
        await db.execute(
            select(UserLibrary).where(
                UserLibrary.user_id == current_user.id,
                UserLibrary.track_id == track_id,
            )
        )
    ).scalar_one_or_none()
    return serialize_track(track, lib)


@router.delete("/{track_id}/library", status_code=status.HTTP_204_NO_CONTENT)
async def remove_from_library(
    track_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Deletes ONLY the current user's UserLibrary entry. Never touches the file or other users."""
    lib = (
        await db.execute(
            select(UserLibrary).where(
                UserLibrary.user_id == current_user.id,
                UserLibrary.track_id == track_id,
            )
        )
    ).scalar_one_or_none()
    if lib:
        await db.delete(lib)
    # Also clear any stale TrackJob entries for this user & track
    jobs = (
        await db.execute(
            select(TrackJob).where(
                TrackJob.user_id == current_user.id,
                TrackJob.track_id == track_id,
            )
        )
    ).scalars().all()
    for j in jobs:
        await db.delete(j)
    await db.commit()


@router.post("/{track_id}/like", response_model=TrackOut)
async def toggle_like(
    track_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    track = (await db.execute(select(Track).where(Track.id == track_id))).scalar_one_or_none()
    if not track:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Трек не найден")

    lib = (
        await db.execute(
            select(UserLibrary).where(
                UserLibrary.user_id == current_user.id,
                UserLibrary.track_id == track_id,
            )
        )
    ).scalar_one_or_none()
    if not lib:
        lib = UserLibrary(user_id=current_user.id, track_id=track_id, is_liked=True)
        db.add(lib)
    else:
        lib.is_liked = not lib.is_liked

    await db.commit()
    await db.refresh(lib)
    return serialize_track(track, lib)


@router.post("/{track_id}/play", status_code=status.HTTP_204_NO_CONTENT)
async def record_play(
    track_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    track = (await db.execute(select(Track).where(Track.id == track_id))).scalar_one_or_none()
    if not track:
        return
    lib = (
        await db.execute(
            select(UserLibrary).where(
                UserLibrary.user_id == current_user.id,
                UserLibrary.track_id == track_id,
            )
        )
    ).scalar_one_or_none()
    now = datetime.now(timezone.utc)
    if lib:
        lib.play_count += 1
        lib.last_played_at = now
        await db.commit()


@router.get("/{track_id}/lyrics", response_model=TrackLyricsOut)
async def get_lyrics(
    track_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    track = (await db.execute(select(Track).where(Track.id == track_id))).scalar_one_or_none()
    if not track:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Трек не найден")

    plain, synced = await fetch_lyrics_with_sync_lrclib(
        track.artist, track.title, track.duration_sec
    )
    if not plain and not track.lyrics_text:
        plain = await fetch_lyrics_for_track(track.artist, track.title, track.genius_id)

    if plain and not track.lyrics_text:
        track.lyrics_text = plain
        await db.commit()

    return TrackLyricsOut(
        track_id=track.id,
        title=track.title,
        artist=track.artist,
        lyrics_text=track.lyrics_text or plain,
        synced_lyrics=synced,
    )


@router.get("/{track_id}/metadata", response_model=TrackMetadataOut)
async def get_track_metadata(
    track_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    track = (await db.execute(select(Track).where(Track.id == track_id))).scalar_one_or_none()
    if not track:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Трек не найден")

    meta = await fetch_deezer_track_metadata(track.artist, track.title)
    if not meta:
        return TrackMetadataOut(
            track_id=track.id,
            album=track.album,
            cover_url=track.cover_url,
        )

    # Persist album/cover if missing on the Track row
    changed = False
    if not track.album and meta.get("album"):
        track.album = meta["album"]
        changed = True
    if not track.cover_url and meta.get("cover_url"):
        track.cover_url = meta["cover_url"]
        changed = True
    if changed:
        await db.commit()

    return TrackMetadataOut(track_id=track.id, **meta)
