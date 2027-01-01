import asyncio
from collections import OrderedDict
import hmac
import math
import secrets
import time
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import AsyncSessionLocal, get_db
from app.core.deps import get_current_user
from app.models.entities import Track, TrackJob, User, UserLibrary
from app.services import telegram_service
from app.services.audio_worker import process_track_job
from app.services.deezer_client import search_deezer
from app.services.genius_client import search_genius
from app.services.itunes_client import search_itunes
from app.services.track_matching import compute_track_hash, normalize_text

router = APIRouter(prefix="/api/telegram", tags=["telegram"])

# Short-lived in-memory cache of Telegram search pages so inline callback_data stays < 64 bytes
_TG_SEARCH_SESSIONS: OrderedDict[str, tuple[float, str, list[dict]]] = OrderedDict()
_TG_SESSION_TTL = 1800.0
_TG_SESSION_MAX = 300
_PAGE_SIZE = 8


def _format_dur(sec: int) -> str:
    if not sec or sec <= 0:
        return ""
    m, s = divmod(int(sec), 60)
    return f"{m}:{s:02d}"


def _store_session(query: str, items: list[dict]) -> str:
    sid = secrets.token_hex(4)
    _TG_SEARCH_SESSIONS[sid] = (time.monotonic(), query, items)
    _TG_SEARCH_SESSIONS.move_to_end(sid)
    while len(_TG_SEARCH_SESSIONS) > _TG_SESSION_MAX:
        _TG_SEARCH_SESSIONS.popitem(last=False)
    return sid


def _get_session(sid: str) -> Optional[tuple[str, list[dict]]]:
    entry = _TG_SEARCH_SESSIONS.get(sid)
    if not entry:
        return None
    ts, query, items = entry
    if time.monotonic() - ts > _TG_SESSION_TTL:
        _TG_SEARCH_SESSIONS.pop(sid, None)
        return None
    _TG_SEARCH_SESSIONS.move_to_end(sid)
    return query, items


def _build_results_keyboard(sid: str, items: list[dict], page: int = 0) -> tuple[str, dict]:
    total_pages = max(1, math.ceil(len(items) / _PAGE_SIZE))
    page = max(0, min(page, total_pages - 1))
    start = page * _PAGE_SIZE
    slice_items = items[start : start + _PAGE_SIZE]

    rows: list[list[dict]] = []
    for offset, item in enumerate(slice_items):
        idx = start + offset
        artist = (item.get("artist") or "").strip()
        title = (item.get("title") or "").strip()
        dur = _format_dur(item.get("duration_sec", 0))
        label = f"{idx + 1}. {artist} — {title}"
        if dur:
            label = f"{label} ({dur})"
        if len(label) > 60:
            label = label[:57] + "…"
        rows.append([{"text": label, "callback_data": f"dl:{sid}:{idx}"}])

    if total_pages > 1:
        nav: list[dict] = []
        if page > 0:
            nav.append({"text": "◀️", "callback_data": f"pg:{sid}:{page - 1}"})
        nav.append({"text": f"{page + 1}/{total_pages}", "callback_data": f"noop"})
        if page + 1 < total_pages:
            nav.append({"text": "▶️", "callback_data": f"pg:{sid}:{page + 1}"})
        rows.append(nav)

    text = f"Найдено: {len(items)} — нажми на трек, чтобы получить его:"
    return text, {"inline_keyboard": rows}


async def _run_bot_search(query: str) -> list[dict]:
    itunes_items, deezer_items, genius_items = await asyncio.gather(
        search_itunes(query, limit=25),
        search_deezer(query, limit=25),
        search_genius(query, limit=10),
    )

    merged: dict[tuple[str, str], dict] = {}
    for item in (*itunes_items, *deezer_items, *genius_items):
        na = normalize_text(item.get("artist", ""))
        nt = normalize_text(item.get("title", ""))
        if not na or not nt:
            continue
        key = (na, nt)
        existing = merged.get(key)
        if not existing:
            merged[key] = dict(item)
            continue
        for f in ("album", "cover_url", "itunes_id", "genius_id", "preview_url"):
            if not existing.get(f) and item.get(f):
                existing[f] = item[f]
        if (existing.get("duration_sec") or 0) <= 0 and (item.get("duration_sec") or 0) > 0:
            existing["duration_sec"] = item["duration_sec"]

    nq = normalize_text(query)
    def score(it: dict) -> float:
        nt = normalize_text(it.get("title", ""))
        na = normalize_text(it.get("artist", ""))
        sc = 0.0
        if nt == nq or na == nq:
            sc += 100.0
        elif nt.startswith(nq) or na.startswith(nq):
            sc += 65.0
        elif nq in nt:
            sc += 45.0
        elif nq in na:
            sc += 40.0
        if it.get("cover_url"):
            sc += 8.0
        if it.get("duration_sec", 0) > 30:
            sc += 6.0
        return sc

    ranked = list(merged.values())
    ranked.sort(key=score, reverse=True)
    return ranked[:24]


async def _deliver_track_to_bot_chat(
    chat_id: str,
    item: dict,
    linked_user_id: Optional[str],
) -> None:
    """Instant file_id resend if cached; otherwise background download + DM send + web library sync."""
    artist = (item.get("artist") or "").strip()
    title = (item.get("title") or "").strip()
    album = item.get("album")
    duration_sec = int(item.get("duration_sec") or 0)
    cover_url = item.get("cover_url")
    itunes_id = item.get("itunes_id")
    genius_id = item.get("genius_id")
    track_hash = compute_track_hash(artist, title, duration_sec)

    await telegram_service.send_chat_action(chat_id, "upload_audio")

    async with AsyncSessionLocal() as db:
        track = (
            await db.execute(select(Track).where(Track.track_hash == track_hash))
        ).scalar_one_or_none()
        if not track and itunes_id:
            track = (
                await db.execute(select(Track).where(Track.itunes_id == itunes_id))
            ).scalar_one_or_none()

        created = False
        if not track:
            track = Track(
                track_hash=track_hash,
                title=title,
                artist=artist,
                album=album,
                duration_sec=duration_sec,
                cover_url=cover_url,
                itunes_id=itunes_id,
                genius_id=genius_id,
                status="queued",
            )
            db.add(track)
            await db.flush()
            created = True

        # Add to linked user's web library automatically!
        if linked_user_id:
            lib = (
                await db.execute(
                    select(UserLibrary).where(
                        UserLibrary.user_id == linked_user_id,
                        UserLibrary.track_id == track.id,
                    )
                )
            ).scalar_one_or_none()
            if not lib:
                db.add(UserLibrary(user_id=linked_user_id, track_id=track.id))

        # FAST PATH: track already exists in Telegram storage -> instant resend by file_id!
        if track.telegram_file_id and track.status == "ready" and not created:
            file_id = track.telegram_file_id
            await db.commit()
            await telegram_service.resend_audio_by_file_id(
                chat_id=chat_id,
                file_id=file_id,
                title=track.title,
                artist=track.artist,
                duration_sec=track.duration_sec,
            )
            if linked_user_id:
                await telegram_service.send_text_message(
                    chat_id, "✅ Добавлено в твою медиатеку FartSounds."
                )
            return

        # SLOW PATH: download once -> send to DM with cover -> save permanent file_id -> sync web app
        job = TrackJob(
            user_id=linked_user_id or "00000000-0000-0000-0000-000000000000",
            track_id=track.id,
            status="queued",
            progress_pct=5,
        )
        # If no linked user exists, skip FK insert for job and still send directly to chat_id
        if linked_user_id:
            db.add(job)
            await db.commit()
            await db.refresh(job)
            job_id = job.id
            track_id = track.id
        else:
            await db.commit()
            job_id = None
            track_id = track.id

    if job_id:
        await process_track_job(track_id, job_id)
    else:
        # Anonymous Telegram user: still download, send audio with cover, and cache file_id in DB
        from pathlib import Path
        import tempfile
        import httpx
        from app.services.audio_worker import _match_and_download_sync, _normalize_with_ffmpeg_sync
        from app.services.storage import storage_service

        cover_bytes = None
        if cover_url:
            try:
                async with httpx.AsyncClient(timeout=6.0) as client:
                    r = await client.get(cover_url)
                    if r.status_code == 200:
                        cover_bytes = r.content
            except Exception:
                pass

        with tempfile.TemporaryDirectory(prefix="fs_tg_") as tmpdir:
            raw = await asyncio.to_thread(_match_and_download_sync, artist, title, duration_sec, tmpdir)
            if not raw:
                await telegram_service.send_text_message(chat_id, "Трек временно недоступен.")
                return
            filename = storage_service.build_audio_filename(track_id)
            dest = storage_service.get_audio_abs_path(filename)
            ok = await asyncio.to_thread(
                _normalize_with_ffmpeg_sync, raw, dest, title, artist, album, cover_bytes
            )
            if not ok:
                await telegram_service.send_text_message(chat_id, "Трек временно недоступен.")
                return
            sent = await telegram_service.send_audio_to_chat(
                chat_id=chat_id,
                audio_path=dest,
                title=title,
                artist=artist,
                duration_sec=duration_sec,
                cover_bytes=cover_bytes,
            )
            if sent:
                tg_file_id, tg_msg_id = sent
                async with AsyncSessionLocal() as db:
                    t = (await db.execute(select(Track).where(Track.id == track_id))).scalar_one_or_none()
                    if t:
                        t.audio_path = filename
                        t.status = "ready"
                        t.telegram_file_id = tg_file_id
                        t.telegram_chat_id = chat_id
                        t.telegram_message_id = tg_msg_id
                        await db.commit()
                await telegram_service.send_text_message(
                    chat_id,
                    "Чтобы трек автоматически добавлялся в твою медиатеку на сайте — привяжи Telegram в разделе «Профиль».",
                )
        return

    # Confirm delivery in DM after background job completed
    async with AsyncSessionLocal() as db:
        t = (await db.execute(select(Track).where(Track.id == track_id))).scalar_one_or_none()
        if t and t.status == "ready" and t.telegram_file_id:
            await telegram_service.send_text_message(
                chat_id, "✅ Готово! Трек сохранён и добавлен в твою медиатеку FartSounds."
            )
        else:
            await telegram_service.send_text_message(chat_id, "Трек временно недоступен.")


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
    background_tasks: BackgroundTasks,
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

    # 1. Handle inline button clicks (pagination & track download)
    callback = update.get("callback_query")
    if callback:
        cb_id = callback.get("id", "")
        cb_data = (callback.get("data") or "").strip()
        cb_msg = callback.get("message") or {}
        cb_chat_id = str((cb_msg.get("chat") or {}).get("id") or "")
        cb_msg_id = int(cb_msg.get("message_id") or 0)

        if cb_data == "noop":
            await telegram_service.answer_callback_query(cb_id)
            return {"ok": True}

        if cb_data.startswith("pg:"):
            parts = cb_data.split(":")
            if len(parts) == 3:
                sid, page_str = parts[1], parts[2]
                sess = _get_session(sid)
                if sess:
                    _, items = sess
                    text, kb = _build_results_keyboard(sid, items, page=int(page_str))
                    await telegram_service.edit_message_text(cb_chat_id, cb_msg_id, text, kb)
            await telegram_service.answer_callback_query(cb_id)
            return {"ok": True}

        if cb_data.startswith("dl:"):
            parts = cb_data.split(":")
            if len(parts) == 3:
                sid, idx_str = parts[1], parts[2]
                sess = _get_session(sid)
                if not sess:
                    await telegram_service.answer_callback_query(
                        cb_id, "Поиск устарел — отправь запрос ещё раз.", show_alert=True
                    )
                    return {"ok": True}
                _, items = sess
                idx = int(idx_str)
                if 0 <= idx < len(items):
                    selected = items[idx]
                    await telegram_service.answer_callback_query(cb_id, "Загружаю трек…")
                    user = (
                        await db.execute(select(User).where(User.telegram_chat_id == cb_chat_id))
                    ).scalar_one_or_none()
                    background_tasks.add_task(
                        _deliver_track_to_bot_chat,
                        cb_chat_id,
                        selected,
                        user.id if user else None,
                    )
                    return {"ok": True}
            await telegram_service.answer_callback_query(cb_id)
            return {"ok": True}

    # 2. Handle text messages (/start link or song search!)
    message = update.get("message") or {}
    chat = message.get("chat") or {}
    chat_id = str(chat.get("id")) if chat.get("id") is not None else None
    text = (message.get("text") or "").strip()
    tg_username = (message.get("from") or {}).get("username")

    if not chat_id or not text:
        return {"ok": True}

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
                    "Просто напиши название трека или артиста — я найду варианты, пришлю файл с обложкой и сразу добавлю его в твою медиатеку на сайте.",
                )
            else:
                await telegram_service.send_text_message(
                    chat_id,
                    "Код привязки не найден или устарел. Сгенерируй новую ссылку в разделе «Профиль» в FartSounds.",
                )
        else:
            await telegram_service.send_text_message(
                chat_id,
                "Привет! Напиши название песни или исполнителя — я найду варианты и скину трек.\n\n"
                "Чтобы все треки автоматически попадали в твою медиатеку на сайте, привяжи Telegram в разделе «Профиль» в FartSounds.",
            )
        return {"ok": True}

    # Ignore other slash commands
    if text.startswith("/"):
        await telegram_service.send_text_message(
            chat_id, "Просто напиши название песни или исполнителя для поиска."
        )
        return {"ok": True}

    # Treat any normal message as a song/artist search!
    await telegram_service.send_chat_action(chat_id, "typing")
    results = await _run_bot_search(text)
    if not results:
        await telegram_service.send_text_message(chat_id, f"Ничего не найдено по запросу «{text}».")
        return {"ok": True}

    sid = _store_session(text, results)
    msg_text, kb = _build_results_keyboard(sid, results, page=0)
    await telegram_service.send_text_message(chat_id, msg_text, reply_markup=kb)
    return {"ok": True}
