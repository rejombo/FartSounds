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
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="fixed left-1/2 -translate-x-1/2 z-[120] pointer-events-none px-4 py-2 rounded-full bg-[#242424] border border-white/[0.08] text-[13px] font-medium text-[#EDEDED] whitespace-nowrap"
          style={{ top: 'calc(var(--safe-top) + 12px)' }}
        >
          {toast.text}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
