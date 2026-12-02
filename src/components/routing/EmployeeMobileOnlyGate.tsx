import { useEffect, useState } from 'react';
import { LogOut, Smartphone } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { UserRole } from '../../types/domain';
import { isEmployeeMobileDeviceAllowed } from '../../utils/experienceMode';
import { Logo } from '../common/Logo';
import { UserLanguageCorner } from '../common/UserLanguageCorner';

export const EMPLOYEE_MOBILE_ONLY_IMAGE_SRC = '/assets/aistudio/image_efca72b3.png';

export function useIsEmployeeDesktopBlocked(
  role: UserRole | null | undefined,
  isImpersonating = false
): boolean {
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  useEffect(() => {
    const handleResize = () => {
      setViewportWidth(window.innerWidth);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  if (role !== 'FUNCIONARIO' || isImpersonating) {
    return false;
  }

  return !isEmployeeMobileDeviceAllowed({
    role,
    isImpersonating,
    widthPx: viewportWidth,
  });
}

export function EmployeeMobileOnlyGate() {
  const { profile, company, logout } = useAuth();
  const { t, tx } = useLanguage();
  const [signingOut, setSigningOut] = useState(false);

  const identityLabel = profile?.username ? `@${profile.username}` : profile?.email;

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-gradient-to-br from-[#d9edff] via-[#eef6ff] to-[#f8fbff] px-safe py-6 pt-safe pb-safe-screen sm:px-6 sm:py-10">
      <div className="w-full max-w-lg space-y-4 sm:space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#020D2B] px-4 py-3 text-white shadow-sm sm:px-5 sm:py-3.5">
          <Logo dark />
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200">
            <Smartphone className="h-3.5 w-3.5 shrink-0" />
            <span>{tx('Acesso Exclusivo Móvel', 'Mobile-Only Access')}</span>
          </span>
        </div>

        <section
          role="alert"
          aria-live="polite"
          className="rounded-3xl border border-sky-200/80 bg-white/95 p-4 text-center shadow-lg shadow-sky-900/5 sm:p-6 md:p-7"
        >
          <div className="mx-auto w-full max-w-[260px] overflow-hidden rounded-2xl bg-[#cbe6ff]/40 sm:max-w-[330px] md:max-w-[360px]">
            <img
              src={EMPLOYEE_MOBILE_ONLY_IMAGE_SRC}
              alt={tx(
                'Acesso disponível apenas pelo dispositivo móvel.',
                'Access available only on a mobile device.'
              )}
              className="aspect-square h-auto w-full object-contain"
            />
          </div>

          <div className="mt-4 space-y-2 sm:mt-5">
            {company?.name && (
              <p className="text-[11px] font-bold uppercase tracking-wider text-sky-700">
                {company.name}
              </p>
            )}
            <p className="text-xs leading-relaxed text-slate-600 sm:text-sm">
              {tx(
                'A sua conta de colaborador está autorizada apenas em telemóveis ou tablets através do navegador móvel ou da aplicação PWA instalada.',
                'Your employee account is authorized only on smartphones or tablets using the mobile browser or the installed PWA app.'
              )}
            </p>
            {(profile?.fullName || identityLabel) && (
              <p className="text-xs font-medium text-slate-500">
                {profile?.fullName}
                {identityLabel ? ` · ${identityLabel}` : ''}
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
            className="mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#041845] px-5 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-[#0B3B8C] disabled:opacity-60"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span>
              {signingOut
                ? tx('A terminar sessão...', 'Signing out...')
                : t('auth.forgot.backToLogin')}
            </span>
          </button>
        </section>
      </div>

      <UserLanguageCorner displayName={profile?.fullName} />
    </div>
  );
}
