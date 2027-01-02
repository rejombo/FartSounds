import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, Reorder, motion } from 'framer-motion';
import {
  CheckCircle2,
  ChevronDown,
  Download,
  Gauge,
  Gamepad2,
  GripVertical,
  Headphones,
  ListMusic,
  Loader2,
  Maximize2,
  MoreHorizontal,
  Pause,
  Play,
  PlusCircle,
  Repeat,
  Repeat1,
  Share,
  Shuffle,
  SkipBack,
  SkipForward,
  Speaker,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDuration } from '../lib/format';
import { usePlayerStore } from '../store/playerStore';
import { Artwork } from './Artwork';
import { GeometryDashModal } from './GeometryDashModal';
import { SpeedSliderSheet } from './SpeedSliderSheet';

type PanelMode = 'player' | 'queue';

interface LrcLine {
  timeSec: number;
  text: string;
}

interface TrackMetadata {
  album: string | null;
  release_date: string | null;
  label: string | null;
  genres: string[];
  bpm: number;
  isrc: string | null;
  upc?: string | null;
  track_number?: number | null;
  total_tracks?: number | null;
  explicit_lyrics: boolean;
  record_type: string | null;
  contributors: string[];
}

function parseLrc(lrc: string): LrcLine[] {
  const lines: LrcLine[] = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)/;
  for (const raw of lrc.split('\n')) {
    const match = raw.match(regex);
    if (!match) continue;
    const min = parseInt(match[1], 10);
    const sec = parseInt(match[2], 10);
    const fracRaw = match[3] || '0';
    const frac = parseInt(fracRaw.padEnd(3, '0').slice(0, 3), 10) / 1000;
    const text = match[4].trim();
    if (!text) continue;
    lines.push({ timeSec: min * 60 + sec + frac, text });
  }
  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

const RECORD_TYPE_RU: Record<string, string> = {
  album: 'Альбом',
  single: 'Сингл',
  ep: 'EP',
  compile: 'Сборник',
};

function useAudioOutputLabel(active: boolean) {
  const [label, setLabel] = useState<string>('Этот телефон');
  const [isExternal, setIsExternal] = useState(false);

  useEffect(() => {
    if (!active || !navigator.mediaDevices?.enumerateDevices) return;
    let cancelled = false;

    const inspect = async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const outputs = devices.filter((d) => d.kind === 'audiooutput' && d.label);
        if (cancelled) return;
        const bt = outputs.find((d) =>
          /airpods|bluetooth|headphones|buds|headset|beats|sony|bose|jbl/i.test(d.label)
        );
        if (bt) {
          setLabel(bt.label.replace(/\s*\(.*?\)\s*/g, '').trim());
          setIsExternal(true);
        } else if (outputs.length > 0) {
          const clean = outputs[0].label.replace(/\s*\(.*?\)\s*/g, '').trim();
          setLabel(clean || 'Динамик');
          setIsExternal(/speaker|usb|hdmi/i.test(clean));
        } else {
          setLabel('Динамик');
          setIsExternal(false);
        }
      } catch {
        // leave default
      }
    };

    void inspect();
    navigator.mediaDevices.addEventListener?.('devicechange', inspect);
    return () => {
      cancelled = true;
      navigator.mediaDevices.removeEventListener?.('devicechange', inspect);
    };
  }, [active]);

  return { label, isExternal };
}

export const FullPlayer: React.FC = () => {
  const isExpanded = usePlayerStore((s) => s.isExpanded);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const queue = usePlayerStore((s) => s.queue);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isPreview = usePlayerStore((s) => s.isPreview);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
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
  const setPlaybackRate = usePlayerStore((s) => s.setPlaybackRate);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const updateTrackLikeLocal = usePlayerStore((s) => s.updateTrackLikeLocal);
  const toggleOfflineTrack = usePlayerStore((s) => s.toggleOfflineTrack);
  const showToast = usePlayerStore((s) => s.showToast);

  const [panelMode, setPanelMode] = useState<PanelMode>('player');
  const [speedSheetOpen, setSpeedSheetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [gdOpen, setGdOpen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [lyrics, setLyrics] = useState<string | null>(null);
  const [syncedRaw, setSyncedRaw] = useState<string | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [metadata, setMetadata] = useState<TrackMetadata | null>(null);

  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const audioOutput = useAudioOutputLabel(isExpanded);

  useEffect(() => {
    setLyrics(null);
    setSyncedRaw(null);
    setMetadata(null);
    if (isExpanded && currentTrack && !isPreview) {
      setLyricsLoading(true);
      api
        .getLyrics(currentTrack.id)
        .then((res) => {
          setLyrics(res.lyrics_text);
          setSyncedRaw(res.synced_lyrics || null);
        })
        .catch(() => {
          setLyrics(null);
          setSyncedRaw(null);
        })
        .finally(() => setLyricsLoading(false));

      api
        .getTrackMetadata(currentTrack.id)
        .then((res) => setMetadata(res))
        .catch(() => setMetadata(null));
    }
  }, [isExpanded, currentTrack?.id, isPreview]);

  const syncedLines = useMemo(() => (syncedRaw ? parseLrc(syncedRaw) : []), [syncedRaw]);

  const activeLineIndex = useMemo(() => {
    if (syncedLines.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < syncedLines.length; i++) {
      if (currentTime >= syncedLines[i].timeSec) idx = i;
      else break;
    }
    return idx;
  }, [syncedLines, currentTime]);

  useEffect(() => {
    if (lyricsOpen && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [lyricsOpen, activeLineIndex]);

  const handleToggleLike = async () => {
    if (!currentTrack || isPreview) return;
    try {
      const updated = await api.toggleLike(currentTrack.id);
      updateTrackLikeLocal(currentTrack.id, updated.is_liked);
    } catch {
      showToast('Не удалось обновить лайк');
    }
  };

  const handleShareTrack = async () => {
    if (!currentTrack) return;
    const text = `${currentTrack.artist} — ${currentTrack.title}\n${window.location.origin}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore
    }
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: currentTrack.title, text, url: window.location.origin });
        return;
      } catch {
        // cancelled
      }
    }
    showToast('Трек скопирован');
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const isOffline = currentTrack ? Boolean(offlineIds[currentTrack.id]) : false;
  const isDownloading = currentTrack ? Boolean(downloadingIds[currentTrack.id]) : false;
  const isSpeedModified = Math.abs(playbackRate - 1) > 0.01;

  // Compact preview lines for the card below player
  const previewLines = useMemo(() => {
    if (syncedLines.length > 0) {
      const start = Math.max(0, activeLineIndex);
      return syncedLines.slice(start, start + 4).map((l, i) => ({
        text: l.text,
        active: i === 0 && activeLineIndex >= 0,
      }));
    }
    if (lyrics) {
      return lyrics
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 4)
        .map((text) => ({ text, active: false }));
    }
    return [];
  }, [syncedLines, activeLineIndex, lyrics]);

  return (
    <AnimatePresence>
      {isExpanded && currentTrack && (
        <motion.div
          key="full-player"
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[80] safe-scroll no-scrollbar no-select touch-pan-y"
          style={{
            background: `linear-gradient(180deg, ${ambientColor} 0%, ${ambientColor} 38%, #121212 88%)`,
          }}
        >
          {/* Sticky top bar */}
          <div
            className="sticky top-0 z-20 px-4 pb-2 flex items-center justify-between max-w-md w-full mx-auto"
            style={{
              paddingTop: 'calc(var(--safe-top) + 8px)',
              background: `linear-gradient(180deg, ${ambientColor} 0%, rgba(0,0,0,0) 100%)`,
            }}
          >
            <button
              type="button"
              onClick={() => {
                if (panelMode !== 'player') setPanelMode('player');
                else setExpanded(false);
              }}
              className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center text-white active:bg-white/10"
              aria-label="Свернуть"
            >
              <ChevronDown className="w-7 h-7" strokeWidth={1.8} />
            </button>

            <div className="text-[13px] font-semibold text-white truncate max-w-[220px] px-2 text-center">
              {panelMode === 'queue'
                ? 'Очередь'
                : metadata?.album || currentTrack.album || 'Сейчас играет'}
            </div>

            {!isPreview ? (
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                className="w-10 h-10 -mr-1 rounded-full flex items-center justify-center text-white active:bg-white/10"
                aria-label="Ещё"
              >
                <MoreHorizontal className="w-6 h-6" strokeWidth={1.8} />
              </button>
            ) : (
              <div className="w-10 h-10" />
            )}
          </div>

          {panelMode === 'player' ? (
            <div className="max-w-md w-full mx-auto px-6 pb-[calc(var(--safe-bottom)+36px)]">
              {/* First Spotify Now Playing viewport — leaves top of Lyrics card peeking at bottom */}
              <div
                className="flex flex-col justify-between"
                style={{ minHeight: 'calc(100dvh - var(--safe-top) - 118px)' }}
              >
                {/* Large Square Album Art */}
                <div className="flex-1 min-h-[200px] flex items-center justify-center py-4 overflow-hidden">
                  <motion.div
                    key={currentTrack.id}
                    drag={!isPreview ? 'x' : false}
                    dragConstraints={{ left: 0, right: 0 }}
                    dragElastic={0.3}
                    onDragEnd={(_, info) => {
                      if (info.offset.x < -70 || info.velocity.x < -380) nextTrack();
                      else if (info.offset.x > 70 || info.velocity.x > 380) prevTrack();
                    }}
                    animate={{ scale: isPlaying ? 1 : 0.94 }}
                    transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                    className="w-full max-w-[360px] max-h-full aspect-square rounded-md overflow-hidden shadow-[0_18px_48px_rgba(0,0,0,0.48)]"
                  >
                    <Artwork
                      src={currentTrack.cover_url}
                      alt={currentTrack.title}
                      sizeClass="w-full h-full"
                      roundedClass="rounded-md"
                    />
                  </motion.div>
                </div>

                <div>
                  {/* Title + Artist + Add/Check circle */}
                  <div className="flex items-center justify-between gap-3 mt-4">
                    <div className="min-w-0">
                      <h2 className="text-[22px] font-semibold text-white leading-tight truncate">
                        {currentTrack.title}
                      </h2>
                      <p className="text-[15px] text-white/75 truncate mt-0.5">
                        {currentTrack.artist}
                      </p>
                    </div>
                    {!isPreview && (
                      <button
                        type="button"
                        onClick={handleToggleLike}
                        className="w-10 h-10 -mr-1 rounded-full flex items-center justify-center active:scale-95 transition-transform shrink-0"
                        aria-label={currentTrack.is_liked ? 'В любимых' : 'Нравится'}
                      >
                        {currentTrack.is_liked ? (
                          <CheckCircle2 className="w-7 h-7 fill-[#1ED760] text-[#121212]" />
                        ) : (
                          <PlusCircle className="w-7 h-7 text-white/85" strokeWidth={1.7} />
                        )}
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
                    <div className="flex justify-between text-[12px] text-white/75 tabular-nums -mt-1">
                      <span>{formatDuration(currentTime)}</span>
                      <span>-{formatDuration(Math.max(0, duration - currentTime))}</span>
                    </div>
                  </div>

                  {/* Transport Controls */}
                  <div className="w-full flex items-center justify-between mt-3">
                    <button
                      type="button"
                      onClick={toggleShuffle}
                      disabled={isPreview}
                      className={`relative w-11 h-11 rounded-full flex items-center justify-center transition-colors disabled:opacity-30 ${
                        isShuffled ? 'text-[#1ED760]' : 'text-white/85'
                      }`}
                      aria-label="Перемешать"
                    >
                      <Shuffle className="w-[22px] h-[22px]" strokeWidth={1.8} />
                      {isShuffled && (
                        <span className="absolute bottom-1 w-1 h-1 rounded-full bg-[#1ED760]" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={prevTrack}
                      disabled={isPreview}
                      className="w-14 h-14 rounded-full flex items-center justify-center text-white active:opacity-70 disabled:opacity-30"
                      aria-label="Предыдущий"
                    >
                      <SkipBack className="w-8 h-8 fill-white" />
                    </button>

                    <button
                      type="button"
                      onClick={() => togglePlay()}
                      className="w-16 h-16 rounded-full bg-white text-[#121212] flex items-center justify-center active:scale-95 transition-transform"
                      aria-label={isPlaying ? 'Пауза' : 'Играть'}
                    >
                      {isPlaying ? (
                        <Pause className="w-7 h-7 fill-[#121212]" />
                      ) : (
                        <Play className="w-7 h-7 fill-[#121212] ml-0.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={nextTrack}
                      disabled={isPreview}
                      className="w-14 h-14 rounded-full flex items-center justify-center text-white active:opacity-70 disabled:opacity-30"
                      aria-label="Следующий"
                    >
                      <SkipForward className="w-8 h-8 fill-white" />
                    </button>

                    <button
                      type="button"
                      onClick={cycleRepeat}
                      disabled={isPreview}
                      className={`relative w-11 h-11 rounded-full flex items-center justify-center transition-colors disabled:opacity-30 ${
                        repeatMode !== 'off' ? 'text-[#1ED760]' : 'text-white/85'
                      }`}
                      aria-label="Повтор"
                    >
                      {repeatMode === 'one' ? (
                        <Repeat1 className="w-[22px] h-[22px]" strokeWidth={1.8} />
                      ) : (
                        <Repeat className="w-[22px] h-[22px]" strokeWidth={1.8} />
                      )}
                      {repeatMode !== 'off' && (
                        <span className="absolute bottom-1 w-1 h-1 rounded-full bg-[#1ED760]" />
                      )}
                    </button>
                  </div>

                  {/* Bottom Utility Row: audio output device left, Share + Queue right */}
                  {!isPreview && (
                    <div className="w-full flex items-center justify-between mt-4 pb-3">
                      <button
                        type="button"
                        onClick={() => showToast(`Вывод звука: ${audioOutput.label}`)}
                        className={`flex items-center gap-2 py-1.5 text-[12px] font-medium max-w-[180px] ${
                          audioOutput.isExternal ? 'text-[#1ED760]' : 'text-white/75'
                        }`}
                      >
                        {audioOutput.isExternal ? (
                          <Headphones className="w-4 h-4 shrink-0" strokeWidth={1.8} />
                        ) : (
                          <Speaker className="w-4 h-4 shrink-0" strokeWidth={1.8} />
                        )}
                        <span className="truncate">{audioOutput.label}</span>
                      </button>

                      <div className="flex items-center gap-4">
                        <button
                          type="button"
                          onClick={handleShareTrack}
                          className="w-9 h-9 flex items-center justify-center text-white/85 active:text-white"
                          aria-label="Поделиться"
                        >
                          <Share className="w-[18px] h-[18px]" strokeWidth={1.8} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPanelMode('queue')}
                          className="w-9 h-9 flex items-center justify-center text-white/85 active:text-white"
                          aria-label="Очередь"
                        >
                          <ListMusic className="w-[19px] h-[19px]" strokeWidth={1.8} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Scroll-down cards: Compact Lyrics preview + Rich Track Info */}
              {!isPreview && (
                <div className="space-y-4 pt-3">
                  {/* Compact Lyrics preview card — tap to open full-screen karaoke lyrics */}
                  <button
                    type="button"
                    onClick={() => setLyricsOpen(true)}
                    className="w-full text-left rounded p-4 active:opacity-90 transition-opacity"
                    style={{
                      background: `linear-gradient(160deg, ${ambientColor} 0%, #1c1c1c 100%)`,
                      border: '1px solid rgba(255,255,255,0.1)',
                    }}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-[15px] font-semibold text-white">Текст песни</span>
                      <div className="w-7 h-7 rounded-full bg-black/30 flex items-center justify-center text-white">
                        <Maximize2 className="w-3.5 h-3.5" strokeWidth={2} />
                      </div>
                    </div>

                    {lyricsLoading ? (
                      <div className="py-4 flex items-center gap-2 text-white/70 text-[13px]">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Загрузка текста</span>
                      </div>
                    ) : previewLines.length > 0 ? (
                      <div className="space-y-1.5">
                        {previewLines.map((line, i) => (
                          <div
                            key={i}
                            className={`text-[16px] leading-snug font-semibold truncate ${
                              line.active ? 'text-white' : 'text-white/70'
                            }`}
                          >
                            {line.text}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[13px] text-white/65">Текст песни пока недоступен</p>
                    )}
                  </button>

                  {/* Rich Track Info card ("Информация о треке") */}
                  <section className="rounded bg-[#181818] border border-white/[0.08] p-4">
                    <h3 className="text-[16px] font-semibold text-white mb-3.5">
                      Информация о треке
                    </h3>
                    <div className="space-y-3 text-[13px]">
                      <div className="flex items-start justify-between gap-4">
                        <span className="text-[#A1A1A6] shrink-0">Исполнитель</span>
                        <span className="text-[#EDEDED] text-right font-medium">
                          {currentTrack.artist}
                        </span>
                      </div>

                      {(metadata?.album || currentTrack.album) && (
                        <div className="flex items-start justify-between gap-4">
                          <span className="text-[#A1A1A6] shrink-0">Альбом</span>
                          <span className="text-[#EDEDED] text-right">
                            {metadata?.album || currentTrack.album}
                          </span>
                        </div>
                      )}

                      {metadata?.release_date && (
                        <div className="flex items-start justify-between gap-4">
                          <span className="text-[#A1A1A6] shrink-0">Дата выхода</span>
                          <span className="text-[#EDEDED] tabular-nums text-right">
                            {metadata.release_date}
                          </span>
                        </div>
                      )}

                      {metadata?.label && (
                        <div className="flex items-start justify-between gap-4">
                          <span className="text-[#A1A1A6] shrink-0">Лейбл</span>
                          <span className="text-[#EDEDED] text-right">{metadata.label}</span>
                        </div>
                      )}

                      {metadata && metadata.genres.length > 0 && (
                        <div className="flex items-start justify-between gap-4">
                          <span className="text-[#A1A1A6] shrink-0">Жанр</span>
                          <span className="text-[#EDEDED] text-right">
                            {metadata.genres.join(', ')}
                          </span>
                        </div>
                      )}

                      {metadata?.record_type && (
                        <div className="flex items-start justify-between gap-4">
                          <span className="text-[#A1A1A6] shrink-0">Тип релиза</span>
                          <span className="text-[#EDEDED] text-right">
                            {RECORD_TYPE_RU[metadata.record_type] || metadata.record_type}
                          </span>
                        </div>
                      )}

                      {metadata && metadata.contributors.length > 0 && (
                        <div className="flex items-start justify-between gap-4">
                          <span className="text-[#A1A1A6] shrink-0">Участники</span>
                          <span className="text-[#EDEDED] text-right">
                            {metadata.contributors.join(', ')}
                          </span>
                        </div>
                      )}

                      {metadata && metadata.bpm > 0 && (
                        <div className="flex items-start justify-between gap-4">
                          <span className="text-[#A1A1A6] shrink-0">Темп</span>
                          <span className="text-[#EDEDED] tabular-nums text-right">
                            {metadata.bpm} BPM
                          </span>
                        </div>
                      )}

                      {metadata?.track_number && (
                        <div className="flex items-start justify-between gap-4">
                          <span className="text-[#A1A1A6] shrink-0">Номер в альбоме</span>
                          <span className="text-[#EDEDED] tabular-nums text-right">
                            {metadata.total_tracks
                              ? `${metadata.track_number} из ${metadata.total_tracks}`
                              : metadata.track_number}
                          </span>
                        </div>
                      )}

                      {metadata?.isrc && (
                        <div className="flex items-start justify-between gap-4">
                          <span className="text-[#A1A1A6] shrink-0">ISRC</span>
                          <span className="text-[#EDEDED] font-mono text-[12px] text-right">
                            {metadata.isrc}
                          </span>
                        </div>
                      )}

                      {metadata?.upc && (
                        <div className="flex items-start justify-between gap-4">
                          <span className="text-[#A1A1A6] shrink-0">UPC</span>
                          <span className="text-[#EDEDED] font-mono text-[12px] text-right">
                            {metadata.upc}
                          </span>
                        </div>
                      )}

                      {metadata?.explicit_lyrics && (
                        <div className="flex items-start justify-between gap-4">
                          <span className="text-[#A1A1A6] shrink-0">Маркировка</span>
                          <span className="text-[#EDEDED] text-right">Explicit (18+)</span>
                        </div>
                      )}

                      <div className="flex items-start justify-between gap-4 pt-2 border-t border-white/[0.06]">
                        <span className="text-[#A1A1A6] shrink-0">Длительность</span>
                        <span className="text-[#EDEDED] tabular-nums text-right">
                          {formatDuration(duration || currentTrack.duration_sec)}
                        </span>
                      </div>

                      <div className="flex items-start justify-between gap-4">
                        <span className="text-[#A1A1A6] shrink-0">Хранилище</span>
                        <span className="text-[#EDEDED] text-right">
                          {isOffline ? 'Офлайн на устройстве' : 'Потоково'}
                        </span>
                      </div>
                    </div>
                  </section>
                </div>
              )}
            </div>
          ) : (
            <div className="max-w-md w-full mx-auto px-4 py-2 pb-[calc(var(--safe-bottom)+24px)]">
              {queue.length === 0 ? (
                <p className="text-center text-white/60 py-16 text-[14px]">Очередь пуста</p>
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
                          active ? 'bg-white/12' : 'bg-black/25'
                        }`}
                      >
                        <GripVertical className="w-4 h-4 text-white/40 shrink-0 cursor-grab active:cursor-grabbing" />
                        <Artwork
                          src={t.cover_url}
                          alt={t.title}
                          sizeClass="w-11 h-11"
                          roundedClass="rounded-sm"
                        />
                        <div
                          className="flex-1 min-w-0 cursor-pointer"
                          onClick={() => playTrack(t, queue)}
                        >
                          <div
                            className={`text-[14px] font-medium truncate ${
                              active ? 'text-[#1ED760]' : 'text-white'
                            }`}
                          >
                            {t.title}
                          </div>
                          <div className="text-[12px] text-white/65 truncate">{t.artist}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeFromQueue(t.id)}
                          className="w-9 h-9 rounded-full flex items-center justify-center text-white/50 active:bg-white/10"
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

          {/* Full-screen expandable Karaoke Lyrics Overlay */}
          <AnimatePresence>
            {lyricsOpen && (
              <motion.div
                key="karaoke-lyrics"
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                className="fixed inset-0 z-[90] flex flex-col"
                style={{
                  background: `linear-gradient(180deg, ${ambientColor} 0%, #141414 100%)`,
                  paddingTop: 'var(--safe-top)',
                  paddingBottom: 'calc(var(--safe-bottom) + 16px)',
                }}
              >
                {/* Header: title + artist + collapse */}
                <div className="px-4 py-3 flex items-center justify-between gap-3 shrink-0 max-w-md w-full mx-auto">
                  <div className="min-w-0">
                    <div className="text-[16px] font-semibold text-white truncate">
                      {currentTrack.title}
                    </div>
                    <div className="text-[13px] text-white/70 truncate">
                      {currentTrack.artist}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLyricsOpen(false)}
                    aria-label="Свернуть текст"
                    className="w-10 h-10 rounded-full bg-black/25 flex items-center justify-center text-white shrink-0 active:bg-black/40"
                  >
                    <ChevronDown className="w-6 h-6" strokeWidth={1.8} />
                  </button>
                </div>

                {/* Synced Karaoke or Plain Lyrics Body */}
                <div className="flex-1 overflow-y-auto no-scrollbar px-6 py-4 max-w-md w-full mx-auto">
                  {lyricsLoading ? (
                    <div className="flex items-center justify-center py-24">
                      <Loader2 className="w-7 h-7 text-white animate-spin" />
                    </div>
                  ) : syncedLines.length > 0 ? (
                    <div className="space-y-5 pb-32">
                      {syncedLines.map((line, i) => {
                        const isActive = i === activeLineIndex;
                        const isPast = i < activeLineIndex;
                        return (
                          <button
                            key={`${line.timeSec}-${i}`}
                            ref={isActive ? activeLineRef : null}
                            type="button"
                            onClick={() => seekTo(line.timeSec)}
                            className={`block w-full text-left text-[24px] leading-[1.3] font-semibold transition-[color,opacity,transform] duration-200 origin-left ${
                              isActive
                                ? 'text-white scale-[1.03]'
                                : isPast
                                ? 'text-white/55'
                                : 'text-black/45'
                            }`}
                          >
                            {line.text}
                          </button>
                        );
                      })}
                    </div>
                  ) : lyrics ? (
                    <pre className="whitespace-pre-wrap font-sans text-[22px] leading-[1.55] font-semibold text-white/95 pb-28">
                      {lyrics}
                    </pre>
                  ) : (
                    <div className="text-center text-white/65 py-24 text-[15px]">
                      Текст песни пока недоступен
                    </div>
                  )}
                </div>

                {/* Compact bottom mini-controls inside lyrics view */}
                <div className="px-6 pt-2 max-w-md w-full mx-auto shrink-0">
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
                  <div className="flex items-center justify-between -mt-1 mb-2 text-[11px] text-white/75 tabular-nums">
                    <span>{formatDuration(currentTime)}</span>
                    <span>-{formatDuration(Math.max(0, duration - currentTime))}</span>
                  </div>
                  <div className="flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => togglePlay()}
                      className="w-14 h-14 rounded-full bg-white text-[#121212] flex items-center justify-center active:scale-95 transition-transform"
                      aria-label={isPlaying ? 'Пауза' : 'Играть'}
                    >
                      {isPlaying ? (
                        <Pause className="w-6 h-6 fill-[#121212]" />
                      ) : (
                        <Play className="w-6 h-6 fill-[#121212] ml-0.5" />
                      )}
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Track Action Menu ("..." button) — no Lyrics item here */}
          <AnimatePresence>
            {menuOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setMenuOpen(false)}
                className="fixed inset-0 z-[95] bg-black/65 flex items-end justify-center"
              >
                <motion.div
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md rounded-t-md bg-[#181818] border-t border-white/[0.08] px-4 pt-3"
                  style={{ paddingBottom: 'calc(var(--safe-bottom) + 16px)' }}
                >
                  <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-4" />
                  <div className="flex items-center gap-3 pb-3 mb-2 border-b border-white/[0.08]">
                    <Artwork
                      src={currentTrack.cover_url}
                      alt={currentTrack.title}
                      sizeClass="w-11 h-11"
                      roundedClass="rounded-sm"
                    />
                    <div className="min-w-0">
                      <div className="text-[15px] font-medium text-[#EDEDED] truncate">
                        {currentTrack.title}
                      </div>
                      <div className="text-[12px] text-[#A1A1A6] truncate">
                        {currentTrack.artist}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setSpeedSheetOpen(true);
                    }}
                    className="w-full h-12 px-2 flex items-center gap-3 text-[14px] text-[#EDEDED] active:bg-white/[0.06] rounded"
                  >
                    <Gauge className="w-[18px] h-[18px] text-[#A1A1A6]" strokeWidth={1.6} />
                    <span className="flex-1 text-left">Скорость воспроизведения</span>
                    <span
                      className={`text-[13px] tabular-nums ${
                        isSpeedModified ? 'text-[#1ED760]' : 'text-[#85858B]'
                      }`}
                    >
                      {playbackRate.toFixed(1)}×
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      toggleOfflineTrack(currentTrack);
                    }}
                    className="w-full h-12 px-2 flex items-center gap-3 text-[14px] text-[#EDEDED] active:bg-white/[0.06] rounded"
                  >
                    {isDownloading ? (
                      <Loader2 className="w-[18px] h-[18px] text-[#1ED760] animate-spin" />
                    ) : isOffline ? (
                      <CheckCircle2 className="w-[18px] h-[18px] text-[#1ED760]" strokeWidth={1.6} />
                    ) : (
                      <Download className="w-[18px] h-[18px] text-[#A1A1A6]" strokeWidth={1.6} />
                    )}
                    <span>{isOffline ? 'Сохранено офлайн' : 'Сохранить офлайн'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setGdOpen(true);
                    }}
                    className="w-full h-12 px-2 flex items-center gap-3 text-[14px] text-[#EDEDED] active:bg-white/[0.06] rounded"
                  >
                    <Gamepad2 className="w-[18px] h-[18px] text-[#1ED760]" strokeWidth={1.6} />
                    <span>Играть в Geometry Dash</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      handleShareTrack();
                    }}
                    className="w-full h-12 px-2 flex items-center gap-3 text-[14px] text-[#EDEDED] active:bg-white/[0.06] rounded"
                  >
                    <Share className="w-[18px] h-[18px] text-[#A1A1A6]" strokeWidth={1.6} />
                    <span>Поделиться</span>
                  </button>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          <SpeedSliderSheet
            open={speedSheetOpen}
            value={playbackRate}
            onChange={setPlaybackRate}
            onClose={() => setSpeedSheetOpen(false)}
          />

          <GeometryDashModal
            open={gdOpen}
            bpm={metadata?.bpm || 0}
            onClose={() => setGdOpen(false)}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
};
