import React, { useState } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuthStore } from '../store/authStore';

export const AuthPage: React.FC = () => {
  const login = useAuthStore((s) => s.login);
  const register = useAuthStore((s) => s.register);

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setError(null);
    setConfirmPassword('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedUser = username.trim();
    if (trimmedUser.length < 3) {
      setError('Логин должен быть не короче 3 символов');
      return;
    }
    if (password.length < 6) {
      setError('Пароль должен быть не короче 6 символов');
      return;
    }
    if (mode === 'register' && password !== confirmPassword) {
      setError('Пароли не совпадают');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        await login(trimmedUser, password);
      } else {
        await register(trimmedUser, password, inviteCode.trim());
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
          <img
            src="/icons/logo.png"
            alt="FartSounds"
            className="w-20 h-20 rounded-full object-cover mb-4 shadow-[0_8px_32px_rgba(30,215,96,0.25)]"
            draggable={false}
          />
          <h1 className="text-[28px] font-semibold text-[#EDEDED]">FartSounds</h1>
          <p className="text-[14px] text-[#A1A1A6] mt-1">Приватная аудиотека</p>
        </div>

        <div className="rounded bg-[#181818] border border-white/[0.08] p-5">
          <div className="grid grid-cols-2 p-1 rounded bg-[#242424] mb-5">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`h-10 rounded-sm text-[14px] font-medium transition-colors ${
                mode === 'login' ? 'bg-[#EDEDED] text-[#121212]' : 'text-[#A1A1A6]'
              }`}
            >
              Вход
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`h-10 rounded-sm text-[14px] font-medium transition-colors ${
                mode === 'register' ? 'bg-[#EDEDED] text-[#121212]' : 'text-[#A1A1A6]'
              }`}
            >
              Регистрация
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label className="block text-[12px] text-[#A1A1A6] mb-1">Логин</label>
              <input
                type="text"
                autoCapitalize="none"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Ваш логин"
                required
                className="w-full h-11 px-3.5 rounded bg-[#242424] border border-transparent text-[15px] text-white placeholder:text-[#85858B] focus:outline-none focus:ring-1 focus:ring-[#1ED760]"
              />
            </div>

            <div>
              <label className="block text-[12px] text-[#A1A1A6] mb-1">Пароль</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Минимум 6 символов"
                  required
                  className="w-full h-11 pl-3.5 pr-11 rounded bg-[#242424] border border-transparent text-[15px] text-white placeholder:text-[#85858B] focus:outline-none focus:ring-1 focus:ring-[#1ED760]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-[#85858B] active:text-[#EDEDED]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-[12px] text-[#A1A1A6] mb-1">
                    Подтвердите пароль
                  </label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Повторите пароль"
                    required
                    className="w-full h-11 px-3.5 rounded bg-[#242424] border border-transparent text-[15px] text-white placeholder:text-[#85858B] focus:outline-none focus:ring-1 focus:ring-[#1ED760]"
                  />
                </div>

                <div>
                  <label className="block text-[12px] text-[#A1A1A6] mb-1">Инвайт-код</label>
                  <input
                    type="text"
                    autoCapitalize="characters"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    placeholder="Код приглашения"
                    required
                    className="w-full h-11 px-3.5 rounded bg-[#242424] border border-transparent text-[15px] text-white placeholder:text-[#85858B] focus:outline-none focus:ring-1 focus:ring-[#1ED760]"
                  />
                </div>
              </>
            )}

            {error && (
              <div className="text-[13px] text-red-400 bg-red-500/10 border border-red-500/20 rounded px-3.5 py-2.5">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 rounded bg-[#1ED760] text-[#121212] font-medium text-[15px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-60 mt-2"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {mode === 'login' ? 'Войти' : 'Создать аккаунт'}
            </button>
          </form>
        </div>

        <p className="text-center text-[12px] text-[#85858B] mt-4">
          {mode === 'login' ? (
            <>
              Нет аккаунта?{' '}
              <button
                type="button"
                onClick={() => switchMode('register')}
                className="text-[#EDEDED] font-medium"
              >
                Зарегистрироваться
              </button>
            </>
          ) : (
            <>
              Уже есть аккаунт?{' '}
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="text-[#EDEDED] font-medium"
              >
                Войти
              </button>
            </>
          )}
        </p>
      </div>
    </div>
  );
};
