import React, { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import { AppIntro } from './components/AppIntro';
import { FullPlayer } from './components/FullPlayer';
import { MiniPlayer } from './components/MiniPlayer';
import { SpotifySplash } from './components/SpotifySplash';
import { TabBar, type TabKey } from './components/TabBar';
import { Toast } from './components/Toast';
import { AuthPage } from './pages/AuthPage';
import { LibraryPage } from './pages/LibraryPage';
import { ProfilePage } from './pages/ProfilePage';
import { SearchPage } from './pages/SearchPage';
import { WavePage } from './pages/WavePage';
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
  const [showIntro, setShowIntro] = useState(() => {
    try {
      return !sessionStorage.getItem('fs_intro_seen_v1');
    } catch {
      return true;
    }
  });

  const handleIntroDone = () => {
    setShowIntro(false);
    try {
      sessionStorage.setItem('fs_intro_seen_v1', '1');
    } catch {
      // ignore
    }
  };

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
      <MotionConfig reducedMotion="user">
        <SpotifySplash />
      </MotionConfig>
    );
  }

  if (!isAuthenticated) {
    return (
      <MotionConfig reducedMotion="user">
        <Toast />
        <AuthPage />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="h-[100dvh] w-full bg-[#121212] relative overflow-hidden">
        <AnimatePresence>{showIntro && <AppIntro onDone={handleIntroDone} />}</AnimatePresence>
        <Toast />

        <main className="h-[100dvh] w-full">
          {activeTab === 'library' && <LibraryPage />}
          {activeTab === 'wave' && <WavePage />}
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
