import json

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.entities import Track, User, UserPlayerState
from app.schemas.dto import PlayerStateOut, PlayerStateUpdate

router = APIRouter(prefix="/api/player-state", tags=["player-state"])


@router.get("", response_model=PlayerStateOut)
async def get_player_state(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    state = (
        await db.execute(
            select(UserPlayerState).where(UserPlayerState.user_id == current_user.id)
        )
    ).scalar_one_or_none()
    if not state:
        return PlayerStateOut()

    try:
        queue = json.loads(state.queue_json or "[]")
        if not isinstance(queue, list):
            queue = []
    except json.JSONDecodeError:
        queue = []

    return PlayerStateOut(
        current_track_id=state.current_track_id,
        position_sec=state.position_sec,
        queue=[str(x) for x in queue],
        repeat_mode=state.repeat_mode if state.repeat_mode in ("off", "all", "one") else "off",
        is_shuffled=state.is_shuffled,
        volume=state.volume,
        updated_at=state.updated_at,
    )


@router.put("", response_model=PlayerStateOut)
async def update_player_state(
    payload: PlayerStateUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    valid_track_id = payload.current_track_id
    if valid_track_id:
        exists = (
            await db.execute(select(Track.id).where(Track.id == valid_track_id))
        ).scalar_one_or_none()
        if not exists:
            valid_track_id = None

    state = (
        await db.execute(
            select(UserPlayerState).where(UserPlayerState.user_id == current_user.id)
        )
    ).scalar_one_or_none()
    if not state:
        state = UserPlayerState(user_id=current_user.id)
        db.add(state)

    state.current_track_id = valid_track_id
    state.position_sec = payload.position_sec
    state.queue_json = json.dumps(payload.queue[:200])
    state.repeat_mode = payload.repeat_mode
    state.is_shuffled = payload.is_shuffled
    state.volume = payload.volume
    await db.commit()
    await db.refresh(state)

    return PlayerStateOut(
        current_track_id=state.current_track_id,
        position_sec=state.position_sec,
        queue=payload.queue[:200],
        repeat_mode=payload.repeat_mode,
        is_shuffled=state.is_shuffled,
        volume=state.volume,
        updated_at=state.updated_at,
    )
