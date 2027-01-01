import React from 'react';
import { Library, Search, User, type LucideIcon } from 'lucide-react';

export type TabKey = 'library' | 'search' | 'profile';

interface TabBarProps {
  active: TabKey;
  onChange: (tab: TabKey) => void;
}

const TABS: { key: TabKey; label: string; Icon: LucideIcon }[] = [
  { key: 'library', label: 'Медиатека', Icon: Library },
  { key: 'search', label: 'Поиск (для Вани)', Icon: Search },
  { key: 'profile', label: 'Профиль', Icon: User },
];

export const TabBar: React.FC<TabBarProps> = ({ active, onChange }) => {
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-40 glass-bar border-t border-white/[0.09] no-select"
      style={{ paddingBottom: 'var(--safe-bottom)' }}
    >
      <div className="max-w-lg mx-auto grid grid-cols-3 h-[62px]">
        {TABS.map(({ key, label, Icon }) => {
          const isActive = active === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onChange(key)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-1 transition-all active:scale-95 ${
                isActive ? 'text-[#ff375f]' : 'text-white/50 active:text-white/85'
              }`}
            >
              <Icon className="w-[23px] h-[23px]" strokeWidth={isActive ? 2.25 : 1.75} />
              <span className="text-[10.5px] font-medium leading-none tracking-[0.01em] whitespace-nowrap">
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
