import logging
import os
from pathlib import Path
from typing import Optional

import httpx

logger = logging.getLogger("ingest_hook")

APP_INGEST_URL = (os.getenv("APP_INGEST_URL") or "").strip()
APP_INGEST_SECRET = (os.getenv("APP_INGEST_SECRET") or "").strip()


async def send_to_app_ingest(
    *,
    title: str,
    artist: str,
    duration_sec: int = 0,
    telegram_chat_id: Optional[str | int] = None,
    telegram_file_id: Optional[str] = None,
    telegram_message_id: Optional[int] = None,
    file_size: Optional[int] = None,
    file_name: Optional[str] = None,
    mime_type: Optional[str] = None,
    audio_path: Optional[str] = None,
) -> bool:
    """Forwards a downloaded or received audio track to the FartSounds web backend."""
    if not APP_INGEST_URL or not APP_INGEST_SECRET:
        return False

    headers = {"Authorization": f"Bearer {APP_INGEST_SECRET}"}
    fields = {
        "title": (title or "Untitled Track").strip()[:255],
        "artist": (artist or "Unknown Artist").strip()[:255],
        "duration_sec": str(int(duration_sec or 0)),
    }
    if telegram_chat_id is not None:
        fields["telegram_chat_id"] = str(telegram_chat_id)
    if telegram_file_id:
        fields["telegram_file_id"] = str(telegram_file_id)
    if telegram_message_id is not None:
        fields["telegram_message_id"] = str(int(telegram_message_id))
    if file_size:
        fields["file_size"] = str(int(file_size))
    if file_name:
        fields["file_name"] = str(file_name)
    if mime_type:
        fields["mime_type"] = str(mime_type)

    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            if audio_path and os.path.isfile(audio_path):
                fname = file_name or Path(audio_path).name
                ext = Path(fname).suffix.lower()
                ctype = mime_type or ("audio/mpeg" if ext == ".mp3" else "audio/mp4")
                with open(audio_path, "rb") as f:
                    resp = await client.post(
                        APP_INGEST_URL,
                        headers=headers,
                        data=fields,
                        files={"file": (fname, f, ctype)},
                    )
            else:
                resp = await client.post(
                    APP_INGEST_URL,
                    headers=headers,
                    json={
                        "title": fields["title"],
                        "artist": fields["artist"],
                        "duration_sec": int(duration_sec or 0),
                        "telegram_chat_id": fields.get("telegram_chat_id"),
                        "telegram_file_id": telegram_file_id,
                        "telegram_message_id": telegram_message_id,
                        "file_size": file_size,
                        "file_name": file_name,
                        "mime_type": mime_type,
                    },
                )
            if 200 <= resp.status_code < 300:
                logger.info("Ingested track to web app: %s - %s", artist, title)
                return True
            logger.warning("Ingest HTTP %s: %s", resp.status_code, resp.text[:250])
    except Exception as exc:
        logger.warning("Ingest request failed: %s", exc)
    return False
