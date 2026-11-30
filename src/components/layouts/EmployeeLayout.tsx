import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Building2,
  ClipboardCheck,
  FileSpreadsheet,
  History,
  Home,
  LogOut,
  Menu,
  Shield,
  ShieldAlert,
  User,
  Users,
  X,
} from 'lucide-react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { buildAdministrativeAccessBannerText } from '../../services/impersonation';
import { EmployeeRecord } from '../../types/domain';
import { LisbonClock } from '../common/LisbonClock';
import { BrandSymbolSvg, Logo } from '../common/Logo';
import { OfflineIndicator } from '../pwa/OfflineIndicator';
import { LocationPermissionModal } from '../pwa/LocationPermissionModal';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { GpsPermissionState, getInitialGpsOnboardingState } from '../../utils/geolocation';
import { syncActivePushIfGranted } from '../../utils/pushNotifications';

const EMPLOYEE_NAV = [
  { label: 'Início', shortLabel: 'Início', to: '/app', icon: Home, end: true },
  { label: 'Meu histórico', shortLabel: 'Histórico', to: '/app/historico', icon: History },
  {
    label: 'Meu espelho de ponto',
    shortLabel: 'Espelho',
    to: '/app/espelho',
    icon: FileSpreadsheet,
  },
  {
    label: 'Justificações',
    shortLabel: 'Justificar',
    to: '/app/justificacoes',
    icon: ClipboardCheck,
  },
  { label: 'Minha conta', shortLabel: 'Conta', to: '/app/perfil', icon: User },
];

export function EmployeeLayout() {
  const {
    profile,
    company,
    isSuperadmin,
    isImpersonating,
    impersonationSession,
    effectiveEmployeeName,
    availableCompanies,
    selectedCompanyId,
    selectCompany,
    startEmployeePreview,
    exitEnvironmentAccess,
    logout,
  } = useAuth();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [companyEmployees, setCompanyEmployees] = useState<EmployeeRecord[]>([]);
  const [exitingPreview, setExitingPreview] = useState(false);
  const [locationOnboardingState, setLocationOnboardingState] = useState<GpsPermissionState | null>(
    null
  );

  const loadSwitchableEmployees = useCallback(async (companyId: string | null) => {
    if (!companyId) {
      setCompanyEmployees([]);
      return;
    }
    try {
      const snap = await getDocs(
        query(collection(db, 'employees'), where('companyId', '==', companyId))
      );
      setCompanyEmployees(
        snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as EmployeeRecord)
          .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-PT'))
      );
    } catch {
      setCompanyEmployees([]);
    }
  }, []);

  useEffect(() => {
    if (isSuperadmin && company?.id) {
      void loadSwitchableEmployees(company.id);
    } else {
      setCompanyEmployees([]);
    }
  }, [company?.id, isSuperadmin, loadSwitchableEmployees]);

  useEffect(() => {
    let active = true;
    if (!isImpersonating && profile?.role === 'FUNCIONARIO' && profile.companyId && company) {
      void getInitialGpsOnboardingState()
        .then(({ shouldShow, effectiveState }) => {
          if (active && shouldShow) {
            setLocationOnboardingState(effectiveState);
          }
        })
        .catch(() => undefined);

      void syncActivePushIfGranted({
        uid: profile.uid,
        companyId: profile.companyId,
        employeeName: profile.fullName,
        adminUids: company.adminUids,
      }).catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, [
    company,
    isImpersonating,
    profile?.companyId,
    profile?.fullName,
    profile?.role,
    profile?.uid,
  ]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleExitEnvironment = async () => {
    setExitingPreview(true);
    try {
      await exitEnvironmentAccess();
      navigate('/superadmin');
    } finally {
      setExitingPreview(false);
    }
  };

  const handleQuickSwitchCompany = async (nextCompanyId: string) => {
    selectCompany(nextCompanyId);
    const nextComp = availableCompanies.find((c) => c.id === nextCompanyId);
    if (!nextComp) return;
    const snap = await getDocs(
      query(collection(db, 'employees'), where('companyId', '==', nextCompanyId))
    ).catch(() => null);
    const list = snap
      ? snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as EmployeeRecord)
          .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-PT'))
      : [];
    setCompanyEmployees(list);
    if (isImpersonating && list.length > 0) {
      await startEmployeePreview(nextComp, list[0]);
    } else if (isImpersonating) {
      await exitEnvironmentAccess();
    }
  };

  const handleQuickSwitchEmployee = async (employeeId: string) => {
    if (!company || !employeeId) return;
    const targetEmp = companyEmployees.find((e) => e.id === employeeId);
    if (!targetEmp) return;
    await startEmployeePreview(company, targetEmp);
  };

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:flex-row lg:pb-0">
      {/* Barra lateral desktop / tablet landscape */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:sticky lg:top-0 lg:flex lg:h-dvh lg:overflow-y-auto">
        <div className="flex h-16 shrink-0 items-center border-b border-slate-100 px-5">
          <Logo />
        </div>

        <div className="border-b border-slate-100 px-5 py-3.5">
          <p className="text-xs font-medium text-slate-500">
            {isSuperadmin ? 'Empresa visualizada' : 'Empresa'}
          </p>
          {isSuperadmin ? (
            <select
              aria-label="Selecionar empresa para visualização"
              value={selectedCompanyId ?? ''}
              onChange={(e) => void handleQuickSwitchCompany(e.target.value)}
              disabled={availableCompanies.length === 0}
              className="mt-1.5 min-h-[38px] w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500 disabled:opacity-50"
            >
              {availableCompanies.length === 0 ? (
                <option value="">Sem empresas registadas</option>
              ) : (
                availableCompanies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              )}
            </select>
          ) : (
            <p className="mt-0.5 truncate text-sm font-semibold text-slate-900">
              {company?.name ?? 'Portal do Funcionário'}
            </p>
          )}
        </div>

        {isSuperadmin && (
          <div className="space-y-2 border-b border-slate-100 bg-amber-50/70 p-3">
            <p className="px-1 text-[10px] font-bold uppercase tracking-wider text-amber-900">
              Controlo Superadmin
            </p>
            {companyEmployees.length > 0 && (
              <select
                aria-label="Selecionar funcionário para visualizar"
                value={impersonationSession?.employeeId ?? ''}
                onChange={(e) => void handleQuickSwitchEmployee(e.target.value)}
                className="min-h-[36px] w-full rounded-lg border border-amber-200 bg-white px-2 py-1 text-xs font-semibold text-slate-900 outline-none focus:border-amber-500"
              >
                <option value="" disabled>
                  Selecionar funcionário...
                </option>
                {companyEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.fullName}
                  </option>
                ))}
              </select>
            )}
            <div className="grid grid-cols-2 gap-1.5">
              <Link
                to="/admin"
                className="flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Building2 className="h-3.5 w-3.5 text-indigo-600" />
                <span>Empresa</span>
              </Link>
              <button
                type="button"
                disabled={exitingPreview}
                onClick={() => void handleExitEnvironment()}
                className="flex min-h-[34px] items-center justify-center gap-1 rounded-lg bg-slate-900 px-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Shield className="h-3.5 w-3.5 text-amber-300" />
                <span>Superadmin</span>
              </button>
            </div>
          </div>
        )}

        <nav className="flex-1 space-y-1 p-3">
          {EMPLOYEE_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex min-h-[42px] items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-slate-100 p-3">
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex min-h-[42px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-rose-600 transition hover:bg-rose-50"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span>Terminar sessão</span>
          </button>
        </div>
      </aside>

      {/* Menu móvel completo */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="relative z-10 flex h-dvh w-72 max-w-[85vw] flex-col justify-between bg-white px-5 pt-safe pb-safe shadow-2xl">
            <div className="overflow-y-auto pt-4">
              <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900">
                    {effectiveEmployeeName || profile?.fullName}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {company?.name ?? 'Funcionário'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Fechar menu"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {isSuperadmin && (
                <div className="mb-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-amber-900">
                    Alternar ambiente (Superadmin)
                  </p>
                  <select
                    aria-label="Selecionar empresa para visualização"
                    value={selectedCompanyId ?? ''}
                    onChange={(e) => void handleQuickSwitchCompany(e.target.value)}
                    disabled={availableCompanies.length === 0}
                    className="min-h-[38px] w-full rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                  >
                    {availableCompanies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  {companyEmployees.length > 0 && (
                    <select
                      aria-label="Selecionar funcionário para visualizar"
                      value={impersonationSession?.employeeId ?? ''}
                      onChange={(e) => {
                        void handleQuickSwitchEmployee(e.target.value);
                        setDrawerOpen(false);
                      }}
                      className="min-h-[38px] w-full rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                    >
                      <option value="" disabled>
                        Escolher funcionário...
                      </option>
                      {companyEmployees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.fullName}
                        </option>
                      ))}
                    </select>
                  )}
                  <div className="grid grid-cols-2 gap-1.5">
                    <Link
                      to="/admin"
                      onClick={() => setDrawerOpen(false)}
                      className="flex min-h-[36px] items-center justify-center rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                    >
                      Painel Empresa
                    </Link>
                    <button
                      type="button"
                      disabled={exitingPreview}
                      onClick={() => {
                        setDrawerOpen(false);
                        void handleExitEnvironment();
                      }}
                      className="flex min-h-[36px] items-center justify-center rounded-lg bg-slate-900 text-xs font-semibold text-white"
                    >
                      SAIR DO AMBIENTE
                    </button>
                  </div>
                </div>
              )}

              <nav className="space-y-1">
                {EMPLOYEE_NAV.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={() => setDrawerOpen(false)}
                      className={({ isActive }) =>
                        `flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                          isActive
                            ? 'bg-indigo-50 text-indigo-700'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </nav>
            </div>

            <div className="space-y-2 border-t border-slate-100 pt-4">
              <PWAInstallButton />
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-rose-600 hover:bg-rose-50"
              >
                <LogOut className="h-4 w-4" />
                <span>Terminar sessão</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Conteúdo principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Cabeçalho fixo unificado (evita sobreposição em ecrãs estreitos e respeita safe-area superior) */}
        <div className="sticky top-0 z-30">
          {isImpersonating && impersonationSession && (
            <div
              role="status"
              aria-live="polite"
              className="border-b-2 border-amber-500 bg-amber-400 px-safe py-2.5 pt-safe text-slate-950 shadow-sm sm:px-8"
            >
              <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2.5 pt-1">
                <div className="flex min-w-0 items-center gap-2">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-slate-950" />
                  <p className="text-xs font-extrabold tracking-tight sm:text-sm">
                    {buildAdministrativeAccessBannerText(impersonationSession.employeeName)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {companyEmployees.length > 1 && (
                    <select
                      aria-label="Alternar funcionário visualizado"
                      value={impersonationSession.employeeId}
                      onChange={(e) => void handleQuickSwitchEmployee(e.target.value)}
                      className="min-h-[36px] rounded-lg border border-amber-700/30 bg-white px-2 py-1 text-xs font-semibold text-slate-900 outline-none"
                    >
                      {companyEmployees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.fullName}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    disabled={exitingPreview}
                    onClick={() => void handleExitEnvironment()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-950 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-slate-800 disabled:opacity-60"
                  >
                    <span>{exitingPreview ? 'A sair...' : 'SAIR DO AMBIENTE'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {isSuperadmin && !isImpersonating && (
            <div className="border-b border-indigo-200 bg-indigo-50 px-safe py-2.5 pt-safe sm:px-8">
              <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-indigo-950">
                  <Users className="h-3.5 w-3.5 text-indigo-700" />
                  <span>
                    A visualizar empresa <strong>{company?.name ?? 'Nenhuma selecionada'}</strong>{' '}
                    sem funcionário selecionado.
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {companyEmployees.length > 0 && (
                    <select
                      aria-label="Selecionar funcionário"
                      value=""
                      onChange={(e) => void handleQuickSwitchEmployee(e.target.value)}
                      className="min-h-[36px] rounded-lg border border-indigo-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800"
                    >
                      <option value="" disabled>
                        Visualizar como funcionário...
                      </option>
                      {companyEmployees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.fullName}
                        </option>
                      ))}
                    </select>
                  )}
                  <Link
                    to="/superadmin#acessar-ambiente"
                    className="inline-flex min-h-[36px] items-center rounded-lg bg-slate-900 px-3 py-1 font-semibold text-white hover:bg-slate-800"
                  >
                    SAIR DO AMBIENTE
                  </Link>
                </div>
              </div>
            </div>
          )}

          <header
            className={`border-b border-slate-200/80 bg-white/95 backdrop-blur-md ${
              !isImpersonating && !isSuperadmin ? 'pt-safe' : ''
            }`}
          >
            <div className="flex h-14 items-center justify-between gap-3 px-safe sm:h-16 sm:px-8">
              <div className="flex min-w-0 items-center gap-2.5">
                <BrandSymbolSvg className="h-8 w-8 shrink-0 rounded-lg shadow-xs lg:hidden" />
                <span className="truncate text-sm font-bold text-slate-900 lg:hidden">
                  <span className="font-extrabold italic text-[#041845]">
                    LT<span className="text-sky-600">7</span>
                  </span>
                  <span className="hidden min-[380px]:inline"> Ponto Digital</span>
                </span>
                <span className="hidden truncate text-sm font-medium text-slate-600 lg:inline">
                  {effectiveEmployeeName || profile?.fullName}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                <LisbonClock />
                <PWAInstallButton compact />
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  aria-label="Menu completo"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden"
                >
                  <Menu className="h-5 w-5" />
                </button>
              </div>
            </div>
          </header>
        </div>

        <main className="mx-auto w-full max-w-5xl flex-1 px-safe py-4 sm:p-6 lg:p-8">
          {isSuperadmin && !company ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-6 text-center sm:p-10">
              <Building2 className="h-9 w-9 text-slate-300" />
              <h2 className="mt-3 text-base font-bold text-slate-900">
                Selecione uma empresa em ACESSAR AMBIENTE
              </h2>
              <p className="mt-1 max-w-md text-xs text-slate-500">
                Ainda não existe nenhuma empresa selecionada. Registe uma empresa ou escolha um
                funcionário no painel Superadmin.
              </p>
              <Link
                to="/superadmin"
                className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Shield className="h-4 w-4" />
                <span>Voltar ao Superadmin</span>
              </Link>
            </div>
          ) : (
            <Outlet />
          )}
        </main>
      </div>

      {/* Navegação inferior PWA (Mobile e Tablet retrato) */}
      <nav
        aria-label="Navegação rápida"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 px-safe pb-safe backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto grid min-h-[4rem] max-w-2xl grid-cols-5 items-center pt-1">
          {EMPLOYEE_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition-colors sm:text-[11px] ${
                    isActive ? 'text-indigo-600' : 'text-slate-500'
                  }`
                }
              >
                <Icon className="h-5 w-5" />
                <span className="max-w-full truncate px-1">{item.shortLabel}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />

      {locationOnboardingState && (
        <LocationPermissionModal
          initialState={locationOnboardingState}
          onClose={() => setLocationOnboardingState(null)}
        />
      )}
    </div>
  );
}
