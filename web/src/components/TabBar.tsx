import React from 'react';
import { Home, Radio, Search, User, type LucideIcon } from 'lucide-react';
import { useT } from '../lib/i18n';

export type TabKey = 'library' | 'wave' | 'search' | 'profile';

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
              className={`min-h-12 flex flex-col items-center justify-center gap-1 transition-colors active:opacity-80 ${
                isActive ? 'text-[#EDEDED]' : 'text-[#85858B] active:text-[#EDEDED]'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" strokeWidth={1.75} />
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
