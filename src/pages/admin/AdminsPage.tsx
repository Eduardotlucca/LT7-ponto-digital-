import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Loader2,
  Plus,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import { updatePassword } from 'firebase/auth';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { auth, db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { recordAuditEntry } from '../../services/audit';
import {
  createCompanyAdminAccount,
  listCompanyAdmins,
  toggleCompanyAdminStatus,
} from '../../services/companyAdmins';
import { AuditLogRecord, OperationType, UserProfileRecord } from '../../types/domain';
import { mapFirebaseAuthError } from '../../utils/firebaseAuthErrors';
import { formatDateTimePT } from '../../utils/formatters';

function parseTimestampToDate(val: unknown): Date | null {
  if (!val) return null;
  if (typeof val === 'string') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate();
  }
  return null;
}

export function AdminsPage() {
  const { profile, company, refreshSession } = useAuth();
  const [admins, setAdmins] = useState<UserProfileRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState('');
  const [jobTitle, setJobTitle] = useState('');

  const [newOwnPassword, setNewOwnPassword] = useState('');
  const [updatingOwnPassword, setUpdatingOwnPassword] = useState(false);

  const [creating, setCreating] = useState(false);
  const [togglingUid, setTogglingUid] = useState<string | null>(null);
  const [auditFilter, setAuditFilter] = useState<'ALL' | 'ACCESS' | 'ADMINS' | 'COMPENSATION'>(
    'ALL'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadAdminsAndHistory = useCallback(async () => {
    if (!profile?.companyId || !company || !profile.uid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const scopeConstraint =
        profile.role === 'SUPERADMIN'
          ? where('companyId', '==', profile.companyId)
          : where('adminUids', 'array-contains', profile.uid);

      const [adminList, auditSnap] = await Promise.all([
        listCompanyAdmins({
          companyId: company.id,
          companyAdminUids: company.adminUids ?? [],
          callerUid: profile.uid,
          isSuperadmin: profile.role === 'SUPERADMIN',
        }),
        getDocs(query(collection(db, 'auditLogs'), scopeConstraint)),
      ]);

      const logs = auditSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as AuditLogRecord)
        .filter((l) => l.companyId === company.id)
        .sort((a, b) => {
          const da = parseTimestampToDate(a.createdAt)?.getTime() ?? 0;
          const dbMs = parseTimestampToDate(b.createdAt)?.getTime() ?? 0;
          return dbMs - da;
        });

      setAdmins(adminList);
      setAuditLogs(logs);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'auditLogs');
    } finally {
      setLoading(false);
    }
  }, [company, profile?.companyId, profile?.role, profile?.uid]);

  useEffect(() => {
    void loadAdminsAndHistory();
  }, [loadAdminsAndHistory]);

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.companyId || !company) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setCreating(true);

    try {
      const result = await createCompanyAdminAccount({
        companyId: company.id,
        companyName: company.name,
        currentAdminUids: company.adminUids ?? [],
        fullName,
        username,
        password,
        phone,
        jobTitle,
        actor: {
          uid: profile.uid,
          role: profile.role,
          fullName: profile.fullName,
          username: profile.username,
        },
      });

      setSuccessMsg(
        `Administrador criado com sucesso (@${result.username}). Já pode iniciar sessão com nome de utilizador e palavra-passe.`
      );
      setFullName('');
      setUsername('');
      setPassword('');
      setPhone('');
      setJobTitle('');
      await refreshSession();
      await loadAdminsAndHistory();
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err, 'PROVISION'));
    } finally {
      setCreating(false);
    }
  };

  const handleToggleStatus = async (target: UserProfileRecord) => {
    if (!company || !profile) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setTogglingUid(target.uid);
    try {
      const nextActive = !target.active;
      await toggleCompanyAdminStatus({
        companyId: company.id,
        currentAdminUids: company.adminUids ?? [],
        targetProfile: target,
        nextActive,
        actor: {
          uid: profile.uid,
          role: profile.role,
          fullName: profile.fullName,
          username: profile.username,
        },
      });
      setSuccessMsg(
        `Administrador "${target.fullName}" ${nextActive ? 'ativado' : 'desativado'} com sucesso.`
      );
      await refreshSession();
      await loadAdminsAndHistory();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao alterar estado do administrador.');
    } finally {
      setTogglingUid(null);
    }
  };

  const handleUpdateOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser || !profile || !company) return;
    if (newOwnPassword.length < 6) {
      setErrorMsg('A nova palavra-passe deve ter pelo menos 6 carateres.');
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setUpdatingOwnPassword(true);
    try {
      await updatePassword(auth.currentUser, newOwnPassword);
      await recordAuditEntry({
        companyId: company.id,
        actorUid: profile.uid,
        actorRole: profile.role,
        actorName: profile.fullName,
        actorUsername: profile.username,
        action: 'ADMIN_PASSWORD_ATUALIZADA',
        targetCollection: 'users',
        targetId: profile.uid,
        summary: `Palavra-passe atualizada pelo próprio administrador (${profile.fullName}).`,
        adminUids: (company.adminUids ?? []).slice(0, 25),
      });
      setNewOwnPassword('');
      setSuccessMsg('A sua palavra-passe foi atualizada com sucesso.');
      await loadAdminsAndHistory();
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err, 'PASSWORD_UPDATE'));
    } finally {
      setUpdatingOwnPassword(false);
    }
  };

  const filteredLogs = useMemo(() => {
    return auditLogs.filter((log) => {
      if (auditFilter === 'ACCESS') return log.action === 'ADMIN_ACESSO_PAINEL';
      if (auditFilter === 'ADMINS') return log.action.startsWith('ADMIN_');
      if (auditFilter === 'COMPENSATION') return log.action.startsWith('REMUNERACAO_');
      return true;
    });
  }, [auditFilter, auditLogs]);

  const canChangeOwnPassword = Boolean(
    auth.currentUser?.providerData.some((p) => p.providerId === 'password')
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Administradores da empresa"
        subtitle={`Gestão de acessos administrativos restritos exclusivamente a ${company?.name ?? 'esta empresa'}.`}
      />

      <div className="flex items-start gap-2.5 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-950">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
        <div>
          <p className="font-bold">Isolamento multiempresa garantido</p>
          <p className="mt-0.5 text-indigo-900">
            Todos os administradores criados nesta secção ficam obrigatoriamente vinculados a{' '}
            <strong>{company?.name}</strong> e operam sem qualquer visibilidade sobre outras
            empresas.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Formulário de novo administrador */}
        <form
          onSubmit={handleCreateAdmin}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-2"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <UserPlus className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Registar novo administrador ({admins.length}/25)
            </h2>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-slate-700">
                Nome completo <span className="text-rose-600">*</span>
              </label>
              <input
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ana Catarina Mendes"
                className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700">
                Nome de utilizador individual <span className="text-rose-600">*</span>
              </label>
              <input
                required
                minLength={3}
                maxLength={40}
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase())}
                placeholder="ana.mendes"
                className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Minúsculas, números, ponto, hífen ou underscore.
              </p>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700">
                Palavra-passe individual <span className="text-rose-600">*</span>
              </label>
              <div className="relative mt-1">
                <input
                  required
                  minLength={6}
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 carateres"
                  className="min-h-[40px] w-full rounded-xl border border-slate-200 px-3 py-2 pr-10 text-sm outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label="Mostrar ou ocultar palavra-passe"
                  className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700">
                Cargo / Função <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <input
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                placeholder="Diretora de Recursos Humanos"
                className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="text-xs font-semibold text-slate-700">
                Telemóvel <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="910000000"
                className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500 sm:max-w-xs"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={creating || !company}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            <span>{creating ? 'A criar conta...' : 'Criar administrador'}</span>
          </button>
        </form>

        {/* Alterar palavra-passe própria (se autenticado com palavra-passe) */}
        <form
          onSubmit={handleUpdateOwnPassword}
          className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200 bg-white p-5"
        >
          <div className="space-y-3">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <KeyRound className="h-4 w-4 text-slate-600" />
              <h2 className="text-sm font-bold text-slate-900">A minha credencial</h2>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              <p className="font-semibold text-slate-900">{profile?.fullName}</p>
              <p className="mt-0.5 font-mono text-[11px]">
                {profile?.username ? `@${profile.username}` : profile?.email}
              </p>
            </div>

            {canChangeOwnPassword ? (
              <div>
                <label className="text-xs font-semibold text-slate-700">
                  Nova palavra-passe pessoal
                </label>
                <input
                  required
                  minLength={6}
                  type="password"
                  value={newOwnPassword}
                  onChange={(e) => setNewOwnPassword(e.target.value)}
                  placeholder="Nova palavra-passe (mín. 6)"
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Sessão autenticada via Google. A gestão de palavra-passe aplica-se a contas com
                utilizador e palavra-passe individual.
              </p>
            )}
          </div>

          {canChangeOwnPassword && (
            <button
              type="submit"
              disabled={updatingOwnPassword || newOwnPassword.length < 6}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              {updatingOwnPassword && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Atualizar palavra-passe</span>
            </button>
          )}
        </form>
      </div>

      {/* Tabela de administradores da empresa */}
      <section className="rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-bold text-slate-900">
            Administradores vinculados a {company?.name} ({admins.length})
          </h2>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>A carregar administradores...</span>
          </div>
        ) : admins.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">
            Ainda não existem administradores registados nesta empresa.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/70 font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">Nome</th>
                  <th className="px-5 py-3">Utilizador / Identificador</th>
                  <th className="px-5 py-3">Cargo</th>
                  <th className="px-5 py-3">Último acesso</th>
                  <th className="px-5 py-3">Estado</th>
                  <th className="px-5 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {admins.map((admin) => {
                  const isSelf = admin.uid === profile?.uid;
                  const isBusy = togglingUid === admin.uid;
                  return (
                    <tr key={admin.uid}>
                      <td className="px-5 py-3.5 font-semibold text-slate-900">
                        {admin.fullName}{' '}
                        {isSelf && (
                          <span className="ml-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                            Sessão atual
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-slate-700">
                        {admin.username ? `@${admin.username}` : admin.email}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600">
                        {admin.jobTitle || 'Administrador'}
                      </td>
                      <td className="px-5 py-3.5 text-slate-500 tabular-nums">
                        {admin.lastLoginAtIso
                          ? formatDateTimePT(admin.lastLoginAtIso)
                          : 'Sem registo'}
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            admin.active
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {admin.active ? 'Ativo' : 'Desativado'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          disabled={isSelf || isBusy}
                          onClick={() => void handleToggleStatus(admin)}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : admin.active ? (
                            <UserX className="h-3.5 w-3.5 text-rose-600" />
                          ) : (
                            <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                          )}
                          <span>{admin.active ? 'Desativar' : 'Ativar'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Histórico de acessos e operações administrativas */}
      <section className="rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-slate-500" />
            <h2 className="text-sm font-bold text-slate-900">
              Histórico de acessos e operações administrativas ({filteredLogs.length})
            </h2>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'ALL', label: 'Todas' },
                { id: 'ACCESS', label: 'Acessos ao painel' },
                { id: 'ADMINS', label: 'Gestão de admins' },
                { id: 'COMPENSATION', label: 'Remunerações' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAuditFilter(tab.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  auditFilter === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">
            Sem registos de operações para o filtro selecionado.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/70 font-semibold text-slate-500">
                <tr>
                  <th className="px-4 py-3">Data / Hora</th>
                  <th className="px-4 py-3">Responsável</th>
                  <th className="px-4 py-3">Operação</th>
                  <th className="px-4 py-3">Detalhe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.slice(0, 60).map((log) => {
                  const dt = parseTimestampToDate(log.createdAt);
                  return (
                    <tr key={log.id}>
                      <td className="px-4 py-3 font-mono text-slate-600 tabular-nums">
                        {dt ? formatDateTimePT(dt) : '—'}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {log.actorName || log.actorUid}
                        {log.actorUsername ? (
                          <span className="ml-1 font-mono font-normal text-slate-500">
                            (@{log.actorUsername})
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] font-semibold text-indigo-700">
                        {log.action}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{log.summary}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
