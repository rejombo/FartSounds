import React from 'react';
import { Home, Search, User, type LucideIcon } from 'lucide-react';

export type TabKey = 'library' | 'search' | 'profile';

interface TabBarProps {
  active: TabKey;
  onChange: (tab: TabKey) => void;
}

const TABS: { key: TabKey; label: string; Icon: LucideIcon }[] = [
  { key: 'library', label: 'Медиатека', Icon: Home },
  { key: 'search', label: 'Поиск (для Вани)', Icon: Search },
  { key: 'profile', label: 'Профиль', Icon: User },
];

export const TabBar: React.FC<TabBarProps> = ({ active, onChange }) => {
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-40 spotify-tabbar no-select"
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
                isActive ? 'text-white' : 'text-[#b3b3b3] active:text-white'
              }`}
            >
              <Icon
                className="w-[23px] h-[23px]"
                strokeWidth={isActive ? 2.4 : 1.75}
              />
              <span
                className={`text-[10.5px] leading-none tracking-[0.01em] whitespace-nowrap ${
                  isActive ? 'font-semibold text-white' : 'font-medium text-[#b3b3b3]'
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
