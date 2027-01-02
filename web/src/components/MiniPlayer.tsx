import React, { useRef } from 'react';
import { motion } from 'framer-motion';
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { usePlayerStore } from '../store/playerStore';
import { Artwork } from './Artwork';

export const MiniPlayer: React.FC = () => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const setExpanded = usePlayerStore((s) => s.setExpanded);
  const isPreview = usePlayerStore((s) => s.isPreview);
  const previewQueueLen = usePlayerStore((s) => s.previewQueue.length);

  const canSkip = !isPreview || previewQueueLen > 1;

  const touchStartRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const swipedRef = useRef(false);

  if (!currentTrack) return null;

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, t: Date.now() };
    swipedRef.current = false;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;
    const touch = e.changedTouches[0];
    if (!touch) return;

    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Math.max(1, Date.now() - start.t);
    const vx = dx / dt;
    const vy = dy / dt;

    // Horizontal swipe on iPhone -> switch track (works for library AND My Wave!)
    if (canSkip && Math.abs(dx) > Math.abs(dy) * 1.25 && (Math.abs(dx) > 48 || Math.abs(vx) > 0.35)) {
      swipedRef.current = true;
      if (dx < 0) nextTrack();
      else prevTrack();
      return;
    }

    // Vertical swipe up -> expand FullPlayer
    if (!isPreview && (dy < -36 || vy < -0.3)) {
      swipedRef.current = true;
      setExpanded(true);
    }
  };

  return (
    <motion.div
      whileTap={{ scale: 0.99 }}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onClick={() => {
        if (swipedRef.current) {
          swipedRef.current = false;
          return;
        }
        if (isPreview) togglePlay();
        else setExpanded(true);
      }}
      className="fixed left-2 right-2 z-40 rounded overflow-hidden border border-white/[0.08] bg-[#181818] no-select cursor-pointer max-w-2xl mx-auto"
      style={{
        bottom: 'calc(var(--tabbar-height) + var(--safe-bottom) + 8px)',
      }}
    >
      <div className="h-14 px-2 flex items-center gap-2.5">
        <Artwork
          src={currentTrack.cover_url}
          alt={currentTrack.title}
          sizeClass="w-10 h-10"
          roundedClass="rounded-sm"
        />

        <div className="flex-1 min-w-0">
          <div className="text-[14px] font-medium text-[#EDEDED] truncate leading-tight">
            {currentTrack.title}
          </div>
          <div className="text-[12px] text-[#A1A1A6] truncate mt-0.5">
            {currentTrack.artist}
          </div>
        </div>

        <div className="flex items-center shrink-0" onClick={(e) => e.stopPropagation()}>
          {canSkip && (
            <button
              type="button"
              onClick={prevTrack}
              className="w-9 h-10 rounded flex items-center justify-center text-[#EDEDED] active:bg-white/10 transition-colors"
              aria-label="Предыдущий трек"
            >
              <SkipBack className="w-[18px] h-[18px] fill-[#EDEDED]" />
            </button>
          )}
          <button
            type="button"
            onClick={() => togglePlay()}
            className="w-10 h-10 rounded flex items-center justify-center text-[#EDEDED] active:bg-white/10 transition-colors"
            aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
          >
            {isPlaying ? (
              <Pause className="w-5 h-5 fill-[#EDEDED]" />
            ) : (
              <Play className="w-5 h-5 fill-[#EDEDED] ml-0.5" />
            )}
          </button>
          {canSkip && (
            <button
              type="button"
              onClick={nextTrack}
              className="w-9 h-10 rounded flex items-center justify-center text-[#EDEDED] active:bg-white/10 transition-colors"
              aria-label="Следующий трек"
            >
              <SkipForward className="w-[18px] h-[18px] fill-[#EDEDED]" />
            </button>
          )}
        </div>
      </div>

      {/* Spotify thin white progress line */}
      <div className="h-[2px] w-full bg-white/20 mx-2" style={{ width: 'calc(100% - 16px)' }}>
        <div
          className="h-full bg-white transition-[width] duration-150 rounded-full"
          style={{ width: `${progress}%` }}
        />
      </div>
    </motion.div>
  );
};
