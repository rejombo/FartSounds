import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ExternalLink,
  HardDrive,
  LogOut,
  MoreHorizontal,
  Send,
  Settings,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { Artwork } from '../components/Artwork';
import { api } from '../lib/api';
import { pluralizeTracks } from '../lib/format';
import { formatBytes, getOfflineStats } from '../lib/offlineCache';
import { useAuthStore } from '../store/authStore';
import { usePlayerStore } from '../store/playerStore';

export const ProfilePage: React.FC = () => {
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const resetOnLogout = usePlayerStore((s) => s.resetOnLogout);
  const clearOfflineCache = usePlayerStore((s) => s.clearOfflineCache);
  const showToast = usePlayerStore((s) => s.showToast);
  const offlineIds = usePlayerStore((s) => s.offlineIds);

  const [offlineStats, setOfflineStats] = useState({ count: 0, totalBytes: 0 });
  const [showSettings, setShowSettings] = useState(false);
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [newPlName, setNewPlName] = useState('');

  useEffect(() => {
    getOfflineStats().then(setOfflineStats);
  }, [offlineIds]);

  const tgQuery = useQuery({
    queryKey: ['telegram-status'],
    queryFn: api.getTelegramStatus,
    refetchInterval: (q) =>
      q.state.data && !q.state.data.linked && q.state.data.link_url ? 4000 : false,
  });

  const statsQuery = useQuery({
    queryKey: ['profile-stats'],
    queryFn: api.stats,
  });

  const playlistsQuery = useQuery({
    queryKey: ['playlists'],
    queryFn: api.getPlaylists,
  });

  const recentQuery = useQuery({
    queryKey: ['library', 'recent'],
    queryFn: () => api.getLibrary('recent'),
  });

  const linkTgMutation = useMutation({
    mutationFn: api.createTelegramLinkCode,
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['telegram-status'] });
      if (res.link_url) {
        window.open(res.link_url, '_blank', 'noopener,noreferrer');
      } else {
        showToast('Бот пока не настроен');
      }
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Не удалось создать ссылку');
    },
  });

  const unlinkTgMutation = useMutation({
    mutationFn: api.unlinkTelegram,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['telegram-status'] });
      showToast('Telegram отвязан');
    },
  });

  const createPlaylistMutation = useMutation({
    mutationFn: (name: string) => api.createPlaylist(name),
    onSuccess: () => {
      setNewPlName('');
      setCreatingPlaylist(false);
      qc.invalidateQueries({ queryKey: ['playlists'] });
      qc.invalidateQueries({ queryKey: ['profile-stats'] });
      showToast('Плейлист создан');
    },
  });

  const tg = tgQuery.data;
  const stats = statsQuery.data;
  const playlists = playlistsQuery.data || [];
  const recentTracks = (recentQuery.data || []).slice(0, 6);

  const handleLogout = () => {
    resetOnLogout();
    qc.clear();
    logout();
  };

  return (
    <div
      className="h-full safe-scroll max-w-2xl mx-auto pb-[156px] bg-[#121212]"
      style={{
        backgroundImage: 'linear-gradient(180deg, rgba(241,102,55,0.22) 0%, #121212 220px)',
      }}
    >
      <div
        className="px-4"
        style={{ paddingTop: 'calc(var(--safe-top) + 20px)' }}
      >
        {/* Profile Header (matches Spotify profile layout) */}
        <div className="flex items-center gap-4 mb-5">
          <div className="w-24 h-24 rounded-full bg-[#F16637] flex items-center justify-center text-[40px] font-medium text-[#121212] uppercase shrink-0 select-none">
            {(user?.username || 'U').slice(0, 1)}
          </div>
          <div className="min-w-0">
            <h1 className="text-[26px] font-semibold leading-tight text-[#EDEDED] break-words">
              {user?.username || 'Профиль'}
            </h1>
            <p className="text-[13px] text-[#A1A1A6] mt-1.5 tabular-nums">
              <span className="text-[#EDEDED] font-medium">{stats?.total_tracks ?? 0}</span> треков
              {' · '}
              <span className="text-[#EDEDED] font-medium">{stats?.liked_tracks ?? 0}</span> любимых
            </p>
          </div>
        </div>

        {/* Action Row */}
        <div className="flex items-center gap-4 mb-8">
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            className="h-8 px-4 rounded-full border border-white/30 text-[13px] font-medium text-[#EDEDED] active:bg-white/10 transition-colors"
          >
            {showSettings ? 'Готово' : 'Настройки'}
          </button>

          <button
            type="button"
            onClick={() => {
              if (tg?.linked) {
                setShowSettings(true);
              } else if (tg?.configured) {
                linkTgMutation.mutate();
              } else {
                setShowSettings(true);
              }
            }}
            aria-label="Telegram"
            className={`w-9 h-9 flex items-center justify-center transition-colors ${
              tg?.linked ? 'text-[#1ED760]' : 'text-[#A1A1A6] active:text-[#EDEDED]'
            }`}
          >
            <Send className="w-5 h-5" strokeWidth={1.6} />
          </button>

          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            aria-label="Параметры"
            className="w-9 h-9 flex items-center justify-center text-[#A1A1A6] active:text-[#EDEDED] transition-colors"
          >
            <Settings className="w-5 h-5" strokeWidth={1.6} />
          </button>

          <button
            type="button"
            onClick={handleLogout}
            aria-label="Выйти из аккаунта"
            className="w-9 h-9 flex items-center justify-center text-[#A1A1A6] active:text-[#EDEDED] transition-colors ml-auto"
          >
            <MoreHorizontal className="w-5 h-5" strokeWidth={1.6} />
          </button>
        </div>

        {/* Collapsible Minimal Settings Panel (Telegram, Offline, iOS PWA, Logout) */}
        {showSettings && (
          <div className="mb-8 border-y border-white/[0.08] divide-y divide-white/[0.08]">
            <div className="py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Send className="w-[18px] h-[18px] text-[#A1A1A6] shrink-0" strokeWidth={1.5} />
                <div className="min-w-0">
                  <div className="text-[14px] font-medium text-[#EDEDED] flex items-center gap-1.5">
                    Telegram-хранилище
                    {tg?.linked && <CheckCircle2 className="w-3.5 h-3.5 text-[#1ED760] shrink-0" />}
                  </div>
                  <div className="text-[12px] text-[#85858B] truncate">
                    {tg?.linked
                      ? `Подключён${tg.telegram_username ? ` (@${tg.telegram_username})` : ''}`
                      : tg?.configured
                      ? 'Треки будут приходить в ЛС'
                      : 'Бот не настроен на сервере'}
                  </div>
                </div>
              </div>
              {tg?.configured &&
                (tg.linked ? (
                  <button
                    type="button"
                    onClick={() => unlinkTgMutation.mutate()}
                    disabled={unlinkTgMutation.isPending}
                    className="h-8 px-3 rounded border border-white/20 text-[12px] text-[#EDEDED] active:bg-white/10 shrink-0"
                  >
                    Отвязать
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => linkTgMutation.mutate()}
                    disabled={linkTgMutation.isPending}
                    className="h-8 px-3 rounded bg-[#1ED760] text-[#121212] text-[12px] font-medium flex items-center gap-1 shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Привязать
                  </button>
                ))}
            </div>

            <div className="py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <HardDrive className="w-[18px] h-[18px] text-[#A1A1A6] shrink-0" strokeWidth={1.5} />
                <div className="min-w-0">
                  <div className="text-[14px] font-medium text-[#EDEDED]">Офлайн на устройстве</div>
                  <div className="text-[12px] text-[#85858B] tabular-nums">
                    {offlineStats.count} треков · {formatBytes(offlineStats.totalBytes)}
                  </div>
                </div>
              </div>
              {offlineStats.count > 0 && (
                <button
                  type="button"
                  onClick={() => clearOfflineCache()}
                  className="h-8 px-3 rounded border border-white/20 text-[12px] text-[#EDEDED] flex items-center gap-1 active:bg-white/10 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Очистить
                </button>
              )}
            </div>

            <div className="py-3.5 flex items-start gap-3">
              <Smartphone className="w-[18px] h-[18px] text-[#A1A1A6] shrink-0 mt-0.5" strokeWidth={1.5} />
              <div className="text-[12px] leading-relaxed text-[#85858B]">
                На iPhone: Safari → <span className="text-[#EDEDED]">«Поделиться»</span> →{' '}
                <span className="text-[#EDEDED]">«На экран Домой»</span>.
              </div>
            </div>

            <div className="py-3.5">
              <button
                type="button"
                onClick={handleLogout}
                className="h-9 px-3 rounded bg-[#242424] text-[#EDEDED] text-[13px] font-medium flex items-center gap-2 active:bg-[#323232]"
              >
                <LogOut className="w-4 h-4" strokeWidth={1.5} />
                Выйти из аккаунта
              </button>
            </div>
          </div>
        )}

        {/* Playlists Section (mirrors Spotify screenshot) */}
        <section className="mb-8">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[20px] font-semibold text-[#EDEDED]">Плейлисты</h2>
            {playlists.length > 0 && (
              <button
                type="button"
                onClick={() => setCreatingPlaylist((v) => !v)}
                className="text-[12px] font-medium text-[#A1A1A6] active:text-[#EDEDED]"
              >
                {creatingPlaylist ? 'Отмена' : 'Создать'}
              </button>
            )}
          </div>

          {creatingPlaylist && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (newPlName.trim()) createPlaylistMutation.mutate(newPlName.trim());
              }}
              className="flex gap-2 mb-4"
            >
              <input
                value={newPlName}
                onChange={(e) => setNewPlName(e.target.value)}
                placeholder="Название плейлиста"
                autoFocus
                className="flex-1 h-10 px-3 rounded bg-[#242424] text-[14px] text-[#EDEDED] placeholder:text-[#85858B] focus:outline-none focus:ring-1 focus:ring-white/30"
              />
              <button
                type="submit"
                disabled={!newPlName.trim()}
                className="h-10 px-4 rounded bg-[#1ED760] text-[#121212] text-[13px] font-medium disabled:opacity-40"
              >
                Создать
              </button>
            </form>
          )}

          {playlists.length === 0 ? (
            <div className="relative py-2">
              {/* Quiet skeleton rows behind empty state */}
              <div className="space-y-3 opacity-60 pointer-events-none select-none" aria-hidden="true">
                {[0, 1].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="w-14 h-14 rounded-sm bg-[#222222] shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-4/5 rounded-full bg-[#222222]" />
                      <div className="h-2.5 w-2/5 rounded-full bg-[#1B1B1B]" />
                    </div>
                  </div>
                ))}
              </div>
              <div className="text-center -mt-16 relative z-10 px-4">
                <div className="text-[18px] font-semibold text-[#EDEDED]">
                  Плейлистов пока нет
                </div>
                <p className="text-[13px] text-[#A1A1A6] mt-1 max-w-xs mx-auto leading-snug">
                  Собирайте любимые треки в подборки для быстрого доступа.
                </p>
                <button
                  type="button"
                  onClick={() => setCreatingPlaylist(true)}
                  className="mt-4 h-9 px-5 rounded-full border border-white/30 text-[13px] font-medium text-[#EDEDED] active:bg-white/10 transition-colors"
                >
                  Создать плейлист
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {playlists.map((pl) => (
                <div
                  key={pl.id}
                  className="flex items-center gap-3 py-1.5"
                >
                  <Artwork
                    src={pl.cover_urls[0]}
                    alt={pl.name}
                    sizeClass="w-14 h-14"
                    roundedClass="rounded-sm"
                  />
                  <div className="min-w-0">
                    <div className="text-[15px] font-medium text-[#EDEDED] truncate">{pl.name}</div>
                    <div className="text-[12px] text-[#A1A1A6] mt-0.5">
                      {pluralizeTracks(pl.track_count)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recently Played Section (mirrors "Recently played artists") */}
        <section>
          <h2 className="text-[20px] font-semibold text-[#EDEDED] mb-3">Недавно слушали</h2>
          {recentTracks.length === 0 ? (
            <p className="text-[13px] text-[#85858B] py-4">
              Здесь появятся треки, которые вы включали последними.
            </p>
          ) : (
            <div className="space-y-2">
              {recentTracks.map((track) => (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => playTrack(track, recentTracks)}
                  className="w-full flex items-center gap-3 py-1.5 text-left active:bg-white/[0.06] transition-colors rounded-sm"
                >
                  <Artwork
                    src={track.cover_url}
                    alt={track.title}
                    sizeClass="w-12 h-12"
                    roundedClass="rounded-full"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-medium text-[#EDEDED] truncate">
                      {track.artist}
                    </div>
                    <div className="text-[12px] text-[#A1A1A6] truncate mt-0.5">
                      {track.title}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
