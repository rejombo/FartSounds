import type {
  AddTrackResponse,
  AuthResponse,
  PlayerStatePayload,
  Playlist,
  PlaylistDetail,
  ProfileStats,
  SearchResponse,
  Track,
  TrackJob,
  User,
} from '../types';

const ACCESS_TOKEN_KEY = 'fs_access_token';
const REFRESH_TOKEN_KEY = 'fs_refresh_token';

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_TOKEN_KEY);
}

export function setTokens(access: string, refresh: string): void {
  localStorage.setItem(ACCESS_TOKEN_KEY, access);
  localStorage.setItem(REFRESH_TOKEN_KEY, refresh);
}

export function clearTokens(): void {
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
}

let refreshPromise: Promise<boolean> | null = null;

async function tryRefreshToken(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  const refresh = getRefreshToken();
  if (!refresh) return false;

  refreshPromise = (async () => {
    try {
      const resp = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refresh }),
      });
      if (!resp.ok) {
        clearTokens();
        return false;
      }
      const data = (await resp.json()) as AuthResponse;
      setTokens(data.access_token, data.refresh_token);
      return true;
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const token = getAccessToken();
  const headers: Record<string, string> = {
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...((init.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const resp = await fetch(path, { ...init, headers });

  if (resp.status === 401 && retry && !path.startsWith('/api/auth/')) {
    const refreshed = await tryRefreshToken();
    if (refreshed) {
      return request<T>(path, init, false);
    }
    window.dispatchEvent(new CustomEvent('fs:auth-expired'));
  }

  if (!resp.ok) {
    let detail = 'Не удалось выполнить запрос';
    try {
      const errBody = await resp.json();
      if (typeof errBody?.detail === 'string') {
        detail = errBody.detail;
      }
    } catch {
      // keep default neutral message
    }
    throw new ApiError(detail, resp.status);
  }

  if (resp.status === 204) {
    return undefined as unknown as T;
  }

  return (await resp.json()) as T;
}

export function buildStreamUrl(trackId: string): string {
  const token = getAccessToken();
  const q = token ? `?token=${encodeURIComponent(token)}` : '';
  return `/api/stream/${trackId}${q}`;
}

export const api = {
  // Auth
  login: (username: string, password: string) =>
    request<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  register: (username: string, password: string, invite_code: string) =>
    request<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password, invite_code }),
    }),
  me: () => request<User>('/api/auth/me'),
  stats: () => request<ProfileStats>('/api/auth/stats'),

  // Search (supports AbortController signal for instant cancellation on new keystrokes)
  search: (q: string, signal?: AbortSignal) =>
    request<SearchResponse>(`/api/search?q=${encodeURIComponent(q)}`, { signal }),

  // My Wave personalized recommendations
  getWave: (mood: 'all' | 'liked' | 'discover' | 'energy' | 'chill' = 'all', refresh = false) =>
    request<{
      mood: string;
      seed_summary: string;
      seed_artists: string[];
      mixes: {
        id: string;
        title: string;
        subtitle: string;
        seed_artist: string;
        cover_url: string | null;
        mood: string;
      }[];
      items: {
        title: string;
        artist: string;
        album: string | null;
        duration_sec: number;
        cover_url: string | null;
        preview_url: string | null;
        track_hash: string;
        reason: string | null;
        state: 'in_library' | 'in_shared_catalog' | 'needs_fetch';
        existing_track_id: string | null;
        stream_url: string | null;
      }[];
    }>(`/api/wave?mood=${mood}${refresh ? '&refresh=1' : ''}`),

  // Prefetch next track into server/R2 cache
  prefetchTrack: (trackId: string) =>
    request<{ queued: boolean }>(`/api/stream/${trackId}/prefetch`, { method: 'POST' }),

  // Tracks & Library
  getLibrary: (filter: 'all' | 'liked' | 'recent' = 'all', q?: string) => {
    const params = new URLSearchParams({ filter });
    if (q && q.trim()) params.set('q', q.trim());
    return request<Track[]>(`/api/tracks/library?${params.toString()}`);
  },
  getSharedCatalog: (q?: string) => {
    const params = new URLSearchParams();
    if (q && q.trim()) params.set('q', q.trim());
    const qs = params.toString();
    return request<Track[]>(`/api/tracks/shared${qs ? `?${qs}` : ''}`);
  },
  getTrack: (trackId: string) => request<Track>(`/api/tracks/${trackId}`),
  getJobs: () => request<TrackJob[]>('/api/tracks/jobs'),
  addTrack: (payload: {
    title: string;
    artist: string;
    album?: string | null;
    duration_sec?: number;
    cover_url?: string | null;
    dominant_color?: string | null;
    itunes_id?: string | null;
    genius_id?: string | null;
    existing_track_id?: string | null;
  }) =>
    request<AddTrackResponse>('/api/tracks/add', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  removeFromLibrary: (trackId: string) =>
    request<void>(`/api/tracks/${trackId}/library`, { method: 'DELETE' }),
  toggleLike: (trackId: string) =>
    request<Track>(`/api/tracks/${trackId}/like`, { method: 'POST' }),
  recordPlay: (trackId: string) =>
    request<void>(`/api/tracks/${trackId}/play`, { method: 'POST' }),
  getLyrics: (trackId: string) =>
    request<{
      track_id: string;
      title: string;
      artist: string;
      lyrics_text: string | null;
      synced_lyrics?: string | null;
    }>(`/api/tracks/${trackId}/lyrics`),
  getTrackMetadata: (trackId: string) =>
    request<{
      track_id: string;
      album: string | null;
      release_date: string | null;
      label: string | null;
      genres: string[];
      bpm: number;
      isrc: string | null;
      upc?: string | null;
      track_number?: number | null;
      total_tracks?: number | null;
      explicit_lyrics: boolean;
      record_type: string | null;
      contributors: string[];
      cover_url: string | null;
    }>(`/api/tracks/${trackId}/metadata`),

  // Playlists
  getPlaylists: () => request<Playlist[]>('/api/playlists'),
  getPlaylist: (id: string) => request<PlaylistDetail>(`/api/playlists/${id}`),
  createPlaylist: (name: string, description?: string) =>
    request<Playlist>('/api/playlists', {
      method: 'POST',
      body: JSON.stringify({ name, description }),
    }),
  deletePlaylist: (id: string) =>
    request<void>(`/api/playlists/${id}`, { method: 'DELETE' }),
  addTrackToPlaylist: (playlistId: string, trackId: string) =>
    request<{ ok: boolean }>(`/api/playlists/${playlistId}/tracks`, {
      method: 'POST',
      body: JSON.stringify({ track_id: trackId }),
    }),
  removeTrackFromPlaylist: (playlistId: string, trackId: string) =>
    request<void>(`/api/playlists/${playlistId}/tracks/${trackId}`, {
      method: 'DELETE',
    }),
  reorderPlaylist: (playlistId: string, trackIds: string[]) =>
    request<{ ok: boolean }>(`/api/playlists/${playlistId}/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ track_ids: trackIds }),
    }),

  // Player state
  getPlayerState: () => request<PlayerStatePayload>('/api/player-state'),
  savePlayerState: (payload: PlayerStatePayload) =>
    request<PlayerStatePayload>('/api/player-state', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Telegram
  getTelegramStatus: () =>
    request<{
      configured: boolean;
      bot_username: string | null;
      linked: boolean;
      telegram_username: string | null;
      link_url: string | null;
    }>('/api/telegram/status'),
  createTelegramLinkCode: () =>
    request<{ code: string; link_url: string | null }>('/api/telegram/link-code', {
      method: 'POST',
    }),
  unlinkTelegram: () =>
    request<void>('/api/telegram/unlink', { method: 'DELETE' }),
};
