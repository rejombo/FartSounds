import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { AppIntro } from './components/AppIntro';
import { FullPlayer } from './components/FullPlayer';
import { MiniPlayer } from './components/MiniPlayer';
import { SpotifySplash } from './components/SpotifySplash';
import { TAB_ORDER, TabBar, type TabKey } from './components/TabBar';
import { Toast } from './components/Toast';
import { AuthPage } from './pages/AuthPage';
import { LibraryPage } from './pages/LibraryPage';
import { ProfilePage } from './pages/ProfilePage';
import { SearchPage } from './pages/SearchPage';
import { WavePage } from './pages/WavePage';
import { useAuthStore } from './store/authStore';
import { usePlayerStore } from './store/playerStore';

function isSwipeIgnoredTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'input, textarea, select, [data-no-tab-swipe], .overflow-x-auto, .overflow-x-scroll'
    )
  );
}

export const App: React.FC = () => {
  const bootstrap = useAuthStore((s) => s.bootstrap);
  const logout = useAuthStore((s) => s.logout);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isLoading = useAuthStore((s) => s.isLoading);
  const isPlayerOpen = usePlayerStore((s) => s.isExpanded);
  const hydrateFromServer = usePlayerStore((s) => s.hydrateFromServer);
  const hydrateOfflineIds = usePlayerStore((s) => s.hydrateOfflineIds);
  const resetOnLogout = usePlayerStore((s) => s.resetOnLogout);

  const [activeTab, setActiveTab] = useState<TabKey>('library');
  const [tabDir, setTabDir] = useState<1 | -1>(1);
  const [showIntro, setShowIntro] = useState(() => {
    try {
      return !sessionStorage.getItem('fs_intro_seen_v2');
    } catch {
      return true;
    }
  });

  const touchStartRef = useRef<{ x: number; y: number; ignored: boolean } | null>(null);

  const switchTab = useCallback(
    (next: TabKey) => {
      if (next === activeTab) return;
      const curIdx = TAB_ORDER.indexOf(activeTab);
      const nextIdx = TAB_ORDER.indexOf(next);
      setTabDir(nextIdx >= curIdx ? 1 : -1);
      setActiveTab(next);
    },
    [activeTab]
  );

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (isPlayerOpen || showIntro || e.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchStartRef.current = {
      x: t.clientX,
      y: t.clientY,
      ignored: isSwipeIgnoredTarget(e.target),
    };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || start.ignored || isPlayerOpen || showIntro || e.changedTouches.length !== 1) {
      return;
    }
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    // Intentional horizontal swipe (iOS-style threshold & axis lock)
    if (Math.abs(dx) < 62 || Math.abs(dx) < Math.abs(dy) * 1.45) return;

    const curIdx = TAB_ORDER.indexOf(activeTab);
    if (dx < 0 && curIdx < TAB_ORDER.length - 1) {
      switchTab(TAB_ORDER[curIdx + 1]);
    } else if (dx > 0 && curIdx > 0) {
      switchTab(TAB_ORDER[curIdx - 1]);
    }
  };

  const handleIntroDone = () => {
    setShowIntro(false);
    try {
      sessionStorage.setItem('fs_intro_seen_v2', '1');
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

        <main
          className="h-[100dvh] w-full relative overflow-hidden"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeTab}
              initial={{ opacity: 0.72, x: tabDir * 28 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0.72, x: tabDir * -24 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="h-full w-full"
            >
              {activeTab === 'library' && <LibraryPage />}
              {activeTab === 'wave' && <WavePage />}
              {activeTab === 'search' && <SearchPage />}
              {activeTab === 'profile' && <ProfilePage />}
            </motion.div>
          </AnimatePresence>
        </main>

        <div data-no-tab-swipe>
          <MiniPlayer />
          <TabBar active={activeTab} onChange={switchTab} />
        </div>
        <FullPlayer />
      </div>
    </MotionConfig>
  );
};

export default App;
