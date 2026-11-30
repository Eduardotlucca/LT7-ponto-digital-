import { Navigate, Outlet } from 'react-router-dom';
import { ForcePasswordChangeScreen } from '../auth/ForcePasswordChangeScreen';
import { SplashScreen } from '../common/SplashScreen';
import { useAuth } from '../../contexts/AuthContext';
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

  if (loading) {
    return <SplashScreen message="A validar sessão..." />;
  }

  if (!firebaseUser) {
    return <Navigate to="/login" replace />;
  }

  if (authError || !profile) {
    const visibleIdentity = profile?.username
      ? `@${profile.username}`
      : isSyntheticAuthEmail(firebaseUser.email)
        ? 'Conta de utilizador'
        : firebaseUser.email;

    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 px-safe py-6 pt-safe pb-safe">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs sm:p-7">
          <h2 className="text-lg font-bold text-slate-900">Acesso Pendente de Autorização</h2>
          <p className="mt-2 text-sm text-slate-600">
            {authError || 'Não foi possível validar o perfil associado a esta conta.'}
          </p>
          <p className="mt-3 text-xs text-slate-500">Sessão atual: {visibleIdentity}</p>
          <button
            type="button"
            onClick={() => void logout()}
            className="mt-6 w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
          >
            Voltar ao início de sessão
          </button>
        </div>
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
