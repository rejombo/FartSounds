import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ExternalLink,
  HardDrive,
  LogOut,
  MoreHorizontal,
  Send,
  Settings,
  Share,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { Artwork } from '../components/Artwork';
import { api } from '../lib/api';
import { pluralizeTracks } from '../lib/format';
import { useT, type Lang } from '../lib/i18n';
import { formatBytes, getOfflineStats } from '../lib/offlineCache';
import { useAuthStore } from '../store/authStore';
import { usePlayerStore } from '../store/playerStore';

type ProfileView = 'main' | 'settings' | 'about';

const LANG_OPTIONS: { code: Lang; label: string }[] = [
  { code: 'ru', label: 'Русский' },
  { code: 'en', label: 'English' },
  { code: 'tt', label: 'Татарча' },
];

export const ProfilePage: React.FC = () => {
  const qc = useQueryClient();
  const { t, lang, setLang } = useT();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const resetOnLogout = usePlayerStore((s) => s.resetOnLogout);
  const clearOfflineCache = usePlayerStore((s) => s.clearOfflineCache);
  const showToast = usePlayerStore((s) => s.showToast);
  const offlineIds = usePlayerStore((s) => s.offlineIds);

  const [view, setView] = useState<ProfileView>('main');
  const [offlineStats, setOfflineStats] = useState({ count: 0, totalBytes: 0 });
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
        showToast(t.tgNotConfigured);
      }
    },
    onError: (err) => {
      showToast(err instanceof Error ? err.message : 'Ошибка');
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

  const handleShare = async () => {
    const username = user?.username || 'user';
    const url = window.location.origin;
    const text = t.shareText(username, url);

    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // fallback if clipboard blocked
    }

    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'FartSounds',
          text,
          url,
        });
        return;
      } catch {
        // user dismissed share sheet
      }
    }

    showToast(t.shareCopied);
  };

  // Dedicated Settings view
  if (view === 'settings') {
    return (
      <div className="h-full safe-scroll max-w-2xl mx-auto pb-[156px] bg-[#121212]">
        <header
          className="px-4 pb-3 flex items-center gap-2 border-b border-white/[0.08]"
          style={{ paddingTop: 'calc(var(--safe-top) + 12px)' }}
        >
          <button
            type="button"
            onClick={() => setView('main')}
            aria-label={t.back}
            className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-[#EDEDED] active:bg-white/10"
          >
            <ChevronLeft className="w-6 h-6" strokeWidth={1.75} />
          </button>
          <h1 className="text-[20px] font-semibold text-[#EDEDED]">{t.settings}</h1>
        </header>

        <div className="px-4 divide-y divide-white/[0.08]">
          {/* Telegram storage */}
          <div className="py-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Send className="w-[18px] h-[18px] text-[#A1A1A6] shrink-0" strokeWidth={1.5} />
              <div className="min-w-0">
                <div className="text-[15px] font-medium text-[#EDEDED] flex items-center gap-1.5">
                  {t.telegramTitle}
                  {tg?.linked && <CheckCircle2 className="w-4 h-4 text-[#1ED760] shrink-0" />}
                </div>
                <div className="text-[12px] text-[#85858B] mt-0.5 truncate">
                  {tg?.linked
                    ? `${t.tgConnected}${tg.telegram_username ? ` (@${tg.telegram_username})` : ''}`
                    : tg?.configured
                    ? t.tgUnlinkedHint
                    : t.tgNotConfigured}
                </div>
              </div>
            </div>
            {tg?.configured &&
              (tg.linked ? (
                <button
                  type="button"
                  onClick={() => unlinkTgMutation.mutate()}
                  disabled={unlinkTgMutation.isPending}
                  className="h-9 px-3.5 rounded border border-white/25 text-[13px] text-[#EDEDED] active:bg-white/10 shrink-0"
                >
                  {t.unlink}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => linkTgMutation.mutate()}
                  disabled={linkTgMutation.isPending}
                  className="h-9 px-3.5 rounded bg-[#1ED760] text-[#121212] text-[13px] font-medium flex items-center gap-1.5 shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {t.link}
                </button>
              ))}
          </div>

          {/* Device offline storage */}
          <div className="py-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <HardDrive className="w-[18px] h-[18px] text-[#A1A1A6] shrink-0" strokeWidth={1.5} />
              <div className="min-w-0">
                <div className="text-[15px] font-medium text-[#EDEDED]">{t.offlineTitle}</div>
                <div className="text-[12px] text-[#85858B] mt-0.5 tabular-nums">
                  {pluralizeTracks(offlineStats.count)} · {formatBytes(offlineStats.totalBytes)}
                </div>
              </div>
            </div>
            {offlineStats.count > 0 && (
              <button
                type="button"
                onClick={() => clearOfflineCache()}
                className="h-9 px-3.5 rounded border border-white/25 text-[13px] text-[#EDEDED] flex items-center gap-1.5 active:bg-white/10 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {t.clear}
              </button>
            )}
          </div>

          {/* Language selector */}
          <div className="py-4">
            <div className="text-[15px] font-medium text-[#EDEDED] mb-3">{t.language}</div>
            <div className="space-y-1">
              {LANG_OPTIONS.map((opt) => {
                const active = lang === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => setLang(opt.code)}
                    className={`w-full h-11 px-3 rounded flex items-center justify-between transition-colors ${
                      active ? 'bg-[#242424] text-[#EDEDED]' : 'text-[#A1A1A6] active:bg-[#181818]'
                    }`}
                  >
                    <span className="text-[14px] font-medium">{opt.label}</span>
                    {active && <Check className="w-4 h-4 text-[#1ED760]" strokeWidth={2} />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Logout */}
          <div className="py-5">
            <button
              type="button"
              onClick={handleLogout}
              className="w-full h-11 rounded bg-[#242424] text-[#EDEDED] text-[14px] font-medium flex items-center justify-center gap-2 active:bg-[#323232] transition-colors"
            >
              <LogOut className="w-4 h-4" strokeWidth={1.5} />
              {t.logout}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Dedicated About / Info view (triggered by "..." icon)
  if (view === 'about') {
    return (
      <div className="h-full safe-scroll max-w-2xl mx-auto pb-[156px] bg-[#121212]">
        <header
          className="px-4 pb-3 flex items-center gap-2 border-b border-white/[0.08]"
          style={{ paddingTop: 'calc(var(--safe-top) + 12px)' }}
        >
          <button
            type="button"
            onClick={() => setView('main')}
            aria-label={t.back}
            className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-[#EDEDED] active:bg-white/10"
          >
            <ChevronLeft className="w-6 h-6" strokeWidth={1.75} />
          </button>
          <h1 className="text-[20px] font-semibold text-[#EDEDED]">{t.about}</h1>
        </header>

        <div className="px-4 py-5 space-y-6">
          <div className="flex items-start gap-3">
            <Smartphone className="w-5 h-5 text-[#1ED760] shrink-0 mt-0.5" strokeWidth={1.6} />
            <div>
              <h2 className="text-[16px] font-semibold text-[#EDEDED]">{t.howToHomeTitle}</h2>
              <p className="text-[14px] leading-relaxed text-[#A1A1A6] mt-1.5">
                {t.howToHomeBody}
              </p>
            </div>
          </div>

          <div className="border-t border-white/[0.08] pt-5 flex items-start gap-3">
            <Send className="w-5 h-5 text-[#1ED760] shrink-0 mt-0.5" strokeWidth={1.6} />
            <div>
              <h2 className="text-[16px] font-semibold text-[#EDEDED]">{t.howToUseTitle}</h2>
              <p className="text-[14px] leading-relaxed text-[#A1A1A6] mt-1.5">
                {t.howToUseBody}
              </p>
            </div>
          </div>

          <div className="border-t border-white/[0.08] pt-5">
            <div className="p-4 rounded bg-[#181818] border border-white/[0.08]">
              <div className="text-[18px] font-semibold text-[#EDEDED]">{t.companyTitle}</div>
              <div className="text-[13px] font-medium text-[#1ED760] mt-0.5">
                {t.companyTagline}
              </div>
              <p className="text-[13px] text-[#A1A1A6] leading-relaxed mt-2">
                {t.companyDesc}
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Main Profile view (matches Spotify profile screenshot)
  return (
    <div
      className="h-full safe-scroll max-w-2xl mx-auto pb-[156px] bg-[#121212]"
      style={{
        backgroundImage: 'linear-gradient(180deg, rgba(241,102,55,0.22) 0%, #121212 220px)',
      }}
    >
      <div className="px-4" style={{ paddingTop: 'calc(var(--safe-top) + 20px)' }}>
        {/* Profile Header */}
        <div className="flex items-center gap-4 mb-5">
          <div className="w-24 h-24 rounded-full bg-[#F16637] flex items-center justify-center text-[40px] font-medium text-[#121212] uppercase shrink-0 select-none">
            {(user?.username || 'U').slice(0, 1)}
          </div>
          <div className="min-w-0">
            <h1 className="text-[26px] font-semibold leading-tight text-[#EDEDED] break-words">
              {user?.username || t.tabProfile}
            </h1>
            <p className="text-[13px] text-[#A1A1A6] mt-1.5 tabular-nums">
              {pluralizeTracks(stats?.total_tracks ?? 0)}
              {' · '}
              <span className="text-[#EDEDED] font-medium">{stats?.liked_tracks ?? 0}</span>{' '}
              {t.likedWord}
            </p>
          </div>
        </div>

        {/* Icon-only Action Row: Share, Settings, More (no "Настройки" text button) */}
        <div className="flex items-center gap-5 mb-8">
          <button
            type="button"
            onClick={handleShare}
            aria-label="Поделиться"
            className="w-9 h-9 flex items-center justify-center text-[#A1A1A6] active:text-[#EDEDED] transition-colors"
          >
            <Share className="w-[22px] h-[22px]" strokeWidth={1.6} />
          </button>

          <button
            type="button"
            onClick={() => setView('settings')}
            aria-label={t.settings}
            className="w-9 h-9 flex items-center justify-center text-[#A1A1A6] active:text-[#EDEDED] transition-colors"
          >
            <Settings className="w-[22px] h-[22px]" strokeWidth={1.6} />
          </button>

          <button
            type="button"
            onClick={() => setView('about')}
            aria-label={t.about}
            className="w-9 h-9 flex items-center justify-center text-[#A1A1A6] active:text-[#EDEDED] transition-colors"
          >
            <MoreHorizontal className="w-[22px] h-[22px]" strokeWidth={1.6} />
          </button>
        </div>

        {/* Playlists Section */}
        <section className="mb-8">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[20px] font-semibold text-[#EDEDED]">{t.playlists}</h2>
            {playlists.length > 0 && (
              <button
                type="button"
                onClick={() => setCreatingPlaylist((v) => !v)}
                className="text-[12px] font-medium text-[#A1A1A6] active:text-[#EDEDED]"
              >
                {creatingPlaylist ? t.cancel : t.create}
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
                placeholder={t.playlistPlaceholder}
                autoFocus
                className="flex-1 h-10 px-3 rounded bg-[#242424] text-[14px] text-[#EDEDED] placeholder:text-[#85858B] focus:outline-none focus:ring-1 focus:ring-white/30"
              />
              <button
                type="submit"
                disabled={!newPlName.trim()}
                className="h-10 px-4 rounded bg-[#1ED760] text-[#121212] text-[13px] font-medium disabled:opacity-40"
              >
                {t.create}
              </button>
            </form>
          )}

          {playlists.length === 0 ? (
            <div className="relative py-2">
              <div
                className="space-y-3 opacity-55 pointer-events-none select-none"
                aria-hidden="true"
              >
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
              <div className="text-center -mt-14 relative z-10 px-4">
                <div className="text-[18px] font-semibold text-[#EDEDED]">{t.noPlaylists}</div>
                <p className="text-[13px] text-[#A1A1A6] mt-1 max-w-xs mx-auto leading-snug">
                  {t.noPlaylistsHint}
                </p>
                <button
                  type="button"
                  onClick={() => setCreatingPlaylist(true)}
                  className="mt-4 h-9 px-5 rounded-full border border-white/30 text-[13px] font-medium text-[#EDEDED] active:bg-white/10 transition-colors"
                >
                  {t.createPlaylist}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {playlists.map((pl) => (
                <div key={pl.id} className="flex items-center gap-3 py-1.5">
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

        {/* Recently Played Section */}
        <section>
          <h2 className="text-[20px] font-semibold text-[#EDEDED] mb-3">{t.recentlyPlayed}</h2>
          {recentTracks.length === 0 ? (
            <p className="text-[13px] text-[#85858B] py-4">{t.noRecent}</p>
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
