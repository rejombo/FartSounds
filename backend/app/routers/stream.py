import asyncio
import logging
import mimetypes
import re
import time
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response, status
from fastapi.responses import RedirectResponse, StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user, get_current_user_for_stream
from app.models.entities import Track, User
from app.services import telegram_service
from app.services.http_client import get_http_client
from app.services.storage import storage_service

router = APIRouter(prefix="/api/stream", tags=["stream"])
logger = logging.getLogger("fartsounds.perf")

RANGE_HEADER_RE = re.compile(r"bytes=(\d*)-(\d*)")
CHUNK_SIZE = 256 * 1024  # 256 KB chunks for instant iOS seeking

# Request coalescing: ensures at most ONE concurrent download/restore per track_id
_INFLIGHT_LOCKS: dict[str, asyncio.Lock] = {}


def _get_track_lock(track_id: str) -> asyncio.Lock:
    lock = _INFLIGHT_LOCKS.get(track_id)
    if lock is None:
        lock = asyncio.Lock()
        _INFLIGHT_LOCKS[track_id] = lock
    return lock


def _guess_media_type(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in (".m4a", ".mp4"):
        return "audio/mp4"
    if ext == ".mp3":
        return "audio/mpeg"
    if ext == ".ogg":
        return "audio/ogg"
    if ext == ".wav":
        return "audio/wav"
    guessed, _ = mimetypes.guess_type(str(path))
    return guessed or "application/octet-stream"


def _file_range_generator(path: Path, start: int, end: int):
    bytes_left = end - start + 1
    with open(path, "rb") as f:
        f.seek(start)
        while bytes_left > 0:
            chunk = f.read(min(CHUNK_SIZE, bytes_left))
            if not chunk:
                break
            bytes_left -= len(chunk)
            yield chunk


async def _get_telegram_download_url(file_id: str) -> str | None:
    token = get_settings().TELEGRAM_BOT_TOKEN.strip()
    if not token or not file_id:
        return None
    client = get_http_client()
    resp = await client.get(
        f"https://api.telegram.org/bot{token}/getFile",
        params={"file_id": file_id},
    )
    if resp.status_code != 200 or not resp.json().get("ok"):
        return None
    file_path = (resp.json().get("result") or {}).get("file_path")
    if not file_path:
        return None
    return f"https://api.telegram.org/file/bot{token}/{file_path}"


async def _stream_and_cache_from_telegram(
    track_id: str,
    file_id: str,
    dest_path: Path,
    r2_key: str,
    t0: float,
):
    """Pipes audio chunks straight to the client while writing .tmp atomically -> R2 upload."""
    url = await _get_telegram_download_url(file_id)
    if not url:
        return

    dest_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = dest_path.with_suffix(dest_path.suffix + ".tmp")
    first_byte_logged = False
    completed = False

    client = get_http_client()
    try:
        async with client.stream("GET", url, timeout=90.0) as resp:
            if resp.status_code != 200:
                return
            with open(tmp_path, "wb") as out:
                async for chunk in resp.aiter_bytes(chunk_size=128 * 1024):
                    if not chunk:
                        continue
                    if not first_byte_logged:
                        ttfb = (time.perf_counter() - t0) * 1000.0
                        logger.info("AUDIO STREAM MISS track=%s ttfb=%.1fms", track_id, ttfb)
                        first_byte_logged = True
                    out.write(chunk)
                    yield chunk
            completed = True
    finally:
        if completed and tmp_path.is_file() and tmp_path.stat().st_size > 0:
            tmp_path.replace(dest_path)
            if storage_service.is_r2_enabled():
                await asyncio.to_thread(storage_service.upload_to_r2, dest_path, r2_key, True)
            else:
                await asyncio.to_thread(storage_service.enforce_local_lru)
        else:
            tmp_path.unlink(missing_ok=True)


async def _warm_track_background(track_id: str, audio_path: str, tg_file_id: str | None) -> None:
    """Coalesced background prefetch for the next track in queue."""
    lock = _get_track_lock(track_id)
    if lock.locked():
        return
    async with lock:
        r2_key = storage_service.build_r2_track_key(track_id, ext=Path(audio_path).suffix)
        if storage_service.get_r2_url_if_cached(r2_key):
            return
        abs_path = storage_service.get_audio_abs_path(audio_path)
        if abs_path.is_file():
            if storage_service.is_r2_enabled():
                await asyncio.to_thread(storage_service.upload_to_r2, abs_path, r2_key, True)
            return
        if tg_file_id:
            ok = await telegram_service.download_file_from_telegram(tg_file_id, abs_path)
            if ok:
                if storage_service.is_r2_enabled():
                    await asyncio.to_thread(storage_service.upload_to_r2, abs_path, r2_key, True)
                else:
                    await asyncio.to_thread(storage_service.enforce_local_lru)


@router.post("/{track_id}/prefetch", status_code=status.HTTP_202_ACCEPTED)
async def prefetch_track(
    track_id: str,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),  # noqa: ARG001
    db: AsyncSession = Depends(get_db),
):
    track = (await db.execute(select(Track).where(Track.id == track_id))).scalar_one_or_none()
    if not track or track.status != "ready" or not track.audio_path:
        return {"queued": False}
    background_tasks.add_task(
        _warm_track_background, track.id, track.audio_path, track.telegram_file_id
    )
    return {"queued": True}


@router.get("/{track_id}")
@router.head("/{track_id}")
async def stream_track(
    track_id: str,
    request: Request,
    current_user: User = Depends(get_current_user_for_stream),  # noqa: ARG001
    db: AsyncSession = Depends(get_db),
):
    t0 = time.perf_counter()
    track = (await db.execute(select(Track).where(Track.id == track_id))).scalar_one_or_none()
    if not track or track.status != "ready" or not track.audio_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Трек временно недоступен",
        )

    ext = Path(track.audio_path).suffix or f".{get_settings().AUDIO_FORMAT}"
    r2_key = storage_service.build_r2_track_key(track.id, ext=ext)

    # 1. Global Cloudflare R2 cache HIT -> 302 directly to CDN (zero backend load!)
    r2_url = storage_service.get_r2_url_if_cached(r2_key)
    if r2_url:
        ttfb = (time.perf_counter() - t0) * 1000.0
        logger.info("AUDIO R2 HIT track=%s ttfb=%.1fms", track.id, ttfb)
        return RedirectResponse(url=r2_url, status_code=302)

    settings = get_settings()
    if settings.USE_X_ACCEL_REDIRECT:
        accel_path = storage_service.get_x_accel_path(track.audio_path)
        media_type = _guess_media_type(Path(track.audio_path))
        return Response(
            status_code=200,
            headers={
                "X-Accel-Redirect": accel_path,
                "Content-Type": media_type,
                "Accept-Ranges": "bytes",
                "Cache-Control": "private, max-age=86400",
            },
        )

    abs_path = storage_service.get_audio_abs_path(track.audio_path)

    # 2. Local miss -> coalesced stream pipe from Telegram + background atomic cache/R2 upload
    if not abs_path.is_file() and track.telegram_file_id:
        lock = _get_track_lock(track.id)
        if not lock.locked() and not request.headers.get("range") and request.method == "GET":
            media_type = _guess_media_type(abs_path)
            return StreamingResponse(
                _stream_and_cache_from_telegram(
                    track.id, track.telegram_file_id, abs_path, r2_key, t0
                ),
                status_code=200,
                headers={
                    "Accept-Ranges": "bytes",
                    "Cache-Control": "private, max-age=86400",
                    "Content-Type": media_type,
                },
                media_type=media_type,
            )

        # Request coalescing: wait for the single in-flight restore to finish
        async with lock:
            if not abs_path.is_file():
                ok = await telegram_service.download_file_from_telegram(
                    track.telegram_file_id, abs_path
                )
                if ok and not storage_service.is_r2_enabled():
                    await asyncio.to_thread(storage_service.enforce_local_lru)

    if not abs_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Трек временно недоступен",
        )

    storage_service.touch_local_file(abs_path)
    file_size = abs_path.stat().st_size
    media_type = _guess_media_type(abs_path)
    range_header = request.headers.get("range") or request.headers.get("Range")

    base_headers = {
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, max-age=86400, no-transform",
        "Content-Type": media_type,
    }

    ttfb = (time.perf_counter() - t0) * 1000.0
    logger.info("AUDIO LOCAL HIT track=%s range=%s ttfb=%.1fms", track.id, bool(range_header), ttfb)

    if not range_header:
        if request.method == "HEAD":
            return Response(
                status_code=200,
                headers={**base_headers, "Content-Length": str(file_size)},
            )
        return StreamingResponse(
            _file_range_generator(abs_path, 0, file_size - 1),
            status_code=200,
            headers={**base_headers, "Content-Length": str(file_size)},
            media_type=media_type,
        )

    match = RANGE_HEADER_RE.match(range_header.strip())
    if not match:
        raise HTTPException(
            status_code=status.HTTP_416_REQUESTED_RANGE_NOT_SATISFIABLE,
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    start_str, end_str = match.groups()
    if start_str == "" and end_str == "":
        raise HTTPException(
            status_code=status.HTTP_416_REQUESTED_RANGE_NOT_SATISFIABLE,
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    if start_str == "":
        suffix_len = int(end_str)
        start = max(0, file_size - suffix_len)
        end = file_size - 1
    else:
        start = int(start_str)
        end = int(end_str) if end_str else file_size - 1

    if start >= file_size or start > end:
        raise HTTPException(
            status_code=status.HTTP_416_REQUESTED_RANGE_NOT_SATISFIABLE,
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    end = min(end, file_size - 1)
    content_length = end - start + 1
    headers = {
        **base_headers,
        "Content-Range": f"bytes {start}-{end}/{file_size}",
        "Content-Length": str(content_length),
    }

    if request.method == "HEAD":
        return Response(status_code=206, headers=headers)

    return StreamingResponse(
        _file_range_generator(abs_path, start, end),
        status_code=206,
        headers=headers,
        media_type=media_type,
    )
