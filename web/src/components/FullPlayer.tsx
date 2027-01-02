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
import { SpeedSliderSheet } from './SpeedSliderSheet';

type PanelMode = 'player' | 'queue' | 'lyrics';
const SWIPE_TIP_KEY = 'fs_spotify_swipe_tip_seen_v1';

export const FullPlayer: React.FC = () => {
  const isExpanded = usePlayerStore((s) => s.isExpanded);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const queue = usePlayerStore((s) => s.queue);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isPreview = usePlayerStore((s) => s.isPreview);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const volume = usePlayerStore((s) => s.volume);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const isShuffled = usePlayerStore((s) => s.isShuffled);
  const ambientColor = usePlayerStore((s) => s.ambientColor);
  const offlineIds = usePlayerStore((s) => s.offlineIds);
  const downloadingIds = usePlayerStore((s) => s.downloadingIds);

  const setExpanded = usePlayerStore((s) => s.setExpanded);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const seekTo = usePlayerStore((s) => s.seekTo);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const setPlaybackRate = usePlayerStore((s) => s.setPlaybackRate);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const updateTrackLikeLocal = usePlayerStore((s) => s.updateTrackLikeLocal);
  const toggleOfflineTrack = usePlayerStore((s) => s.toggleOfflineTrack);
  const showToast = usePlayerStore((s) => s.showToast);

  const [panelMode, setPanelMode] = useState<PanelMode>('player');
  const [speedSheetOpen, setSpeedSheetOpen] = useState(false);
  const [showSwipeTip, setShowSwipeTip] = useState(() => {
    try {
      return !localStorage.getItem(SWIPE_TIP_KEY);
    } catch {
      return false;
    }
  });
  const [lyrics, setLyrics] = useState<string | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);

  const dismissSwipeTip = () => {
    setShowSwipeTip(false);
    try {
      localStorage.setItem(SWIPE_TIP_KEY, '1');
    } catch {
      // ignore
    }
  };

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
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          drag="y"
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.45 }}
          onDragEnd={(_, info) => {
            if (panelMode === 'player' && (info.offset.y > 105 || info.velocity.y > 480)) {
              dismissSwipeTip();
              setExpanded(false);
            }
          }}
          className="fixed inset-0 z-[80] flex flex-col no-select overflow-hidden"
          style={{
            background: `linear-gradient(180deg, ${ambientColor} 0%, #121212 72%)`,
            paddingTop: 'var(--safe-top)',
            paddingBottom: 'calc(var(--safe-bottom) + 16px)',
          }}
        >
          {/* Header */}
          <div className="px-4 pt-2 pb-1 flex flex-col items-center shrink-0">
            <div className="w-10 h-1 rounded-full bg-white/25 mb-2" />
            <div className="w-full max-w-md flex items-center justify-between">
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="w-11 h-11 rounded-full flex items-center justify-center text-white active:bg-white/10"
                aria-label="Свернуть"
              >
                <ChevronDown className="w-7 h-7" />
              </button>
              <div className="text-center min-w-0 px-2">
                <div className="text-[12px] font-medium text-[#A1A1A6]">
                  {panelMode === 'player'
                    ? 'Сейчас играет'
                    : panelMode === 'queue'
                    ? 'Очередь'
                    : 'Текст песни'}
                </div>
                {panelMode === 'player' && currentTrack.album && (
                  <div className="text-[13px] font-medium text-[#EDEDED] truncate max-w-[200px]">
                    {currentTrack.album}
                  </div>
                )}
              </div>
              <div className="w-11 h-11" />
            </div>
          </div>

          <div className="flex-1 min-h-0 flex flex-col items-center px-6 max-w-md w-full mx-auto gap-2">
            {panelMode === 'player' && (
              <>
                {/* Swipeable Artwork — constrained inside flex slot so it never overlaps title */}
                <div className="relative flex-1 min-h-0 w-full flex items-center justify-center py-2 overflow-hidden">
                  <motion.div
                    key={currentTrack.id}
                    drag={!isPreview ? 'x' : false}
                    dragConstraints={{ left: 0, right: 0 }}
                    dragElastic={0.3}
                    onDragEnd={(_, info) => {
                      if (info.offset.x < -70 || info.velocity.x < -380) {
                        dismissSwipeTip();
                        nextTrack();
                      } else if (info.offset.x > 70 || info.velocity.x > 380) {
                        dismissSwipeTip();
                        prevTrack();
                      }
                    }}
                    animate={{ scale: isPlaying ? 1 : 0.94 }}
                    transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                    className="h-full max-h-[320px] max-w-full aspect-square shadow-[0_16px_40px_rgba(0,0,0,0.5)] rounded overflow-hidden"
                  >
                    <Artwork
                      src={currentTrack.cover_url}
                      alt={currentTrack.title}
                      sizeClass="w-full h-full"
                      roundedClass="rounded"
                    />
                  </motion.div>
                </div>

                {/* Title + Like */}
                <div className="w-full shrink-0 flex items-center justify-between gap-3 pt-1">
                  <div className="min-w-0">
                    <h2 className="text-[20px] font-semibold text-[#EDEDED] truncate">
                      {currentTrack.title}
                    </h2>
                    <p className="text-[15px] text-[#A1A1A6] truncate mt-0.5">
                      {currentTrack.artist}
                    </p>
                  </div>
                  {!isPreview && (
                    <button
                      type="button"
                      onClick={handleToggleLike}
                      className="w-11 h-11 rounded-full flex items-center justify-center active:bg-white/10 shrink-0"
                      aria-label="Нравится"
                    >
                      <Heart
                        className={`w-[24px] h-[24px] ${
                          currentTrack.is_liked
                            ? 'fill-[#1ed760] text-[#1ed760]'
                            : 'text-white/80'
                        }`}
                      />
                    </button>
                  )}
                </div>

                {/* Scrubber */}
                <div className="w-full shrink-0 mt-2">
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
                  <div className="flex justify-between text-[12px] text-white/60 tabular-nums mt-0.5">
                    <span>{formatDuration(currentTime)}</span>
                    <span>-{formatDuration(Math.max(0, duration - currentTime))}</span>
                  </div>
                </div>

                {/* Transport */}
                <div className="w-full shrink-0 flex items-center justify-between mt-1">
                  <button
                    type="button"
                    onClick={toggleShuffle}
                    disabled={isPreview}
                    className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors disabled:opacity-30 ${
                      isShuffled ? 'text-[#1ed760]' : 'text-white/70'
                    }`}
                    aria-label="Перемешать"
                  >
                    <Shuffle className="w-[21px] h-[21px]" />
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
                    className="w-16 h-16 rounded-full bg-[#EDEDED] text-[#121212] flex items-center justify-center active:scale-95 transition-transform"
                    aria-label={isPlaying ? 'Пауза' : 'Играть'}
                  >
                    {isPlaying ? (
                      <Pause className="w-8 h-8 fill-black" />
                    ) : (
                      <Play className="w-8 h-8 fill-black ml-1" />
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
                      repeatMode !== 'off' ? 'text-[#1ed760]' : 'text-white/70'
                    }`}
                    aria-label="Повтор"
                  >
                    {repeatMode === 'one' ? (
                      <Repeat1 className="w-[21px] h-[21px]" />
                    ) : (
                      <Repeat className="w-[21px] h-[21px]" />
                    )}
                  </button>
                </div>

                <div className="w-full hidden sm:flex items-center gap-3 mt-4 px-1">
                  <Volume2 className="w-4 h-4 text-white/60 shrink-0" />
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
                  <p className="text-center text-[#b3b3b3] py-16">Очередь пуста</p>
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
                          className={`flex items-center gap-3 p-2.5 rounded ${
                            active ? 'bg-white/10' : 'bg-[#181818]'
                          }`}
                        >
                          <GripVertical className="w-4 h-4 text-white/35 shrink-0 cursor-grab active:cursor-grabbing" />
                          <Artwork
                            src={t.cover_url}
                            alt={t.title}
                            sizeClass="w-11 h-11"
                            roundedClass="rounded"
                          />
                          <div
                            className="flex-1 min-w-0 cursor-pointer"
                            onClick={() => playTrack(t, queue)}
                          >
                            <div
                              className={`text-[14.5px] font-medium truncate ${
                                active ? 'text-[#1ed760]' : 'text-white'
                              }`}
                            >
                              {t.title}
                            </div>
                            <div className="text-[12.5px] text-[#b3b3b3] truncate">{t.artist}</div>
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
                    <Loader2 className="w-7 h-7 text-[#1ed760] animate-spin" />
                  </div>
                ) : lyrics ? (
                  <pre className="whitespace-pre-wrap font-sans text-[18px] leading-[1.6] font-medium text-[#EDEDED] pb-12">
                    {lyrics}
                  </pre>
                ) : (
                  <div className="text-center text-[#b3b3b3] py-20 text-[15px]">
                    Текст песни пока недоступен
                  </div>
                )}
              </div>
            )}

            {/* One-time onboarding swipe tooltip (open-ui ref 1551351976) */}
            <AnimatePresence>
              {showSwipeTip && panelMode === 'player' && !isPreview && (
                <motion.button
                  type="button"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                  onClick={dismissSwipeTip}
                  className="mb-2 px-3.5 py-1.5 rounded-full bg-white text-[#121212] text-[12px] font-semibold shadow-lg flex items-center gap-1.5 active:scale-95 transition-transform"
                >
                  <span>Свайп по обложке переключает трек</span>
                </motion.button>
              )}
            </AnimatePresence>

            {/* Bottom bar */}
            {!isPreview && (
              <div className="w-full flex items-center justify-between pt-2 shrink-0 gap-1">
                <button
                  type="button"
                  onClick={() => setPanelMode((m) => (m === 'lyrics' ? 'player' : 'lyrics'))}
                  className={`min-h-10 px-3 rounded flex items-center gap-1.5 text-[12px] font-medium transition-colors ${
                    panelMode === 'lyrics'
                      ? 'bg-[#242424] text-[#EDEDED]'
                      : 'text-[#A1A1A6] active:bg-white/10'
                  }`}
                >
                  <Quote className="w-4 h-4" strokeWidth={1.5} />
                  <span>Текст</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSpeedSheetOpen(true)}
                  className={`min-h-10 px-3 rounded flex items-center justify-center text-[12px] font-medium tabular-nums transition-colors ${
                    Math.abs(playbackRate - 1) > 0.01
                      ? 'bg-[#1ED760]/15 text-[#1ED760]'
                      : 'text-[#A1A1A6] active:bg-white/10'
                  }`}
                  aria-label="Скорость воспроизведения"
                >
                  {playbackRate === 1 ? '1×' : `${playbackRate.toFixed(1)}×`}
                </button>
                <button
                  type="button"
                  onClick={() => toggleOfflineTrack(currentTrack)}
                  className={`min-h-10 px-3 rounded flex items-center gap-1.5 text-[12px] font-medium transition-colors ${
                    offlineIds[currentTrack.id]
                      ? 'bg-[#1ED760]/15 text-[#1ED760]'
                      : 'text-[#A1A1A6] active:bg-white/10'
                  }`}
                >
                  {downloadingIds[currentTrack.id] ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#1ED760]" />
                  ) : offlineIds[currentTrack.id] ? (
                    <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
                  ) : (
                    <Download className="w-4 h-4" strokeWidth={1.5} />
                  )}
                  <span>{offlineIds[currentTrack.id] ? 'Офлайн' : 'Кэш'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPanelMode((m) => (m === 'queue' ? 'player' : 'queue'))}
                  className={`min-h-10 px-3 rounded flex items-center gap-1.5 text-[12px] font-medium transition-colors ${
                    panelMode === 'queue'
                      ? 'bg-[#242424] text-[#EDEDED]'
                      : 'text-[#A1A1A6] active:bg-white/10'
                  }`}
                >
                  <ListMusic className="w-4 h-4" strokeWidth={1.5} />
                  <span>Очередь</span>
                </button>
              </div>
            )}
          </div>

          <SpeedSliderSheet
            open={speedSheetOpen}
            value={playbackRate}
            onChange={setPlaybackRate}
            onClose={() => setSpeedSheetOpen(false)}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
};
