from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


# --- Auth ---
class RegisterRequest(BaseModel):
    username: str = Field(min_length=3, max_length=32, pattern=r"^[a-zA-Z0-9_.-]+$")
    password: str = Field(min_length=6, max_length=128)
    invite_code: str = Field(min_length=1, max_length=128)


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: str


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    username: str
    role: str
    created_at: datetime


class AuthResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: UserOut


# --- Tracks & Search ---
TrackStatus = Literal["pending", "queued", "matching", "processing", "ready", "error"]
CatalogState = Literal["in_library", "in_shared_catalog", "needs_fetch"]


class TrackOut(BaseModel):
    id: str
    track_hash: str
    title: str
    artist: str
    album: Optional[str] = None
    duration_sec: int
    cover_url: Optional[str] = None
    dominant_color: Optional[str] = None
    status: str
    has_lyrics: bool = False
    is_liked: bool = False
    play_count: int = 0
    last_played_at: Optional[datetime] = None
    added_at: Optional[datetime] = None
    in_library: bool = False
    stream_url: Optional[str] = None


class TrackLyricsOut(BaseModel):
    track_id: str
    title: str
    artist: str
    lyrics_text: Optional[str] = None
    synced_lyrics: Optional[str] = None


class TrackMetadataOut(BaseModel):
    track_id: str
    album: Optional[str] = None
    release_date: Optional[str] = None
    label: Optional[str] = None
    genres: list[str] = []
    bpm: int = 0
    isrc: Optional[str] = None
    upc: Optional[str] = None
    track_number: Optional[int] = None
    total_tracks: Optional[int] = None
    explicit_lyrics: bool = False
    record_type: Optional[str] = None
    contributors: list[str] = []
    cover_url: Optional[str] = None


class SearchResultItem(BaseModel):
    title: str
    artist: str
    album: Optional[str] = None
    duration_sec: int = 0
    cover_url: Optional[str] = None
    dominant_color: Optional[str] = None
    itunes_id: Optional[str] = None
    genius_id: Optional[str] = None
    preview_url: Optional[str] = None
    track_hash: str
    state: CatalogState
    existing_track_id: Optional[str] = None
    stream_url: Optional[str] = None
    source: Optional[str] = None


class SearchResponse(BaseModel):
    query: str
    items: list[SearchResultItem]


class AddTrackRequest(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    artist: str = Field(min_length=1, max_length=255)
    album: Optional[str] = Field(default=None, max_length=255)
    duration_sec: int = Field(default=0, ge=0, le=36000)
    cover_url: Optional[str] = None
    dominant_color: Optional[str] = None
    itunes_id: Optional[str] = None
    genius_id: Optional[str] = None
    existing_track_id: Optional[str] = None


class TrackJobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    track_id: str
    status: str
    progress_pct: int
    error_message: Optional[str] = None
    title: Optional[str] = None
    artist: Optional[str] = None
    cover_url: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class AddTrackResponse(BaseModel):
    state: Literal["added", "processing"]
    track: TrackOut
    job: Optional[TrackJobOut] = None


# --- Playlists ---
class PlaylistCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=400)


class PlaylistUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=400)


class PlaylistTrackAdd(BaseModel):
    track_id: str


class PlaylistReorder(BaseModel):
    track_ids: list[str]


class PlaylistOut(BaseModel):
    id: str
    name: str
    description: Optional[str] = None
    track_count: int = 0
    cover_urls: list[str] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class PlaylistDetailOut(PlaylistOut):
    tracks: list[TrackOut] = Field(default_factory=list)


# --- Player State ---
RepeatMode = Literal["off", "all", "one"]


class PlayerStateOut(BaseModel):
    current_track_id: Optional[str] = None
    position_sec: float = 0.0
    queue: list[str] = Field(default_factory=list)
    repeat_mode: RepeatMode = "off"
    is_shuffled: bool = False
    volume: float = 1.0
    updated_at: Optional[datetime] = None


class PlayerStateUpdate(BaseModel):
    current_track_id: Optional[str] = None
    position_sec: float = Field(default=0.0, ge=0.0)
    queue: list[str] = Field(default_factory=list)
    repeat_mode: RepeatMode = "off"
    is_shuffled: bool = False
    volume: float = Field(default=1.0, ge=0.0, le=1.0)


# --- Profile Stats ---
class ProfileStatsOut(BaseModel):
    total_tracks: int
    liked_tracks: int
    total_playlists: int
    total_plays: int
    shared_catalog_count: int
