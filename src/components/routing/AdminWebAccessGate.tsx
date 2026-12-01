import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Check, Copy, ExternalLink, Laptop, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import {
  buildCanonicalWebAdminUrl,
  clearWebExperienceOverride,
  enableWebExperienceOverride,
  hasWebExperienceOverride,
  shouldShowAdminMobileNotice,
} from '../../utils/experienceMode';
import { Logo } from '../common/Logo';
import { UserLanguageCorner } from '../common/UserLanguageCorner';

export const ADMIN_MOBILE_NOTICE_MESSAGE =
  'Para acessar todas as ferramentas de gerenciamento da sua empresa, utilize o LT7 pelo navegador de um computador.';

export function AdminWebAccessGate() {
  const { profile, company, logout } = useAuth();
  const { language, t } = useLanguage();
  const location = useLocation();
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const [webOverride, setWebOverride] = useState<boolean>(() => hasWebExperienceOverride());
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    const handleResize = () => {
      setViewportWidth(window.innerWidth);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : undefined;
  const blockedOnMobile = shouldShowAdminMobileNotice({
    role: profile?.role,
    widthPx: viewportWidth,
    userAgent,
    webOverride,
  });

  const webAdminUrl = buildCanonicalWebAdminUrl(undefined, location.pathname);

  const handleOpenWebVersion = () => {
    enableWebExperienceOverride();
    setWebOverride(true);
  };

  const handleCopyWebUrl = async () => {
    try {
      await navigator.clipboard.writeText(webAdminUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      setCopiedUrl(false);
    }
  };

  if (blockedOnMobile) {
    const noticeText = language === 'en' ? t('gate.noticeMessage') : ADMIN_MOBILE_NOTICE_MESSAGE;
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-safe py-8 pt-safe pb-safe-screen">
        <div className="w-full max-w-md space-y-5">
          <div className="flex items-center justify-between rounded-2xl bg-[#020D2B] px-5 py-4 text-white shadow-sm">
            <Logo dark />
            <span className="rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200">
              {t('gate.webBadge')}
            </span>
          </div>

          <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <Laptop className="h-7 w-7" />
            </div>

            <div className="mt-4 text-center">
              <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
                {company?.name ?? t('gate.companyFallback')}
              </p>
              <h1 className="mt-1.5 text-lg font-bold tracking-tight text-slate-900">
                {t('gate.heading')}
              </h1>
              <p className="mt-3 rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4 text-sm font-semibold leading-relaxed text-slate-800">
                {noticeText}
              </p>
            </div>

            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>{t('gate.permissionsNote')}</span>
            </div>

            <div className="mt-5 space-y-2.5">
              <button
                type="button"
                onClick={handleOpenWebVersion}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-indigo-700"
              >
                <ExternalLink className="h-4 w-4 shrink-0" />
                <span>{t('gate.openWeb')}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyWebUrl()}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                {copiedUrl ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600" />
                    <span className="text-emerald-700">{t('gate.copiedLink')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4 text-slate-500" />
                    <span>{t('gate.copyLink')}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  clearWebExperienceOverride();
                  void logout();
                }}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50"
              >
                <LogOut className="h-4 w-4" />
                <span>{t('app.logout')}</span>
              </button>
            </div>
          </section>
        </div>

        <UserLanguageCorner />
      </div>
    );
  }

  return <Outlet />;
}
