import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  CalendarClock,
  FileText,
  Fingerprint,
  History,
  Home,
  LogOut,
  Menu,
  PenTool,
  Shield,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { LisbonClock } from '../common/LisbonClock';
import { BrandSymbolSvg, Logo } from '../common/Logo';
import { OfflineIndicator } from '../pwa/OfflineIndicator';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { syncActivePushIfGranted } from '../../utils/pushNotifications';

const EMPLOYEE_NAV = [
  { label: 'Início', to: '/app', icon: Home, end: true },
  { label: 'Bater ponto', to: '/app/bater-ponto', icon: Fingerprint },
  { label: 'Histórico', to: '/app/historico', icon: History },
  { label: 'Meu horário', to: '/app/horario', icon: CalendarClock },
  { label: 'Minhas horas', to: '/app/horas', icon: BarChart3 },
  { label: 'Meus relatórios', to: '/app/relatorios', icon: FileText },
  { label: 'Assinaturas', to: '/app/assinaturas', icon: PenTool },
  { label: 'Meu perfil', to: '/app/perfil', icon: User },
];

const MOBILE_BOTTOM_TABS = [
  EMPLOYEE_NAV[0],
  EMPLOYEE_NAV[1],
  EMPLOYEE_NAV[2],
  EMPLOYEE_NAV[3],
  EMPLOYEE_NAV[7],
];

export function EmployeeLayout() {
  const {
    profile,
    company,
    isSuperadmin,
    availableCompanies,
    selectedCompanyId,
    selectCompany,
    logout,
  } = useAuth();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (
      (profile?.role === 'FUNCIONARIO' || profile?.role === 'SUPERADMIN') &&
      profile.companyId &&
      company
    ) {
      void syncActivePushIfGranted({
        uid: profile.uid,
        companyId: profile.companyId,
        employeeName: profile.fullName,
        adminUids: company.adminUids,
      }).catch(() => undefined);
    }
  }, [company, profile?.companyId, profile?.fullName, profile?.role, profile?.uid]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 pb-20 lg:flex-row lg:pb-0">
      {/* Barra lateral desktop */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex h-16 items-center border-b border-slate-100 px-5">
          <Logo />
        </div>

        <div className="border-b border-slate-100 px-5 py-3.5">
          <p className="text-xs font-medium text-slate-500">
            {isSuperadmin ? 'Empresa em teste' : 'Empresa'}
          </p>
          {isSuperadmin ? (
            <select
              aria-label="Selecionar empresa para teste"
              value={selectedCompanyId ?? ''}
              onChange={(e) => selectCompany(e.target.value)}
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
              {company?.name ?? 'Portal do Colaborador'}
            </p>
          )}
        </div>

        {isSuperadmin && (
          <div className="space-y-1.5 border-b border-slate-100 bg-indigo-50/60 p-3">
            <p className="px-1 text-[10px] font-bold uppercase tracking-wider text-indigo-700">
              Modo de Teste Superadmin
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <Link
                to="/admin"
                className="flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-indigo-200 bg-white px-2 text-xs font-semibold text-slate-700 hover:bg-indigo-50"
              >
                <Building2 className="h-3.5 w-3.5 text-indigo-600" />
                <span>Empresa</span>
              </Link>
              <Link
                to="/superadmin"
                className="flex min-h-[34px] items-center justify-center gap-1 rounded-lg bg-slate-900 px-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Shield className="h-3.5 w-3.5 text-indigo-300" />
                <span>Global</span>
              </Link>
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
                  `flex min-h-[40px] items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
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
            className="flex min-h-[40px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-rose-600 transition hover:bg-rose-50"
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
          <div className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col justify-between bg-white p-5 shadow-2xl">
            <div className="overflow-y-auto">
              <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900">{profile?.fullName}</p>
                  <p className="truncate text-xs text-slate-500">
                    {company?.name ?? 'Colaborador'}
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
                <div className="mb-4 space-y-2 rounded-xl border border-indigo-100 bg-indigo-50/70 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                    Empresa em teste (Superadmin)
                  </p>
                  <select
                    aria-label="Selecionar empresa para teste"
                    value={selectedCompanyId ?? ''}
                    onChange={(e) => selectCompany(e.target.value)}
                    disabled={availableCompanies.length === 0}
                    className="min-h-[38px] w-full rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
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
                  <div className="grid grid-cols-2 gap-1.5">
                    <Link
                      to="/admin"
                      onClick={() => setDrawerOpen(false)}
                      className="flex min-h-[36px] items-center justify-center rounded-lg border border-indigo-200 bg-white text-xs font-semibold text-slate-800"
                    >
                      Painel Empresa
                    </Link>
                    <Link
                      to="/superadmin"
                      onClick={() => setDrawerOpen(false)}
                      className="flex min-h-[36px] items-center justify-center rounded-lg bg-slate-900 text-xs font-semibold text-white"
                    >
                      Superadmin
                    </Link>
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
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/95 px-4 backdrop-blur-md sm:h-16 sm:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandSymbolSvg className="h-8 w-8 shrink-0 rounded-lg shadow-xs lg:hidden" />
            <span className="truncate text-sm font-bold text-slate-900 lg:hidden">
              <span className="font-extrabold italic text-[#041845]">
                LT<span className="text-sky-600">7</span>
              </span>{' '}
              Ponto Digital
            </span>
            <span className="hidden text-sm font-medium text-slate-600 lg:inline">
              {profile?.fullName}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <LisbonClock />
            <div className="hidden sm:block">
              <PWAInstallButton compact />
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Menu completo"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>
        </header>

        {isSuperadmin && (
          <div className="border-b border-indigo-200 bg-indigo-50 px-4 py-2.5 sm:px-8">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-indigo-950">
                <span className="font-bold">Modo de Teste Superadmin</span>
                <span className="text-indigo-400">·</span>
                <span>
                  Empresa: <strong>{company?.name ?? 'Nenhuma selecionada'}</strong>
                </span>
              </div>
              <div className="flex items-center gap-2">
                {availableCompanies.length > 1 && (
                  <select
                    aria-label="Trocar empresa de teste"
                    value={selectedCompanyId ?? ''}
                    onChange={(e) => selectCompany(e.target.value)}
                    className="min-h-[32px] rounded-lg border border-indigo-200 bg-white px-2 py-1 text-xs font-medium text-slate-800 lg:hidden"
                  >
                    {availableCompanies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
                <Link
                  to="/admin"
                  className="inline-flex min-h-[32px] items-center rounded-lg border border-indigo-200 bg-white px-2.5 py-1 font-semibold text-indigo-800 hover:bg-indigo-100"
                >
                  Painel Empresa
                </Link>
                <Link
                  to="/superadmin"
                  className="inline-flex min-h-[32px] items-center rounded-lg bg-slate-900 px-2.5 py-1 font-semibold text-white hover:bg-slate-800"
                >
                  Superadmin
                </Link>
              </div>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-5xl flex-1 p-4 sm:p-6 lg:p-8">
          {isSuperadmin && !company ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-10 text-center">
              <Building2 className="h-9 w-9 text-slate-300" />
              <h2 className="mt-3 text-base font-bold text-slate-900">
                Crie ou selecione uma empresa para testar o ponto
              </h2>
              <p className="mt-1 max-w-md text-xs text-slate-500">
                Ainda não existe nenhuma empresa selecionada. Registe uma empresa e respetivas obras
                para testar as marcações GPS.
              </p>
              <Link
                to="/superadmin/empresas"
                className="mt-5 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Building2 className="h-4 w-4" />
                <span>Criar empresa</span>
              </Link>
            </div>
          ) : (
            <Outlet />
          )}
        </main>
      </div>

      {/* Navegação inferior PWA (Mobile) */}
      <nav
        aria-label="Navegação rápida"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-5 border-t border-slate-200 bg-white/95 pb-safe backdrop-blur-md lg:hidden"
      >
        {MOBILE_BOTTOM_TABS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex min-h-[44px] flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
                  isActive ? 'text-indigo-600' : 'text-slate-500'
                }`
              }
            >
              <Icon className="h-5 w-5" />
              <span className="max-w-full truncate px-1">
                {item.label.replace('Meu ', '').replace('Bater ', '')}
              </span>
            </NavLink>
          );
        })}
      </nav>

      <OfflineIndicator />
    </div>
  );
}
