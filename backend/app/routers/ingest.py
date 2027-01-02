import asyncio
import hmac
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.models.entities import Track, User, UserLibrary
from app.services.deezer_client import fetch_deezer_track_metadata
from app.services.storage import storage_service
from app.services.track_matching import compute_track_hash

router = APIRouter(prefix="/api/ingest", tags=["ingest"])

AUDIO_EXTS = {".mp3", ".m4a", ".aac", ".ogg", ".opus", ".flac", ".wav", ".mp4"}


def _verify_ingest_secret(authorization: Optional[str]) -> None:
    expected = get_settings().APP_INGEST_SECRET.strip()
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE,
            detail="APP_INGEST_SECRET is not configured on the server",
        )
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing Bearer token")
    token = authorization[7:].strip()
    if not hmac.compare_digest(token, expected):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid ingest token")


def _safe_ext(file_name: Optional[str], mime_type: Optional[str]) -> str:
    if file_name:
        ext = Path(file_name).suffix.lower()
        if ext in AUDIO_EXTS:
            return ext
    mime = (mime_type or "").lower()
    if "mpeg" in mime or "mp3" in mime:
        return ".mp3"
    if "ogg" in mime or "opus" in mime:
        return ".ogg"
    if "flac" in mime:
        return ".flac"
    if "wav" in mime:
        return ".wav"
    return ".m4a"


@router.post("")
async def ingest_track(
    request: Request,
    authorization: Optional[str] = Header(default=None),
    db: AsyncSession = Depends(get_db),
):
    """Receives a downloaded or forwarded track from the Telegram bot.

    Accepts either multipart/form-data (with uploaded audio file) or application/json
    (with telegram_file_id). Immediately marks the track ready with zero metadata delay.
    """
    _verify_ingest_secret(authorization)

    ctype = (request.headers.get("content-type") or "").lower()
    upload_file = None

    if "multipart/form-data" in ctype:
        form = await request.form()
        title = str(form.get("title") or "Untitled Track").strip()[:255]
        artist = str(form.get("artist") or "Unknown Artist").strip()[:255]
        duration_sec = int(form.get("duration_sec") or 0)
        telegram_chat_id = str(form.get("telegram_chat_id") or "").strip() or None
        telegram_file_id = str(form.get("telegram_file_id") or "").strip() or None
        msg_raw = form.get("telegram_message_id")
        telegram_message_id = int(msg_raw) if msg_raw not in (None, "") else None
        size_raw = form.get("file_size")
        file_size = int(size_raw) if size_raw not in (None, "") else None
        file_name = str(form.get("file_name") or "").strip() or None
        mime_type = str(form.get("mime_type") or "").strip() or None
        candidate = form.get("file")
        if candidate is not None and hasattr(candidate, "read"):
            upload_file = candidate
            if not file_name:
                file_name = getattr(candidate, "filename", None)
            if not mime_type:
                mime_type = getattr(candidate, "content_type", None)
    else:
        body = await request.json()
        title = str(body.get("title") or "Untitled Track").strip()[:255]
        artist = str(body.get("artist") or "Unknown Artist").strip()[:255]
        duration_sec = int(body.get("duration_sec") or 0)
        telegram_chat_id = str(body.get("telegram_chat_id") or "").strip() or None
        telegram_file_id = str(body.get("telegram_file_id") or "").strip() or None
        telegram_message_id = (
            int(body["telegram_message_id"]) if body.get("telegram_message_id") is not None else None
        )
        file_size = int(body["file_size"]) if body.get("file_size") else None
        file_name = str(body.get("file_name") or "").strip() or None
        mime_type = str(body.get("mime_type") or "").strip() or None

    if not upload_file and not telegram_file_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Either audio file or telegram_file_id is required",
        )

    ext = _safe_ext(file_name, mime_type)
    track_hash = compute_track_hash(artist, title, duration_sec)

    track: Optional[Track] = None
    if telegram_file_id:
        track = (
            await db.execute(select(Track).where(Track.telegram_file_id == telegram_file_id))
        ).scalar_one_or_none()
    if not track:
        track = (
            await db.execute(select(Track).where(Track.track_hash == track_hash))
        ).scalar_one_or_none()

    # Best-effort authoritative metadata + high-res cover enrichment from Deezer API
    enriched_album: Optional[str] = None
    enriched_cover: Optional[str] = None
    try:
        meta = await asyncio.wait_for(
            fetch_deezer_track_metadata(artist, title), timeout=4.5
        )
        if meta:
            enriched_album = meta.get("album")
            enriched_cover = meta.get("cover_url")
    except Exception:
        pass

    if not track:
        track = Track(
            track_hash=track_hash,
            title=title,
            artist=artist,
            album=enriched_album,
            cover_url=enriched_cover,
            duration_sec=duration_sec,
            file_size=file_size,
            telegram_file_id=telegram_file_id,
            telegram_chat_id=telegram_chat_id,
            telegram_message_id=telegram_message_id,
            status="ready",
        )
        db.add(track)
        await db.flush()
    else:
        if enriched_album and not track.album:
            track.album = enriched_album
        if enriched_cover:
            track.cover_url = enriched_cover
        if telegram_file_id and not track.telegram_file_id:
            track.telegram_file_id = telegram_file_id
        if telegram_chat_id and not track.telegram_chat_id:
            track.telegram_chat_id = telegram_chat_id
        if telegram_message_id is not None and not track.telegram_message_id:
            track.telegram_message_id = telegram_message_id
        track.status = "ready"

    filename = f"{track.id}{ext}"
    track.audio_path = filename

    if upload_file is not None:
        dest = storage_service.get_audio_abs_path(filename)
        tmp = dest.with_suffix(dest.suffix + ".tmp")
        total = 0
        with open(tmp, "wb") as out:
            while True:
                chunk = await upload_file.read(256 * 1024)
                if not chunk:
                    break
                out.write(chunk)
                total += len(chunk)
        if total > 0:
            tmp.replace(dest)
            track.file_size = total
            if storage_service.is_r2_enabled():
                r2_key = storage_service.build_r2_track_key(track.id, ext=ext)
                await asyncio.to_thread(storage_service.upload_to_r2, dest, r2_key, False)
            else:
                await asyncio.to_thread(storage_service.enforce_local_lru)
        else:
            tmp.unlink(missing_ok=True)

    # Link to the matching user by telegram_chat_id (fallback: attach to all existing users)
    target_users: list[User] = []
    if telegram_chat_id:
        u = (
            await db.execute(select(User).where(User.telegram_chat_id == telegram_chat_id))
        ).scalar_one_or_none()
        if u:
            target_users = [u]
    if not target_users:
        target_users = list((await db.execute(select(User))).scalars().all())

    for u in target_users:
        lib = (
            await db.execute(
                select(UserLibrary).where(
                    UserLibrary.user_id == u.id,
                    UserLibrary.track_id == track.id,
                )
            )
        ).scalar_one_or_none()
        if not lib:
            db.add(UserLibrary(user_id=u.id, track_id=track.id))

    await db.commit()
    return {
        "ok": True,
        "track_id": track.id,
        "title": track.title,
        "artist": track.artist,
        "status": track.status,
        "linked_users": len(target_users),
        "stream_url": f"/api/stream/{track.id}",
    }
