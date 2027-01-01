import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe, Search, X } from 'lucide-react';
import { AddToPlaylistModal } from '../components/AddToPlaylistModal';
import { PullToRefresh } from '../components/PullToRefresh';
import { TrackRow } from '../components/TrackRow';
import { api } from '../lib/api';
import { usePlayerStore } from '../store/playerStore';
import type { Track } from '../types';

export const SharedCatalogPage: React.FC = () => {
  const qc = useQueryClient();
  const playTrack = usePlayerStore((s) => s.playTrack);
  const showToast = usePlayerStore((s) => s.showToast);

  const [query, setQuery] = useState('');
  const [playlistModalTrack, setPlaylistModalTrack] = useState<Track | null>(null);

  const sharedQuery = useQuery({
    queryKey: ['shared-catalog', query.trim()],
    queryFn: () => api.getSharedCatalog(query.trim() || undefined),
  });

  const addMutation = useMutation({
    mutationFn: (track: Track) =>
      api.addTrack({
        title: track.title,
        artist: track.artist,
        album: track.album,
        duration_sec: track.duration_sec,
        cover_url: track.cover_url,
        dominant_color: track.dominant_color,
        existing_track_id: track.id,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['shared-catalog'] });
      qc.invalidateQueries({ queryKey: ['library'] });
      showToast('Добавлено в вашу медиатеку');
    },
  });

  const tracks = sharedQuery.data || [];

  return (
    <div className="h-full flex flex-col max-w-2xl mx-auto">
      <header
        className="px-4 pb-3 shrink-0"
        style={{ paddingTop: 'calc(var(--safe-top) + 14px)' }}
      >
        <h1 className="text-[30px] font-bold tracking-[-0.03em] text-white">Общий</h1>
        <p className="text-[13.5px] text-white/50 mt-0.5 mb-3">
          Доступные треки каталога — добавляйте в один клик
        </p>

        <div className="relative">
          <Search className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск в общем каталоге"
            className="w-full h-10 pl-10 pr-9 rounded-xl bg-white/[0.06] border border-white/[0.08] text-[14.5px] text-white placeholder:text-white/35 focus:outline-none focus:border-white/25"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-white/45"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      <PullToRefresh onRefresh={() => sharedQuery.refetch()} className="flex-1 pb-[148px]">
        {tracks.length === 0 ? (
          <div className="text-center py-20 px-6">
            <Globe className="w-12 h-12 text-white/15 mx-auto mb-3" />
            <p className="text-[15px] text-white/50">В общем каталоге пока нет треков</p>
          </div>
        ) : (
          tracks.map((track) => (
            <TrackRow
              key={track.id}
              track={track}
              onPlay={(t) => playTrack(t, tracks)}
              onAddToLibrary={(t) => addMutation.mutate(t)}
              onAddToPlaylist={(t) => setPlaylistModalTrack(t)}
              showLibraryAction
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
