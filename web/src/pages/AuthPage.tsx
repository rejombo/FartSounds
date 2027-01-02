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
      className="h-full w-full flex flex-col items-center justify-center px-6 relative overflow-hidden bg-[#121212]"
      style={{
        paddingTop: 'var(--safe-top)',
        paddingBottom: 'var(--safe-bottom)',
      }}
    >
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-full bg-[#1ED760] flex items-center justify-center mb-4">
            <Disc3 className="w-7 h-7 text-[#121212]" strokeWidth={1.75} />
          </div>
          <h1 className="text-[28px] font-semibold text-[#EDEDED]">FartSounds</h1>
          <p className="text-[14px] text-[#A1A1A6] mt-1">Приватная музыкальная медиатека</p>
        </div>

        <div className="rounded-xl bg-[#181818] border border-white/[0.08] p-5">
          <div className="grid grid-cols-2 p-1 rounded-lg bg-[#242424] mb-5">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`h-10 rounded-md text-[14px] font-medium transition-colors ${
                mode === 'login' ? 'bg-[#EDEDED] text-[#121212]' : 'text-[#A1A1A6]'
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
              className={`h-10 rounded-md text-[14px] font-medium transition-colors ${
                mode === 'register' ? 'bg-[#EDEDED] text-[#121212]' : 'text-[#A1A1A6]'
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
              className="w-full h-12 px-4 rounded-lg bg-[#242424] border border-transparent text-[16px] text-white placeholder:text-[#9C9B9A] focus:outline-none focus:ring-2 focus:ring-[#1ED760]"
            />
            <input
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Пароль"
              required
              className="w-full h-12 px-4 rounded-lg bg-[#242424] border border-transparent text-[16px] text-white placeholder:text-[#9C9B9A] focus:outline-none focus:ring-2 focus:ring-[#1ED760]"
            />
            {mode === 'register' && (
              <input
                type="text"
                autoCapitalize="characters"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="Инвайт-код"
                required
                className="w-full h-12 px-4 rounded-lg bg-[#242424] border border-transparent text-[16px] text-white placeholder:text-[#9C9B9A] focus:outline-none focus:ring-2 focus:ring-[#1ED760]"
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
              className="w-full h-12 rounded-lg bg-[#1ED760] text-[#121212] font-medium text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-60 mt-2"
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
