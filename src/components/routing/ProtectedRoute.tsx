import { Navigate, Outlet } from 'react-router-dom';
import { ForcePasswordChangeScreen } from '../auth/ForcePasswordChangeScreen';
import { SplashScreen } from '../common/SplashScreen';
import { UserLanguageCorner } from '../common/UserLanguageCorner';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { isSyntheticAuthEmail } from '../../services/employeeAccess';
import { UserRole } from '../../types/domain';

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

export function ProtectedRoute({ allowedRoles }: { allowedRoles: UserRole[] }) {
  const { firebaseUser, profile, loading, authError, logout } = useAuth();
  const { t, tx } = useLanguage();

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
          <p className="mt-2 text-sm text-slate-600">
            {authError || t('auth.login.noProfile')}
          </p>
          <p className="mt-3 text-xs text-slate-500">
            {tx('Sessão atual:', 'Current session:')} {visibleIdentity}
          </p>
          <button
            type="button"
            onClick={() => void logout()}
            className="mt-6 w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
          >
            {t('auth.forgot.backToLogin')}
          </button>
        </div>

        <UserLanguageCorner />
      </div>
    );
  }

  if (!allowedRoles.includes(profile.role)) {
    return <Navigate to={getHomePathForRole(profile.role)} replace />;
  }

  if (profile.forcePasswordChange) {
    return <ForcePasswordChangeScreen />;
  }

  return <Outlet />;
}
