import hmac
import secrets
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.entities import User
from app.services import telegram_service

router = APIRouter(prefix="/api/telegram", tags=["telegram"])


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
                # Release chat_id if previously attached to another user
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
                    f"✅ Аккаунт FartSounds ({user.username}) успешно привязан!\n"
                    "Теперь все треки, которые ты добавляешь в медиатеку, будут автоматически приходить сюда с обложкой и метаданными.",
                )
            else:
                await telegram_service.send_text_message(
                    chat_id,
                    "Код привязки не найден или устарел. Сгенерируй новую ссылку в разделе «Профиль» в FartSounds.",
                )
        else:
            await telegram_service.send_text_message(
                chat_id,
                "Привет! Чтобы привязать этот чат к FartSounds, открой раздел «Профиль» в приложении и нажми «Привязать Telegram».",
            )

    return {"ok": True}
