import React from 'react';
import { motion } from 'framer-motion';
import { Home, Radio, Search, User, type LucideIcon } from 'lucide-react';
import { useT } from '../lib/i18n';

export type TabKey = 'library' | 'wave' | 'search' | 'profile';

export const TAB_ORDER: TabKey[] = ['library', 'wave', 'search', 'profile'];

interface TabBarProps {
  active: TabKey;
  onChange: (tab: TabKey) => void;
}

export const TabBar: React.FC<TabBarProps> = ({ active, onChange }) => {
  const { t } = useT();
  const tabs: { key: TabKey; label: string; Icon: LucideIcon }[] = [
    { key: 'library', label: t.tabLibrary, Icon: Home },
    { key: 'wave', label: t.tabWave, Icon: Radio },
    { key: 'search', label: t.tabSearch, Icon: Search },
    { key: 'profile', label: t.tabProfile, Icon: User },
  ];

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-40 spotify-tabbar no-select"
      style={{ paddingBottom: 'var(--safe-bottom)' }}
    >
      <div className="max-w-lg mx-auto grid grid-cols-4 h-16">
        {tabs.map(({ key, label, Icon }) => {
          const isActive = active === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onChange(key)}
              className={`relative min-h-12 flex flex-col items-center justify-center gap-1 transition-colors active:scale-95 ${
                isActive ? 'text-[#EDEDED]' : 'text-[#85858B] active:text-[#EDEDED]'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="fs-tab-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                  className="absolute top-1 w-8 h-[3px] rounded-full bg-[#1ED760]"
                />
              )}
              <motion.div
                animate={{ scale: isActive ? 1.08 : 1, y: isActive ? -1 : 0 }}
                transition={{ type: 'spring', stiffness: 480, damping: 30 }}
              >
                <Icon className="w-[18px] h-[18px]" strokeWidth={isActive ? 2.1 : 1.75} />
              </motion.div>
              <span
                className={`text-[12px] leading-none whitespace-nowrap ${
                  isActive ? 'font-medium text-[#EDEDED]' : 'font-normal text-[#85858B]'
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
