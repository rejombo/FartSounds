import asyncio
import hmac
from pathlib import Path
import re
import secrets
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.entities import Track, User, UserLibrary
from app.services import telegram_service
from app.services.deezer_client import search_deezer
from app.services.track_matching import compute_track_hash

router = APIRouter(prefix="/api/telegram", tags=["telegram"])

AUDIO_EXTENSIONS = {".mp3", ".m4a", ".aac", ".ogg", ".opus", ".flac", ".wav", ".mp4"}


def _guess_ext(file_name: Optional[str], mime_type: Optional[str]) -> str:
    if file_name:
        ext = Path(file_name).suffix.lower()
        if ext in AUDIO_EXTENSIONS:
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


def _parse_artist_title(
    raw_title: Optional[str],
    raw_performer: Optional[str],
    file_name: Optional[str],
) -> tuple[str, str]:
    title = (raw_title or "").strip()
    artist = (raw_performer or "").strip()
    if title and artist:
        return artist, title
    stem = Path(file_name).stem if file_name else ""
    stem = re.sub(r"[_\s]+", " ", stem).strip()
    if not title and not artist and stem:
        for sep in (" - ", " – ", " — "):
            if sep in stem:
                left, right = stem.split(sep, 1)
                return left.strip() or "Unknown Artist", right.strip() or stem
        return "Unknown Artist", stem
    return artist or "Unknown Artist", title or stem or "Untitled Track"


# --- API Endpoints ---
class TelegramStatusOut(BaseModel):
    configured: bool
    bot_username: Optional[str] = None
    linked: bool
    telegram_username: Optional[str] = None
    link_url: Optional[str] = None


class LinkCodeOut(BaseModel):
    code: str
    link_url: Optional[str] = None


@router.get("/status", response_model=TelegramStatusOut)
async def get_status(current_user: User = Depends(get_current_user)):
    settings = get_settings()
    bot_username = settings.TELEGRAM_BOT_USERNAME.strip().lstrip("@") or None
    link_url = (
        telegram_service.build_link_url(current_user.telegram_link_code)
        if current_user.telegram_link_code
        else None
    )
    return TelegramStatusOut(
        configured=telegram_service.is_configured(),
        bot_username=bot_username,
        linked=bool(current_user.telegram_chat_id),
        telegram_username=current_user.telegram_username,
        link_url=link_url,
    )


@router.post("/link-code", response_model=LinkCodeOut)
async def create_link_code(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not telegram_service.is_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE,
            detail="Telegram-бот ещё не настроен на сервере",
        )
    code = f"fs_{secrets.token_urlsafe(12)}"
    current_user.telegram_link_code = code
    await db.commit()
    return LinkCodeOut(code=code, link_url=telegram_service.build_link_url(code))


@router.delete("/unlink", status_code=status.HTTP_204_NO_CONTENT)
async def unlink_telegram(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    current_user.telegram_chat_id = None
    current_user.telegram_username = None
    current_user.telegram_link_code = None
    await db.commit()


@router.post("/setup-webhook")
async def setup_webhook_endpoint(
    request: Request,
    current_user: User = Depends(get_current_user),
):
    if current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Только для администратора")
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme
    host = request.headers.get("host") or request.url.netloc
    webhook_url = f"{proto}://{host}/api/telegram/webhook"
    res = await telegram_service.set_webhook(webhook_url)
    return {"webhook_url": webhook_url, "telegram_response": res}


@router.post("/webhook")
async def telegram_webhook(
    request: Request,
    x_telegram_bot_api_secret_token: Optional[str] = Header(default=None),
    db: AsyncSession = Depends(get_db),
):
    settings = get_settings()
    expected_secret = settings.TELEGRAM_WEBHOOK_SECRET.strip()
    if expected_secret:
        if not x_telegram_bot_api_secret_token or not hmac.compare_digest(
            x_telegram_bot_api_secret_token, expected_secret
        ):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid secret")

    update = await request.json()
    message = update.get("message") or {}
    chat = message.get("chat") or {}
    chat_id = str(chat.get("id")) if chat.get("id") is not None else None
    msg_id = int(message.get("message_id") or 0)
    tg_username = (message.get("from") or {}).get("username")

    if not chat_id:
        return {"ok": True}

    # 1. /start linking
    text = (message.get("text") or "").strip()
    if text.startswith("/start"):
        parts = text.split(maxsplit=1)
        if len(parts) == 2:
            code = parts[1].strip()
            user = (
                await db.execute(select(User).where(User.telegram_link_code == code))
            ).scalar_one_or_none()
            if user:
                prev = (
                    await db.execute(select(User).where(User.telegram_chat_id == chat_id))
                ).scalar_one_or_none()
                if prev and prev.id != user.id:
                    prev.telegram_chat_id = None
                    prev.telegram_username = None

                user.telegram_chat_id = chat_id
                user.telegram_username = tg_username
                user.telegram_link_code = None
                await db.commit()
                await telegram_service.send_text_message(
                    chat_id,
                    f"✅ Аккаунт FartSounds ({user.username}) привязан!\n\n"
                    "Отправь мне любой аудиофайл — я сразу добавлю его в твою аудиотеку.",
                )
            else:
                await telegram_service.send_text_message(
                    chat_id,
                    "Код привязки не найден или устарел. Создай новую ссылку в «Профиле» на сайте.",
                )
        else:
            await telegram_service.send_text_message(
                chat_id,
                "Привет! Привяжи аккаунт через «Профиль» в FartSounds и отправляй мне аудиофайлы — они сразу появятся в твоей аудиотеке.",
            )
        return {"ok": True}

    # 2. Incoming audio file (message.audio OR audio message.document)
    audio_obj = message.get("audio")
    doc_obj = message.get("document")
    media_obj = None
    is_audio_file = False

    if audio_obj:
        media_obj = audio_obj
        is_audio_file = True
    elif doc_obj:
        mime = (doc_obj.get("mime_type") or "").lower()
        fname = (doc_obj.get("file_name") or "").lower()
        if mime.startswith("audio/") or Path(fname).suffix in AUDIO_EXTENSIONS:
            media_obj = doc_obj
            is_audio_file = True

    if is_audio_file and media_obj:
        user = (
            await db.execute(select(User).where(User.telegram_chat_id == chat_id))
        ).scalar_one_or_none()
        if not user:
            await telegram_service.send_text_message(
                chat_id,
                "Сначала привяжи Telegram в разделе «Профиль» в FartSounds.",
            )
            return {"ok": True}

        file_id = media_obj.get("file_id")
        if not file_id:
            return {"ok": True}

        file_name = media_obj.get("file_name")
        mime_type = media_obj.get("mime_type")
        duration_sec = int(media_obj.get("duration") or 0)
        file_size = int(media_obj.get("file_size") or 0) or None
        artist, title = _parse_artist_title(
            media_obj.get("title"),
            media_obj.get("performer"),
            file_name,
        )
        ext = _guess_ext(file_name, mime_type)
        track_hash = compute_track_hash(artist, title, duration_sec)

        track = (
            await db.execute(select(Track).where(Track.telegram_file_id == file_id))
        ).scalar_one_or_none()
        if not track:
            track = (
                await db.execute(select(Track).where(Track.track_hash == track_hash))
            ).scalar_one_or_none()

        # Best-effort authoritative metadata enrichment from Deezer Public API
        enriched_album: Optional[str] = None
        enriched_cover: Optional[str] = None
        try:
            hits = await asyncio.wait_for(search_deezer(f"{artist} {title}", limit=5), timeout=3.5)
            if hits:
                best = hits[0]
                if artist == "Unknown Artist" and best.get("artist"):
                    artist = best["artist"]
                if (not title or title == "Untitled Track") and best.get("title"):
                    title = best["title"]
                enriched_album = best.get("album")
                enriched_cover = best.get("cover_url")
                if duration_sec <= 0 and best.get("duration_sec"):
                    duration_sec = int(best["duration_sec"])
        except Exception:
            pass

        if not track:
            track = Track(
                track_hash=track_hash,
                title=title[:255],
                artist=artist[:255],
                album=enriched_album,
                cover_url=enriched_cover,
                duration_sec=duration_sec,
                file_size=file_size,
                telegram_file_id=file_id,
                telegram_chat_id=chat_id,
                telegram_message_id=msg_id,
                status="ready",
            )
            db.add(track)
            await db.flush()
            track.audio_path = f"{track.id}{ext}"
        else:
            if not track.album and enriched_album:
                track.album = enriched_album
            if not track.cover_url and enriched_cover:
                track.cover_url = enriched_cover
            if not track.duration_sec and duration_sec > 0:
                track.duration_sec = duration_sec
            if not track.telegram_file_id:
                track.telegram_file_id = file_id
                track.telegram_chat_id = chat_id
                track.telegram_message_id = msg_id
            if not track.audio_path:
                track.audio_path = f"{track.id}{ext}"
            track.status = "ready"

        lib = (
            await db.execute(
                select(UserLibrary).where(
                    UserLibrary.user_id == user.id,
                    UserLibrary.track_id == track.id,
                )
            )
        ).scalar_one_or_none()
        if not lib:
            db.add(UserLibrary(user_id=user.id, track_id=track.id))

        await db.commit()
        await telegram_service.send_text_message(
            chat_id,
            f"✅ Добавлено в аудиотеку: {track.artist} — {track.title}",
        )
        return {"ok": True}

    # 3. Any other message
    await telegram_service.send_text_message(
        chat_id,
        "Отправь мне аудиофайл (MP3 / M4A / FLAC / OGG), и я добавлю его в твою аудиотеку FartSounds.",
    )
    return {"ok": True}
