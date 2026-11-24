import { useCallback, useEffect, useState } from 'react';
import { Loader2, Search, Users } from 'lucide-react';
import { collection, doc, getDocs, serverTimestamp, updateDoc } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { recordAuditEntry } from '../../services/audit';
import { InvitationRecord, OperationType, UserProfileRecord } from '../../types/domain';
import { formatRoleLabel } from '../../utils/formatters';

export function UsersPage() {
  const { profile } = useAuth();
  const [users, setUsers] = useState<UserProfileRecord[]>([]);
  const [invitations, setInvitations] = useState<InvitationRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [usersSnap, invitesSnap] = await Promise.all([
        getDocs(collection(db, 'users')),
        getDocs(collection(db, 'invitations')),
      ]);
      setUsers(usersSnap.docs.map((d) => d.data() as UserProfileRecord));
      setInvitations(invitesSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as InvitationRecord));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users/invitations');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const toggleActive = async (target: UserProfileRecord) => {
    if (!profile || target.uid === profile.uid) return;
    try {
      await updateDoc(doc(db, 'users', target.uid), {
        active: !target.active,
        updatedAt: serverTimestamp(),
      });
      await recordAuditEntry({
        companyId: target.companyId,
        actorUid: profile.uid,
        actorRole: profile.role,
        action: 'UTILIZADOR_ESTADO_ALTERADO',
        targetCollection: 'users',
        targetId: target.uid,
        summary: `Utilizador ${target.email} marcado como ${!target.active ? 'ATIVO' : 'INATIVO'}.`,
      });
      await loadData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${target.uid}`);
    }
  };

  const filteredUsers = users.filter(
    (u) =>
      u.fullName.toLowerCase().includes(search.toLowerCase()) ||
      u.email.toLowerCase().includes(search.toLowerCase())
  );

  const pendingInvites = invitations.filter((i) => i.status === 'PENDENTE');

  return (
    <div className="space-y-8">
      <PageHeader
        title="Utilizadores"
        subtitle="Contas autenticadas e convites pendentes em toda a plataforma."
      />

      <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 sm:max-w-sm">
        <Search className="h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Pesquisar utilizador por nome ou e-mail..."
          className="w-full text-sm text-slate-900 outline-none placeholder:text-slate-400"
        />
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>A carregar utilizadores...</span>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <Users className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              Sem utilizadores encontrados
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">Nome</th>
                  <th className="px-5 py-3">E-mail</th>
                  <th className="px-5 py-3">Perfil</th>
                  <th className="px-5 py-3">Empresa</th>
                  <th className="px-5 py-3">Estado</th>
                  <th className="px-5 py-3 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => (
                  <tr key={u.uid} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3.5 font-semibold text-slate-900">{u.fullName}</td>
                    <td className="px-5 py-3.5 text-slate-600">{u.email}</td>
                    <td className="px-5 py-3.5 text-xs font-semibold text-indigo-700">
                      {formatRoleLabel(u.role)}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-500">
                      {u.companyId ?? 'Plataforma Global'}
                    </td>
                    <td className="px-5 py-3.5 text-xs font-semibold">
                      <span className={u.active ? 'text-emerald-700' : 'text-rose-700'}>
                        {u.active ? 'Ativo' : 'Desativado'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {u.uid !== profile?.uid ? (
                        <button
                          type="button"
                          onClick={() => void toggleActive(u)}
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {u.active ? 'Desativar' : 'Reativar'}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">Conta atual</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {pendingInvites.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="border-b border-slate-100 px-5 py-4">
            <h2 className="text-sm font-bold text-slate-900">
              Convites a aguardar primeiro início de sessão ({pendingInvites.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">Convidado</th>
                  <th className="px-5 py-3">E-mail</th>
                  <th className="px-5 py-3">Perfil</th>
                  <th className="px-5 py-3">Empresa ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pendingInvites.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-5 py-3 font-medium text-slate-900">{inv.fullName}</td>
                    <td className="px-5 py-3 text-slate-600">{inv.email}</td>
                    <td className="px-5 py-3 text-xs font-semibold text-slate-700">
                      {formatRoleLabel(inv.role)}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-slate-500">{inv.companyId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
