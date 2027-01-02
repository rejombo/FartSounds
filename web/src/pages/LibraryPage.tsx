import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Disc3, Heart, Play, Plus, Search, Trash2, X } from 'lucide-react';
import { AddToPlaylistModal } from '../components/AddToPlaylistModal';
import { Artwork } from '../components/Artwork';
import { PullToRefresh } from '../components/PullToRefresh';
import { TrackRow } from '../components/TrackRow';
import { api } from '../lib/api';
import { pluralizeTracks } from '../lib/format';
import { useT } from '../lib/i18n';
import { usePlayerStore } from '../store/playerStore';
import type { Playlist, Track } from '../types';

type LibraryFilter = 'all' | 'liked' | 'recent' | 'playlists';

export const LibraryPage: React.FC = () => {
  const qc = useQueryClient();
  const { t } = useT();
  const playTrack = usePlayerStore((s) => s.playTrack);
  const updateTrackLikeLocal = usePlayerStore((s) => s.updateTrackLikeLocal);
  const showToast = usePlayerStore((s) => s.showToast);

  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [localQuery, setLocalQuery] = useState('');
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [playlistModalTrack, setPlaylistModalTrack] = useState<Track | null>(null);
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [newPlName, setNewPlName] = useState('');

  const apiFilter = filter === 'playlists' ? 'all' : filter;

  const libraryQuery = useQuery({
    queryKey: ['library', apiFilter],
    queryFn: () => api.getLibrary(apiFilter),
    refetchInterval: (query) => {
      const data = query.state.data;
      const hasPending = data?.some(
        (t) => t.status === 'queued' || t.status === 'matching' || t.status === 'processing'
      );
      return hasPending ? 1500 : false;
    },
  });

  const playlistsQuery = useQuery({
    queryKey: ['playlists'],
    queryFn: api.getPlaylists,
    enabled: filter === 'playlists',
  });

  const playlistDetailQuery = useQuery({
    queryKey: ['playlist', selectedPlaylist?.id],
    queryFn: () => api.getPlaylist(selectedPlaylist!.id),
    enabled: Boolean(selectedPlaylist),
  });

  const likeMutation = useMutation({
    mutationFn: (trackId: string) => api.toggleLike(trackId),
    onSuccess: (updated) => {
      updateTrackLikeLocal(updated.id, updated.is_liked);
      qc.invalidateQueries({ queryKey: ['library'] });
      if (selectedPlaylist) {
        qc.invalidateQueries({ queryKey: ['playlist', selectedPlaylist.id] });
      }
    },
  });

  const removeMutation = useMutation({
    mutationFn: (trackId: string) => api.removeFromLibrary(trackId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['library'] });
      showToast('Удалено из аудиотеки');
    },
  });

  const createPlaylistMutation = useMutation({
    mutationFn: (name: string) => api.createPlaylist(name),
    onSuccess: () => {
      setNewPlName('');
      setCreatingPlaylist(false);
      qc.invalidateQueries({ queryKey: ['playlists'] });
      showToast('Плейлист создан');
    },
  });

  const deletePlaylistMutation = useMutation({
    mutationFn: (id: string) => api.deletePlaylist(id),
    onSuccess: () => {
      setSelectedPlaylist(null);
      qc.invalidateQueries({ queryKey: ['playlists'] });
      showToast('Плейлист удалён');
    },
  });

  const removeFromPlaylistMutation = useMutation({
    mutationFn: ({ playlistId, trackId }: { playlistId: string; trackId: string }) =>
      api.removeTrackFromPlaylist(playlistId, trackId),
    onSuccess: () => {
      if (selectedPlaylist) {
        qc.invalidateQueries({ queryKey: ['playlist', selectedPlaylist.id] });
      }
      qc.invalidateQueries({ queryKey: ['playlists'] });
    },
  });

  const filteredTracks = useMemo(() => {
    const items = libraryQuery.data || [];
    const q = localQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        (t.album || '').toLowerCase().includes(q)
    );
  }, [libraryQuery.data, localQuery]);

  const handleRefresh = async () => {
    if (selectedPlaylist) {
      await playlistDetailQuery.refetch();
    } else if (filter === 'playlists') {
      await playlistsQuery.refetch();
    } else {
      await libraryQuery.refetch();
    }
  };

  if (selectedPlaylist) {
    const detail = playlistDetailQuery.data;
    const tracks = detail?.tracks || [];
    return (
      <div className="h-full flex flex-col max-w-2xl mx-auto">
        <div
          className="px-4 pb-3 flex items-center justify-between border-b border-white/[0.08] shrink-0"
          style={{ paddingTop: 'calc(var(--safe-top) + 12px)' }}
        >
          <button
            type="button"
            onClick={() => setSelectedPlaylist(null)}
            className="min-w-[44px] min-h-[44px] -ml-2 flex items-center gap-1 text-[#1ED760] text-[15px] font-semibold"
          >
            <ArrowLeft className="w-5 h-5" />
            Назад
          </button>
          <h1 className="text-[17px] font-semibold text-white truncate px-2">
            {selectedPlaylist.name}
          </h1>
          <button
            type="button"
            onClick={() => deletePlaylistMutation.mutate(selectedPlaylist.id)}
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-white/45 active:text-red-400"
            aria-label="Удалить плейлист"
          >
            <Trash2 className="w-5 h-5" />
          </button>
        </div>

        <PullToRefresh onRefresh={handleRefresh} className="flex-1 pb-[148px]">
          {tracks.length === 0 ? (
            <div className="text-center text-white/45 py-20 px-6 text-[15px]">
              В этом плейлисте пока нет треков
            </div>
          ) : (
            tracks.map((track) => (
              <TrackRow
                key={track.id}
                track={track}
                onPlay={(t) => playTrack(t, tracks)}
                onLike={(t) => likeMutation.mutate(t.id)}
                onRemove={(t) =>
                  removeFromPlaylistMutation.mutate({
                    playlistId: selectedPlaylist.id,
                    trackId: t.id,
                  })
                }
              />
            ))
          )}
        </PullToRefresh>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col max-w-2xl mx-auto bg-[#121212]">
      <header
        className="px-4 pb-3 shrink-0"
        style={{ paddingTop: 'calc(var(--safe-top) + 14px)' }}
      >
        <div className="flex items-center justify-between mb-3">
          <h1 className="text-[28px] font-semibold text-[#EDEDED]">{t.tabLibrary}</h1>
          <div className="flex items-center gap-2">
            {filter !== 'playlists' && filteredTracks.some((t) => t.status === 'ready') && (
              <button
                type="button"
                onClick={() => {
                  const first = filteredTracks.find((t) => t.status === 'ready');
                  if (first) playTrack(first, filteredTracks);
                }}
                className="w-11 h-11 rounded-full bg-[#1ed760] flex items-center justify-center text-black shadow-lg active:scale-95 transition-transform"
                aria-label="Слушать всё"
              >
                <Play className="w-5 h-5 fill-black ml-0.5" />
              </button>
            )}
            {filter === 'playlists' && (
              <button
                type="button"
                onClick={() => setCreatingPlaylist((v) => !v)}
                className="w-11 h-11 rounded-full bg-white/10 flex items-center justify-center text-white active:bg-white/20"
                aria-label="Новый плейлист"
              >
                <Plus className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {/* Spotify-style Filter Pills */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
          {(
            [
              ['all', t.filterAll],
              ['liked', t.liked],
              ['recent', t.filterRecent],
              ['playlists', t.playlists],
            ] as [LibraryFilter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`h-8 px-4 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors shrink-0 ${
                filter === key
                  ? 'bg-[#1ED760] text-[#121212]'
                  : 'bg-[#242424] text-[#EDEDED] active:bg-[#323232]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Quick 2-col Spotify Shortcuts Grid */}
        {filter === 'all' && !localQuery && (libraryQuery.data || []).length > 0 && (
          <div className="grid grid-cols-2 gap-2 mt-3">
            <button
              type="button"
              onClick={() => setFilter('liked')}
              className="h-12 rounded bg-[#181818] border border-white/[0.08] flex items-center gap-2.5 overflow-hidden active:bg-[#242424] transition-colors pr-2"
            >
              <div className="w-12 h-12 bg-[#242424] flex items-center justify-center shrink-0">
                <Heart className="w-4 h-4 fill-[#1ED760] text-[#1ED760]" />
              </div>
              <span className="text-[13px] font-medium text-[#EDEDED] truncate">{t.liked}</span>
            </button>
            {(libraryQuery.data || []).slice(0, 3).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => playTrack(t, filteredTracks)}
                className="h-12 rounded bg-[#181818] border border-white/[0.08] flex items-center gap-2.5 overflow-hidden active:bg-[#242424] transition-colors pr-2 text-left"
              >
                <Artwork
                  src={t.cover_url}
                  alt={t.title}
                  sizeClass="w-12 h-12"
                  roundedClass="rounded-none"
                />
                <span className="text-[12.5px] font-semibold text-white truncate">{t.title}</span>
              </button>
            ))}
          </div>
        )}

        {/* Local quick filter */}
        {filter !== 'playlists' && (
          <div className="relative mt-3">
            <Search className="w-4 h-4 text-[#b3b3b3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={localQuery}
              onChange={(e) => setLocalQuery(e.target.value)}
              placeholder={t.searchInLibrary}
              className="w-full h-10 pl-10 pr-9 rounded bg-[#242424] text-[16px] text-white placeholder:text-[#b3b3b3] focus:outline-none focus:ring-1 focus:ring-white/30"
            />
            {localQuery && (
              <button
                type="button"
                onClick={() => setLocalQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-[#b3b3b3]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* Inline create playlist */}
        {filter === 'playlists' && creatingPlaylist && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (newPlName.trim()) createPlaylistMutation.mutate(newPlName.trim());
            }}
            className="flex gap-2 mt-3"
          >
            <input
              value={newPlName}
              onChange={(e) => setNewPlName(e.target.value)}
              placeholder="Название плейлиста"
              autoFocus
              className="flex-1 h-11 px-3.5 rounded bg-[#242424] text-[15px] text-white placeholder:text-[#9C9B9A] focus:outline-none focus:ring-1 focus:ring-[#1ED760]"
            />
            <button
              type="submit"
              disabled={!newPlName.trim()}
              className="h-11 px-5 rounded bg-[#1ED760] text-black text-[14px] font-medium disabled:opacity-40"
            >
              OK
            </button>
          </form>
        )}
      </header>

      <PullToRefresh onRefresh={handleRefresh} className="flex-1 pb-[148px]">
        {filter === 'playlists' ? (
          <div className="px-4 grid grid-cols-2 gap-3 pt-2">
            {(playlistsQuery.data || []).map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => setSelectedPlaylist(pl)}
                className="text-left p-2.5 rounded bg-[#181818] border border-white/[0.06] active:bg-[#242424] transition-colors"
              >
                <div className="aspect-square rounded-sm overflow-hidden bg-[#242424] mb-2 flex items-center justify-center">
                  {pl.cover_urls.length > 0 ? (
                    <Artwork
                      src={pl.cover_urls[0]}
                      alt={pl.name}
                      sizeClass="w-full h-full"
                      roundedClass="rounded-sm"
                    />
                  ) : (
                    <Disc3 className="w-10 h-10 text-[#9C9B9A]/40" />
                  )}
                </div>
                <div className="text-[15px] font-semibold text-white truncate">{pl.name}</div>
                <div className="text-[12.5px] text-[#9C9B9A] mt-0.5">
                  {pluralizeTracks(pl.track_count)}
                </div>
              </button>
            ))}
            {(playlistsQuery.data || []).length === 0 && (
              <div className="col-span-2 text-center py-20 text-white/45 text-[15px]">
                Плейлистов пока нет
              </div>
            )}
          </div>
        ) : filteredTracks.length === 0 ? (
          <div className="text-center py-20 px-6">
            <Disc3 className="w-12 h-12 text-white/20 mx-auto mb-3" />
            <p className="text-[15px] text-white/50">
              {localQuery
                ? 'Ничего не найдено'
                : filter === 'liked'
                ? 'Пока нет любимых треков'
                : filter === 'recent'
                ? 'История прослушиваний пуста'
                : 'Отправьте аудиофайлы боту @FartSounds1_bot в Telegram, и они появятся здесь'}
            </p>
          </div>
        ) : (
          filteredTracks.map((track) => (
            <TrackRow
              key={track.id}
              track={track}
              onPlay={(t) => playTrack(t, filteredTracks)}
              onLike={(t) => likeMutation.mutate(t.id)}
              onAddToPlaylist={(t) => setPlaylistModalTrack(t)}
              onRemove={(t) => removeMutation.mutate(t.id)}
            />
          ))
        )}
      </PullToRefresh>

      <AddToPlaylistModal
        track={playlistModalTrack}
        onClose={() => setPlaylistModalTrack(null)}
      />
    </div>
  );
};
