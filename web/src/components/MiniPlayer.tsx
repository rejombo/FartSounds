import React from 'react';
import { motion } from 'framer-motion';
import { Pause, Play, SkipForward } from 'lucide-react';
import { usePlayerStore } from '../store/playerStore';
import { Artwork } from './Artwork';

export const MiniPlayer: React.FC = () => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const setExpanded = usePlayerStore((s) => s.setExpanded);
  const isPreview = usePlayerStore((s) => s.isPreview);

  if (!currentTrack) return null;

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <motion.div
      drag="y"
      dragConstraints={{ top: -80, bottom: 0 }}
      dragElastic={{ top: 0.25, bottom: 0.05 }}
      onDragEnd={(_, info) => {
        if (info.offset.y < -36 || info.velocity.y < -250) {
          setExpanded(true);
        }
      }}
      onClick={() => setExpanded(true)}
      className="fixed left-2 right-2 z-40 rounded-2xl glass-panel overflow-hidden shadow-[0_8px_30px_rgba(0,0,0,0.45)] no-select cursor-pointer max-w-2xl mx-auto"
      style={{
        bottom: 'calc(var(--tabbar-height) + var(--safe-bottom) + 6px)',
      }}
    >
      <div className="h-[60px] px-2.5 flex items-center gap-3">
        <Artwork
          src={currentTrack.cover_url}
          alt={currentTrack.title}
          sizeClass="w-11 h-11"
          roundedClass="rounded-xl"
        />

        <div className="flex-1 min-w-0">
          <div className="text-[14.5px] font-semibold text-white truncate leading-tight">
            {currentTrack.title}
          </div>
          <div className="text-[12.5px] text-white/60 truncate mt-0.5">
            {currentTrack.artist}
            {isPreview ? ' • Фрагмент' : ''}
          </div>
        </div>

        <div className="flex items-center shrink-0" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => togglePlay()}
            className="w-11 h-11 rounded-full flex items-center justify-center text-white active:bg-white/10 transition-colors"
            aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
          >
            {isPlaying ? (
              <Pause className="w-[22px] h-[22px] fill-white" />
            ) : (
              <Play className="w-[22px] h-[22px] fill-white ml-0.5" />
            )}
          </button>
          {!isPreview && (
            <button
              type="button"
              onClick={() => nextTrack()}
              className="w-11 h-11 rounded-full flex items-center justify-center text-white/85 active:bg-white/10 transition-colors"
              aria-label="Следующий трек"
            >
              <SkipForward className="w-[20px] h-[20px] fill-white/85" />
            </button>
          )}
        </div>
      </div>

      {/* Thin progress line */}
      <div className="h-[2px] w-full bg-white/10">
        <div
          className="h-full bg-[#ff375f] transition-[width] duration-150"
          style={{ width: `${progress}%` }}
        />
      </div>
    </motion.div>
  );
};
