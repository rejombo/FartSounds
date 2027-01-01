import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  CheckCircle2,
  Download,
  Heart,
  ListPlus,
  Loader2,
  MoreHorizontal,
  Plus,
  Trash2,
} from 'lucide-react';
import { formatDuration } from '../lib/format';
import { usePlayerStore } from '../store/playerStore';
import type { Track } from '../types';
import { Artwork } from './Artwork';

interface TrackRowProps {
  track: Track;
  onPlay: (track: Track) => void;
  onLike?: (track: Track) => void;
  onAddToPlaylist?: (track: Track) => void;
  onRemove?: (track: Track) => void;
  onAddToLibrary?: (track: Track) => void;
  showLibraryAction?: boolean;
  isSwipeable?: boolean;
}

export const TrackRow: React.FC<TrackRowProps> = ({
  track,
  onPlay,
  onLike,
  onAddToPlaylist,
  onRemove,
  onAddToLibrary,
  showLibraryAction = false,
  isSwipeable = true,
}) => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const isOffline = usePlayerStore((s) => Boolean(s.offlineIds[track.id]));
  const isDownloadingOffline = usePlayerStore((s) => Boolean(s.downloadingIds[track.id]));
  const toggleOfflineTrack = usePlayerStore((s) => s.toggleOfflineTrack);
  const [swiped, setSwiped] = useState(false);

  const isCurrent = currentTrack?.id === track.id;
  const isPreparing =
    track.status === 'queued' || track.status === 'matching' || track.status === 'processing';
  const isError = track.status === 'error';

  const actionsCount =
    1 + (onAddToPlaylist ? 1 : 0) + (onRemove ? 1 : 0);
  const revealWidth = actionsCount * 58;

  return (
    <div className="relative overflow-hidden border-b border-white/[0.06] last:border-b-0">
      {/* Revealed quick actions behind row */}
      {isSwipeable && (
        <div
          className="absolute inset-y-0 right-0 flex items-stretch"
          style={{ width: revealWidth }}
        >
          <button
            type="button"
            onClick={() => {
              addToQueue(track);
              setSwiped(false);
            }}
            className="w-[58px] bg-indigo-500/85 text-white flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium"
          >
            <ListPlus className="w-4 h-4" />
            Очередь
          </button>
          {onAddToPlaylist && (
            <button
              type="button"
              onClick={() => {
                onAddToPlaylist(track);
                setSwiped(false);
              }}
              className="w-[58px] bg-white/15 text-white flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium"
            >
              <Plus className="w-4 h-4" />
              Плейл.
            </button>
          )}
          {onRemove && (
            <button
              type="button"
              onClick={() => {
                onRemove(track);
                setSwiped(false);
              }}
              className="w-[58px] bg-red-500/90 text-white flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium"
            >
              <Trash2 className="w-4 h-4" />
              Удал.
            </button>
          )}
        </div>
      )}

      {/* Foreground draggable track row */}
      <motion.div
        drag={isSwipeable ? 'x' : false}
        dragDirectionLock
        dragConstraints={{ left: -revealWidth, right: 0 }}
        dragElastic={{ left: 0.12, right: 0.04 }}
        animate={{ x: swiped ? -revealWidth : 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 36 }}
        onDragEnd={(_, info) => {
          if (info.offset.x < -revealWidth / 2 || info.velocity.x < -300) {
            setSwiped(true);
          } else {
            setSwiped(false);
          }
        }}
        onClick={() => {
          if (swiped) {
            setSwiped(false);
            return;
          }
          onPlay(track);
        }}
        className="relative bg-[#09090c] flex items-center gap-3 px-4 py-2.5 min-h-[64px] active:bg-white/[0.06] cursor-pointer no-select"
      >
        <div className="relative shrink-0">
          <Artwork src={track.cover_url} alt={track.title} sizeClass="w-12 h-12" roundedClass="rounded-lg" />
          {isCurrent && isPlaying && (
            <div className="absolute inset-0 rounded-lg bg-black/45 flex items-center justify-center gap-[3px]">
              <span className="w-[3px] h-3.5 bg-[#ff375f] rounded-full animate-pulse" />
              <span className="w-[3px] h-5 bg-[#ff375f] rounded-full animate-pulse delay-75" />
              <span className="w-[3px] h-2.5 bg-[#ff375f] rounded-full animate-pulse delay-150" />
            </div>
          )}
          {isPreparing && (
            <div className="absolute inset-0 rounded-lg bg-black/55 flex items-center justify-center">
              <Loader2 className="w-5 h-5 text-white animate-spin" />
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div
            className={`text-[15.5px] font-medium truncate leading-snug ${
              isCurrent ? 'text-[#ff375f]' : isError ? 'text-white/45' : 'text-white/95'
            }`}
          >
            {track.title}
          </div>
          <div className="text-[13px] text-white/55 truncate mt-0.5 flex items-center gap-1.5">
            {isOffline && (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            )}
            <span className="truncate">
              {track.artist}
              {track.album ? ` • ${track.album}` : ''}
            </span>
          </div>
          {isPreparing && (
            <div className="text-[11.5px] text-[#ff375f]/90 mt-0.5">Подготовка трека…</div>
          )}
          {isError && (
            <div className="text-[11.5px] text-white/40 mt-0.5">Трек временно недоступен</div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
          {track.duration_sec > 0 && !showLibraryAction && (
            <span className="text-[12px] text-white/35 tabular-nums mr-1 hidden sm:inline">
              {formatDuration(track.duration_sec)}
            </span>
          )}

          {showLibraryAction && onAddToLibrary && (
            <button
              type="button"
              disabled={track.in_library}
              onClick={() => onAddToLibrary(track)}
              className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-colors ${
                track.in_library
                  ? 'text-emerald-400/90'
                  : 'text-white/80 active:bg-white/10'
              }`}
              aria-label={track.in_library ? 'В медиатеке' : 'Добавить'}
            >
              {track.in_library ? <Check className="w-5 h-5" /> : <Plus className="w-5 h-5" />}
            </button>
          )}

          {track.status === 'ready' && !showLibraryAction && (
            <button
              type="button"
              onClick={() => toggleOfflineTrack(track)}
              className="min-w-[40px] min-h-[44px] rounded-full flex items-center justify-center active:bg-white/10 transition-colors"
              aria-label={isOffline ? 'Удалить из офлайн' : 'Сохранить офлайн'}
            >
              {isDownloadingOffline ? (
                <Loader2 className="w-[17px] h-[17px] text-[#ff375f] animate-spin" />
              ) : isOffline ? (
                <CheckCircle2 className="w-[17px] h-[17px] text-emerald-400" />
              ) : (
                <Download className="w-[17px] h-[17px] text-white/40" />
              )}
            </button>
          )}

          {onLike && (
            <button
              type="button"
              onClick={() => onLike(track)}
              className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center active:bg-white/10 transition-colors"
              aria-label="Нравится"
            >
              <Heart
                className={`w-[19px] h-[19px] ${
                  track.is_liked ? 'fill-[#ff375f] text-[#ff375f]' : 'text-white/40'
                }`}
              />
            </button>
          )}

          {isSwipeable && (
            <button
              type="button"
              onClick={() => setSwiped((v) => !v)}
              className="min-w-[36px] min-h-[44px] rounded-full flex items-center justify-center text-white/40 active:bg-white/10"
              aria-label="Действия"
            >
              <MoreHorizontal className="w-5 h-5" />
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
};
