import React from 'react';
import { motion } from 'framer-motion';
import { Disc3 } from 'lucide-react';

export const SpotifySplash: React.FC = () => {
  return (
    <div className="h-full w-full flex flex-col items-center justify-center bg-[#121212]">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-col items-center gap-4"
      >
        <div className="w-16 h-16 rounded-full bg-[#1ED760] flex items-center justify-center">
          <Disc3 className="w-8 h-8 text-[#121212]" strokeWidth={1.75} />
        </div>
        <span className="text-[18px] font-medium text-[#EDEDED]">FartSounds</span>
      </motion.div>
    </div>
  );
};
