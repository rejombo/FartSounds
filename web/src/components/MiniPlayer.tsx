import React from 'react';
import { motion } from 'framer-motion';
import { Heart, Pause, Play } from 'lucide-react';
import { api } from '../lib/api';
import { usePlayerStore } from '../store/playerStore';
import { Artwork } from './Artwork';

export const MiniPlayer: React.FC = () => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const setExpanded = usePlayerStore((s) => s.setExpanded);
  const updateTrackLikeLocal = usePlayerStore((s) => s.updateTrackLikeLocal);
  const isPreview = usePlayerStore((s) => s.isPreview);

  if (!currentTrack) return null;

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const handleLike = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isPreview) return;
    try {
      const updated = await api.toggleLike(currentTrack.id);
      updateTrackLikeLocal(currentTrack.id, updated.is_liked);
    } catch {
      // ignore
    }
  };

  return (
    <motion.div
      drag={isPreview ? false : 'y'}
      dragConstraints={{ top: -80, bottom: 0 }}
      dragElastic={{ top: 0.28, bottom: 0.05 }}
      onDragEnd={(_, info) => {
        if (!isPreview && (info.offset.y < -32 || info.velocity.y < -220)) {
          setExpanded(true);
        }
      }}
      whileTap={{ scale: 0.99 }}
      onClick={() => {
        if (isPreview) togglePlay();
        else setExpanded(true);
      }}
      className="fixed left-2 right-2 z-40 rounded overflow-hidden border border-white/[0.08] bg-[#181818] no-select cursor-pointer max-w-2xl mx-auto"
      style={{
        bottom: 'calc(var(--tabbar-height) + var(--safe-bottom) + 8px)',
      }}
    >
      <div className="h-14 px-2 flex items-center gap-3">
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
          {!isPreview && (
            <button
              type="button"
              onClick={handleLike}
              className="w-10 h-10 rounded-full flex items-center justify-center active:bg-white/10 transition-colors"
              aria-label="Нравится"
            >
              <Heart
                className={`w-[19px] h-[19px] ${
                  currentTrack.is_liked ? 'fill-[#1ed760] text-[#1ed760]' : 'text-white/80'
                }`}
              />
            </button>
          )}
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
