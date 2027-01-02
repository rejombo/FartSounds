import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, Play, Plus, Radio, RefreshCw } from 'lucide-react';
import { Artwork } from '../components/Artwork';
import { api } from '../lib/api';
import { formatDuration } from '../lib/format';
import { useT } from '../lib/i18n';
import { playFartSound } from '../lib/soundFx';
import { usePlayerStore } from '../store/playerStore';

type WaveMood = 'all' | 'liked' | 'discover' | 'energy' | 'chill';

const MOODS: { key: WaveMood; label: string }[] = [
  { key: 'all', label: 'Всё' },
  { key: 'liked', label: 'Любимые' },
  { key: 'discover', label: 'Открытия' },
  { key: 'energy', label: 'Энергия' },
  { key: 'chill', label: 'Спокойно' },
];

export const WavePage: React.FC = () => {
  const qc = useQueryClient();
  const { t } = useT();
  const playTrack = usePlayerStore((s) => s.playTrack);
  const playPreview = usePlayerStore((s) => s.playPreview);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const showToast = usePlayerStore((s) => s.showToast);

  const [mood, setMood] = useState<WaveMood>('all');
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [addingHash, setAddingHash] = useState<string | null>(null);

  const waveQuery = useQuery({
    queryKey: ['wave', mood, refreshNonce],
    queryFn: () => api.getWave(mood, refreshNonce > 0),
    staleTime: 120_000,
  });

  const addMutation = useMutation({
    mutationFn: (item: {
      title: string;
      artist: string;
      album: string | null;
      duration_sec: number;
      cover_url: string | null;
      existing_track_id: string | null;
      track_hash: string;
    }) =>
      api.addTrack({
        title: item.title,
        artist: item.artist,
        album: item.album,
        duration_sec: item.duration_sec,
        cover_url: item.cover_url,
        existing_track_id: item.existing_track_id,
      }),
    onMutate: (item) => setAddingHash(item.track_hash),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['wave'] });
      qc.invalidateQueries({ queryKey: ['library'] });
      if (res.state === 'added') {
        showToast('Добавлено в аудиотеку');
      } else {
        showToast('Отправлено в Telegram — выбери трек и отправь боту');
      }
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Не удалось добавить трек');
    },
    onSettled: () => setAddingHash(null),
  });

  const data = waveQuery.data;
  const items = data?.items || [];
  const mixes = data?.mixes || [];

  const handleListen = async (item: (typeof items)[number]) => {
    if (item.existing_track_id && item.stream_url) {
      try {
        const track = await api.getTrack(item.existing_track_id);
        playTrack(track);
        return;
      } catch {
        // fallback to preview
      }
    }
    if (item.preview_url) {
      const wavePreviews = items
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
        wavePreviews
      );
      return;
    }
    showToast('Фрагмент недоступен');
  };

  const handlePlayWave = () => {
    const first = items.find((i) => i.preview_url || (i.existing_track_id && i.stream_url));
    if (first) void handleListen(first);
  };

  const mosaicCovers = items
    .map((i) => i.cover_url)
    .filter((c): c is string => Boolean(c))
    .slice(0, 4);

  return (
    <div className="h-full flex flex-col max-w-2xl mx-auto bg-[#121212]">
      <header
        className="px-4 pb-3 shrink-0"
        style={{ paddingTop: 'calc(var(--safe-top) + 16px)' }}
      >
        <div className="flex items-center justify-between mb-3">
          <h1 className="text-[28px] font-semibold text-[#EDEDED]">{t.tabWave}</h1>
          <button
            type="button"
            onClick={() => setRefreshNonce((n) => n + 1)}
            disabled={waveQuery.isFetching}
            aria-label="Обновить волну"
            className="w-9 h-9 rounded flex items-center justify-center bg-[#242424] text-[#A1A1A6] active:text-[#EDEDED] transition-colors disabled:opacity-50"
          >
            <RefreshCw
              className={`w-4 h-4 ${waveQuery.isFetching ? 'animate-spin text-[#1ED760]' : ''}`}
              strokeWidth={1.75}
            />
          </button>
        </div>

        {/* Mood Selector Pills */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          {MOODS.map((m) => {
            const active = mood === m.key;
            return (
              <button
                key={m.key}
                type="button"
                onClick={() => setMood(m.key)}
                className={`h-8 px-4 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors shrink-0 ${
                  active
                    ? 'bg-[#1ED760] text-[#121212]'
                    : 'bg-[#242424] text-[#EDEDED] active:bg-[#323232]'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </header>

      <div className="flex-1 safe-scroll pb-[148px] px-4 space-y-6">
        {/* Hero Wave Card — One bright focused moment */}
        <section className="rounded bg-[#181818] border border-white/[0.08] p-4 flex items-center gap-4">
          <div className="w-20 h-20 rounded-sm overflow-hidden bg-[#242424] shrink-0 grid grid-cols-2 grid-rows-2 gap-[1px]">
            {mosaicCovers.length >= 4 ? (
              mosaicCovers.map((src, i) => (
                <img
                  key={i}
                  src={src}
                  alt=""
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
              ))
            ) : (
              <div className="col-span-2 row-span-2 flex items-center justify-center">
                <Radio className="w-8 h-8 text-[#1ED760]" strokeWidth={1.6} />
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="text-[16px] font-semibold text-[#EDEDED] truncate">
              Персональный поток
            </div>
            <p className="text-[12px] text-[#A1A1A6] mt-1 line-clamp-2">
              {data?.seed_summary || 'Подбираем треки по вашей аудиотеке и плейлистам'}
            </p>
          </div>

          <button
            type="button"
            onClick={handlePlayWave}
            disabled={items.length === 0}
            aria-label="Запустить волну"
            className="w-11 h-11 rounded-full bg-[#1ED760] text-[#121212] flex items-center justify-center shrink-0 active:scale-95 transition-transform disabled:opacity-40"
          >
            <Play className="w-5 h-5 fill-[#121212] ml-0.5" />
          </button>
        </section>

        {/* Horizontal Personalized Mixes Shelf (Playlists + Artists) */}
        {mixes.length > 0 && (
          <section>
            <h2 className="text-[16px] font-semibold text-[#EDEDED] mb-3">
              Миксы по вашим вкусам
            </h2>
            <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
              {mixes.map((mix) => (
                <button
                  key={mix.id}
                  type="button"
                  onClick={() => {
                    const match = items.find(
                      (it) =>
                        it.reason &&
                        it.reason.toLowerCase().includes(mix.seed_artist.toLowerCase())
                    );
                    if (match) void handleListen(match);
                    else setMood((mix.mood as WaveMood) || 'all');
                  }}
                  className="w-36 shrink-0 text-left rounded bg-[#181818] border border-white/[0.06] p-2.5 active:bg-[#242424] transition-colors"
                >
                  <Artwork
                    src={mix.cover_url}
                    alt={mix.title}
                    sizeClass="w-full aspect-square"
                    roundedClass="rounded-sm"
                  />
                  <div className="text-[13px] font-medium text-[#EDEDED] truncate mt-2">
                    {mix.title}
                  </div>
                  <div className="text-[12px] text-[#A1A1A6] truncate mt-0.5">
                    {mix.subtitle}
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Wave Track Feed */}
        <section>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[16px] font-semibold text-[#EDEDED]">Похожие треки</h2>
            {items.length > 0 && (
              <span className="text-[12px] text-[#85858B] tabular-nums">{items.length}</span>
            )}
          </div>

          {waveQuery.isLoading ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-[#A1A1A6]">
              <Loader2 className="w-6 h-6 animate-spin text-[#1ED760]" />
              <span className="text-[13px]">Собираем вашу волну</span>
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <p className="text-[14px] text-[#A1A1A6]">
                Не удалось подобрать треки для этого фильтра
              </p>
              <button
                type="button"
                onClick={() => setMood('all')}
                className="h-9 px-4 rounded-full border border-white/25 text-[13px] text-[#EDEDED]"
              >
                Показать всё
              </button>
            </div>
          ) : (
            <div className="-mx-4 divide-y divide-white/[0.04]">
              {items.map((item) => {
                const isAdding = addingHash === item.track_hash;
                const isInLib = item.state === 'in_library';
                const isCurrent =
                  currentTrack?.title === item.title && currentTrack?.artist === item.artist;

                return (
                  <div
                    key={item.track_hash}
                    className="flex items-center gap-3 px-4 py-2.5 min-h-[64px] active:bg-[#181818] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => handleListen(item)}
                      className="relative shrink-0"
                      aria-label="Слушать фрагмент"
                    >
                      <Artwork
                        src={item.cover_url}
                        alt={item.title}
                        sizeClass="w-12 h-12"
                        roundedClass="rounded-sm"
                      />
                      <div className="absolute inset-0 rounded-sm bg-black/35 flex items-center justify-center">
                        <Play className="w-4 h-4 fill-white text-white ml-0.5" />
                      </div>
                    </button>

                    <div
                      className="flex-1 min-w-0 cursor-pointer"
                      onClick={() => handleListen(item)}
                    >
                      <div
                        className={`text-[15px] font-medium truncate flex items-center gap-1.5 ${
                          isCurrent ? 'text-[#1ED760]' : 'text-[#EDEDED]'
                        }`}
                      >
                        {isCurrent && isPlaying && (
                          <span
                            className="inline-flex items-end gap-[2px] h-3 shrink-0"
                            aria-hidden="true"
                          >
                            <span className="w-[2px] h-full bg-[#1ED760] rounded-sm eq-bar" />
                            <span className="w-[2px] h-full bg-[#1ED760] rounded-sm eq-bar eq-bar-2" />
                            <span className="w-[2px] h-full bg-[#1ED760] rounded-sm eq-bar eq-bar-3" />
                          </span>
                        )}
                        <span className="truncate">{item.title}</span>
                      </div>
                      <div className="text-[13px] text-[#A1A1A6] truncate mt-0.5">
                        {item.artist}
                        {item.duration_sec > 0 ? ` · ${formatDuration(item.duration_sec)}` : ''}
                      </div>
                      {item.reason && (
                        <div className="text-[12px] text-[#85858B] truncate mt-0.5">
                          {item.reason}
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
                      className={`w-9 h-9 rounded flex items-center justify-center shrink-0 transition-colors ${
                        isInLib
                          ? 'text-[#1ED760] bg-[#181818]'
                          : 'text-[#EDEDED] bg-[#242424] border border-white/[0.08] active:bg-[#323232]'
                      }`}
                      aria-label={isInLib ? 'В аудиотеке' : 'Добавить'}
                    >
                      {isAdding ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : isInLib ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Plus className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
