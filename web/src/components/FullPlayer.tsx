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
  const playTrack = usePlayerStore((s) => s.playTrack);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const updateTrackLikeLocal = usePlayerStore((s) => s.updateTrackLikeLocal);
  const toggleOfflineTrack = usePlayerStore((s) => s.toggleOfflineTrack);
  const showToast = usePlayerStore((s) => s.showToast);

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
            if (panelMode === 'player' && (info.offset.y > 105 || info.velocity.y > 480)) {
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
                <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-white/70">
                  {panelMode === 'player'
                    ? 'Сейчас играет'
                    : panelMode === 'queue'
                    ? 'Очередь'
                    : 'Текст песни'}
                </div>
                {panelMode === 'player' && currentTrack.album && (
                  <div className="text-[12.5px] font-semibold text-white truncate max-w-[200px]">
                    {currentTrack.album}
                  </div>
                )}
              </div>
              <div className="w-11 h-11" />
            </div>
          </div>

          <div className="flex-1 min-h-0 flex flex-col items-center justify-between px-6 max-w-md w-full mx-auto">
            {panelMode === 'player' && (
              <>
                {/* Swipeable Artwork */}
                <div className="flex-1 flex items-center justify-center w-full py-4 min-h-0">
                  <motion.div
                    key={currentTrack.id}
                    drag={!isPreview ? 'x' : false}
                    dragConstraints={{ left: 0, right: 0 }}
                    dragElastic={0.35}
                    onDragEnd={(_, info) => {
                      if (info.offset.x < -70 || info.velocity.x < -380) nextTrack();
                      else if (info.offset.x > 70 || info.velocity.x > 380) prevTrack();
                    }}
                    animate={{ scale: isPlaying ? 1 : 0.91 }}
                    transition={{ type: 'spring', stiffness: 280, damping: 26 }}
                    className="w-full max-w-[332px] aspect-square shadow-[0_24px_64px_rgba(0,0,0,0.62)] rounded-xl overflow-hidden"
                  >
                    <Artwork
                      src={currentTrack.cover_url}
                      alt={currentTrack.title}
                      sizeClass="w-full h-full"
                      roundedClass="rounded-xl"
                    />
                  </motion.div>
                </div>

                {/* Title + Like */}
                <div className="w-full flex items-center justify-between gap-3 mt-1">
                  <div className="min-w-0">
                    <h2 className="text-[22px] font-bold text-white truncate tracking-[-0.02em]">
                      {currentTrack.title}
                    </h2>
                    <p className="text-[16px] text-white/70 truncate mt-0.5">
                      {currentTrack.artist}
                    </p>
                  </div>
                  {!isPreview && (
                    <button
                      type="button"
                      onClick={handleToggleLike}
                      className="w-12 h-12 rounded-full flex items-center justify-center active:bg-white/10 shrink-0"
                      aria-label="Нравится"
                    >
                      <Heart
                        className={`w-[25px] h-[25px] ${
                          currentTrack.is_liked
                            ? 'fill-[#1ed760] text-[#1ed760]'
                            : 'text-white/80'
                        }`}
                      />
                    </button>
                  )}
                </div>

                {/* Scrubber */}
                <div className="w-full mt-4">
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
                <div className="w-full flex items-center justify-between mt-3">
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
                    className="w-[68px] h-[68px] rounded-full bg-white text-black flex items-center justify-center shadow-2xl active:scale-95 transition-transform"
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
                          className={`flex items-center gap-3 p-2.5 rounded-lg ${
                            active ? 'bg-white/12' : 'bg-[#181818]'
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
                  <pre className="whitespace-pre-wrap font-sans text-[20px] leading-[1.6] font-bold text-white/95 pb-12">
                    {lyrics}
                  </pre>
                ) : (
                  <div className="text-center text-[#b3b3b3] py-20 text-[15px]">
                    Текст песни пока недоступен
                  </div>
                )}
              </div>
            )}

            {/* Bottom bar */}
            {!isPreview && (
              <div className="w-full flex items-center justify-between pt-4 shrink-0 px-2">
                <button
                  type="button"
                  onClick={() => setPanelMode((m) => (m === 'lyrics' ? 'player' : 'lyrics'))}
                  className={`min-h-[42px] px-3 rounded-full flex items-center gap-1.5 text-[13px] font-medium transition-colors ${
                    panelMode === 'lyrics'
                      ? 'bg-white/15 text-white'
                      : 'text-white/70 active:bg-white/10'
                  }`}
                >
                  <Quote className="w-[17px] h-[17px]" />
                  <span>Текст</span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleOfflineTrack(currentTrack)}
                  className={`min-h-[42px] px-3 rounded-full flex items-center gap-1.5 text-[13px] font-medium transition-colors ${
                    offlineIds[currentTrack.id]
                      ? 'bg-[#1ed760]/15 text-[#1ed760]'
                      : 'text-white/70 active:bg-white/10'
                  }`}
                >
                  {downloadingIds[currentTrack.id] ? (
                    <Loader2 className="w-[17px] h-[17px] animate-spin text-[#1ed760]" />
                  ) : offlineIds[currentTrack.id] ? (
                    <CheckCircle2 className="w-[17px] h-[17px]" />
                  ) : (
                    <Download className="w-[17px] h-[17px]" />
                  )}
                  <span>{offlineIds[currentTrack.id] ? 'Офлайн' : 'Сохранить'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPanelMode((m) => (m === 'queue' ? 'player' : 'queue'))}
                  className={`min-h-[42px] px-3 rounded-full flex items-center gap-1.5 text-[13px] font-medium transition-colors ${
                    panelMode === 'queue'
                      ? 'bg-white/15 text-white'
                      : 'text-white/70 active:bg-white/10'
                  }`}
                >
                  <ListMusic className="w-[17px] h-[17px]" />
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
