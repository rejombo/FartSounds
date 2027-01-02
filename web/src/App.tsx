import React, { useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { FullPlayer } from './components/FullPlayer';
import { MiniPlayer } from './components/MiniPlayer';
import { TabBar, type TabKey } from './components/TabBar';
import { Toast } from './components/Toast';
import { AuthPage } from './pages/AuthPage';
import { LibraryPage } from './pages/LibraryPage';
import { ProfilePage } from './pages/ProfilePage';
import { SearchPage } from './pages/SearchPage';
import { useAuthStore } from './store/authStore';
import { usePlayerStore } from './store/playerStore';

export const App: React.FC = () => {
  const bootstrap = useAuthStore((s) => s.bootstrap);
  const logout = useAuthStore((s) => s.logout);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isLoading = useAuthStore((s) => s.isLoading);
  const hydrateFromServer = usePlayerStore((s) => s.hydrateFromServer);
  const hydrateOfflineIds = usePlayerStore((s) => s.hydrateOfflineIds);
  const resetOnLogout = usePlayerStore((s) => s.resetOnLogout);

  const [activeTab, setActiveTab] = useState<TabKey>('library');

  useEffect(() => {
    bootstrap();
    const onExpired = () => {
      resetOnLogout();
      logout();
    };
    window.addEventListener('fs:auth-expired', onExpired);
    return () => window.removeEventListener('fs:auth-expired', onExpired);
  }, [bootstrap, logout, resetOnLogout]);

  useEffect(() => {
    if (isAuthenticated) {
      hydrateOfflineIds();
      hydrateFromServer();
    }
  }, [isAuthenticated, hydrateFromServer, hydrateOfflineIds]);

  if (isLoading) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-[#09090c]">
        <Loader2 className="w-8 h-8 text-[#ff375f] animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <>
        <Toast />
        <AuthPage />
      </>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="h-[100dvh] w-full bg-[#121212] relative overflow-hidden">
        <Toast />

        <main className="h-[100dvh] w-full">
          {activeTab === 'library' && <LibraryPage />}
          {activeTab === 'search' && <SearchPage />}
          {activeTab === 'profile' && <ProfilePage />}
        </main>

        <MiniPlayer />
        <TabBar active={activeTab} onChange={setActiveTab} />
        <FullPlayer />
      </div>
    </MotionConfig>
  );
};

export default App;
