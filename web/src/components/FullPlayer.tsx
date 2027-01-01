import React, { useEffect, useState } from 'react';
import { AnimatePresence, Reorder, motion } from 'framer-motion';
import {
  CheckCircle2,
  ChevronDown,
  Download,
  GripVertical,
  Heart,
  ListMusic,
  Loader2,
  Pause,
  Play,
  Quote,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDuration } from '../lib/format';
import { usePlayerStore } from '../store/playerStore';
import { Artwork } from './Artwork';

type PanelMode = 'player' | 'queue' | 'lyrics';

export const FullPlayer: React.FC = () => {
  const isExpanded = usePlayerStore((s) => s.isExpanded);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const queue = usePlayerStore((s) => s.queue);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isPreview = usePlayerStore((s) => s.isPreview);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const volume = usePlayerStore((s) => s.volume);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const isShuffled = usePlayerStore((s) => s.isShuffled);
  const ambientColor = usePlayerStore((s) => s.ambientColor);

  const setExpanded = usePlayerStore((s) => s.setExpanded);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const seekTo = usePlayerStore((s) => s.seekTo);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const updateTrackLikeLocal = usePlayerStore((s) => s.updateTrackLikeLocal);
  const showToast = usePlayerStore((s) => s.showToast);
  const offlineIds = usePlayerStore((s) => s.offlineIds);
  const downloadingIds = usePlayerStore((s) => s.downloadingIds);
  const toggleOfflineTrack = usePlayerStore((s) => s.toggleOfflineTrack);

  const [panelMode, setPanelMode] = useState<PanelMode>('player');
  const [lyrics, setLyrics] = useState<string | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);

  useEffect(() => {
    setLyrics(null);
    if (panelMode === 'lyrics' && currentTrack && !isPreview) {
      setLyricsLoading(true);
      api
        .getLyrics(currentTrack.id)
        .then((res) => setLyrics(res.lyrics_text))
        .catch(() => setLyrics(null))
        .finally(() => setLyricsLoading(false));
    }
  }, [panelMode, currentTrack?.id, isPreview]);

  const handleToggleLike = async () => {
    if (!currentTrack || isPreview) return;
    try {
      const updated = await api.toggleLike(currentTrack.id);
      updateTrackLikeLocal(currentTrack.id, updated.is_liked);
    } catch {
      showToast('Не удалось обновить лайк');
    }
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <AnimatePresence>
      {isExpanded && currentTrack && (
        <motion.div
          key="full-player"
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ type: 'spring', stiffness: 320, damping: 34 }}
          drag="y"
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.45 }}
          onDragEnd={(_, info) => {
            if (panelMode === 'player' && (info.offset.y > 110 || info.velocity.y > 500)) {
              setExpanded(false);
            }
          }}
          className="fixed inset-0 z-[80] flex flex-col no-select overflow-hidden"
          style={{
            background: `radial-gradient(120% 75% at 50% 10%, ${ambientColor} 0%, #09090c 68%)`,
            paddingTop: 'var(--safe-top)',
            paddingBottom: 'calc(var(--safe-bottom) + 14px)',
          }}
        >
          {/* Handle & Header */}
          <div className="px-5 pt-2.5 pb-2 flex flex-col items-center shrink-0">
            <div className="w-10 h-1 rounded-full bg-white/25 mb-3" />
            <div className="w-full max-w-md flex items-center justify-between">
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="w-11 h-11 rounded-full flex items-center justify-center text-white/80 active:bg-white/10"
                aria-label="Свернуть"
              >
                <ChevronDown className="w-6 h-6" />
              </button>
              <span className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/55">
                {panelMode === 'player'
                  ? isPreview
                    ? 'Фрагмент'
                    : 'Сейчас играет'
                  : panelMode === 'queue'
                  ? 'Очередь'
                  : 'Текст песни'}
              </span>
              <div className="w-11 h-11" />
            </div>
          </div>

          {/* Center Content */}
          <div className="flex-1 min-h-0 flex flex-col items-center justify-between px-6 max-w-md w-full mx-auto">
            {panelMode === 'player' && (
              <>
                {/* Swipeable Artwork */}
                <div className="flex-1 flex items-center justify-center w-full py-3 min-h-0">
                  <motion.div
                    key={currentTrack.id}
                    drag={!isPreview ? 'x' : false}
                    dragConstraints={{ left: 0, right: 0 }}
                    dragElastic={0.35}
                    onDragEnd={(_, info) => {
                      if (info.offset.x < -75 || info.velocity.x < -400) nextTrack();
                      else if (info.offset.x > 75 || info.velocity.x > 400) prevTrack();
                    }}
                    animate={{ scale: isPlaying ? 1 : 0.92 }}
                    transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                    className="w-full max-w-[330px] aspect-square shadow-[0_24px_60px_rgba(0,0,0,0.58)] rounded-3xl overflow-hidden"
                  >
                    <Artwork
                      src={currentTrack.cover_url}
                      alt={currentTrack.title}
                      sizeClass="w-full h-full"
                      roundedClass="rounded-3xl"
                    />
                  </motion.div>
                </div>

                {/* Title + Like */}
                <div className="w-full flex items-center justify-between gap-3 mt-2">
                  <div className="min-w-0">
                    <h2 className="text-[22px] font-bold text-white truncate tracking-[-0.02em]">
                      {currentTrack.title}
                    </h2>
                    <p className="text-[16px] text-white/65 truncate mt-0.5">
                      {currentTrack.artist}
                    </p>
                  </div>
                  {!isPreview && (
                    <button
                      type="button"
                      onClick={handleToggleLike}
                      className="w-12 h-12 rounded-full flex items-center justify-center bg-white/[0.06] active:bg-white/15 shrink-0"
                      aria-label="Нравится"
                    >
                      <Heart
                        className={`w-[22px] h-[22px] ${
                          currentTrack.is_liked
                            ? 'fill-[#ff375f] text-[#ff375f]'
                            : 'text-white/75'
                        }`}
                      />
                    </button>
                  )}
                </div>

                {/* Scrubber */}
                <div className="w-full mt-5">
                  <input
                    type="range"
                    min={0}
                    max={duration > 0 ? duration : 1}
                    step={0.1}
                    value={Math.min(currentTime, duration > 0 ? duration : 1)}
                    onChange={(e) => seekTo(Number(e.target.value))}
                    className="fs-slider"
                    style={{ ['--progress' as string]: `${progressPct}%` }}
                  />
                  <div className="flex justify-between text-[12px] text-white/50 tabular-nums mt-0.5">
                    <span>{formatDuration(currentTime)}</span>
                    <span>-{formatDuration(Math.max(0, duration - currentTime))}</span>
                  </div>
                </div>

                {/* Transport Controls */}
                <div className="w-full flex items-center justify-between mt-4 px-1">
                  <button
                    type="button"
                    onClick={toggleShuffle}
                    disabled={isPreview}
                    className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors disabled:opacity-30 ${
                      isShuffled ? 'text-[#ff375f]' : 'text-white/55'
                    }`}
                    aria-label="Перемешать"
                  >
                    <Shuffle className="w-[20px] h-[20px]" />
                  </button>

                  <button
                    type="button"
                    onClick={prevTrack}
                    disabled={isPreview}
                    className="w-14 h-14 rounded-full flex items-center justify-center text-white active:bg-white/10 disabled:opacity-30"
                    aria-label="Предыдущий"
                  >
                    <SkipBack className="w-8 h-8 fill-white" />
                  </button>

                  <button
                    type="button"
                    onClick={() => togglePlay()}
                    className="w-[72px] h-[72px] rounded-full bg-white text-[#09090c] flex items-center justify-center shadow-xl active:scale-95 transition-transform"
                    aria-label={isPlaying ? 'Пауза' : 'Играть'}
                  >
                    {isPlaying ? (
                      <Pause className="w-8 h-8 fill-[#09090c]" />
                    ) : (
                      <Play className="w-8 h-8 fill-[#09090c] ml-1" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={nextTrack}
                    disabled={isPreview}
                    className="w-14 h-14 rounded-full flex items-center justify-center text-white active:bg-white/10 disabled:opacity-30"
                    aria-label="Следующий"
                  >
                    <SkipForward className="w-8 h-8 fill-white" />
                  </button>

                  <button
                    type="button"
                    onClick={cycleRepeat}
                    disabled={isPreview}
                    className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors disabled:opacity-30 ${
                      repeatMode !== 'off' ? 'text-[#ff375f]' : 'text-white/55'
                    }`}
                    aria-label="Повтор"
                  >
                    {repeatMode === 'one' ? (
                      <Repeat1 className="w-[20px] h-[20px]" />
                    ) : (
                      <Repeat className="w-[20px] h-[20px]" />
                    )}
                  </button>
                </div>

                {/* Volume (useful on desktop/tablets) */}
                <div className="w-full hidden sm:flex items-center gap-3 mt-5 px-2">
                  <Volume2 className="w-4 h-4 text-white/50 shrink-0" />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={volume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    className="fs-slider"
                    style={{ ['--progress' as string]: `${volume * 100}%` }}
                  />
                </div>
              </>
            )}

            {panelMode === 'queue' && (
              <div className="flex-1 w-full safe-scroll py-2 -mx-2 px-2">
                {queue.length === 0 ? (
                  <p className="text-center text-white/45 py-16">Очередь пуста</p>
                ) : (
                  <Reorder.Group
                    axis="y"
                    values={queue}
                    onReorder={(newOrder) => usePlayerStore.setState({ queue: newOrder })}
                    className="space-y-2"
                  >
                    {queue.map((t) => {
                      const active = t.id === currentTrack.id;
                      return (
                        <Reorder.Item
                          key={t.id}
                          value={t}
                          className={`flex items-center gap-3 p-2.5 rounded-2xl border ${
                            active
                              ? 'bg-white/12 border-[#ff375f]/40'
                              : 'bg-white/[0.04] border-white/[0.06]'
                          }`}
                        >
                          <GripVertical className="w-4 h-4 text-white/30 shrink-0 cursor-grab active:cursor-grabbing" />
                          <Artwork
                            src={t.cover_url}
                            alt={t.title}
                            sizeClass="w-11 h-11"
                            roundedClass="rounded-lg"
                          />
                          <div
                            className="flex-1 min-w-0 cursor-pointer"
                            onClick={() => playTrack(t, queue)}
                          >
                            <div
                              className={`text-[14.5px] font-medium truncate ${
                                active ? 'text-[#ff375f]' : 'text-white'
                              }`}
                            >
                              {t.title}
                            </div>
                            <div className="text-[12.5px] text-white/55 truncate">{t.artist}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeFromQueue(t.id)}
                            className="w-10 h-10 rounded-full flex items-center justify-center text-white/45 active:bg-white/10"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </Reorder.Item>
                      );
                    })}
                  </Reorder.Group>
                )}
              </div>
            )}

            {panelMode === 'lyrics' && (
              <div className="flex-1 w-full safe-scroll py-4 px-1">
                {lyricsLoading ? (
                  <div className="flex items-center justify-center py-20">
                    <Loader2 className="w-7 h-7 text-white/60 animate-spin" />
                  </div>
                ) : lyrics ? (
                  <pre className="whitespace-pre-wrap font-sans text-[19px] leading-[1.6] font-semibold text-white/90 pb-12">
                    {lyrics}
                  </pre>
                ) : (
                  <div className="text-center text-white/50 py-20 text-[15px]">
                    Текст песни пока недоступен
                  </div>
                )}
              </div>
            )}

            {/* Bottom Mode Switcher */}
            {!isPreview && (
              <div className="w-full flex items-center justify-center gap-4 pt-4 shrink-0">
                <button
                  type="button"
                  onClick={() => setPanelMode((m) => (m === 'lyrics' ? 'player' : 'lyrics'))}
                  className={`min-w-[48px] min-h-[44px] px-3 rounded-full flex items-center gap-2 text-[13px] font-medium transition-colors ${
                    panelMode === 'lyrics'
                      ? 'bg-white/15 text-white'
                      : 'text-white/55 active:bg-white/10'
                  }`}
                >
                  <Quote className="w-[18px] h-[18px]" />
                  <span>Текст</span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleOfflineTrack(currentTrack)}
                  className={`min-w-[48px] min-h-[44px] px-3 rounded-full flex items-center gap-2 text-[13px] font-medium transition-colors ${
                    offlineIds[currentTrack.id]
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : 'text-white/55 active:bg-white/10'
                  }`}
                >
                  {downloadingIds[currentTrack.id] ? (
                    <Loader2 className="w-[18px] h-[18px] animate-spin text-[#ff375f]" />
                  ) : offlineIds[currentTrack.id] ? (
                    <CheckCircle2 className="w-[18px] h-[18px]" />
                  ) : (
                    <Download className="w-[18px] h-[18px]" />
                  )}
                  <span>{offlineIds[currentTrack.id] ? 'Офлайн' : 'Сохранить'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPanelMode((m) => (m === 'queue' ? 'player' : 'queue'))}
                  className={`min-w-[48px] min-h-[44px] px-3 rounded-full flex items-center gap-2 text-[13px] font-medium transition-colors ${
                    panelMode === 'queue'
                      ? 'bg-white/15 text-white'
                      : 'text-white/55 active:bg-white/10'
                  }`}
                >
                  <ListMusic className="w-[18px] h-[18px]" />
                  <span>Очередь</span>
                </button>
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
