import hmac

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    verify_password,
)
from app.models.entities import Playlist, Track, User, UserLibrary
from app.schemas.dto import (
    AuthResponse,
    LoginRequest,
    ProfileStatsOut,
    RefreshRequest,
    RegisterRequest,
    UserOut,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
async def register(payload: RegisterRequest, db: AsyncSession = Depends(get_db)):
    settings = get_settings()
    if not hmac.compare_digest(payload.invite_code.strip(), settings.INVITE_CODE.strip()):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Неверный инвайт-код",
        )

    username = payload.username.strip().lower()
    existing = await db.execute(select(User).where(User.username == username))
    if existing.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Имя пользователя уже занято",
        )

    # First registered user becomes admin
    total_users = (await db.execute(select(func.count(User.id)))).scalar_one()
    role = "admin" if total_users == 0 else "user"

    user = User(
        username=username,
        password_hash=hash_password(payload.password),
        role=role,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)

    return AuthResponse(
        access_token=create_access_token(user.id),
        refresh_token=create_refresh_token(user.id),
        user=UserOut.model_validate(user),
    )


@router.post("/login", response_model=AuthResponse)
async def login(payload: LoginRequest, db: AsyncSession = Depends(get_db)):
    username = payload.username.strip().lower()
    result = await db.execute(select(User).where(User.username == username))
    user = result.scalar_one_or_none()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Неверный логин или пароль",
        )

    return AuthResponse(
        access_token=create_access_token(user.id),
        refresh_token=create_refresh_token(user.id),
        user=UserOut.model_validate(user),
    )


@router.post("/refresh", response_model=AuthResponse)
async def refresh(payload: RefreshRequest, db: AsyncSession = Depends(get_db)):
    decoded = decode_token(payload.refresh_token, expected_type="refresh")
    if not decoded or "sub" not in decoded:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Недействительный refresh-токен",
        )

    result = await db.execute(select(User).where(User.id == decoded["sub"]))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Пользователь не найден",
        )

    return AuthResponse(
        access_token=create_access_token(user.id),
        refresh_token=create_refresh_token(user.id),
        user=UserOut.model_validate(user),
    )


@router.get("/me", response_model=UserOut)
async def me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


@router.get("/stats", response_model=ProfileStatsOut)
async def stats(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    total_tracks = (
        await db.execute(
            select(func.count(UserLibrary.track_id)).where(UserLibrary.user_id == current_user.id)
        )
    ).scalar_one()

    liked_tracks = (
        await db.execute(
            select(func.count(UserLibrary.track_id)).where(
                UserLibrary.user_id == current_user.id,
                UserLibrary.is_liked.is_(True),
            )
        )
    ).scalar_one()

    total_plays = (
        await db.execute(
            select(func.coalesce(func.sum(UserLibrary.play_count), 0)).where(
                UserLibrary.user_id == current_user.id
            )
        )
    ).scalar_one()

    total_playlists = (
        await db.execute(
            select(func.count(Playlist.id)).where(Playlist.user_id == current_user.id)
        )
    ).scalar_one()

    shared_catalog_count = (
        await db.execute(select(func.count(Track.id)).where(Track.status == "ready"))
    ).scalar_one()

    return ProfileStatsOut(
        total_tracks=total_tracks,
        liked_tracks=liked_tracks,
        total_playlists=total_playlists,
        total_plays=int(total_plays or 0),
        shared_catalog_count=shared_catalog_count,
    )
