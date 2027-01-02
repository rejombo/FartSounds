export interface User {
  id: string;
  username: string;
  role: string;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: User;
}

export interface Track {
  id: string;
  track_hash: string;
  title: string;
  artist: string;
  album: string | null;
  duration_sec: number;
  cover_url: string | null;
  dominant_color: string | null;
  status: 'pending' | 'queued' | 'matching' | 'processing' | 'ready' | 'error' | string;
  has_lyrics: boolean;
  is_liked: boolean;
  play_count: number;
  last_played_at: string | null;
  added_at: string | null;
  in_library: boolean;
  stream_url: string | null;
}

export type CatalogState = 'in_library' | 'in_shared_catalog' | 'needs_fetch';

export interface SearchResultItem {
  title: string;
  artist: string;
  album: string | null;
  duration_sec: number;
  cover_url: string | null;
  dominant_color: string | null;
  itunes_id: string | null;
  genius_id: string | null;
  preview_url: string | null;
  track_hash: string;
  state: CatalogState;
  existing_track_id: string | null;
  stream_url: string | null;
  source?: 'deezer' | 'soundcloud' | string | null;
}

export interface SearchResponse {
  query: string;
  items: SearchResultItem[];
}

export interface TrackJob {
  id: string;
  track_id: string;
  status: 'queued' | 'matching' | 'processing' | 'ready' | 'error' | string;
  progress_pct: number;
  error_message: string | null;
  title: string | null;
  artist: string | null;
  cover_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface AddTrackResponse {
  state: 'added' | 'processing';
  track: Track;
  job: TrackJob | null;
}

export interface Playlist {
  id: string;
  name: string;
  description: string | null;
  track_count: number;
  cover_urls: string[];
  created_at: string;
  updated_at: string;
}

export interface PlaylistDetail extends Playlist {
  tracks: Track[];
}

export type RepeatMode = 'off' | 'all' | 'one';

export interface PlayerStatePayload {
  current_track_id: string | null;
  position_sec: number;
  queue: string[];
  repeat_mode: RepeatMode;
  is_shuffled: boolean;
  volume: number;
}

export interface ProfileStats {
  total_tracks: number;
  liked_tracks: number;
  total_playlists: number;
  total_plays: number;
  shared_catalog_count: number;
}
