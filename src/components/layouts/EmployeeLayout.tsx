import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { AppModuleKey } from '../../../shared/modules';
import { db } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { buildAdministrativeAccessBannerText } from '../../services/impersonation';
import { EmployeeRecord } from '../../types/domain';
import { LisbonClock } from '../common/LisbonClock';
import { BrandSymbolSvg, Logo } from '../common/Logo';
import { UserLanguageCorner } from '../common/UserLanguageCorner';
import { OfflineIndicator } from '../pwa/OfflineIndicator';
import { PWAInstallButton } from '../pwa/PWAInstallButton';

export function EmployeeLayout() {
  const {
    profile,
    company,
    isSuperadmin,
    isImpersonating,
    isModuleEnabled,
    impersonationSession,
    effectiveEmployeeName,
    availableCompanies,
    selectedCompanyId,
    selectCompany,
    startEmployeePreview,
    exitEnvironmentAccess,
    logout,
  } = useAuth();
  const { locale, t, tx } = useLanguage();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [companyEmployees, setCompanyEmployees] = useState<EmployeeRecord[]>([]);
  const [exitingPreview, setExitingPreview] = useState(false);

  const employeeNav = useMemo(() => {
    const items: Array<{
      moduleKey: AppModuleKey;
      label: string;
      to: string;
      icon: typeof Home;
      end?: boolean;
    }> = [
      {
        moduleKey: 'employee_clock_in',
        label: t('employee.nav.clockIn'),
        to: '/app',
        icon: Home,
        end: true,
      },
      {
        moduleKey: 'employee_history',
        label: t('employee.nav.history'),
        to: '/app/historico',
        icon: History,
      },
      {
        moduleKey: 'employee_timesheet',
        label: t('employee.nav.timesheet'),
        to: '/app/espelho',
        icon: FileSpreadsheet,
      },
      {
        moduleKey: 'employee_justifications',
        label: t('employee.nav.justifications'),
        to: '/app/justificacoes',
        icon: ClipboardCheck,
      },
      {
        moduleKey: 'employee_profile',
        label: t('employee.nav.profile'),
        to: '/app/perfil',
        icon: User,
      },
    ];
    return items.filter((item) => isModuleEnabled(item.moduleKey));
  }, [isModuleEnabled, t]);

  const loadSwitchableEmployees = useCallback(
    async (companyId: string | null) => {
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
            .sort((a, b) => a.fullName.localeCompare(b.fullName, locale))
        );
      } catch {
        setCompanyEmployees([]);
      }
    },
    [locale]
  );

  useEffect(() => {
    if (isSuperadmin && company?.id) {
      void loadSwitchableEmployees(company.id);
    } else {
      setCompanyEmployees([]);
    }
  }, [company?.id, isSuperadmin, loadSwitchableEmployees]);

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
          .sort((a, b) => a.fullName.localeCompare(b.fullName, locale))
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

  const displayName = effectiveEmployeeName || profile?.fullName || t('employee.defaultName');

  return (
    <div
      className={`relative isolate flex min-h-dvh flex-col bg-slate-50 pb-safe-screen ${
        isSuperadmin ? 'lg:flex-row lg:pb-12' : ''
      }`}
    >
      {/* Fundo discreto exclusivo da interface mobile do funcionário */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-0 overflow-hidden ${
          isSuperadmin ? 'lg:hidden' : ''
        }`}
      >
        <img
          src="/assets/aistudio/image_50f47864.png"
          alt=""
          decoding="async"
          className="h-full w-full object-cover object-center opacity-35"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-slate-50/75 via-slate-50/45 to-slate-50/20" />
      </div>

      {/* Barra lateral desktop exclusiva para inspeção pelo Superadministrador */}
      {isSuperadmin && (
        <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:sticky lg:top-0 lg:flex lg:h-dvh lg:overflow-y-auto">
          <div className="flex h-16 shrink-0 items-center border-b border-slate-100 px-5">
            <Logo />
          </div>

          <div className="border-b border-slate-100 px-5 py-3.5">
            <p className="text-xs font-medium text-slate-500">
              {isSuperadmin ? tx('Empresa visualizada', 'Viewed company') : t('profile.company')}
            </p>
            {isSuperadmin ? (
              <select
                aria-label={tx('Selecionar empresa para visualização', 'Select company to view')}
                value={selectedCompanyId ?? ''}
                onChange={(e) => void handleQuickSwitchCompany(e.target.value)}
                disabled={availableCompanies.length === 0}
                className="mt-1.5 min-h-[38px] w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500 disabled:opacity-50"
              >
                {availableCompanies.length === 0 ? (
                  <option value="">
                    {tx('Sem empresas registadas', 'No companies registered')}
                  </option>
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
                {company?.name ?? tx('Portal do Funcionário', 'Employee Portal')}
              </p>
            )}
          </div>

          {isSuperadmin && (
            <div className="space-y-2 border-b border-slate-100 bg-amber-50/70 p-3">
              <p className="px-1 text-[10px] font-bold uppercase tracking-wider text-amber-900">
                {tx('Controlo Superadmin', 'Superadmin Control')}
              </p>
              {companyEmployees.length > 0 && (
                <select
                  aria-label={tx(
                    'Selecionar funcionário para visualizar',
                    'Select employee to view'
                  )}
                  value={impersonationSession?.employeeId ?? ''}
                  onChange={(e) => void handleQuickSwitchEmployee(e.target.value)}
                  className="min-h-[36px] w-full rounded-lg border border-amber-200 bg-white px-2 py-1 text-xs font-semibold text-slate-900 outline-none focus:border-amber-500"
                >
                  <option value="" disabled>
                    {tx('Selecionar funcionário...', 'Select employee...')}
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
                  <span>{t('nav.superadmin.modeCompany')}</span>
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
            {employeeNav.map((item) => {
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
              <span>{t('app.logout')}</span>
            </button>
          </div>
        </aside>
      )}

      {/* Menu lateral exclusivo no mobile */}
      {drawerOpen && (
        <div className={`fixed inset-0 z-50 flex justify-end ${isSuperadmin ? 'lg:hidden' : ''}`}>
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="relative z-10 flex h-dvh w-72 max-w-[85vw] flex-col justify-between bg-white px-5 pt-safe pb-safe shadow-2xl">
            <div className="overflow-y-auto pt-4">
              <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900">{displayName}</p>
                  <p className="truncate text-xs text-slate-500">
                    {company?.name ?? t('employee.roleLabel')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label={t('employee.nav.closeMenu')}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {isSuperadmin && (
                <div className="mb-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-amber-900">
                    {tx('Alternar ambiente (Superadmin)', 'Switch environment (Superadmin)')}
                  </p>
                  <select
                    aria-label={tx(
                      'Selecionar empresa para visualização',
                      'Select company to view'
                    )}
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
                      aria-label={tx(
                        'Selecionar funcionário para visualizar',
                        'Select employee to view'
                      )}
                      value={impersonationSession?.employeeId ?? ''}
                      onChange={(e) => {
                        void handleQuickSwitchEmployee(e.target.value);
                        setDrawerOpen(false);
                      }}
                      className="min-h-[38px] w-full rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                    >
                      <option value="" disabled>
                        {tx('Escolher funcionário...', 'Choose employee...')}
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
                      {tx('Painel Empresa', 'Company Panel')}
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
                      {tx('SAIR DO AMBIENTE', 'EXIT VIEW')}
                    </button>
                  </div>
                </div>
              )}

              <nav className="space-y-1">
                {employeeNav.map((item) => {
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
                <span>{t('app.logout')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Conteúdo principal */}
      <div className="relative flex min-w-0 flex-1 flex-col">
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
                    {tx(
                      buildAdministrativeAccessBannerText(impersonationSession.employeeName),
                      `Superadmin viewing employee environment: ${impersonationSession.employeeName} (read-only)`
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {companyEmployees.length > 1 && (
                    <select
                      aria-label={tx('Alternar funcionário visualizado', 'Switch viewed employee')}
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
                    <span>
                      {exitingPreview
                        ? tx('A sair...', 'Exiting...')
                        : tx('SAIR DO AMBIENTE', 'EXIT VIEW')}
                    </span>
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
                    {tx('A visualizar empresa', 'Viewing company')}{' '}
                    <strong>{company?.name ?? tx('Nenhuma selecionada', 'None selected')}</strong>{' '}
                    {tx('sem funcionário selecionado.', 'with no employee selected.')}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {companyEmployees.length > 0 && (
                    <select
                      aria-label={tx('Selecionar funcionário', 'Select employee')}
                      value=""
                      onChange={(e) => void handleQuickSwitchEmployee(e.target.value)}
                      className="min-h-[36px] rounded-lg border border-indigo-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800"
                    >
                      <option value="" disabled>
                        {tx('Visualizar como funcionário...', 'View as employee...')}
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
                    {tx('SAIR DO AMBIENTE', 'EXIT VIEW')}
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
                <BrandSymbolSvg
                  className={`h-8 w-8 shrink-0 rounded-lg shadow-xs ${isSuperadmin ? 'lg:hidden' : ''}`}
                />
                <span
                  className={`truncate text-sm font-bold text-slate-900 ${
                    isSuperadmin ? 'lg:hidden' : ''
                  }`}
                >
                  <span className="font-extrabold italic text-[#041845]">
                    LT<span className="text-sky-600">7</span>
                  </span>
                  <span className="hidden min-[380px]:inline">
                    {' '}
                    {tx('Ponto Digital', 'Digital Timeclock')}
                  </span>
                </span>
                {isSuperadmin && (
                  <span className="hidden truncate text-sm font-medium text-slate-600 lg:inline">
                    {displayName}
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                <LisbonClock />
                <PWAInstallButton compact />
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  aria-label={t('employee.nav.openMenu')}
                  className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 ${
                    isSuperadmin ? 'lg:hidden' : ''
                  }`}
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
                {tx(
                  'Selecione uma empresa em ACESSAR AMBIENTE',
                  'Select a company in ACCESS ENVIRONMENT'
                )}
              </h2>
              <p className="mt-1 max-w-md text-xs text-slate-500">
                {tx(
                  'Ainda não existe nenhuma empresa selecionada. Registe uma empresa ou escolha um funcionário no painel Superadmin.',
                  'No company is selected yet. Register a company or pick an employee in the Superadmin panel.'
                )}
              </p>
              <Link
                to="/superadmin"
                className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Shield className="h-4 w-4" />
                <span>{tx('Voltar ao Superadmin', 'Back to Superadmin')}</span>
              </Link>
            </div>
          ) : (
            <Outlet />
          )}
        </main>
      </div>

      <OfflineIndicator />
      <UserLanguageCorner displayName={displayName} />
    </div>
  );
}
