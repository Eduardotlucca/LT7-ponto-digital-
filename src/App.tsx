import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { SplashScreen } from './components/common/SplashScreen';
import { AdminLayout } from './components/layouts/AdminLayout';
import { EmployeeLayout } from './components/layouts/EmployeeLayout';
import { ProtectedRoute, getHomePathForRole } from './components/routing/ProtectedRoute';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminsPage } from './pages/admin/AdminsPage';
import { CompanySettingsPage } from './pages/admin/CompanySettingsPage';
import { CompensationPage } from './pages/admin/CompensationPage';
import { EmployeesPage } from './pages/admin/EmployeesPage';
import { OccurrencesPage } from './pages/admin/OccurrencesPage';
import { ReportsPage } from './pages/admin/ReportsPage';
import { SchedulesPage } from './pages/admin/SchedulesPage';
import { SignaturesPage } from './pages/admin/SignaturesPage';
import { TimeEntriesPage } from './pages/admin/TimeEntriesPage';
import { TimesheetsPage } from './pages/admin/TimesheetsPage';
import { WorkplacesPage } from './pages/admin/WorkplacesPage';
import { ClockInPage } from './pages/employee/ClockInPage';
import { EmployeeHomePage } from './pages/employee/EmployeeHomePage';
import { HistoryPage } from './pages/employee/HistoryPage';
import { MyEspelhoPage } from './pages/employee/MyEspelhoPage';
import { MyJustificationsPage } from './pages/employee/MyJustificationsPage';
import { MyProfilePage } from './pages/employee/MyProfilePage';
import { ForgotPasswordPage } from './pages/public/ForgotPasswordPage';
import { LoginPage } from './pages/public/LoginPage';
import { CompaniesPage } from './pages/superadmin/CompaniesPage';
import { GlobalSettingsPage } from './pages/superadmin/GlobalSettingsPage';
import { PlansPage } from './pages/superadmin/PlansPage';
import { SuperadminDashboardPage } from './pages/superadmin/SuperadminDashboardPage';
import { UsersPage } from './pages/superadmin/UsersPage';

function HomeRedirect() {
  const { firebaseUser, profile, loading } = useAuth();

  if (loading) {
    return <SplashScreen message="A carregar..." />;
  }

  if (!firebaseUser || !profile) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={getHomePathForRole(profile.role)} replace />;
}

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [splashFading, setSplashFading] = useState(false);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fadeDelay = prefersReducedMotion ? 120 : 750;
    const unmountDelay = prefersReducedMotion ? 220 : 1080;

    const fadeTimer = window.setTimeout(() => setSplashFading(true), fadeDelay);
    const unmountTimer = window.setTimeout(() => setShowSplash(false), unmountDelay);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(unmountTimer);
    };
  }, []);

  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          {showSplash && <SplashScreen overlay fadingOut={splashFading} message="A carregar..." />}
          <Routes>
            {/* Rotas públicas */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/recuperar-palavra-passe" element={<ForgotPasswordPage />} />

            {/* Rotas de Superadministrador */}
            <Route element={<ProtectedRoute allowedRoles={['SUPERADMIN']} />}>
              <Route element={<AdminLayout />}>
                <Route path="/superadmin" element={<SuperadminDashboardPage />} />
                <Route path="/superadmin/empresas" element={<CompaniesPage />} />
                <Route path="/superadmin/utilizadores" element={<UsersPage />} />
                <Route path="/superadmin/planos" element={<PlansPage />} />
                <Route path="/superadmin/configuracoes" element={<GlobalSettingsPage />} />
              </Route>
            </Route>

            {/* Rotas de Administrador de Empresa (e Superadministrador) */}
            <Route element={<ProtectedRoute allowedRoles={['ADMINISTRADOR', 'SUPERADMIN']} />}>
              <Route element={<AdminLayout />}>
                <Route path="/admin" element={<AdminDashboardPage />} />
                <Route path="/admin/funcionarios" element={<EmployeesPage />} />
                <Route path="/admin/remuneracoes" element={<CompensationPage />} />
                <Route path="/admin/jornadas" element={<SchedulesPage />} />
                <Route path="/admin/locais" element={<WorkplacesPage />} />
                <Route path="/admin/registos" element={<TimeEntriesPage />} />
                <Route path="/admin/ocorrencias" element={<OccurrencesPage />} />
                <Route path="/admin/espelhos" element={<TimesheetsPage />} />
                <Route path="/admin/assinaturas" element={<SignaturesPage />} />
                <Route path="/admin/relatorios" element={<ReportsPage />} />
                <Route path="/admin/administradores" element={<AdminsPage />} />
                <Route path="/admin/configuracoes" element={<CompanySettingsPage />} />
              </Route>
            </Route>

            {/* Rotas de Funcionário / Acesso Administrativo Simplificado PWA Mobile-First */}
            <Route element={<ProtectedRoute allowedRoles={['FUNCIONARIO', 'SUPERADMIN']} />}>
              <Route element={<EmployeeLayout />}>
                <Route path="/app" element={<EmployeeHomePage />} />
                <Route path="/app/bater-ponto" element={<ClockInPage />} />
                <Route path="/app/historico" element={<HistoryPage />} />
                <Route path="/app/espelho" element={<MyEspelhoPage />} />
                <Route path="/app/justificacoes" element={<MyJustificationsPage />} />
                <Route path="/app/perfil" element={<MyProfilePage />} />
                <Route path="/app/horario" element={<Navigate to="/app/espelho" replace />} />
                <Route path="/app/horas" element={<Navigate to="/app/espelho" replace />} />
                <Route path="/app/relatorios" element={<Navigate to="/app/espelho" replace />} />
                <Route path="/app/assinaturas" element={<Navigate to="/app/espelho" replace />} />
              </Route>
            </Route>

            <Route path="/" element={<HomeRedirect />} />
            <Route path="*" element={<HomeRedirect />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
