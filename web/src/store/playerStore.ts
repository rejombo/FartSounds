import { create } from 'zustand';
import { api, buildStreamUrl } from '../lib/api';
import { extractDominantColorFromImage, getAmbientColor } from '../lib/color';
import {
  bindMediaSessionHandlers,
  updateMediaSessionMetadata,
  updateMediaSessionPlaybackState,
  updateMediaSessionPosition,
} from '../lib/mediaSession';
import {
  clearAllOfflineTracks,
  getOfflineTrackBlob,
  listOfflineTrackIds,
  removeOfflineTrack,
  saveTrackOffline,
} from '../lib/offlineCache';
import type { RepeatMode, Track } from '../types';

const LOCAL_CACHE_KEY = 'fs_player_cache_v1';

let audioEl: HTMLAudioElement | null = null;
let audioUnlocked = false;
let syncTimer: number | null = null;
let recordedPlayTrackId: string | null = null;
let activeObjectUrl: string | null = null;

/** Reads hardware audioEl.currentTime directly for silky-smooth 60/120fps rhythm games. */
export function getLiveAudioTime(): number {
  return audioEl ? audioEl.currentTime || 0 : 0;
}

function revokeActiveObjectUrl() {
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
}

function ensureAudioElement(store: () => PlayerState): HTMLAudioElement {
  if (!audioEl) {
    audioEl = new Audio();
    audioEl.preload = 'metadata';
    // Important for iOS Safari inline playback
    (audioEl as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;

    audioEl.addEventListener('timeupdate', () => {
      if (!audioEl) return;
      const currentTime = audioEl.currentTime || 0;
      const duration = audioEl.duration || store().duration || 0;
      store()._setProgress(currentTime, duration);
      if (Math.floor(currentTime) % 3 === 0) {
        updateMediaSessionPosition(currentTime, duration);
      }
      // Record play count once track reaches 10s
      const cur = store().currentTrack;
      if (cur && !store().isPreview && currentTime > 10 && recordedPlayTrackId !== cur.id) {
        recordedPlayTrackId = cur.id;
        api.recordPlay(cur.id).catch(() => {});
      }
    });

    audioEl.addEventListener('loadedmetadata', () => {
      if (!audioEl) return;
      const duration = audioEl.duration || store().currentTrack?.duration_sec || 0;
      const pendingSeek = store()._pendingSeekSec;
      if (pendingSeek !== null && pendingSeek > 0 && pendingSeek < duration) {
        try {
          audioEl.currentTime = pendingSeek;
        } catch {
          // ignore if not seekable yet
        }
        store()._clearPendingSeek();
      }
      store()._setProgress(audioEl.currentTime || 0, duration);
      updateMediaSessionPosition(audioEl.currentTime || 0, duration);
    });

    audioEl.addEventListener('play', () => {
      store()._setIsPlaying(true);
      updateMediaSessionPlaybackState(true);
    });

    audioEl.addEventListener('pause', () => {
      store()._setIsPlaying(false);
      updateMediaSessionPlaybackState(false);
      store()._scheduleSync();
    });

    audioEl.addEventListener('ended', () => {
      const s = store();
      if (s.isPreview) {
        if (s.previewQueue.length > 1) {
          s.nextTrack();
        } else {
          s._setIsPlaying(false);
        }
        return;
      }
      if (s.repeatMode === 'one' && audioEl) {
        audioEl.currentTime = 0;
        audioEl.play().catch(() => {});
        return;
      }
      s.nextTrack();
    });

    audioEl.addEventListener('error', () => {
      store()._setIsPlaying(false);
      store().showToast('Трек временно недоступен');
    });

    bindMediaSessionHandlers({
      onPlay: () => store().togglePlay(true),
      onPause: () => store().pause(),
      onPrev: () => store().prevTrack(),
      onNext: () => store().nextTrack(),
      onSeekTo: (time) => store().seekTo(time),
    });
  }
  return audioEl;
}

export interface ToastMessage {
  id: number;
  text: string;
}

interface PlayerState {
  currentTrack: Track | null;
  queue: Track[];
  previewQueue: Track[];
  isPlaying: boolean;
  isExpanded: boolean;
  isPreview: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  playbackRate: number;
  repeatMode: RepeatMode;
  isShuffled: boolean;
  ambientColor: string;
  toast: ToastMessage | null;
  offlineIds: Record<string, boolean>;
  downloadingIds: Record<string, boolean>;
  _pendingSeekSec: number | null;

  unlockAudio: () => void;
  playTrack: (track: Track, contextQueue?: Track[]) => void;
  hydrateOfflineIds: () => Promise<void>;
  toggleOfflineTrack: (track: Track) => Promise<void>;
  clearOfflineCache: () => Promise<void>;
  playPreview: (
    item: {
      title: string;
      artist: string;
      album: string | null;
      cover_url: string | null;
      preview_url: string;
      duration_sec?: number;
    },
    contextPreviews?: {
      title: string;
      artist: string;
      album: string | null;
      cover_url: string | null;
      preview_url: string;
      duration_sec?: number;
    }[]
  ) => void;
  togglePlay: (forcePlay?: boolean) => void;
  pause: () => void;
  seekTo: (seconds: number) => void;
  nextTrack: () => void;
  prevTrack: () => void;
  addToQueue: (track: Track) => void;
  removeFromQueue: (trackId: string) => void;
  reorderQueue: (fromIdx: number, toIdx: number) => void;
  cycleRepeat: () => void;
  toggleShuffle: () => void;
  setVolume: (vol: number) => void;
  setPlaybackRate: (rate: number) => void;
  setExpanded: (expanded: boolean) => void;
  updateTrackLikeLocal: (trackId: string, isLiked: boolean) => void;
  hydrateFromServer: () => Promise<void>;
  showToast: (text: string) => void;
  clearToast: () => void;
  resetOnLogout: () => void;

  _setProgress: (time: number, duration: number) => void;
  _setIsPlaying: (playing: boolean) => void;
  _clearPendingSeek: () => void;
  _scheduleSync: () => void;
}

function saveLocalCache(state: PlayerState) {
  try {
    localStorage.setItem(
      LOCAL_CACHE_KEY,
      JSON.stringify({
        currentTrack: state.currentTrack,
        queue: state.queue.slice(0, 60),
        currentTime: state.currentTime,
        repeatMode: state.repeatMode,
        isShuffled: state.isShuffled,
        volume: state.volume,
      })
    );
  } catch {
    // ignore quota errors
  }
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  currentTrack: null,
  queue: [],
  previewQueue: [],
  isPlaying: false,
  isExpanded: false,
  isPreview: false,
  currentTime: 0,
  duration: 0,
  volume: 1,
  playbackRate: 1,
  repeatMode: 'off',
  isShuffled: false,
  ambientColor: '#2a1f45',
  toast: null,
  offlineIds: {},
  downloadingIds: {},
  _pendingSeekSec: null,

  unlockAudio: () => {
    if (audioUnlocked) return;
    const el = ensureAudioElement(get);
    audioUnlocked = true;
    // Gentle unlock on first gesture without audible glitch
    el.muted = false;
  },

  playTrack: (track, contextQueue) => {
    if (track.status !== 'ready') {
      get().showToast('Трек ещё подготавливается');
      return;
    }
    get().unlockAudio();
    const el = ensureAudioElement(get);
    recordedPlayTrackId = null;

    const currentQueue = contextQueue && contextQueue.length > 0 ? contextQueue : get().queue;
    const inQueue = currentQueue.some((t) => t.id === track.id);
    const nextQueue = inQueue ? currentQueue : [track, ...currentQueue];

    const ambient = getAmbientColor(track.dominant_color, `${track.artist}-${track.title}`);
    set({
      currentTrack: track,
      queue: nextQueue,
      isPreview: false,
      currentTime: 0,
      duration: track.duration_sec || 0,
      ambientColor: ambient,
      _pendingSeekSec: null,
    });

    revokeActiveObjectUrl();
    const isSavedOffline = Boolean(get().offlineIds[track.id]);
    const playFromSource = async () => {
      if (isSavedOffline) {
        const blob = await getOfflineTrackBlob(track.id);
        if (blob) {
          activeObjectUrl = URL.createObjectURL(blob);
          el.src = activeObjectUrl;
          el.volume = get().volume;
          el.playbackRate = get().playbackRate;
          el.play().catch(() => get()._setIsPlaying(false));
          return;
        }
      }
      el.src = buildStreamUrl(track.id);
      el.volume = get().volume;
      el.playbackRate = get().playbackRate;
      el.play().catch(() => {
        get()._setIsPlaying(false);
      });
    };
    void playFromSource();

    updateMediaSessionMetadata(track);
    saveLocalCache(get());
    get()._scheduleSync();

    // Background prefetch of next track in queue so track transitions feel instant
    const idx = nextQueue.findIndex((t) => t.id === track.id);
    if (idx !== -1 && idx + 1 < nextQueue.length) {
      const nextItem = nextQueue[idx + 1];
      if (nextItem.status === 'ready' && nextItem.track_hash !== 'preview') {
        api.prefetchTrack(nextItem.id).catch(() => {});
      }
    }

    if (!track.dominant_color && track.cover_url) {
      extractDominantColorFromImage(track.cover_url).then((hex) => {
        if (hex && get().currentTrack?.id === track.id) {
          set({ ambientColor: getAmbientColor(hex) });
        }
      });
    }
  },

  playPreview: (item, contextPreviews) => {
    get().unlockAudio();
    const el = ensureAudioElement(get);
    const toFakeTrack = (p: {
      title: string;
      artist: string;
      album: string | null;
      cover_url: string | null;
      preview_url: string;
      duration_sec?: number;
    }): Track => ({
      id: `preview-${p.title}-${p.artist}`,
      track_hash: 'preview',
      title: p.title,
      artist: p.artist,
      album: p.album,
      duration_sec: 30,
      cover_url: p.cover_url,
      dominant_color: null,
      status: 'ready',
      has_lyrics: false,
      is_liked: false,
      play_count: 0,
      last_played_at: null,
      added_at: null,
      in_library: false,
      stream_url: p.preview_url,
    });

    const fakeTrack = toFakeTrack(item);
    const nextPreviewQueue =
      contextPreviews && contextPreviews.length > 0
        ? contextPreviews.map(toFakeTrack)
        : get().previewQueue.length > 0 &&
          get().previewQueue.some((t) => t.id === fakeTrack.id)
        ? get().previewQueue
        : [fakeTrack];

    set({
      currentTrack: fakeTrack,
      previewQueue: nextPreviewQueue,
      isPreview: true,
      currentTime: 0,
      duration: 30,
      ambientColor: getAmbientColor(null, `${item.artist}-${item.title}`),
    });
    el.src = item.preview_url;
    el.volume = get().volume;
    el.play().catch(() => {});
    updateMediaSessionMetadata(fakeTrack);
  },

  togglePlay: (forcePlay) => {
    get().unlockAudio();
    const { currentTrack, isPlaying, isPreview } = get();
    if (!currentTrack) return;
    const el = ensureAudioElement(get);

    const shouldPlay = forcePlay !== undefined ? forcePlay : !isPlaying;
    if (shouldPlay) {
      if (!el.src || el.src === window.location.href) {
        if (isPreview && currentTrack.stream_url) {
          el.src = currentTrack.stream_url;
        } else {
          el.src = buildStreamUrl(currentTrack.id);
        }
      }
      el.play().catch(() => {
        get()._setIsPlaying(false);
      });
    } else {
      el.pause();
    }
  },

  pause: () => {
    if (audioEl) {
      audioEl.pause();
    }
  },

  seekTo: (seconds) => {
    const el = ensureAudioElement(get);
    const dur = el.duration || get().duration || 0;
    const target = Math.max(0, Math.min(seconds, dur > 0 ? dur : seconds));
    if (el.readyState >= 1) {
      try {
        el.currentTime = target;
      } catch {
        set({ _pendingSeekSec: target });
      }
    } else {
      set({ _pendingSeekSec: target });
    }
    set({ currentTime: target });
    updateMediaSessionPosition(target, dur);
    get()._scheduleSync();
  },

  nextTrack: () => {
    const { queue, previewQueue, isPreview, currentTrack, repeatMode, isShuffled } = get();
    if (isPreview && previewQueue.length > 0) {
      const idx = previewQueue.findIndex((t) => t.id === currentTrack?.id);
      const nextIdx = (idx + 1) % previewQueue.length;
      const next = previewQueue[nextIdx];
      if (next && next.stream_url) {
        get().playPreview({
          title: next.title,
          artist: next.artist,
          album: next.album,
          cover_url: next.cover_url,
          preview_url: next.stream_url,
          duration_sec: 30,
        });
      }
      return;
    }

    const readyQueue = queue.filter((t) => t.status === 'ready');
    if (readyQueue.length === 0) return;

    if (isShuffled && readyQueue.length > 1) {
      const others = readyQueue.filter((t) => t.id !== currentTrack?.id);
      const next = others[Math.floor(Math.random() * others.length)];
      if (next) get().playTrack(next, queue);
      return;
    }

    const idx = readyQueue.findIndex((t) => t.id === currentTrack?.id);
    if (idx === -1) {
      get().playTrack(readyQueue[0], queue);
      return;
    }
    if (idx + 1 < readyQueue.length) {
      get().playTrack(readyQueue[idx + 1], queue);
    } else if (repeatMode === 'all') {
      get().playTrack(readyQueue[0], queue);
    } else {
      get().pause();
      get().seekTo(0);
    }
  },

  prevTrack: () => {
    const { queue, previewQueue, isPreview, currentTrack, currentTime } = get();
    if (currentTime > 3) {
      get().seekTo(0);
      return;
    }
    if (isPreview && previewQueue.length > 0) {
      const idx = previewQueue.findIndex((t) => t.id === currentTrack?.id);
      const prevIdx = idx > 0 ? idx - 1 : previewQueue.length - 1;
      const prev = previewQueue[prevIdx];
      if (prev && prev.stream_url) {
        get().playPreview({
          title: prev.title,
          artist: prev.artist,
          album: prev.album,
          cover_url: prev.cover_url,
          preview_url: prev.stream_url,
          duration_sec: 30,
        });
      }
      return;
    }
    const readyQueue = queue.filter((t) => t.status === 'ready');
    if (readyQueue.length === 0) return;
    const idx = readyQueue.findIndex((t) => t.id === currentTrack?.id);
    const prevIdx = idx > 0 ? idx - 1 : readyQueue.length - 1;
    get().playTrack(readyQueue[prevIdx], queue);
  },

  addToQueue: (track) => {
    const { queue } = get();
    if (queue.some((t) => t.id === track.id)) {
      get().showToast('Трек уже в очереди');
      return;
    }
    const next = [...queue, track];
    set({ queue: next });
    get().showToast('Добавлено в очередь');
    saveLocalCache(get());
    get()._scheduleSync();
  },

  removeFromQueue: (trackId) => {
    const next = get().queue.filter((t) => t.id !== trackId);
    set({ queue: next });
    saveLocalCache(get());
    get()._scheduleSync();
  },

  reorderQueue: (fromIdx, toIdx) => {
    const next = [...get().queue];
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= next.length || toIdx >= next.length) return;
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    set({ queue: next });
    saveLocalCache(get());
    get()._scheduleSync();
  },

  cycleRepeat: () => {
    const order: RepeatMode[] = ['off', 'all', 'one'];
    const idx = order.indexOf(get().repeatMode);
    set({ repeatMode: order[(idx + 1) % order.length] });
    saveLocalCache(get());
    get()._scheduleSync();
  },

  toggleShuffle: () => {
    set({ isShuffled: !get().isShuffled });
    saveLocalCache(get());
    get()._scheduleSync();
  },

  setVolume: (vol) => {
    const clamped = Math.max(0, Math.min(1, vol));
    set({ volume: clamped });
    if (audioEl) audioEl.volume = clamped;
    saveLocalCache(get());
  },

  setPlaybackRate: (rate) => {
    const clamped = Math.round(Math.max(0.5, Math.min(2.5, rate)) * 10) / 10;
    set({ playbackRate: clamped });
    if (audioEl) audioEl.playbackRate = clamped;
  },

  setExpanded: (expanded) => set({ isExpanded: expanded }),

  updateTrackLikeLocal: (trackId, isLiked) => {
    const cur = get().currentTrack;
    set({
      currentTrack: cur && cur.id === trackId ? { ...cur, is_liked: isLiked } : cur,
      queue: get().queue.map((t) => (t.id === trackId ? { ...t, is_liked: isLiked } : t)),
    });
  },

  hydrateFromServer: async () => {
    // 1. Fast local restore first
    try {
      const raw = localStorage.getItem(LOCAL_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.currentTrack && parsed.currentTrack.track_hash !== 'preview') {
          set({
            currentTrack: parsed.currentTrack,
            queue: Array.isArray(parsed.queue) ? parsed.queue : [],
            currentTime: Number(parsed.currentTime || 0),
            duration: parsed.currentTrack.duration_sec || 0,
            repeatMode: parsed.repeatMode || 'off',
            isShuffled: Boolean(parsed.isShuffled),
            volume: typeof parsed.volume === 'number' ? parsed.volume : 1,
            ambientColor: getAmbientColor(
              parsed.currentTrack.dominant_color,
              `${parsed.currentTrack.artist}-${parsed.currentTrack.title}`
            ),
            _pendingSeekSec: Number(parsed.currentTime || 0),
          });
          updateMediaSessionMetadata(parsed.currentTrack);
        }
      }
    } catch {
      // ignore corrupted cache
    }

    // 2. Sync authoritative state from backend
    try {
      const server = await api.getPlayerState();
      if (server.current_track_id) {
        const track = await api.getTrack(server.current_track_id);
        // Parallel queue hydration instead of sequential awaits
        const ids = server.queue.slice(0, 30);
        const settled = await Promise.allSettled(
          ids.map((tid) => (tid === track.id ? Promise.resolve(track) : api.getTrack(tid)))
        );
        const queueTracks: Track[] = settled
          .filter((r): r is PromiseFulfilledResult<Track> => r.status === 'fulfilled')
          .map((r) => r.value);
        set({
          currentTrack: track,
          queue: queueTracks.length > 0 ? queueTracks : [track],
          currentTime: server.position_sec || 0,
          duration: track.duration_sec || 0,
          repeatMode: server.repeat_mode,
          isShuffled: server.is_shuffled,
          volume: server.volume,
          ambientColor: getAmbientColor(track.dominant_color, `${track.artist}-${track.title}`),
          _pendingSeekSec: server.position_sec || 0,
        });
        updateMediaSessionMetadata(track);
      }
    } catch {
      // offline or unauthenticated
    }
  },

  showToast: (text) => {
    const id = Date.now();
    set({ toast: { id, text } });
    window.setTimeout(() => {
      if (get().toast?.id === id) {
        set({ toast: null });
      }
    }, 2800);
  },

  hydrateOfflineIds: async () => {
    const ids = await listOfflineTrackIds();
    const map: Record<string, boolean> = {};
    for (const id of ids) map[id] = true;
    set({ offlineIds: map });
  },

  toggleOfflineTrack: async (track) => {
    if (track.status !== 'ready') {
      get().showToast('Трек ещё не готов к сохранению');
      return;
    }
    const { offlineIds, downloadingIds } = get();
    if (downloadingIds[track.id]) return;

    if (offlineIds[track.id]) {
      await removeOfflineTrack(track.id);
      const next = { ...get().offlineIds };
      delete next[track.id];
      set({ offlineIds: next });
      get().showToast('Удалено из офлайн-памяти');
      return;
    }

    set({ downloadingIds: { ...get().downloadingIds, [track.id]: true } });
    try {
      await saveTrackOffline(track.id, buildStreamUrl(track.id));
      set({ offlineIds: { ...get().offlineIds, [track.id]: true } });
      get().showToast('Сохранено офлайн на устройство');
    } catch {
      get().showToast('Не удалось сохранить офлайн');
    } finally {
      const nextDl = { ...get().downloadingIds };
      delete nextDl[track.id];
      set({ downloadingIds: nextDl });
    }
  },

  clearOfflineCache: async () => {
    await clearAllOfflineTracks();
    revokeActiveObjectUrl();
    set({ offlineIds: {} });
    get().showToast('Офлайн-кэш очищен');
  },

  clearToast: () => set({ toast: null }),

  resetOnLogout: () => {
    if (audioEl) {
      audioEl.pause();
      audioEl.src = '';
    }
    localStorage.removeItem(LOCAL_CACHE_KEY);
    set({
      currentTrack: null,
      queue: [],
      isPlaying: false,
      isExpanded: false,
      isPreview: false,
      currentTime: 0,
      duration: 0,
      _pendingSeekSec: null,
    });
  },

  _setProgress: (time, duration) => set({ currentTime: time, duration }),
  _setIsPlaying: (playing) => set({ isPlaying: playing }),
  _clearPendingSeek: () => set({ _pendingSeekSec: null }),

  _scheduleSync: () => {
    if (syncTimer) window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => {
      const s = get();
      if (!s.currentTrack || s.isPreview) return;
      saveLocalCache(s);
      api
        .savePlayerState({
          current_track_id: s.currentTrack.id,
          position_sec: s.currentTime,
          queue: s.queue.filter((t) => t.track_hash !== 'preview').map((t) => t.id),
          repeat_mode: s.repeatMode,
          is_shuffled: s.isShuffled,
          volume: s.volume,
        })
        .catch(() => {});
    }, 1500);
  },
}));
