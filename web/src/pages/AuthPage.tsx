import React, { useState } from 'react';
import { Disc3, Loader2 } from 'lucide-react';
import { useAuthStore } from '../store/authStore';

export const AuthPage: React.FC = () => {
  const login = useAuthStore((s) => s.login);
  const register = useAuthStore((s) => s.register);

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        await login(username, password);
      } else {
        await register(username, password, inviteCode);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка входа');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="h-full w-full flex flex-col items-center justify-center px-6 relative overflow-hidden"
      style={{
        background:
          'radial-gradient(110% 70% at 50% 0%, rgba(255,55,95,0.22) 0%, #09090c 60%)',
        paddingTop: 'var(--safe-top)',
        paddingBottom: 'var(--safe-bottom)',
      }}
    >
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center mb-8">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#ff375f] to-[#a81d4a] flex items-center justify-center shadow-[0_12px_36px_rgba(255,55,95,0.35)] mb-4">
            <Disc3 className="w-9 h-9 text-white" strokeWidth={2} />
          </div>
          <h1 className="text-[28px] font-bold tracking-[-0.03em] text-white">FartSounds</h1>
          <p className="text-[14px] text-white/50 mt-1">Приватная музыкальная медиатека</p>
        </div>

        <div className="glass-panel rounded-3xl p-5 shadow-2xl">
          <div className="grid grid-cols-2 p-1 rounded-2xl bg-white/[0.06] mb-5">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`h-10 rounded-xl text-[14px] font-semibold transition-all ${
                mode === 'login' ? 'bg-white text-[#09090c] shadow' : 'text-white/60'
              }`}
            >
              Вход
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`h-10 rounded-xl text-[14px] font-semibold transition-all ${
                mode === 'register' ? 'bg-white text-[#09090c] shadow' : 'text-white/60'
              }`}
            >
              Инвайт
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <input
              type="text"
              autoCapitalize="none"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Логин"
              required
              className="w-full h-12 px-4 rounded-xl bg-white/[0.06] border border-white/10 text-[16px] text-white placeholder:text-white/35 focus:outline-none focus:border-[#ff375f]"
            />
            <input
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Пароль"
              required
              className="w-full h-12 px-4 rounded-xl bg-white/[0.06] border border-white/10 text-[16px] text-white placeholder:text-white/35 focus:outline-none focus:border-[#ff375f]"
            />
            {mode === 'register' && (
              <input
                type="text"
                autoCapitalize="characters"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="Инвайт-код"
                required
                className="w-full h-12 px-4 rounded-xl bg-white/[0.06] border border-white/10 text-[16px] text-white placeholder:text-white/35 focus:outline-none focus:border-[#ff375f]"
              />
            )}

            {error && (
              <div className="text-[13px] text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3.5 py-2.5">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 rounded-xl bg-[#ff375f] text-white font-semibold text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-60 mt-2"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {mode === 'login' ? 'Войти' : 'Создать аккаунт'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
