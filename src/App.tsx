import { Suspense, lazy, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { RouteLoadingFallback } from './components/common/RouteLoadingFallback';
import { SplashScreen } from './components/common/SplashScreen';
import { AdminWebAccessGate } from './components/routing/AdminWebAccessGate';
import {
  EmployeeMobileOnlyGate,
  useIsEmployeeDesktopBlocked,
} from './components/routing/EmployeeMobileOnlyGate';
import {
  ModuleGuard,
  ProtectedRoute,
  getAuthorizedHomePath,
} from './components/routing/ProtectedRoute';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { LanguageProvider, useLanguage } from './contexts/LanguageContext';
import { LoginPage } from './pages/public/LoginPage';

// Carregamento sob demanda (Code Splitting entre Experiência Web de Gestão e Experiência Mobile de Funcionários)
const AdminLayout = lazy(() =>
  import('./components/layouts/AdminLayout').then((m) => ({ default: m.AdminLayout }))
);
const EmployeeLayout = lazy(() =>
  import('./components/layouts/EmployeeLayout').then((m) => ({ default: m.EmployeeLayout }))
);

const ForgotPasswordPage = lazy(() =>
  import('./pages/public/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage }))
);

// Módulos Web — Superadministrador
const SuperadminDashboardPage = lazy(() =>
  import('./pages/superadmin/SuperadminDashboardPage').then((m) => ({
    default: m.SuperadminDashboardPage,
  }))
);
const CompaniesPage = lazy(() =>
  import('./pages/superadmin/CompaniesPage').then((m) => ({ default: m.CompaniesPage }))
);
const UsersPage = lazy(() =>
  import('./pages/superadmin/UsersPage').then((m) => ({ default: m.UsersPage }))
);
const PlansPage = lazy(() =>
  import('./pages/superadmin/PlansPage').then((m) => ({ default: m.PlansPage }))
);
const ModulesPage = lazy(() =>
  import('./pages/superadmin/ModulesPage').then((m) => ({ default: m.ModulesPage }))
);
const GlobalSettingsPage = lazy(() =>
  import('./pages/superadmin/GlobalSettingsPage').then((m) => ({ default: m.GlobalSettingsPage }))
);
const SuperadminReportsPage = lazy(() =>
  import('./pages/superadmin/SuperadminReportsPage').then((m) => ({
    default: m.SuperadminReportsPage,
  }))
);

// Módulos Web — Administração Empresarial
const AdminDashboardPage = lazy(() =>
  import('./pages/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage }))
);
const EmployeesPage = lazy(() =>
  import('./pages/admin/EmployeesPage').then((m) => ({ default: m.EmployeesPage }))
);
const CompensationPage = lazy(() =>
  import('./pages/admin/CompensationPage').then((m) => ({ default: m.CompensationPage }))
);
const SchedulesPage = lazy(() =>
  import('./pages/admin/SchedulesPage').then((m) => ({ default: m.SchedulesPage }))
);
const WorkplacesPage = lazy(() =>
  import('./pages/admin/WorkplacesPage').then((m) => ({ default: m.WorkplacesPage }))
);
const TimeEntriesPage = lazy(() =>
  import('./pages/admin/TimeEntriesPage').then((m) => ({ default: m.TimeEntriesPage }))
);
const OccurrencesPage = lazy(() =>
  import('./pages/admin/OccurrencesPage').then((m) => ({ default: m.OccurrencesPage }))
);
const TimesheetsPage = lazy(() =>
  import('./pages/admin/TimesheetsPage').then((m) => ({ default: m.TimesheetsPage }))
);
const SignaturesPage = lazy(() =>
  import('./pages/admin/SignaturesPage').then((m) => ({ default: m.SignaturesPage }))
);
const ReportsPage = lazy(() =>
  import('./pages/admin/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);
const AdminsPage = lazy(() =>
  import('./pages/admin/AdminsPage').then((m) => ({ default: m.AdminsPage }))
);
const CompanySettingsPage = lazy(() =>
  import('./pages/admin/CompanySettingsPage').then((m) => ({ default: m.CompanySettingsPage }))
);

// Módulos Mobile — Portal Leve dos Funcionários
const EmployeeHomePage = lazy(() =>
  import('./pages/employee/EmployeeHomePage').then((m) => ({ default: m.EmployeeHomePage }))
);
const ClockInPage = lazy(() =>
  import('./pages/employee/ClockInPage').then((m) => ({ default: m.ClockInPage }))
);
const HistoryPage = lazy(() =>
  import('./pages/employee/HistoryPage').then((m) => ({ default: m.HistoryPage }))
);
const MyEspelhoPage = lazy(() =>
  import('./pages/employee/MyEspelhoPage').then((m) => ({ default: m.MyEspelhoPage }))
);
const MyJustificationsPage = lazy(() =>
  import('./pages/employee/MyJustificationsPage').then((m) => ({
    default: m.MyJustificationsPage,
  }))
);
const MyProfilePage = lazy(() =>
  import('./pages/employee/MyProfilePage').then((m) => ({ default: m.MyProfilePage }))
);

function HomeRedirect() {
  const { firebaseUser, profile, company, isImpersonating, modulePermissions, loading } = useAuth();
  const { t } = useLanguage();
  const blockedOnDesktopPc = useIsEmployeeDesktopBlocked(profile?.role, isImpersonating);

  if (loading) {
    return <SplashScreen message={t('app.loading')} />;
  }

  if (!firebaseUser || !profile) {
    return <Navigate to="/login" replace />;
  }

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

function AppShell() {
  const { loading: authLoading } = useAuth();
  const { t } = useLanguage();
  const [showSplash, setShowSplash] = useState(true);
  const [splashFading, setSplashFading] = useState(false);

  // Descarta imediatamente o splash assim que a autenticação resolve (sem atraso artificial)
  useEffect(() => {
    if (authLoading) return;
    setSplashFading(true);
    const unmountTimer = window.setTimeout(() => setShowSplash(false), 140);
    return () => window.clearTimeout(unmountTimer);
  }, [authLoading]);

  return (
    <BrowserRouter>
      {showSplash && <SplashScreen overlay fadingOut={splashFading} message={t('app.loading')} />}
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          {/* Rotas públicas */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/recuperar-palavra-passe" element={<ForgotPasswordPage />} />

          {/* Experiência Web — Superadministrador */}
          <Route element={<ProtectedRoute allowedRoles={['SUPERADMIN']} />}>
            <Route element={<AdminLayout />}>
              <Route element={<ModuleGuard moduleKey="superadmin_dashboard" />}>
                <Route path="/superadmin" element={<SuperadminDashboardPage />} />
              </Route>
              <Route element={<ModuleGuard moduleKey="superadmin_companies" />}>
                <Route path="/superadmin/empresas" element={<CompaniesPage />} />
              </Route>
              <Route element={<ModuleGuard moduleKey="superadmin_users" />}>
                <Route path="/superadmin/utilizadores" element={<UsersPage />} />
              </Route>
              <Route element={<ModuleGuard moduleKey="superadmin_plans" />}>
                <Route path="/superadmin/planos" element={<PlansPage />} />
              </Route>
              <Route element={<ModuleGuard moduleKey="superadmin_reports" />}>
                <Route path="/superadmin/relatorios" element={<SuperadminReportsPage />} />
              </Route>
              <Route element={<ModuleGuard moduleKey="superadmin_modules" />}>
                <Route path="/superadmin/modulos" element={<ModulesPage />} />
              </Route>
              <Route element={<ModuleGuard moduleKey="superadmin_settings" />}>
                <Route path="/superadmin/configuracoes" element={<GlobalSettingsPage />} />
              </Route>
            </Route>
          </Route>

          {/* Experiência Web — Administração Empresarial (com aviso no acesso móvel) */}
          <Route element={<ProtectedRoute allowedRoles={['ADMINISTRADOR', 'SUPERADMIN']} />}>
            <Route element={<AdminWebAccessGate />}>
              <Route element={<AdminLayout />}>
                <Route element={<ModuleGuard moduleKey="admin_dashboard" />}>
                  <Route path="/admin" element={<AdminDashboardPage />} />
                </Route>
                <Route element={<ModuleGuard moduleKey="admin_employees" />}>
                  <Route path="/admin/funcionarios" element={<EmployeesPage />} />
                </Route>
                <Route element={<ModuleGuard moduleKey="admin_compensation" />}>
                  <Route path="/admin/remuneracoes" element={<CompensationPage />} />
                </Route>
                <Route element={<ModuleGuard moduleKey="admin_schedules" />}>
                  <Route path="/admin/jornadas" element={<SchedulesPage />} />
                </Route>
                <Route element={<ModuleGuard moduleKey="admin_workplaces" />}>
                  <Route path="/admin/locais" element={<WorkplacesPage />} />
                </Route>
                <Route element={<ModuleGuard moduleKey="admin_entries" />}>
                  <Route path="/admin/registos" element={<TimeEntriesPage />} />
                </Route>
                <Route element={<ModuleGuard moduleKey="admin_occurrences" />}>
                  <Route path="/admin/ocorrencias" element={<OccurrencesPage />} />
                </Route>
                <Route element={<ModuleGuard moduleKey="admin_timesheets" />}>
                  <Route path="/admin/espelhos" element={<TimesheetsPage />} />
                </Route>
                <Route element={<ModuleGuard moduleKey="admin_signatures" />}>
                  <Route path="/admin/assinaturas" element={<SignaturesPage />} />
                </Route>
                <Route element={<ModuleGuard moduleKey="admin_reports" />}>
                  <Route path="/admin/relatorios" element={<ReportsPage />} />
                </Route>
                <Route element={<ModuleGuard moduleKey="admin_admins" />}>
                  <Route path="/admin/administradores" element={<AdminsPage />} />
                </Route>
                <Route element={<ModuleGuard moduleKey="admin_settings" />}>
                  <Route path="/admin/configuracoes" element={<CompanySettingsPage />} />
                </Route>
              </Route>
            </Route>
          </Route>

          {/* Experiência Mobile — Portal Leve dos Funcionários */}
          <Route element={<ProtectedRoute allowedRoles={['FUNCIONARIO', 'SUPERADMIN']} />}>
            <Route element={<EmployeeLayout />}>
              <Route element={<ModuleGuard moduleKey="employee_clock_in" />}>
                <Route path="/app" element={<EmployeeHomePage />} />
                <Route path="/app/bater-ponto" element={<ClockInPage />} />
              </Route>
              <Route element={<ModuleGuard moduleKey="employee_history" />}>
                <Route path="/app/historico" element={<HistoryPage />} />
              </Route>
              <Route element={<ModuleGuard moduleKey="employee_timesheet" />}>
                <Route path="/app/espelho" element={<MyEspelhoPage />} />
                <Route path="/app/horario" element={<Navigate to="/app/espelho" replace />} />
                <Route path="/app/horas" element={<Navigate to="/app/espelho" replace />} />
                <Route path="/app/relatorios" element={<Navigate to="/app/espelho" replace />} />
                <Route path="/app/assinaturas" element={<Navigate to="/app/espelho" replace />} />
              </Route>
              <Route element={<ModuleGuard moduleKey="employee_justifications" />}>
                <Route path="/app/justificacoes" element={<MyJustificationsPage />} />
              </Route>
              <Route element={<ModuleGuard moduleKey="employee_profile" />}>
                <Route path="/app/perfil" element={<MyProfilePage />} />
              </Route>
            </Route>
          </Route>

          <Route path="/" element={<HomeRedirect />} />
          <Route path="*" element={<HomeRedirect />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <LanguageProvider>
          <AppShell />
        </LanguageProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
