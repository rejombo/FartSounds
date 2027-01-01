import asyncio
import logging
import os
import shutil
import subprocess
import tempfile
from io import BytesIO
from pathlib import Path
from typing import Optional

import httpx
from sqlalchemy import select

from app.core.config import get_settings
from app.core.database import AsyncSessionLocal
from app.models.entities import Track, TrackJob, User
from app.services import telegram_service
from app.services.genius_client import fetch_lyrics_for_track
from app.services.storage import storage_service
from app.services.track_matching import is_clean_version_match, score_candidate

logger = logging.getLogger(__name__)

# Neutral user-facing error message (never leaks backend or origin details)
GENERIC_UNAVAILABLE_MSG = "Трек временно недоступен"


async def _update_job(
    job_id: str,
    status: str,
    progress_pct: int,
    error_message: Optional[str] = None,
) -> None:
    async with AsyncSessionLocal() as db:
        result = await db.execute(select(TrackJob).where(TrackJob.id == job_id))
        job = result.scalar_one_or_none()
        if job:
            job.status = status
            job.progress_pct = progress_pct
            job.error_message = error_message
            await db.commit()


async def _extract_dominant_color(cover_url: Optional[str]) -> Optional[str]:
    if not cover_url:
        return None
    try:
        from PIL import Image

        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(cover_url)
            if resp.status_code != 200:
                return None
            img = Image.open(BytesIO(resp.content)).convert("RGB").resize((24, 24))
            pixels = list(img.getdata())
            # Favor saturated, non-extreme pixels
            best = max(
                pixels,
                key=lambda p: (max(p) - min(p)) * 0.7 + (p[0] + p[1] + p[2]) * 0.1,
            )
            return f"#{best[0]:02x}{best[1]:02x}{best[2]:02x}"
    except Exception:
        return None


def _match_and_download_sync(
    artist: str,
    title: str,
    expected_duration: int,
    output_dir: str,
) -> Optional[Path]:
    """Internal audio acquisition pipeline executed in a thread pool."""
    try:
        import yt_dlp
    except ImportError:
        logger.error("Audio acquisition dependency is not installed.")
        return None

    settings = get_settings()
    search_targets = [
        f"ytsearch8:{artist} - {title} official audio",
        f"ytsearch8:{artist} {title}",
        f"scsearch5:{artist} {title}",
    ]
    search_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
        "skip_download": True,
        "socket_timeout": 8,
    }
    dl_opts = {
        "quiet": True,
        "no_warnings": True,
        # Prefer native iOS-compatible m4a/mp3 so ffmpeg can stream-copy in <0.5s
        "format": "bestaudio[ext=m4a]/bestaudio[ext=mp3]/bestaudio/best",
        "outtmpl": os.path.join(output_dir, "raw.%(ext)s"),
        "noplaylist": True,
        "retries": 1,
        "fragment_retries": 1,
        "socket_timeout": 12,
        "concurrent_fragment_downloads": 4,
    }

    for search_spec in search_targets:
        try:
            with yt_dlp.YoutubeDL(search_opts) as ydl:
                info = ydl.extract_info(search_spec, download=False)
                entries = [e for e in ((info or {}).get("entries") or []) if e]
        except Exception as exc:
            logger.warning("Candidate lookup failed: %s", exc)
            continue

        if not entries:
            continue

        # Score and try top clean matches first, then relaxed matches
        scored_clean: list[tuple[float, dict]] = []
        scored_all: list[tuple[float, dict]] = []
        for entry in entries:
            cand_title = entry.get("title") or ""
            cand_duration = int(entry.get("duration") or 0)
            cand_uploader = entry.get("uploader") or entry.get("channel") or ""
            sc = score_candidate(
                artist, title, expected_duration, cand_title, cand_duration, cand_uploader
            )
            scored_all.append((sc, entry))
            if is_clean_version_match(
                f"{artist} {title}",
                cand_title,
                expected_duration,
                cand_duration,
                tolerance_sec=settings.DURATION_TOLERANCE_SEC,
            ):
                scored_clean.append((sc, entry))

        scored_clean.sort(key=lambda x: x[0], reverse=True)
        scored_all.sort(key=lambda x: x[0], reverse=True)

        candidates = [e for sc, e in scored_clean if sc >= 20.0]
        if not candidates:
            candidates = [e for sc, e in scored_all if sc >= 10.0]

        for entry in candidates[:2]:
            target_url = entry.get("url") or entry.get("webpage_url")
            if not target_url:
                continue
            try:
                with yt_dlp.YoutubeDL(dl_opts) as ydl:
                    ydl.download([target_url])
                for name in os.listdir(output_dir):
                    if name.startswith("raw."):
                        return Path(output_dir) / name
            except Exception as exc:
                logger.warning("Audio download step failed: %s", exc)

    return None


def _normalize_with_ffmpeg_sync(
    input_path: Path,
    output_path: Path,
    title: str,
    artist: str,
    album: Optional[str],
    cover_bytes: Optional[bytes] = None,
) -> bool:
    settings = get_settings()
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        shutil.copy2(input_path, output_path)
        return output_path.is_file() and output_path.stat().st_size > 0

    cmd = [ffmpeg_bin, "-y", "-i", str(input_path), "-vn"]

    input_ext = input_path.suffix.lower()
    target_ext = f".{settings.AUDIO_FORMAT.lower().lstrip('.')}"
    can_stream_copy = (
        not settings.FFMPEG_LOUDNORM
        and (
            (input_ext in (".m4a", ".mp4", ".aac") and target_ext == ".m4a")
            or (input_ext == ".mp3" and target_ext == ".mp3")
        )
    )

    if can_stream_copy:
        cmd.extend(["-c:a", "copy"])
        if target_ext == ".m4a":
            cmd.extend(["-movflags", "+faststart"])
    else:
        if settings.FFMPEG_LOUDNORM:
            cmd.extend(["-af", "loudnorm=I=-14:TP=-1.5:LRA=11"])
        if target_ext == ".mp3":
            cmd.extend(["-c:a", "libmp3lame", "-b:a", settings.AUDIO_BITRATE])
        else:
            cmd.extend(["-c:a", "aac", "-b:a", settings.AUDIO_BITRATE, "-movflags", "+faststart"])

    cmd.extend(["-metadata", f"title={title}", "-metadata", f"artist={artist}"])
    if album:
        cmd.extend(["-metadata", f"album={album}"])
    cmd.append(str(output_path))

    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
        if proc.returncode != 0:
            logger.warning("ffmpeg exited with %s", proc.returncode)
            return False
    except Exception as exc:
        logger.warning("ffmpeg failed: %s", exc)
        return False

    # Embed artwork if available (best effort)
    if cover_bytes and output_path.suffix.lower() == ".m4a":
        try:
            from mutagen.mp4 import MP4, MP4Cover

            mp4 = MP4(str(output_path))
            mp4["covr"] = [MP4Cover(cover_bytes, imageformat=MP4Cover.FORMAT_JPEG)]
            mp4.save()
        except Exception:
            pass

    return output_path.is_file() and output_path.stat().st_size > 0


async def process_track_job(track_id: str, job_id: str) -> None:
    """Background task: match -> download -> normalize -> store -> fetch lyrics -> mark ready."""
    try:
        async with AsyncSessionLocal() as db:
            track = (await db.execute(select(Track).where(Track.id == track_id))).scalar_one_or_none()
            if not track:
                await _update_job(job_id, "error", 0, GENERIC_UNAVAILABLE_MSG)
                return

            if track.status == "ready" and storage_service.audio_exists(track.audio_path):
                await _update_job(job_id, "ready", 100, None)
                return

            title = track.title
            artist = track.artist
            album = track.album
            duration_sec = track.duration_sec
            cover_url = track.cover_url
            genius_id = track.genius_id
            track.status = "matching"
            await db.commit()

        await _update_job(job_id, "matching", 20, None)

        # Fetch dominant color and cover bytes in parallel
        cover_bytes: Optional[bytes] = None
        if cover_url:
            try:
                async with httpx.AsyncClient(timeout=8.0) as client:
                    r = await client.get(cover_url)
                    if r.status_code == 200:
                        cover_bytes = r.content
            except Exception:
                pass

        with tempfile.TemporaryDirectory(prefix="fs_track_") as tmpdir:
            raw_path = await asyncio.to_thread(
                _match_and_download_sync, artist, title, duration_sec, tmpdir
            )
            if not raw_path:
                await _mark_track_failed(track_id, job_id, GENERIC_UNAVAILABLE_MSG)
                return

            await _update_job(job_id, "processing", 60, None)
            async with AsyncSessionLocal() as db:
                t = (await db.execute(select(Track).where(Track.id == track_id))).scalar_one_or_none()
                if t:
                    t.status = "processing"
                    await db.commit()

            filename = storage_service.build_audio_filename(track_id)
            dest_path = storage_service.get_audio_abs_path(filename)
            ok = await asyncio.to_thread(
                _normalize_with_ffmpeg_sync, raw_path, dest_path, title, artist, album, cover_bytes
            )
            if not ok:
                await _mark_track_failed(track_id, job_id, GENERIC_UNAVAILABLE_MSG)
                return

        await _update_job(job_id, "processing", 85, None)

        # Upload to global Cloudflare R2 cache (tracks/{id}_{quality}.{ext}) if configured
        r2_key = storage_service.build_r2_track_key(track_id, ext=dest_path.suffix)
        if storage_service.is_r2_enabled():
            await asyncio.to_thread(storage_service.upload_to_r2, dest_path, r2_key, False)
        else:
            await asyncio.to_thread(storage_service.enforce_local_lru)

        dominant_color = await _extract_dominant_color(cover_url) if cover_bytes else None
        file_size = storage_service.get_file_size(filename)

        # Send track to requesting user's Telegram DM (and/or storage archive chat) for permanent backup
        tg_file_id: Optional[str] = None
        tg_chat_id: Optional[str] = None
        tg_message_id: Optional[int] = None
        if telegram_service.is_configured():
            target_chat_id: Optional[str] = None
            async with AsyncSessionLocal() as db:
                job_row = (await db.execute(select(TrackJob).where(TrackJob.id == job_id))).scalar_one_or_none()
                if job_row:
                    user_row = (await db.execute(select(User).where(User.id == job_row.user_id))).scalar_one_or_none()
                    if user_row and user_row.telegram_chat_id:
                        target_chat_id = user_row.telegram_chat_id

            if not target_chat_id:
                env_chat = get_settings().TELEGRAM_STORAGE_CHAT_ID.strip()
                target_chat_id = env_chat or None

            if target_chat_id:
                sent = await telegram_service.send_audio_to_chat(
                    chat_id=target_chat_id,
                    audio_path=dest_path,
                    title=title,
                    artist=artist,
                    duration_sec=duration_sec,
                    cover_bytes=cover_bytes,
                )
                if sent:
                    tg_file_id, tg_message_id = sent
                    tg_chat_id = target_chat_id

                # Also mirror to central storage chat if configured and different from user DM
                archive_chat = get_settings().TELEGRAM_STORAGE_CHAT_ID.strip()
                if archive_chat and archive_chat != target_chat_id and tg_file_id:
                    await telegram_service.resend_audio_by_file_id(
                        chat_id=archive_chat,
                        file_id=tg_file_id,
                        title=title,
                        artist=artist,
                        duration_sec=duration_sec,
                    )

        async with AsyncSessionLocal() as db:
            track = (await db.execute(select(Track).where(Track.id == track_id))).scalar_one_or_none()
            if track:
                track.audio_path = filename
                track.file_size = file_size
                track.status = "ready"
                if dominant_color and not track.dominant_color:
                    track.dominant_color = dominant_color
                if tg_file_id:
                    track.telegram_file_id = tg_file_id
                    track.telegram_chat_id = tg_chat_id
                    track.telegram_message_id = tg_message_id
                await db.commit()

        await _update_job(job_id, "ready", 100, None)
    except Exception as exc:
        logger.exception("Track job failed for %s: %s", track_id, exc)
        await _mark_track_failed(track_id, job_id, GENERIC_UNAVAILABLE_MSG)


async def _mark_track_failed(track_id: str, job_id: str, message: str) -> None:
    async with AsyncSessionLocal() as db:
        track = (await db.execute(select(Track).where(Track.id == track_id))).scalar_one_or_none()
        if track:
            track.status = "error"
            await db.commit()
    await _update_job(job_id, "error", 0, message)


# Optional ARQ worker settings (when USE_ARQ_WORKER=true and REDIS_URL is configured)
async def arq_process_track(ctx: dict, track_id: str, job_id: str) -> None:
    await process_track_job(track_id, job_id)


def get_arq_redis_settings():
    from arq.connections import RedisSettings

    settings = get_settings()
    return RedisSettings.from_dsn(settings.REDIS_URL)


class WorkerSettings:
    functions = [arq_process_track]
    redis_settings = get_arq_redis_settings() if get_settings().REDIS_URL else None
