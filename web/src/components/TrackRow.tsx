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
import { playFartSound } from '../lib/soundFx';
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

  const actionsCount = 1 + (onAddToPlaylist ? 1 : 0) + (onRemove ? 1 : 0);
  const revealWidth = actionsCount * 58;

  return (
    <div className="relative overflow-hidden">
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
            className="w-[58px] bg-[#1ed760] text-black flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold"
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
              className="w-[58px] bg-[#2a2a2a] text-white flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium"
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
              className="w-[58px] bg-[#e91429] text-white flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium"
            >
              <Trash2 className="w-4 h-4" />
              Удал.
            </button>
          )}
        </div>
      )}

      <motion.div
        drag={isSwipeable ? 'x' : false}
        dragDirectionLock
        dragConstraints={{ left: -revealWidth, right: 0 }}
        dragElastic={{ left: 0.12, right: 0.04 }}
        animate={{ x: swiped ? -revealWidth : 0 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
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
        className="relative bg-[#121212] flex items-center gap-3 px-4 py-2 min-h-[64px] active:bg-[#242424] transition-colors cursor-pointer no-select"
      >
        <div className="relative shrink-0">
          <Artwork
            src={track.cover_url}
            alt={track.title}
            sizeClass="w-12 h-12"
            roundedClass="rounded-sm"
          />
          {isPreparing && (
            <div className="absolute inset-0 rounded bg-black/55 flex items-center justify-center">
              <Loader2 className="w-5 h-5 text-[#1ed760] animate-spin" />
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div
            className={`text-[15px] font-medium truncate leading-snug flex items-center gap-1.5 ${
              isCurrent ? 'text-[#1ED760]' : isError ? 'text-[#85858B]' : 'text-[#EDEDED]'
            }`}
          >
            {isCurrent && isPlaying && (
              <span className="inline-flex items-end gap-[2px] h-3 shrink-0" aria-hidden="true">
                <span className="w-[2.5px] h-full bg-[#1ed760] rounded-sm eq-bar" />
                <span className="w-[2.5px] h-full bg-[#1ed760] rounded-sm eq-bar eq-bar-2" />
                <span className="w-[2.5px] h-full bg-[#1ed760] rounded-sm eq-bar eq-bar-3" />
              </span>
            )}
            <span className="truncate">{track.title}</span>
          </div>
          <div className="text-[13px] text-[#b3b3b3] truncate mt-0.5 flex items-center gap-1.5">
            {isOffline && <CheckCircle2 className="w-3.5 h-3.5 text-[#1ed760] shrink-0" />}
            <span className="truncate">{track.artist}</span>
          </div>
          {isPreparing && (
            <div className="text-[11.5px] text-[#1ed760] mt-0.5">Подготовка…</div>
          )}
          {isError && (
            <div className="text-[11.5px] text-[#727272] mt-0.5">Трек временно недоступен</div>
          )}
        </div>

        <div className="flex items-center shrink-0" onClick={(e) => e.stopPropagation()}>
          {showLibraryAction && onAddToLibrary && (
            <button
              type="button"
              disabled={track.in_library}
              onClick={() => {
                playFartSound();
                onAddToLibrary(track);
              }}
              className={`min-w-[42px] min-h-[44px] rounded-full flex items-center justify-center transition-colors ${
                track.in_library ? 'text-[#1ed760]' : 'text-[#b3b3b3] active:bg-white/10'
              }`}
              aria-label={track.in_library ? 'В аудиотеке' : 'Добавить'}
            >
              {track.in_library ? <Check className="w-5 h-5" /> : <Plus className="w-5 h-5" />}
            </button>
          )}

          {track.status === 'ready' && !showLibraryAction && (
            <button
              type="button"
              onClick={() => toggleOfflineTrack(track)}
              className="min-w-[38px] min-h-[44px] rounded-full flex items-center justify-center active:bg-white/10 transition-colors"
              aria-label={isOffline ? 'Удалить из офлайн' : 'Сохранить офлайн'}
            >
              {isDownloadingOffline ? (
                <Loader2 className="w-[17px] h-[17px] text-[#1ed760] animate-spin" />
              ) : isOffline ? (
                <CheckCircle2 className="w-[17px] h-[17px] text-[#1ed760]" />
              ) : (
                <Download className="w-[17px] h-[17px] text-[#b3b3b3]" />
              )}
            </button>
          )}

          {onLike && (
            <button
              type="button"
              onClick={() => onLike(track)}
              className="min-w-[38px] min-h-[44px] rounded-full flex items-center justify-center active:bg-white/10 transition-colors"
              aria-label="Нравится"
            >
              <Heart
                className={`w-[18px] h-[18px] ${
                  track.is_liked ? 'fill-[#1ed760] text-[#1ed760]' : 'text-[#b3b3b3]'
                }`}
              />
            </button>
          )}

          {isSwipeable && (
            <button
              type="button"
              onClick={() => setSwiped((v) => !v)}
              className="min-w-[34px] min-h-[44px] rounded-full flex items-center justify-center text-[#b3b3b3] active:bg-white/10"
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
