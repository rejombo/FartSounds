from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.entities import Playlist, PlaylistTrack, Track, User, UserLibrary
from app.routers.tracks import serialize_track
from app.schemas.dto import (
    PlaylistCreate,
    PlaylistDetailOut,
    PlaylistOut,
    PlaylistReorder,
    PlaylistTrackAdd,
    PlaylistUpdate,
)

router = APIRouter(prefix="/api/playlists", tags=["playlists"])


async def _get_owned_playlist(db: AsyncSession, user_id: str, playlist_id: str) -> Playlist:
    pl = (
        await db.execute(
            select(Playlist).where(Playlist.id == playlist_id, Playlist.user_id == user_id)
        )
    ).scalar_one_or_none()
    if not pl:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Плейлист не найден")
    return pl


async def _build_playlist_summary(db: AsyncSession, pl: Playlist) -> PlaylistOut:
    rows = (
        await db.execute(
            select(Track.cover_url)
            .join(PlaylistTrack, PlaylistTrack.track_id == Track.id)
            .where(PlaylistTrack.playlist_id == pl.id)
            .order_by(PlaylistTrack.position)
        )
    ).scalars().all()
    covers = [c for c in rows if c][:4]
    return PlaylistOut(
        id=pl.id,
        name=pl.name,
        description=pl.description,
        track_count=len(rows),
        cover_urls=covers,
        created_at=pl.created_at,
        updated_at=pl.updated_at,
    )


@router.get("", response_model=list[PlaylistOut])
async def list_playlists(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    playlists = (
        await db.execute(
            select(Playlist)
            .where(Playlist.user_id == current_user.id)
            .order_by(desc(Playlist.updated_at))
        )
    ).scalars().all()
    return [await _build_playlist_summary(db, pl) for pl in playlists]


@router.post("", response_model=PlaylistOut, status_code=status.HTTP_201_CREATED)
async def create_playlist(
    payload: PlaylistCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    pl = Playlist(
        user_id=current_user.id,
        name=payload.name.strip(),
        description=payload.description.strip() if payload.description else None,
    )
    db.add(pl)
    await db.commit()
    await db.refresh(pl)
    return await _build_playlist_summary(db, pl)


@router.get("/{playlist_id}", response_model=PlaylistDetailOut)
async def get_playlist(
    playlist_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    pl = await _get_owned_playlist(db, current_user.id, playlist_id)
    rows = (
        await db.execute(
            select(Track)
            .join(PlaylistTrack, PlaylistTrack.track_id == Track.id)
            .where(PlaylistTrack.playlist_id == pl.id)
            .order_by(PlaylistTrack.position)
        )
    ).scalars().all()

    lib_rows = (
        await db.execute(
            select(UserLibrary).where(UserLibrary.user_id == current_user.id)
        )
    ).scalars().all()
    lib_map = {l.track_id: l for l in lib_rows}
    tracks = [serialize_track(t, lib_map.get(t.id)) for t in rows]
    covers = [t.cover_url for t in tracks if t.cover_url][:4]

    return PlaylistDetailOut(
        id=pl.id,
        name=pl.name,
        description=pl.description,
        track_count=len(tracks),
        cover_urls=covers,
        created_at=pl.created_at,
        updated_at=pl.updated_at,
        tracks=tracks,
    )


@router.patch("/{playlist_id}", response_model=PlaylistOut)
async def update_playlist(
    playlist_id: str,
    payload: PlaylistUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    pl = await _get_owned_playlist(db, current_user.id, playlist_id)
    if payload.name is not None:
        pl.name = payload.name.strip()
    if payload.description is not None:
        pl.description = payload.description.strip() or None
    await db.commit()
    await db.refresh(pl)
    return await _build_playlist_summary(db, pl)


@router.delete("/{playlist_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_playlist(
    playlist_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    pl = await _get_owned_playlist(db, current_user.id, playlist_id)
    await db.delete(pl)
    await db.commit()


@router.post("/{playlist_id}/tracks", status_code=status.HTTP_201_CREATED)
async def add_track_to_playlist(
    playlist_id: str,
    payload: PlaylistTrackAdd,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    pl = await _get_owned_playlist(db, current_user.id, playlist_id)
    track = (await db.execute(select(Track).where(Track.id == payload.track_id))).scalar_one_or_none()
    if not track:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Трек не найден")

    existing = (
        await db.execute(
            select(PlaylistTrack).where(
                PlaylistTrack.playlist_id == pl.id,
                PlaylistTrack.track_id == track.id,
            )
        )
    ).scalar_one_or_none()
    if existing:
        return {"ok": True}

    max_pos = (
        await db.execute(
            select(func.coalesce(func.max(PlaylistTrack.position), -1)).where(
                PlaylistTrack.playlist_id == pl.id
            )
        )
    ).scalar_one()

    db.add(PlaylistTrack(playlist_id=pl.id, track_id=track.id, position=int(max_pos) + 1))
    await db.commit()
    return {"ok": True}


@router.delete("/{playlist_id}/tracks/{track_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_track_from_playlist(
    playlist_id: str,
    track_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    pl = await _get_owned_playlist(db, current_user.id, playlist_id)
    item = (
        await db.execute(
            select(PlaylistTrack).where(
                PlaylistTrack.playlist_id == pl.id,
                PlaylistTrack.track_id == track_id,
            )
        )
    ).scalar_one_or_none()
    if item:
        await db.delete(item)
        await db.commit()


@router.put("/{playlist_id}/reorder")
async def reorder_playlist(
    playlist_id: str,
    payload: PlaylistReorder,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    pl = await _get_owned_playlist(db, current_user.id, playlist_id)
    entries = (
        await db.execute(select(PlaylistTrack).where(PlaylistTrack.playlist_id == pl.id))
    ).scalars().all()
    entry_map = {e.track_id: e for e in entries}
    for idx, tid in enumerate(payload.track_ids):
        if tid in entry_map:
            entry_map[tid].position = idx
    await db.commit()
    return {"ok": True}
