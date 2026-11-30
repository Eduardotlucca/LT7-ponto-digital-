import React, { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Euro,
  FileSpreadsheet,
  Fingerprint,
  HardHat,
  LayoutDashboard,
  LogOut,
  Menu,
  PenTool,
  Settings,
  Shield,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { LisbonClock } from '../common/LisbonClock';
import { Logo } from '../common/Logo';
import { OfflineIndicator } from '../pwa/OfflineIndicator';
import { PWAInstallButton } from '../pwa/PWAInstallButton';

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
}

const SUPERADMIN_NAV: NavItem[] = [
  { label: 'Dashboard global', to: '/superadmin', icon: LayoutDashboard, end: true },
  { label: 'Empresas', to: '/superadmin/empresas', icon: Building2 },
  { label: 'Utilizadores', to: '/superadmin/utilizadores', icon: Users },
  { label: 'Planos', to: '/superadmin/planos', icon: CreditCard },
  { label: 'Configurações', to: '/superadmin/configuracoes', icon: Settings },
];

const ADMIN_NAV: NavItem[] = [
  { label: 'Dashboard', to: '/admin', icon: LayoutDashboard, end: true },
  { label: 'Funcionários', to: '/admin/funcionarios', icon: Users },
  { label: 'Remunerações', to: '/admin/remuneracoes', icon: Euro },
  { label: 'Jornadas e horários', to: '/admin/jornadas', icon: CalendarClock },
  { label: 'Obras e locais', to: '/admin/locais', icon: HardHat },
  { label: 'Registos de ponto', to: '/admin/registos', icon: Clock },
  { label: 'Ocorrências', to: '/admin/ocorrencias', icon: AlertTriangle },
  { label: 'Espelhos de ponto', to: '/admin/espelhos', icon: FileSpreadsheet },
  { label: 'Assinaturas', to: '/admin/assinaturas', icon: PenTool },
  { label: 'Relatórios', to: '/admin/relatorios', icon: BarChart3 },
  { label: 'Administradores', to: '/admin/administradores', icon: UserCog },
  { label: 'Configurações da empresa', to: '/admin/configuracoes', icon: Settings },
];

export function AdminLayout() {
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
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const isCompanyArea = location.pathname.startsWith('/admin');
  const navItems = !isSuperadmin || isCompanyArea ? ADMIN_NAV : SUPERADMIN_NAV;

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const renderSuperadminControls = (isCompactSidebar: boolean, onCloseDrawer?: () => void) => {
    if (!isSuperadmin) return null;

    if (isCompactSidebar) {
      return (
        <div className="space-y-1 border-b border-slate-800/80 px-2 py-2.5">
          <button
            type="button"
            title="Administração Global"
            onClick={() => {
              navigate('/superadmin');
              onCloseDrawer?.();
            }}
            className={`flex min-h-[36px] w-full items-center justify-center rounded-xl transition ${
              !isCompanyArea
                ? 'bg-indigo-600 text-white'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Shield className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Painel da Empresa"
            onClick={() => {
              navigate('/admin');
              onCloseDrawer?.();
            }}
            className={`flex min-h-[36px] w-full items-center justify-center rounded-xl transition ${
              isCompanyArea
                ? 'bg-indigo-600 text-white'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Building2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Testar Modo Funcionário (Bater ponto)"
            onClick={() => {
              navigate('/app/bater-ponto');
              onCloseDrawer?.();
            }}
            className="flex min-h-[36px] w-full items-center justify-center rounded-xl bg-emerald-600/20 text-emerald-300 transition hover:bg-emerald-600 hover:text-white"
          >
            <Fingerprint className="h-4 w-4" />
          </button>
        </div>
      );
    }

    return (
      <div className="space-y-2.5 border-b border-slate-800/80 px-3 py-3">
        <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Acesso Total Superadmin
        </p>

        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-900 p-1">
          <button
            type="button"
            onClick={() => {
              navigate('/superadmin');
              onCloseDrawer?.();
            }}
            className={`flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition ${
              !isCompanyArea
                ? 'bg-indigo-600 text-white'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Shield className="h-3.5 w-3.5 shrink-0" />
            <span>Global</span>
          </button>
          <button
            type="button"
            onClick={() => {
              navigate('/admin');
              onCloseDrawer?.();
            }}
            className={`flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition ${
              isCompanyArea
                ? 'bg-indigo-600 text-white'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Building2 className="h-3.5 w-3.5 shrink-0" />
            <span>Empresa</span>
          </button>
        </div>

        <div>
          <label
            htmlFor={onCloseDrawer ? 'mobile-superadmin-company' : 'desktop-superadmin-company'}
            className="mb-1 block px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400"
          >
            Empresa ativa
          </label>
          <select
            id={onCloseDrawer ? 'mobile-superadmin-company' : 'desktop-superadmin-company'}
            value={selectedCompanyId ?? ''}
            onChange={(e) => selectCompany(e.target.value)}
            disabled={availableCompanies.length === 0}
            className="min-h-[36px] w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white outline-none focus:border-indigo-500 disabled:opacity-50"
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
        </div>

        <Link
          to="/app/bater-ponto"
          onClick={onCloseDrawer}
          className="flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500"
        >
          <Fingerprint className="h-4 w-4 shrink-0" />
          <span>Testar Bater Ponto (PWA)</span>
        </Link>
      </div>
    );
  };

  const renderLinks = (isCompact: boolean, onNavigate?: () => void) => (
    <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
      {navItems.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onNavigate}
            title={isCompact ? item.label : undefined}
            className={({ isActive }) =>
              `flex min-h-[40px] items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
              } ${isCompact ? 'justify-center px-2' : ''}`
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            {!isCompact && <span className="truncate">{item.label}</span>}
          </NavLink>
        );
      })}
    </nav>
  );

  const showNoCompanyNotice = isSuperadmin && isCompanyArea && !company;

  return (
    <div className="flex min-h-dvh bg-slate-50">
      {/* Barra lateral desktop / tablet landscape */}
      <aside
        className={`hidden shrink-0 flex-col border-r border-slate-800 bg-slate-950 transition-all duration-200 lg:sticky lg:top-0 lg:flex lg:h-dvh ${
          collapsed ? 'w-20' : 'w-68'
        }`}
      >
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-800/80 px-4">
          <Logo dark compact={collapsed} />
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {renderSuperadminControls(collapsed)}
        {renderLinks(collapsed)}

        <div className="border-t border-slate-800/80 p-3">
          {!collapsed && (
            <div className="mb-2.5 px-2">
              <p className="truncate text-xs font-semibold text-white">{profile?.fullName}</p>
              <p className="truncate text-[11px] text-slate-400">
                {profile?.username ? `@${profile.username}` : profile?.email}
              </p>
            </div>
          )}
          <button
            type="button"
            onClick={() => void handleLogout()}
            className={`flex min-h-[40px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-slate-300 transition hover:bg-rose-500/10 hover:text-rose-300 whitespace-nowrap ${
              collapsed ? 'justify-center px-2' : ''
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Terminar sessão</span>}
          </button>
        </div>
      </aside>

      {/* Menu móvel / tablet retrato */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex h-dvh w-72 max-w-[85vw] flex-col overflow-hidden bg-slate-950 pt-safe pb-safe shadow-2xl">
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-800 px-4">
              <Logo dark />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Fechar menu"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderSuperadminControls(false, () => setMobileOpen(false))}
            {renderLinks(false, () => setMobileOpen(false))}
            <div className="shrink-0 space-y-2 border-t border-slate-800 p-3">
              <PWAInstallButton />
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-rose-300 hover:bg-rose-500/10"
              >
                <LogOut className="h-4 w-4" />
                <span>Terminar sessão</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Área principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 pt-safe backdrop-blur-md">
          <div className="flex h-14 items-center justify-between gap-3 px-safe sm:h-16 sm:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Abrir navegação"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex min-w-0 items-center gap-2 text-xs text-slate-500">
                <span className="truncate font-semibold text-slate-900">
                  {!isSuperadmin || isCompanyArea
                    ? (company?.name ?? 'Painel da Empresa')
                    : 'Administração Global'}
                </span>
                {company?.nif && (!isSuperadmin || isCompanyArea) && (
                  <>
                    <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
                      ·
                    </span>
                    <span className="hidden font-mono tabular-nums sm:inline">
                      NIF {company.nif}
                    </span>
                  </>
                )}
                <span className="hidden text-slate-300 md:inline" aria-hidden="true">
                  ·
                </span>
                <span className="hidden md:inline">EUR (€)</span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-3 sm:gap-4">
              {isSuperadmin && (
                <Link
                  to="/app/bater-ponto"
                  className="hidden min-h-[36px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 md:inline-flex"
                >
                  <Fingerprint className="h-3.5 w-3.5" />
                  <span>Testar ponto</span>
                </Link>
              )}
              <LisbonClock />
              <PWAInstallButton compact />
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-safe py-4 sm:p-6 lg:p-8">
          {showNoCompanyNotice ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-10 text-center">
              <Building2 className="h-9 w-9 text-slate-300" />
              <h2 className="mt-3 text-base font-bold text-slate-900">
                Nenhuma empresa selecionada ou registada
              </h2>
              <p className="mt-1 max-w-md text-xs text-slate-500">
                Registe primeiro uma empresa no módulo de Empresas para gerir obras, funcionários e
                testar marcações de ponto.
              </p>
              <Link
                to="/superadmin/empresas"
                className="mt-5 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Building2 className="h-4 w-4" />
                <span>Ir para Empresas</span>
              </Link>
            </div>
          ) : (
            <Outlet />
          )}
        </main>
      </div>

      <OfflineIndicator />
    </div>
  );
}
