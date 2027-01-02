import React from 'react';
import { motion } from 'framer-motion';

export const SpotifySplash: React.FC = () => {
  return (
    <div className="h-full w-full flex flex-col items-center justify-center bg-[#121212]">
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-col items-center gap-4"
      >
        <img
          src="/icons/logo.png"
          alt="FartSounds"
          className="w-20 h-20 rounded-full object-cover shadow-[0_8px_32px_rgba(30,215,96,0.28)]"
          draggable={false}
        />
        <span className="text-[18px] font-medium text-[#EDEDED]">FartSounds</span>
      </motion.div>
    </div>
  );
};
