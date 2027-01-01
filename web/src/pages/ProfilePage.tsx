import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Disc3,
  ExternalLink,
  HardDrive,
  Heart,
  ListMusic,
  LogOut,
  Play,
  Send,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatBytes, getOfflineStats } from '../lib/offlineCache';
import { useAuthStore } from '../store/authStore';
import { usePlayerStore } from '../store/playerStore';

export const ProfilePage: React.FC = () => {
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const resetOnLogout = usePlayerStore((s) => s.resetOnLogout);
  const clearOfflineCache = usePlayerStore((s) => s.clearOfflineCache);
  const showToast = usePlayerStore((s) => s.showToast);
  const offlineIds = usePlayerStore((s) => s.offlineIds);
  const [offlineStats, setOfflineStats] = useState({ count: 0, totalBytes: 0 });

  useEffect(() => {
    getOfflineStats().then(setOfflineStats);
  }, [offlineIds]);

  const tgQuery = useQuery({
    queryKey: ['telegram-status'],
    queryFn: api.getTelegramStatus,
    refetchInterval: (q) => (q.state.data && !q.state.data.linked && q.state.data.link_url ? 4000 : false),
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

  const tg = tgQuery.data;

  const statsQuery = useQuery({
    queryKey: ['profile-stats'],
    queryFn: api.stats,
  });

  const stats = statsQuery.data;

  const handleLogout = () => {
    resetOnLogout();
    qc.clear();
    logout();
  };

  return (
    <div
      className="h-full safe-scroll max-w-2xl mx-auto px-4 pb-[156px]"
      style={{ paddingTop: 'calc(var(--safe-top) + 14px)' }}
    >
      <h1 className="text-[30px] font-bold tracking-[-0.03em] text-white mb-5">Профиль</h1>

      {/* User Card */}
      <div className="glass-panel rounded-3xl p-5 flex items-center gap-4 mb-5">
        <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#ff375f] to-[#791f48] flex items-center justify-center text-[26px] font-bold text-white uppercase shrink-0">
          {(user?.username || 'U').slice(0, 1)}
        </div>
        <div className="min-w-0">
          <div className="text-[20px] font-bold text-white truncate">{user?.username}</div>
          <div className="text-[13px] text-white/50 mt-0.5">
            {user?.role === 'admin' ? 'Администратор' : 'Участник'} • FartSounds
          </div>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 gap-3 mb-5">
        <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-4">
          <Disc3 className="w-5 h-5 text-[#ff375f] mb-2" />
          <div className="text-[26px] font-bold text-white tabular-nums">
            {stats?.total_tracks ?? 0}
          </div>
          <div className="text-[12.5px] text-white/50">В медиатеке</div>
        </div>
        <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-4">
          <Heart className="w-5 h-5 text-[#ff375f] mb-2" />
          <div className="text-[26px] font-bold text-white tabular-nums">
            {stats?.liked_tracks ?? 0}
          </div>
          <div className="text-[12.5px] text-white/50">Любимые</div>
        </div>
        <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-4">
          <ListMusic className="w-5 h-5 text-white/70 mb-2" />
          <div className="text-[26px] font-bold text-white tabular-nums">
            {stats?.total_playlists ?? 0}
          </div>
          <div className="text-[12.5px] text-white/50">Плейлисты</div>
        </div>
        <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-4">
          <Play className="w-5 h-5 text-white/70 mb-2" />
          <div className="text-[26px] font-bold text-white tabular-nums">
            {stats?.total_plays ?? 0}
          </div>
          <div className="text-[12.5px] text-white/50">Прослушиваний</div>
        </div>
      </div>

      {/* Telegram Storage & DM Delivery Card */}
      <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-4 mb-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 flex items-center justify-center shrink-0">
              <Send className="w-5 h-5 text-sky-400" />
            </div>
            <div className="min-w-0">
              <div className="text-[14.5px] font-semibold text-white flex items-center gap-1.5">
                Telegram-хранилище
                {tg?.linked && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
              </div>
              <div className="text-[12.5px] text-white/50 mt-0.5 leading-snug">
                {tg?.linked
                  ? `Подключён${tg.telegram_username ? ` (@${tg.telegram_username})` : ''} — треки приходят в ЛС`
                  : tg?.configured
                  ? 'Привяжи бота — все треки будут сохраняться и приходить в ЛС с обложкой'
                  : 'Бот ещё не подключён на сервере'}
              </div>
            </div>
          </div>
        </div>

        {tg?.configured && (
          <div className="mt-3 flex gap-2">
            {tg.linked ? (
              <button
                type="button"
                onClick={() => unlinkTgMutation.mutate()}
                disabled={unlinkTgMutation.isPending}
                className="h-10 px-4 rounded-xl bg-white/[0.07] text-white/75 text-[13px] font-medium active:bg-white/15"
              >
                Отвязать
              </button>
            ) : (
              <button
                type="button"
                onClick={() => linkTgMutation.mutate()}
                disabled={linkTgMutation.isPending}
                className="h-10 px-4 rounded-xl bg-sky-500 text-white text-[13.5px] font-semibold flex items-center gap-1.5 active:bg-sky-500/80"
              >
                <ExternalLink className="w-4 h-4" />
                Привязать Telegram
              </button>
            )}
          </div>
        )}
      </div>

      {/* Offline Storage Card */}
      <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-4 flex items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-3 min-w-0">
          <HardDrive className="w-5 h-5 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-[14px] font-semibold text-white">Офлайн на устройстве</div>
            <div className="text-[12.5px] text-white/50">
              {offlineStats.count} треков • {formatBytes(offlineStats.totalBytes)}
            </div>
          </div>
        </div>
        {offlineStats.count > 0 && (
          <button
            type="button"
            onClick={() => clearOfflineCache()}
            className="min-h-[40px] px-3 rounded-xl bg-white/[0.07] text-white/75 text-[12.5px] font-medium flex items-center gap-1.5 active:bg-white/15 shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Очистить
          </button>
        )}
      </div>

      {/* iOS PWA Tip */}
      <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-4 flex items-start gap-3 mb-5">
        <Smartphone className="w-5 h-5 text-white/60 shrink-0 mt-0.5" />
        <div className="text-[13px] leading-relaxed text-white/60">
          На iPhone откройте FartSounds в Safari, нажмите <strong className="text-white/85">«Поделиться»</strong> → <strong className="text-white/85">«На экран Домой»</strong>, чтобы запускать приложение на весь экран.
        </div>
      </div>

      <button
        type="button"
        onClick={handleLogout}
        className="w-full h-12 rounded-2xl bg-white/[0.06] border border-white/[0.09] text-red-400 font-semibold text-[15px] flex items-center justify-center gap-2 active:bg-white/10 transition-colors"
      >
        <LogOut className="w-4 h-4" />
        Выйти из аккаунта
      </button>
    </div>
  );
};
