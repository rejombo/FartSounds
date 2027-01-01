import React from 'react';
import { Globe, Library, Search, User, type LucideIcon } from 'lucide-react';

export type TabKey = 'library' | 'search' | 'shared' | 'profile';

interface TabBarProps {
  active: TabKey;
  onChange: (tab: TabKey) => void;
}

const TABS: { key: TabKey; label: string; Icon: LucideIcon }[] = [
  { key: 'library', label: 'Медиатека', Icon: Library },
  { key: 'search', label: 'Поиск', Icon: Search },
  { key: 'shared', label: 'Общий', Icon: Globe },
  { key: 'profile', label: 'Профиль', Icon: User },
];

export const TabBar: React.FC<TabBarProps> = ({ active, onChange }) => {
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-40 glass-bar border-t border-white/[0.09] no-select"
      style={{ paddingBottom: 'var(--safe-bottom)' }}
    >
      <div className="max-w-2xl mx-auto grid grid-cols-4 h-[60px]">
        {TABS.map(({ key, label, Icon }) => {
          const isActive = active === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onChange(key)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors ${
                isActive ? 'text-[#ff375f]' : 'text-white/50 active:text-white/80'
              }`}
            >
              <Icon className="w-[22px] h-[22px]" strokeWidth={isActive ? 2.2 : 1.7} />
              <span className="text-[10.5px] font-medium leading-none tracking-[0.01em]">
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
