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
      <div className="max-w-lg mx-auto grid grid-cols-3 h-16">
        {TABS.map(({ key, label, Icon }) => {
          const isActive = active === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onChange(key)}
              className={`min-h-12 flex flex-col items-center justify-center gap-1 transition-colors active:opacity-80 ${
                isActive ? 'text-[#EDEDED]' : 'text-[#85858B] active:text-[#EDEDED]'
              }`}
            >
              <Icon
                className="w-[18px] h-[18px]"
                strokeWidth={1.75}
              />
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
