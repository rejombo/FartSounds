import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { usePlayerStore } from '../store/playerStore';

export const Toast: React.FC = () => {
  const toast = usePlayerStore((s) => s.toast);

  return (
    <AnimatePresence>
      {toast && (
        <motion.div
          key={toast.id}
          initial={{ opacity: 0, y: -18, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -12, scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          className="fixed left-1/2 -translate-x-1/2 z-[120] pointer-events-none px-4 py-2.5 rounded-full glass-panel shadow-2xl text-[13px] font-medium text-white/95 whitespace-nowrap"
          style={{ top: 'calc(var(--safe-top) + 12px)' }}
        >
          {toast.text}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
