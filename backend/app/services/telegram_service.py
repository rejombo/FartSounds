import logging
from io import BytesIO
from pathlib import Path
from typing import Optional

from app.core.config import get_settings
from app.services.http_client import get_http_client

logger = logging.getLogger(__name__)


def _api_base() -> str:
    token = get_settings().TELEGRAM_BOT_TOKEN.strip()
    return f"https://api.telegram.org/bot{token}"


def _file_base() -> str:
    token = get_settings().TELEGRAM_BOT_TOKEN.strip()
    return f"https://api.telegram.org/file/bot{token}"


def is_configured() -> bool:
    return bool(get_settings().TELEGRAM_BOT_TOKEN.strip())


def build_link_url(code: str) -> Optional[str]:
    username = get_settings().TELEGRAM_BOT_USERNAME.strip().lstrip("@")
    if not username:
        return None
    return f"https://t.me/{username}?start={code}"


def _resize_thumbnail_jpeg(cover_bytes: Optional[bytes]) -> Optional[bytes]:
    """Telegram requires audio thumbnails <= 320x320 JPEG under 200KB."""
    if not cover_bytes:
        return None
    try:
        from PIL import Image

        img = Image.open(BytesIO(cover_bytes)).convert("RGB")
        img.thumbnail((320, 320))
        out = BytesIO()
        img.save(out, format="JPEG", quality=85, optimize=True)
        return out.getvalue()
    except Exception:
        return None


async def send_text_message(
    chat_id: str,
    text: str,
    reply_markup: Optional[dict] = None,
    parse_mode: Optional[str] = None,
) -> Optional[dict]:
    if not is_configured() or not chat_id:
        return None
    payload: dict = {"chat_id": chat_id, "text": text}
    if reply_markup is not None:
        payload["reply_markup"] = reply_markup
    if parse_mode:
        payload["parse_mode"] = parse_mode
    try:
        client = get_http_client()
        resp = await client.post(f"{_api_base()}/sendMessage", json=payload, timeout=10.0)
        if resp.status_code == 200 and resp.json().get("ok"):
            return resp.json().get("result")
    except Exception as exc:
        logger.warning("Telegram sendMessage failed: %s", exc)
    return None


async def edit_message_text(
    chat_id: str,
    message_id: int,
    text: str,
    reply_markup: Optional[dict] = None,
) -> bool:
    if not is_configured() or not chat_id or not message_id:
        return False
    payload: dict = {"chat_id": chat_id, "message_id": message_id, "text": text}
    if reply_markup is not None:
        payload["reply_markup"] = reply_markup
    try:
        client = get_http_client()
        resp = await client.post(f"{_api_base()}/editMessageText", json=payload, timeout=10.0)
        return resp.status_code == 200 and resp.json().get("ok", False)
    except Exception as exc:
        logger.warning("Telegram editMessageText failed: %s", exc)
        return False


async def answer_callback_query(callback_query_id: str, text: str = "", show_alert: bool = False) -> None:
    if not is_configured() or not callback_query_id:
        return
    try:
        client = get_http_client()
        await client.post(
            f"{_api_base()}/answerCallbackQuery",
            json={"callback_query_id": callback_query_id, "text": text, "show_alert": show_alert},
            timeout=6.0,
        )
    except Exception:
        pass


async def send_chat_action(chat_id: str, action: str = "upload_audio") -> None:
    if not is_configured() or not chat_id:
        return
    try:
        client = get_http_client()
        await client.post(
            f"{_api_base()}/sendChatAction",
            json={"chat_id": chat_id, "action": action},
            timeout=5.0,
        )
    except Exception:
        pass


async def send_audio_to_chat(
    chat_id: str,
    audio_path: Path,
    title: str,
    artist: str,
    duration_sec: int = 0,
    cover_bytes: Optional[bytes] = None,
) -> Optional[tuple[str, int]]:
    """Uploads an audio file with cover art and metadata to a Telegram chat/DM."""
    if not is_configured() or not chat_id or not audio_path.is_file():
        return None

    data: dict[str, str | int] = {
        "chat_id": chat_id,
        "title": title,
        "performer": artist,
    }
    if duration_sec and duration_sec > 0:
        data["duration"] = int(duration_sec)

    thumb_bytes = _resize_thumbnail_jpeg(cover_bytes)
    mime_type = "audio/mpeg" if audio_path.suffix.lower() == ".mp3" else "audio/mp4"

    try:
        with open(audio_path, "rb") as audio_file:
            files = {
                "audio": (audio_path.name, audio_file, mime_type),
            }
            if thumb_bytes:
                files["thumbnail"] = ("cover.jpg", BytesIO(thumb_bytes), "image/jpeg")

            client = get_http_client()
            resp = await client.post(
                f"{_api_base()}/sendAudio", data=data, files=files, timeout=120.0
            )
            if resp.status_code != 200:
                logger.warning("Telegram sendAudio HTTP %s: %s", resp.status_code, resp.text[:250])
                return None
            body = resp.json()
            if not body.get("ok"):
                logger.warning("Telegram sendAudio error: %s", body)
                return None
            result = body.get("result") or {}
            audio_obj = result.get("audio") or {}
            file_id = audio_obj.get("file_id")
            message_id = result.get("message_id")
            if file_id:
                return str(file_id), int(message_id or 0)
    except Exception as exc:
        logger.warning("Telegram sendAudio exception: %s", exc)
    return None


async def resend_audio_by_file_id(
    chat_id: str,
    file_id: str,
    title: str,
    artist: str,
    duration_sec: int = 0,
) -> Optional[int]:
    """Instantly re-sends an already-stored Telegram audio file by file_id."""
    if not is_configured() or not chat_id or not file_id:
        return None
    payload: dict[str, str | int] = {
        "chat_id": chat_id,
        "audio": file_id,
        "title": title,
        "performer": artist,
    }
    if duration_sec and duration_sec > 0:
        payload["duration"] = int(duration_sec)
    try:
        client = get_http_client()
        resp = await client.post(f"{_api_base()}/sendAudio", json=payload, timeout=20.0)
        if resp.status_code == 200 and resp.json().get("ok"):
            return int(resp.json()["result"].get("message_id") or 0)
    except Exception as exc:
        logger.warning("Telegram resendAudio failed: %s", exc)
    return None


async def download_file_from_telegram(file_id: str, dest_path: Path) -> bool:
    """Restores an audio file from Telegram Bot API into local storage for Range streaming."""
    if not is_configured() or not file_id:
        return False
    try:
        client = get_http_client()
        meta_resp = await client.get(
            f"{_api_base()}/getFile", params={"file_id": file_id}, timeout=15.0
        )
        if meta_resp.status_code != 200 or not meta_resp.json().get("ok"):
            return False
        file_path = (meta_resp.json().get("result") or {}).get("file_path")
        if not file_path:
            return False

        dest_path.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = dest_path.with_suffix(dest_path.suffix + ".part")
        async with client.stream("GET", f"{_file_base()}/{file_path}", timeout=90.0) as dl:
            if dl.status_code != 200:
                return False
            with open(tmp_path, "wb") as out:
                async for chunk in dl.aiter_bytes(chunk_size=128 * 1024):
                    out.write(chunk)
        tmp_path.replace(dest_path)
        return dest_path.is_file() and dest_path.stat().st_size > 0
    except Exception as exc:
        logger.warning("Telegram downloadFile failed: %s", exc)
        return False


async def set_webhook(webhook_url: str) -> dict:
    if not is_configured():
        return {"ok": False, "description": "TELEGRAM_BOT_TOKEN not configured"}
    settings = get_settings()
    payload: dict[str, str] = {"url": webhook_url}
    if settings.TELEGRAM_WEBHOOK_SECRET.strip():
        payload["secret_token"] = settings.TELEGRAM_WEBHOOK_SECRET.strip()
    client = get_http_client()
    resp = await client.post(f"{_api_base()}/setWebhook", json=payload, timeout=15.0)
    return resp.json()
