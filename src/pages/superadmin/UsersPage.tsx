import { useCallback, useEffect, useState } from 'react';
import { Loader2, Search, Users } from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { apiRequest, isApiBackendUnavailableError } from '../../services/api';
import { recordAuditEntry } from '../../services/audit';
import { assertActiveDeviceSession } from '../../services/sessionGuard';
import { InvitationRecord, OperationType, UserProfileRecord } from '../../types/domain';
import { formatRoleLabel } from '../../utils/formatters';

export function UsersPage() {
  const { profile } = useAuth();
  const { language, tx } = useLanguage();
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
    const nextActive = !target.active;
    const nowIso = new Date().toISOString();

    try {
      await assertActiveDeviceSession(profile.uid);
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', target.uid), {
        active: nextActive,
        revokedAtIso: nextActive ? null : nowIso,
        updatedAt: serverTimestamp(),
      });

      if (target.username) {
        const normalized = target.username.trim().toLowerCase();
        const [appSnap, adminSnap] = await Promise.all([
          getDoc(doc(db, 'appUsernames', normalized)),
          getDoc(doc(db, 'adminUsernames', normalized)),
        ]);
        if (appSnap.exists()) {
          batch.update(appSnap.ref, { active: nextActive, updatedAt: serverTimestamp() });
        }
        if (adminSnap.exists()) {
          batch.update(adminSnap.ref, { active: nextActive, updatedAt: serverTimestamp() });
        }
      }

      if (target.role === 'FUNCIONARIO') {
        const empSnap = await getDocs(
          query(collection(db, 'employees'), where('uid', '==', target.uid))
        );
        for (const empDoc of empSnap.docs) {
          batch.update(empDoc.ref, {
            accessActive: nextActive,
            accessSuspendedAtIso: nextActive ? null : nowIso,
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();

      try {
        await apiRequest('/api/auth/revoke-user', {
          method: 'POST',
          body: JSON.stringify({
            targetUid: target.uid,
            companyId: target.companyId ?? null,
            disabled: !nextActive,
          }),
        });
      } catch (err) {
        if (!isApiBackendUnavailableError(err)) {
          console.warn('[LT7 Ponto] Falha ao revogar sessão do utilizador no servidor:', err);
        }
      }

      await recordAuditEntry({
        companyId: target.companyId,
        actorUid: profile.uid,
        actorRole: profile.role,
        actorName: profile.fullName,
        actorUsername: profile.username,
        action: 'UTILIZADOR_ESTADO_ALTERADO',
        targetCollection: 'users',
        targetId: target.uid,
        summary: `Utilizador ${target.email} marcado como ${nextActive ? 'ATIVO' : 'INATIVO'}.`,
      });
      await loadData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${target.uid}`);
    }
  };

  const filteredUsers = users.filter(
    (u) =>
      u.fullName.toLowerCase().includes(search.toLowerCase()) ||
      u.email.toLowerCase().includes(search.toLowerCase()) ||
      (u.username ?? '').toLowerCase().includes(search.toLowerCase())
  );

  const pendingInvites = invitations.filter((i) => i.status === 'PENDENTE');

  return (
    <div className="space-y-8">
      <PageHeader
        title={tx('Utilizadores', 'Users')}
        subtitle={tx(
          'Contas autenticadas e convites pendentes em toda a plataforma.',
          'Authenticated accounts and pending invitations across the platform.'
        )}
      />

      <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 sm:max-w-sm">
        <Search className="h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={tx(
            'Pesquisar utilizador por nome ou e-mail...',
            'Search user by name or email...'
          )}
          className="w-full text-sm text-slate-900 outline-none placeholder:text-slate-400"
        />
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tx('A carregar utilizadores...', 'Loading users...')}</span>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <Users className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              {tx('Sem utilizadores encontrados', 'No users found')}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">{tx('Nome', 'Name')}</th>
                  <th className="px-5 py-3">{tx('E-mail / Utilizador', 'Email / Username')}</th>
                  <th className="px-5 py-3">{tx('Perfil', 'Role')}</th>
                  <th className="px-5 py-3">{tx('Empresa', 'Company')}</th>
                  <th className="px-5 py-3">{tx('Estado', 'Status')}</th>
                  <th className="px-5 py-3 text-right">{tx('Ação', 'Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => (
                  <tr key={u.uid} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3.5 font-semibold text-slate-900">{u.fullName}</td>
                    <td className="px-5 py-3.5 text-slate-600">
                      <div>{u.email}</div>
                      {u.username && (
                        <div className="font-mono text-xs text-slate-400">@{u.username}</div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-xs font-semibold text-indigo-700">
                      {formatRoleLabel(u.role, language)}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-500">
                      {u.companyId ?? tx('Plataforma Global', 'Global Platform')}
                    </td>
                    <td className="px-5 py-3.5 text-xs font-semibold">
                      <span className={u.active ? 'text-emerald-700' : 'text-rose-700'}>
                        {u.active ? tx('Ativo', 'Active') : tx('Desativado', 'Deactivated')}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {u.uid !== profile?.uid ? (
                        <button
                          type="button"
                          onClick={() => void toggleActive(u)}
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {u.active ? tx('Desativar', 'Deactivate') : tx('Reativar', 'Reactivate')}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">
                          {tx('Conta atual', 'Current account')}
                        </span>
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
              {tx(
                `Convites a aguardar primeiro início de sessão (${pendingInvites.length})`,
                `Invitations awaiting first sign-in (${pendingInvites.length})`
              )}
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">{tx('Convidado', 'Invited user')}</th>
                  <th className="px-5 py-3">{tx('E-mail', 'Email')}</th>
                  <th className="px-5 py-3">{tx('Perfil', 'Role')}</th>
                  <th className="px-5 py-3">{tx('Empresa ID', 'Company ID')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pendingInvites.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-5 py-3 font-medium text-slate-900">{inv.fullName}</td>
                    <td className="px-5 py-3 text-slate-600">{inv.email}</td>
                    <td className="px-5 py-3 text-xs font-semibold text-slate-700">
                      {formatRoleLabel(inv.role, language)}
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
