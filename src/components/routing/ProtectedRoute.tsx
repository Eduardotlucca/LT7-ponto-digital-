import { Link, Navigate, Outlet } from 'react-router-dom';
import { Lock, LogOut } from 'lucide-react';
import {
  AdminModuleOverrides,
  AppModuleKey,
  CompanyModulePermissionsInput,
  EmployeeModuleOverrides,
  ModulePermissionsState,
  resolveFirstAuthorizedRoute,
} from '../../../shared/modules';
import { ForcePasswordChangeScreen } from '../auth/ForcePasswordChangeScreen';
import { SplashScreen } from '../common/SplashScreen';
import { UserLanguageCorner } from '../common/UserLanguageCorner';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { isSyntheticAuthEmail } from '../../services/employeeAccess';
import { UserRole } from '../../types/domain';
import { EmployeeMobileOnlyGate, useIsEmployeeDesktopBlocked } from './EmployeeMobileOnlyGate';

export function getHomePathForRole(role: UserRole): string {
  switch (role) {
    case 'SUPERADMIN':
      return '/superadmin';
    case 'ADMINISTRADOR':
      return '/admin';
    case 'FUNCIONARIO':
      return '/app';
  }
}

export function getAuthorizedHomePath(
  role: UserRole,
  modulePermissions?: ModulePermissionsState | null,
  userAdminModules?: AdminModuleOverrides,
  companyModules?: CompanyModulePermissionsInput,
  userEmployeeModules?: EmployeeModuleOverrides
): string {
  if (!modulePermissions) {
    return getHomePathForRole(role);
  }
  return (
    resolveFirstAuthorizedRoute(
      modulePermissions,
      role,
      userAdminModules,
      companyModules,
      userEmployeeModules
    ) ?? getHomePathForRole(role)
  );
}

export function ProtectedRoute({ allowedRoles }: { allowedRoles: UserRole[] }) {
  const {
    firebaseUser,
    profile,
    company,
    isImpersonating,
    modulePermissions,
    loading,
    authError,
    logout,
  } = useAuth();
  const { t, tx } = useLanguage();
  const blockedOnDesktopPc = useIsEmployeeDesktopBlocked(profile?.role, isImpersonating);

  if (loading) {
    return <SplashScreen message={tx('A validar sessão...', 'Validating session...')} />;
  }

  if (!firebaseUser) {
    return <Navigate to="/login" replace />;
  }

  if (authError || !profile) {
    const visibleIdentity = profile?.username
      ? `@${profile.username}`
      : isSyntheticAuthEmail(firebaseUser.email)
        ? tx('Conta de utilizador', 'User account')
        : firebaseUser.email;

    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 px-safe py-6 pt-safe pb-16">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs sm:p-7">
          <h2 className="text-lg font-bold text-slate-900">
            {tx('Acesso Pendente de Autorização', 'Access Pending Authorization')}
          </h2>
          <p className="mt-2 text-sm text-slate-600">{authError || t('auth.login.noProfile')}</p>
          <p className="mt-3 text-xs text-slate-500">
            {tx('Sessão atual:', 'Current session:')} {visibleIdentity}
          </p>
          <button
            type="button"
            onClick={() => void logout()}
            className="mt-6 min-h-[44px] w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
          >
            {t('auth.forgot.backToLogin')}
          </button>
        </div>

        <UserLanguageCorner />
      </div>
    );
  }

  if (blockedOnDesktopPc) {
    return <EmployeeMobileOnlyGate />;
  }

  if (!allowedRoles.includes(profile.role)) {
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

  if (profile.forcePasswordChange) {
    return <ForcePasswordChangeScreen />;
  }

  return <Outlet />;
}

export function ModuleGuard({ moduleKey }: { moduleKey: AppModuleKey }) {
  const { profile, company, isModuleEnabled, modulePermissions, logout } = useAuth();
  const { t } = useLanguage();

  if (!profile) {
    return <Navigate to="/login" replace />;
  }

  if (isModuleEnabled(moduleKey)) {
    return <Outlet />;
  }

  const authorizedRoute = resolveFirstAuthorizedRoute(
    modulePermissions,
    profile.role,
    profile.adminModules,
    company?.enabledModules ?? null,
    profile.employeeModules ?? null
  );

  return (
    <div className="mx-auto my-6 max-w-lg rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-xs sm:my-10 sm:p-8">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
        <Lock className="h-6 w-6" />
      </div>
      <h2 className="mt-4 text-lg font-bold text-slate-900">{t('module.blocked.title')}</h2>
      <p className="mt-2 text-sm text-slate-600">
        {authorizedRoute ? t('module.blocked.subtitle') : t('module.blocked.noModules')}
      </p>

      <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
        {authorizedRoute && (
          <Link
            to={authorizedRoute}
            replace
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
          >
            {t('module.blocked.backHome')}
          </Link>
        )}
        <button
          type="button"
          onClick={() => void logout()}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          <LogOut className="h-4 w-4" />
          <span>{t('app.logout')}</span>
        </button>
      </div>
    </div>
  );
}
