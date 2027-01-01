import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, X } from 'lucide-react';
import { api } from '../lib/api';
import { pluralizeTracks } from '../lib/format';
import { usePlayerStore } from '../store/playerStore';
import type { Track } from '../types';

interface AddToPlaylistModalProps {
  track: Track | null;
  onClose: () => void;
}

export const AddToPlaylistModal: React.FC<AddToPlaylistModalProps> = ({ track, onClose }) => {
  const qc = useQueryClient();
  const showToast = usePlayerStore((s) => s.showToast);
  const [newName, setNewName] = useState('');

  const { data: playlists = [] } = useQuery({
    queryKey: ['playlists'],
    queryFn: api.getPlaylists,
    enabled: Boolean(track),
  });

  const addMutation = useMutation({
    mutationFn: ({ playlistId, trackId }: { playlistId: string; trackId: string }) =>
      api.addTrackToPlaylist(playlistId, trackId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['playlists'] });
      showToast('Добавлено в плейлист');
      onClose();
    },
    onError: () => showToast('Не удалось добавить в плейлист'),
  });

  const createMutation = useMutation({
    mutationFn: async (name: string) => {
      const pl = await api.createPlaylist(name);
      if (track) await api.addTrackToPlaylist(pl.id, track.id);
      return pl;
    },
    onSuccess: () => {
      setNewName('');
      qc.invalidateQueries({ queryKey: ['playlists'] });
      showToast('Плейлист создан');
      onClose();
    },
  });

  return (
    <AnimatePresence>
      {track && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[90] flex items-end justify-center bg-black/65 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-t-3xl bg-[#141419] border-t border-white/10 p-5"
            style={{ paddingBottom: 'calc(var(--safe-bottom) + 20px)' }}
          >
            <div className="flex items-center justify-between mb-4">
              <div className="min-w-0 pr-3">
                <h3 className="text-[17px] font-semibold text-white">Добавить в плейлист</h3>
                <p className="text-[13px] text-white/55 truncate">
                  {track.artist} — {track.title}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-11 h-11 rounded-full flex items-center justify-center bg-white/5 text-white/70 active:bg-white/15"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (newName.trim()) createMutation.mutate(newName.trim());
              }}
              className="flex gap-2 mb-4"
            >
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Новый плейлист..."
                className="flex-1 h-11 px-4 rounded-xl bg-white/[0.06] border border-white/10 text-[15px] text-white placeholder:text-white/35 focus:outline-none focus:border-[#ff375f]"
              />
              <button
                type="submit"
                disabled={!newName.trim() || createMutation.isPending}
                className="h-11 px-4 rounded-xl bg-[#ff375f] text-white text-[14px] font-semibold disabled:opacity-40 flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                Создать
              </button>
            </form>

            <div className="max-h-60 overflow-y-auto space-y-1.5">
              {playlists.length === 0 ? (
                <p className="text-center text-[14px] text-white/40 py-6">
                  Плейлистов пока нет — создайте первый выше
                </p>
              ) : (
                playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => addMutation.mutate({ playlistId: pl.id, trackId: track.id })}
                    className="w-full min-h-[52px] px-3.5 rounded-xl flex items-center justify-between bg-white/[0.04] active:bg-white/10 transition-colors"
                  >
                    <div className="text-left min-w-0">
                      <div className="text-[15px] font-medium text-white truncate">{pl.name}</div>
                      <div className="text-[12.5px] text-white/45">
                        {pluralizeTracks(pl.track_count)}
                      </div>
                    </div>
                    <Check className="w-4 h-4 text-white/30" />
                  </button>
                ))
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
