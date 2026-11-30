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
import { BrandSymbolSvg, Logo } from '../common/Logo';
import { SidebarAvatar } from '../common/SidebarAvatar';
import { OfflineIndicator } from '../pwa/OfflineIndicator';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { clearWebExperienceOverride, hasWebExperienceOverride } from '../../utils/experienceMode';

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

const COMPANY_RAIL_QUICK_ITEMS: NavItem[] = [
  { label: 'Dashboard', to: '/admin', icon: LayoutDashboard, end: true },
  { label: 'Funcionários', to: '/admin/funcionarios', icon: Users },
  { label: 'Registos de ponto', to: '/admin/registos', icon: Clock },
  { label: 'Obras e locais', to: '/admin/locais', icon: HardHat },
  { label: 'Configurações da empresa', to: '/admin/configuracoes', icon: Settings },
];

export function AdminLayout() {
  const {
    firebaseUser,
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
  const isCompanyContext = !isSuperadmin || isCompanyArea;
  const navItems = isCompanyContext ? ADMIN_NAV : SUPERADMIN_NAV;

  // Regra solicitada:
  // - Superadmin (ambiente global): foto do email/Google (firebaseUser?.photoURL)
  // - Empresa (painel empresa): logo da empresa definida pelo Superadmin (company?.logoUrl)
  const avatarSrc = isCompanyContext ? company?.logoUrl : firebaseUser?.photoURL;
  const avatarKind: 'company' | 'user' = isCompanyContext ? 'company' : 'user';
  const avatarLabel = isCompanyContext
    ? (company?.name ?? 'Empresa')
    : (profile?.fullName ?? profile?.email ?? 'Superadmin');
  const avatarAlt = isCompanyContext
    ? `Logo de ${company?.name ?? 'Empresa'}`
    : `Foto de ${profile?.fullName ?? profile?.email ?? 'Superadmin'}`;

  const handleLogout = async () => {
    clearWebExperienceOverride();
    await logout();
    navigate('/login');
  };

  const renderLinks = (onNavigate?: () => void) => (
    <nav className="no-scrollbar flex-1 space-y-0.5 overflow-y-auto px-3 py-2.5">
      {navItems.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              `group flex min-h-[38px] items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition-all whitespace-nowrap ${
                isActive
                  ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/20'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-600'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {isActive && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-white/80" />}
              </>
            )}
          </NavLink>
        );
      })}
    </nav>
  );

  const renderCollapsedLinks = () => (
    <nav className="no-scrollbar flex flex-1 flex-col items-center gap-1.5 overflow-y-auto px-2 py-3">
      {navItems.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            title={item.label}
            aria-label={item.label}
            className={({ isActive }) =>
              `relative flex h-10 w-10 items-center justify-center rounded-xl transition ${
                isActive
                  ? 'bg-white/20 text-white shadow-xs'
                  : 'text-indigo-100/80 hover:bg-white/12 hover:text-white'
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute -left-2 h-5 w-1 rounded-r-full bg-white"
                  />
                )}
                <Icon className="h-4 w-4" />
              </>
            )}
          </NavLink>
        );
      })}
    </nav>
  );

  const showNoCompanyNotice = isSuperadmin && isCompanyArea && !company;

  return (
    <div className="flex min-h-dvh bg-slate-50">
      {/* Barra lateral web no estilo rail índigo + painel branco limpo */}
      <aside
        className={`hidden shrink-0 transition-all duration-200 lg:sticky lg:top-0 lg:flex lg:h-dvh ${
          collapsed ? 'w-[68px]' : 'w-[308px]'
        }`}
      >
        {/* Rail esquerdo índigo */}
        <div className="flex w-[68px] shrink-0 flex-col items-center justify-between bg-gradient-to-b from-indigo-600 via-indigo-600 to-indigo-700 py-3.5 text-white">
          <div className="flex w-full flex-col items-center">
            <button
              type="button"
              onClick={() => navigate(isSuperadmin ? '/superadmin' : '/admin')}
              title="LT7 Ponto Digital"
              className="mb-4 flex h-10 w-10 items-center justify-center rounded-full bg-white p-1 shadow-sm transition hover:scale-105"
            >
              <BrandSymbolSvg className="h-8 w-8 rounded-full" />
            </button>

            {collapsed ? (
              renderCollapsedLinks()
            ) : (
              <div className="flex w-full flex-col items-center gap-1.5 px-2">
                {isSuperadmin ? (
                  <>
                    <button
                      type="button"
                      title="Administração Global"
                      aria-label="Administração Global"
                      onClick={() => navigate('/superadmin')}
                      className={`relative flex h-10 w-10 items-center justify-center rounded-xl transition ${
                        !isCompanyArea
                          ? 'bg-white/20 text-white shadow-xs'
                          : 'text-indigo-100/80 hover:bg-white/12 hover:text-white'
                      }`}
                    >
                      {!isCompanyArea && (
                        <span
                          aria-hidden="true"
                          className="absolute -left-2 h-5 w-1 rounded-r-full bg-white"
                        />
                      )}
                      <Shield className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      title="Painel da Empresa"
                      aria-label="Painel da Empresa"
                      onClick={() => navigate('/admin')}
                      className={`relative flex h-10 w-10 items-center justify-center rounded-xl transition ${
                        isCompanyArea
                          ? 'bg-white/20 text-white shadow-xs'
                          : 'text-indigo-100/80 hover:bg-white/12 hover:text-white'
                      }`}
                    >
                      {isCompanyArea && (
                        <span
                          aria-hidden="true"
                          className="absolute -left-2 h-5 w-1 rounded-r-full bg-white"
                        />
                      )}
                      <Building2 className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      title="Testar Bater Ponto (PWA)"
                      aria-label="Testar Bater Ponto (PWA)"
                      onClick={() => navigate('/app/bater-ponto')}
                      className="flex h-10 w-10 items-center justify-center rounded-xl text-emerald-200 transition hover:bg-emerald-500/30 hover:text-white"
                    >
                      <Fingerprint className="h-4 w-4" />
                    </button>
                  </>
                ) : (
                  COMPANY_RAIL_QUICK_ITEMS.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={`rail-${item.to}`}
                        to={item.to}
                        end={item.end}
                        title={item.label}
                        aria-label={item.label}
                        className={({ isActive }) =>
                          `relative flex h-10 w-10 items-center justify-center rounded-xl transition ${
                            isActive
                              ? 'bg-white/20 text-white shadow-xs'
                              : 'text-indigo-100/80 hover:bg-white/12 hover:text-white'
                          }`
                        }
                      >
                        {({ isActive }) => (
                          <>
                            {isActive && (
                              <span
                                aria-hidden="true"
                                className="absolute -left-2 h-5 w-1 rounded-r-full bg-white"
                              />
                            )}
                            <Icon className="h-4 w-4" />
                          </>
                        )}
                      </NavLink>
                    );
                  })
                )}
              </div>
            )}
          </div>

          <div className="flex flex-col items-center gap-2.5 pt-2">
            {collapsed && (
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                title="Expandir menu lateral"
                aria-label="Expandir barra lateral"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-indigo-100 transition hover:bg-white/15 hover:text-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            )}

            <SidebarAvatar
              src={avatarSrc}
              alt={avatarAlt}
              fallbackLabel={avatarLabel}
              kind={avatarKind}
              size="md"
              onDarkSurface
            />

            {collapsed && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                title="Terminar sessão"
                aria-label="Terminar sessão"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-indigo-100 transition hover:bg-rose-500/30 hover:text-white"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Painel branco de navegação */}
        {!collapsed && (
          <div className="flex min-w-0 flex-1 flex-col border-r border-slate-200/90 bg-white">
            {/* Cabeçalho contextual limpo */}
            <div className="border-b border-slate-100 px-4 py-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900">
                    {isCompanyContext
                      ? (company?.name ?? 'Painel da Empresa')
                      : 'LT7 Ponto Digital'}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {isCompanyContext
                      ? company?.nif
                        ? `NIF ${company.nif} · Empresa`
                        : 'Painel da Empresa'
                      : 'Administração Global'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCollapsed(true)}
                  title="Recolher barra lateral"
                  aria-label="Recolher barra lateral"
                  className="shrink-0 rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
              </div>

              {isSuperadmin && (
                <div className="mt-3 space-y-2">
                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => navigate('/superadmin')}
                      className={`flex min-h-[30px] items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold transition ${
                        !isCompanyArea
                          ? 'bg-white text-indigo-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Shield className="h-3.5 w-3.5 shrink-0" />
                      <span>Global</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/admin')}
                      className={`flex min-h-[30px] items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold transition ${
                        isCompanyArea
                          ? 'bg-white text-indigo-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Building2 className="h-3.5 w-3.5 shrink-0" />
                      <span>Empresa</span>
                    </button>
                  </div>

                  <select
                    id="desktop-superadmin-company"
                    aria-label="Empresa ativa"
                    value={selectedCompanyId ?? ''}
                    onChange={(e) => selectCompany(e.target.value)}
                    disabled={availableCompanies.length === 0}
                    className="min-h-[34px] w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 focus:bg-white disabled:opacity-50"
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
              )}
            </div>

            {renderLinks()}

            {/* Rodapé limpo com conta/logo e ações */}
            <div className="shrink-0 space-y-2 border-t border-slate-100 p-3">
              {isSuperadmin && (
                <Link
                  to="/app/bater-ponto"
                  className="flex min-h-[38px] w-full items-center justify-between rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
                >
                  <span>Testar Bater Ponto (PWA)</span>
                  <Fingerprint className="h-4 w-4 shrink-0" />
                </Link>
              )}

              <div className="flex items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50/80 px-2.5 py-2">
                <SidebarAvatar
                  src={avatarSrc}
                  alt={avatarAlt}
                  fallbackLabel={avatarLabel}
                  kind={avatarKind}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-slate-900">
                    {isCompanyContext
                      ? (company?.name ?? profile?.fullName)
                      : (profile?.fullName ?? 'Superadmin')}
                  </p>
                  <p className="truncate text-[11px] text-slate-500">
                    {isCompanyContext
                      ? profile?.username
                        ? `@${profile.username}`
                        : profile?.fullName
                      : profile?.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  title="Terminar sessão"
                  aria-label="Terminar sessão"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Menu móvel / tablet retrato */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex h-dvh w-76 max-w-[85vw] flex-col overflow-hidden bg-white pt-safe pb-safe shadow-2xl">
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-100 px-4">
              <Logo />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Fechar menu"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {isSuperadmin && (
              <div className="space-y-2.5 border-b border-slate-100 px-3.5 py-3">
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      navigate('/superadmin');
                      setMobileOpen(false);
                    }}
                    className={`flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition ${
                      !isCompanyArea
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Shield className="h-3.5 w-3.5 shrink-0" />
                    <span>Global</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigate('/admin');
                      setMobileOpen(false);
                    }}
                    className={`flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition ${
                      isCompanyArea
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Building2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Empresa</span>
                  </button>
                </div>

                <select
                  id="mobile-superadmin-company"
                  aria-label="Empresa ativa"
                  value={selectedCompanyId ?? ''}
                  onChange={(e) => selectCompany(e.target.value)}
                  disabled={availableCompanies.length === 0}
                  className="min-h-[36px] w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 outline-none focus:border-indigo-500 disabled:opacity-50"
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

                <Link
                  to="/app/bater-ponto"
                  onClick={() => setMobileOpen(false)}
                  className="flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
                >
                  <Fingerprint className="h-4 w-4 shrink-0" />
                  <span>Testar Bater Ponto (PWA)</span>
                </Link>
              </div>
            )}

            {renderLinks(() => setMobileOpen(false))}

            <div className="shrink-0 space-y-2 border-t border-slate-100 p-3">
              <div className="flex items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-2">
                <SidebarAvatar
                  src={avatarSrc}
                  alt={avatarAlt}
                  fallbackLabel={avatarLabel}
                  kind={avatarKind}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-slate-900">
                    {isCompanyContext
                      ? (company?.name ?? profile?.fullName)
                      : (profile?.fullName ?? 'Superadmin')}
                  </p>
                  <p className="truncate text-[11px] text-slate-500">
                    {isCompanyContext
                      ? profile?.username
                        ? `@${profile.username}`
                        : profile?.fullName
                      : profile?.email}
                  </p>
                </div>
              </div>
              <PWAInstallButton />
              {profile?.role === 'ADMINISTRADOR' && hasWebExperienceOverride() && (
                <button
                  type="button"
                  onClick={() => {
                    clearWebExperienceOverride();
                    setMobileOpen(false);
                    navigate('/admin', { replace: true });
                    window.location.reload();
                  }}
                  className="flex min-h-[40px] w-full items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                >
                  <span>Voltar ao aviso da versão móvel</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-rose-600 hover:bg-rose-50"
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
                  {isCompanyContext
                    ? (company?.name ?? 'Painel da Empresa')
                    : 'Administração Global'}
                </span>
                {company?.nif && isCompanyContext && (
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
