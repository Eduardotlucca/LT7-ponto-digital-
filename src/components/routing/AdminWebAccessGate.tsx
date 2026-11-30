import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Check, Copy, ExternalLink, Laptop, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  buildCanonicalWebAdminUrl,
  clearWebExperienceOverride,
  enableWebExperienceOverride,
  hasWebExperienceOverride,
  shouldShowAdminMobileNotice,
} from '../../utils/experienceMode';
import { Logo } from '../common/Logo';

export const ADMIN_MOBILE_NOTICE_MESSAGE =
  'Para acessar todas as ferramentas de gerenciamento da sua empresa, utilize o LT7 pelo navegador de um computador.';

export function AdminWebAccessGate() {
  const { profile, company, logout } = useAuth();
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
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-safe py-8 pt-safe pb-safe">
        <div className="w-full max-w-md space-y-5">
          <div className="flex items-center justify-between rounded-2xl bg-[#020D2B] px-5 py-4 text-white shadow-sm">
            <Logo dark />
            <span className="rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200">
              Gestão Web
            </span>
          </div>

          <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <Laptop className="h-7 w-7" />
            </div>

            <div className="mt-4 text-center">
              <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
                {company?.name ?? 'Painel de Gestão Empresarial'}
              </p>
              <h1 className="mt-1.5 text-lg font-bold tracking-tight text-slate-900">
                Gestão completa otimizada para computador
              </h1>
              <p className="mt-3 rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4 text-sm font-semibold leading-relaxed text-slate-800">
                {ADMIN_MOBILE_NOTICE_MESSAGE}
              </p>
            </div>

            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                As permissões e funcionalidades da sua conta de administrador mantêm-se
                integralmente ativas. A versão mobile é focada no registo diário dos funcionários.
              </span>
            </div>

            <div className="mt-5 space-y-2.5">
              <button
                type="button"
                onClick={handleOpenWebVersion}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-indigo-700"
              >
                <ExternalLink className="h-4 w-4 shrink-0" />
                <span>Aceder à versão Web</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyWebUrl()}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                {copiedUrl ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600" />
                    <span className="text-emerald-700">
                      Ligação copiada para abrir no computador
                    </span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4 text-slate-500" />
                    <span>Copiar ligação da versão Web</span>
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
                <span>Terminar sessão</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    );
  }

  return <Outlet />;
}
