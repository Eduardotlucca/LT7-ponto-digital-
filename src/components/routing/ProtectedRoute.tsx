import { Navigate, Outlet } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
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
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50">
        <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
        <p className="text-sm font-medium text-slate-600">A validar sessão e permissões...</p>
      </div>
    );
  }

  if (!firebaseUser) {
    return <Navigate to="/login" replace />;
  }

  if (authError || !profile) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-xs">
          <h2 className="text-lg font-bold text-slate-900">Acesso Pendente de Autorização</h2>
          <p className="mt-2 text-sm text-slate-600">
            {authError || 'Não foi possível validar o perfil associado a esta conta.'}
          </p>
          <p className="mt-3 text-xs text-slate-500">
            Sessão atual: {firebaseUser.email}
          </p>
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

  return <Outlet />;
}
