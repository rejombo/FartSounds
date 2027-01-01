import mimetypes
import re
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import RedirectResponse, StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user_for_stream
from app.models.entities import Track, User
from app.services import telegram_service
from app.services.storage import storage_service

router = APIRouter(prefix="/api/stream", tags=["stream"])

RANGE_HEADER_RE = re.compile(r"bytes=(\d*)-(\d*)")
CHUNK_SIZE = 256 * 1024  # 256 KB chunks for responsive iOS seeking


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


@router.get("/{track_id}")
@router.head("/{track_id}")
async def stream_track(
    track_id: str,
    request: Request,
    current_user: User = Depends(get_current_user_for_stream),  # noqa: ARG001
    db: AsyncSession = Depends(get_db),
):
    track = (await db.execute(select(Track).where(Track.id == track_id))).scalar_one_or_none()
    if not track or track.status != "ready" or not track.audio_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Трек временно недоступен",
        )

    settings = get_settings()
    if settings.STORAGE_BACKEND == "s3":
        presigned = storage_service.get_s3_presigned_url(f"audio/{track.audio_path}")
        if presigned:
            return RedirectResponse(url=presigned, status_code=307)

    if settings.USE_X_ACCEL_REDIRECT:
        accel_path = storage_service.get_x_accel_path(track.audio_path)
        media_type = _guess_media_type(Path(track.audio_path))
        return Response(
            status_code=200,
            headers={
                "X-Accel-Redirect": accel_path,
                "Content-Type": media_type,
                "Accept-Ranges": "bytes",
                "Cache-Control": "private, max-age=3600",
            },
        )

    abs_path = storage_service.get_audio_abs_path(track.audio_path)
    if not abs_path.is_file() and track.telegram_file_id:
        # Auto-restore permanently backed-up audio from Telegram into local disk cache
        await telegram_service.download_file_from_telegram(track.telegram_file_id, abs_path)

    if not abs_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Трек временно недоступен",
        )

    file_size = abs_path.stat().st_size
    media_type = _guess_media_type(abs_path)
    range_header = request.headers.get("range") or request.headers.get("Range")

    base_headers = {
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, no-transform",
        "Content-Type": media_type,
    }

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
