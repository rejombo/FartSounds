import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import './index.css';

// Unregister stale Workbox service workers so new UI deployments always appear immediately.
// Offline audio tracks live in IndexedDB (fartsounds_offline_v1) and are untouched.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      let unregistered = false;
      for (const reg of regs) {
        const ok = await reg.unregister();
        if (ok) unregistered = true;
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        for (const k of keys) {
          if (k.startsWith('workbox-') || k.startsWith('fartsounds-')) {
            await caches.delete(k);
          }
        }
      }
      if (unregistered) {
        window.location.reload();
      }
    } catch {
      // ignore
    }
  });
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 15_000,
    },
  },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </React.StrictMode>
);
