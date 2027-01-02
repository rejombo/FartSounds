import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, Play, Plus, Search, X } from 'lucide-react';

const SoundCloudBadge: React.FC = () => (
  <span
    title="SoundCloud"
    className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded-[4px] bg-[#FF5500]/15 border border-[#FF5500]/40 text-[#FF6A1F] text-[10px] font-semibold leading-none shrink-0"
  >
    <svg viewBox="0 0 24 14" className="w-3.5 h-2 fill-current" aria-hidden="true">
      <path d="M1 9.5a.9.9 0 0 1-1-.9V7a.9.9 0 1 1 1.8 0v1.6a.9.9 0 0 1-.8.9Zm2.6.9a.9.9 0 0 1-1-.9V5.4a.9.9 0 1 1 1.8 0v4.1a.9.9 0 0 1-.8.9Zm2.6 0a.9.9 0 0 1-1-.9V3.9a.9.9 0 1 1 1.8 0v5.6a.9.9 0 0 1-.8.9Zm2.6 0a.9.9 0 0 1-1-.9V2.8a.9.9 0 1 1 1.8 0v6.7a.9.9 0 0 1-.8.9Zm3.3 0a1 1 0 0 1-.9-.9V2.1a5 5 0 0 1 8.4 2.8A3.3 3.3 0 0 1 20.5 11h-8.4v-.6Z" />
    </svg>
    SC
  </span>
);
import { Artwork } from '../components/Artwork';
import { api } from '../lib/api';
import { formatDuration } from '../lib/format';
import { useT } from '../lib/i18n';
import { playFartSound } from '../lib/soundFx';
import { usePlayerStore } from '../store/playerStore';
import type { SearchResultItem } from '../types';

export const SearchPage: React.FC = () => {
  const qc = useQueryClient();
  const { t } = useT();
  const playTrack = usePlayerStore((s) => s.playTrack);
  const playPreview = usePlayerStore((s) => s.playPreview);
  const showToast = usePlayerStore((s) => s.showToast);

  const [input, setInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [addingHash, setAddingHash] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(input.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [input]);

  const searchQuery = useQuery({
    queryKey: ['search', debouncedQuery],
    queryFn: ({ signal }) => {
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
      const timer = window.setTimeout(() => controller.abort(), 9000);
      return api.search(debouncedQuery, controller.signal).finally(() => {
        window.clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
      });
    },
    enabled: debouncedQuery.length >= 2,
    staleTime: 60_000,
    retry: 0,
  });

  const addMutation = useMutation({
    mutationFn: (item: SearchResultItem) =>
      api.addTrack({
        title: item.title,
        artist: item.artist,
        album: item.album,
        duration_sec: item.duration_sec,
        cover_url: item.cover_url,
        dominant_color: item.dominant_color,
        itunes_id: item.itunes_id,
        genius_id: item.genius_id,
        existing_track_id: item.existing_track_id,
      }),
    onMutate: (item) => {
      setAddingHash(item.track_hash);
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['search'] });
      qc.invalidateQueries({ queryKey: ['library'] });
      qc.invalidateQueries({ queryKey: ['track-jobs'] });
      if (res.state === 'added') {
        showToast('Добавлено в аудиотеку');
      } else {
        showToast('Отправлено в аудиотеку — проверь бота');
      }
    },
    onError: () => {
      showToast('Трек временно недоступен');
    },
    onSettled: () => {
      setAddingHash(null);
    },
  });

  const handleQuickListen = async (item: SearchResultItem) => {
    if (item.existing_track_id && item.stream_url) {
      try {
        const track = await api.getTrack(item.existing_track_id);
        playTrack(track);
        return;
      } catch {
        // fallback to preview below
      }
    }
    if (item.preview_url) {
      const searchPreviews = results
        .filter((i): i is typeof i & { preview_url: string } => Boolean(i.preview_url))
        .map((i) => ({
          title: i.title,
          artist: i.artist,
          album: i.album,
          cover_url: i.cover_url,
          preview_url: i.preview_url,
          duration_sec: 30,
        }));
      playPreview(
        {
          title: item.title,
          artist: item.artist,
          album: item.album,
          cover_url: item.cover_url,
          preview_url: item.preview_url,
          duration_sec: 30,
        },
        searchPreviews
      );
      return;
    }
    showToast('Фрагмент недоступен — нажмите «+», чтобы добавить трек');
  };

  const results = searchQuery.data?.items || [];

  return (
    <div className="h-full flex flex-col max-w-2xl mx-auto bg-[#121212]">
      <header
        className="px-4 pb-3 shrink-0"
        style={{ paddingTop: 'calc(var(--safe-top) + 14px)' }}
      >
        <h1 className="text-[28px] font-semibold text-[#EDEDED] mb-3">
          {t.tabSearch}
        </h1>
        <div className="relative">
          <Search className="w-[18px] h-[18px] text-black absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={t.searchPlaceholder}
            autoComplete="off"
            autoCorrect="off"
            className="w-full h-11 pl-11 pr-10 rounded bg-white text-[16px] font-medium text-black placeholder:text-[#555555] focus:outline-none"
          />
          {input && (
            <button
              type="button"
              onClick={() => {
                setInput('');
                setDebouncedQuery('');
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[#555555] active:bg-black/10"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      <div className="flex-1 safe-scroll pb-[148px]">
        {debouncedQuery.length < 2 ? (
          <div className="text-center py-20 px-8">
            <Search className="w-12 h-12 text-white/15 mx-auto mb-3" />
            <p className="text-[15px] text-white/50">
              Введите название песни или имя артиста, чтобы найти и добавить в аудиотеку
            </p>
          </div>
        ) : searchQuery.isFetching && results.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3 text-[#9C9B9A]">
            <Loader2 className="w-7 h-7 animate-spin text-[#1ED760]" />
            <span className="text-[14px]">Подбор предложений</span>
          </div>
        ) : searchQuery.isError && results.length === 0 ? (
          <div className="text-center py-20 px-6 space-y-3">
            <p className="text-[15px] text-[#A1A1A6]">
              Поиск занял слишком много времени или сервер недоступен
            </p>
            <button
              type="button"
              onClick={() => searchQuery.refetch()}
              className="h-9 px-5 rounded-full border border-white/25 text-[13px] font-medium text-[#EDEDED] active:bg-white/10"
            >
              Повторить
            </button>
          </div>
        ) : results.length === 0 ? (
          <div className="text-center py-20 text-white/45 text-[15px]">
            Ничего не найдено по запросу «{debouncedQuery}»
          </div>
        ) : (
          <div>
            {results.map((item) => {
              const isAdding = addingHash === item.track_hash;
              const isInLib = item.state === 'in_library';
              const isShared = item.state === 'in_shared_catalog';
              const isSoundCloud = item.source === 'soundcloud';

              return (
                <motion.div
                  key={`${item.source || 'dz'}-${item.track_hash}-${item.itunes_id || item.genius_id || ''}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="flex items-center gap-3 px-4 py-2.5 min-h-[68px] active:bg-[#242424] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => handleQuickListen(item)}
                    className="relative shrink-0 group"
                    aria-label="Слушать"
                  >
                    <Artwork
                      src={item.cover_url}
                      alt={item.title}
                      sizeClass="w-12 h-12"
                      roundedClass="rounded-sm"
                    />
                    <div className="absolute inset-0 rounded-sm bg-black/35 flex items-center justify-center opacity-90">
                      <Play className="w-4 h-4 fill-white text-white ml-0.5" />
                    </div>
                  </button>

                  <div
                    className="flex-1 min-w-0 cursor-pointer"
                    onClick={() => handleQuickListen(item)}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[15.5px] font-medium text-white truncate">
                        {item.title}
                      </span>
                      {isSoundCloud && <SoundCloudBadge />}
                    </div>
                    <div className="text-[13px] text-white/55 truncate mt-0.5">
                      {item.artist}
                      {item.album && item.album !== 'SoundCloud' ? ` • ${item.album}` : ''}
                    </div>
                    {item.duration_sec > 0 && (
                      <div className="text-[11.5px] text-white/35 tabular-nums mt-0.5">
                        {formatDuration(item.duration_sec)}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isInLib || isAdding}
                    onClick={() => {
                      playFartSound();
                      addMutation.mutate(item);
                    }}
                    className={`min-w-[44px] min-h-[44px] px-3 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                      isInLib
                        ? 'text-[#1ed760] bg-[#1ed760]/12'
                        : isShared
                        ? 'text-white bg-[#282828] active:bg-[#383838]'
                        : 'text-black bg-[#1ed760] active:scale-95'
                    }`}
                    aria-label={isInLib ? 'В аудиотеке' : 'Добавить'}
                  >
                    {isAdding ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : isInLib ? (
                      <Check className="w-5 h-5" />
                    ) : (
                      <Plus className="w-5 h-5" />
                    )}
                  </button>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
