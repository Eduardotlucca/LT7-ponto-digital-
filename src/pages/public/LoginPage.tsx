import React, { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Loader2, Lock, Mail } from 'lucide-react';
import { BrandHeroLockup, Logo } from '../../components/common/Logo';
import { UserLanguageCorner } from '../../components/common/UserLanguageCorner';
import { PWAInstallButton } from '../../components/pwa/PWAInstallButton';
import {
  EmployeeMobileOnlyGate,
  useIsEmployeeDesktopBlocked,
} from '../../components/routing/EmployeeMobileOnlyGate';
import { getAuthorizedHomePath } from '../../components/routing/ProtectedRoute';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { mapFirebaseAuthError } from '../../utils/firebaseAuthErrors';

export function LoginPage() {
  const {
    profile,
    company,
    isImpersonating,
    modulePermissions,
    loading,
    authError,
    loginWithGoogle,
    loginWithIdentifier,
  } = useAuth();
  const { language, t, tx } = useLanguage();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const blockedOnDesktopPc = useIsEmployeeDesktopBlocked(profile?.role, isImpersonating);

  if (!loading && profile) {
    if (blockedOnDesktopPc) {
      return <EmployeeMobileOnlyGate />;
    }
    return (
      <Navigate
        to={getAuthorizedHomePath(
          profile.role,
          modulePermissions,
          profile.adminModules,
          company?.enabledModules ?? null,
          profile.employeeModules ?? null
        )}
        replace
      />
    );
  }

  const handleGoogleLogin = async () => {
    setErrorMessage(null);
    setGoogleSubmitting(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      setErrorMessage(mapFirebaseAuthError(err, 'LOGIN', language));
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const handleIdentifierSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);
    try {
      await loginWithIdentifier(identifier, password);
    } catch (err) {
      setErrorMessage(mapFirebaseAuthError(err, 'LOGIN', language));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh bg-slate-50 lg:items-stretch">
      {/* Painel institucional LT7 Ponto Digital */}
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-[#020D2B] p-10 text-white lg:flex xl:p-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 78% 18%, rgba(11, 94, 215, 0.5) 0%, rgba(6, 40, 107, 0.36) 40%, rgba(2, 13, 43, 0.96) 80%), radial-gradient(circle at 18% 82%, rgba(0, 180, 255, 0.24) 0%, transparent 55%)',
          }}
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 1440 320"
          preserveAspectRatio="none"
          className="pointer-events-none absolute bottom-0 left-0 h-44 w-full opacity-45"
        >
          <defs>
            <linearGradient id="login-wave-grad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#0284C7" stopOpacity="0.25" />
              <stop offset="50%" stopColor="#00C8FF" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#0B5ED7" stopOpacity="0.25" />
            </linearGradient>
          </defs>
          <path
            fill="url(#login-wave-grad)"
            d="M0,192 C320,96 720,80 1440,192 L1440,320 L0,320 Z"
          />
        </svg>

        <div className="relative z-10 flex items-center justify-between">
          <Logo dark />
          <PWAInstallButton compact />
        </div>

        <div className="relative z-10 mx-auto flex max-w-md flex-col items-center text-center">
          <BrandHeroLockup compact />
          <p className="mt-4 text-xs font-semibold uppercase tracking-[0.2em] text-cyan-300">
            Portugal · Europe/Lisbon · EUR (€)
          </p>
          <h1 className="mt-3 text-3xl font-bold leading-tight tracking-tight text-white [text-wrap:balance]">
            {tx(
              'Registe o seu ponto com segurança e precisão.',
              'Clock in safely and accurately every shift.'
            )}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-sky-100/80">
            {tx(
              'Plataforma multiempresa com marcação GPS de alta precisão, registos imutáveis e aplicação PWA instalável para equipas e obras.',
              'Multi-company platform with high-accuracy GPS clock-in, immutable time logs, and an installable PWA for teams and field sites.'
            )}
          </p>
        </div>

        <p className="relative z-10 text-xs text-sky-200/70">
          © {new Date().getFullYear()} {t('app.name')} ·{' '}
          {tx('Gestão de Jornada Laboral', 'Workforce Time Management')}
        </p>
      </div>

      {/* Área de autenticação */}
      <div className="flex flex-1 flex-col items-center justify-center px-safe py-6 pt-safe pb-safe-screen sm:p-10">
        <div className="w-full max-w-md">
          {/* Cabeçalho da marca para dispositivos móveis e tablets retrato */}
          <div
            className="relative mb-5 flex flex-wrap items-center justify-between gap-2 overflow-hidden rounded-2xl bg-[#020D2B] px-4 py-3.5 text-white shadow-sm sm:mb-6 lg:hidden"
            style={{
              backgroundImage:
                'radial-gradient(circle at 82% 20%, rgba(11, 94, 215, 0.55) 0%, rgba(6, 40, 107, 0.4) 45%, #020D2B 95%)',
            }}
          >
            <Logo dark />
            <PWAInstallButton compact />
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-8">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">
              {tx('Iniciar sessão', 'Sign in')}
            </h2>
            <p className="mt-1.5 text-sm text-slate-500">
              {tx(
                'Aceda ao painel LT7 Ponto Digital ou ao portal do colaborador.',
                'Access the LT7 management panel or the employee portal.'
              )}
            </p>

            {(errorMessage || authError) && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMessage || authError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleGoogleLogin()}
              disabled={googleSubmitting || submitting}
              className="mt-6 flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-60"
            >
              {googleSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
              ) : (
                <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
              )}
              <span>{t('auth.login.googleSubmit')}</span>
            </button>

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200" />
              <span className="text-xs font-medium text-slate-400">
                {tx(
                  'ou com nome de utilizador e palavra-passe',
                  'or with username and password'
                )}
              </span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            <form onSubmit={handleIdentifierSubmit} className="space-y-4">
              <div>
                <label htmlFor="email" className="block text-sm font-medium text-slate-700">
                  {t('auth.login.identifierLabel')}
                </label>
                <div className="relative mt-1.5">
                  <Mail className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                  <input
                    id="email"
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={t('auth.login.identifierPlaceholder')}
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3.5 text-sm text-slate-900 outline-none transition focus:border-sky-600 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  {tx(
                    'Colaboradores entram diretamente com o nome de utilizador definido pela empresa.',
                    'Employees sign in directly with the username defined by their company.'
                  )}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="password" className="block text-sm font-medium text-slate-700">
                    {t('auth.login.passwordLabel')}
                  </label>
                  <Link
                    to="/recuperar-palavra-passe"
                    className="text-xs font-semibold text-sky-700 hover:text-sky-800"
                  >
                    {t('auth.login.forgotPassword')}
                  </Link>
                </div>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-10 text-sm text-slate-900 outline-none transition focus:border-sky-600 focus:ring-2 focus:ring-sky-500/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={tx('Mostrar ou ocultar palavra-passe', 'Show or hide password')}
                    className="absolute right-1.5 top-1 flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || googleSubmitting}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#062463] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0B3B8C] disabled:opacity-60"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{submitting ? t('auth.login.submitting') : t('auth.login.submit')}</span>
              </button>
            </form>
          </div>
        </div>
      </div>

      <UserLanguageCorner />
    </div>
  );
}
