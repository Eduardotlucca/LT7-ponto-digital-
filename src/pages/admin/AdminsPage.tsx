import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import { updatePassword } from 'firebase/auth';
import { AdminModulePermissions, countEnabledAdminModules } from '../../../shared/modules';
import { AdminAccessBlocksSelector } from '../../components/admin/AdminAccessBlocksSelector';
import { PageHeader } from '../../components/common/PageHeader';
import { auth, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { recordAuditEntry } from '../../services/audit';
import {
  createCompanyAdminAccount,
  listCompanyAdmins,
  toggleCompanyAdminStatus,
  updateCompanyAdminPermissions,
} from '../../services/companyAdmins';
import { assertActiveDeviceSession } from '../../services/sessionGuard';
import { OperationType, UserProfileRecord } from '../../types/domain';
import { mapFirebaseAuthError } from '../../utils/firebaseAuthErrors';
import { formatDateTimePT } from '../../utils/formatters';

function generateRandomPassword(length = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#';
  const values = new Uint32Array(length);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(values);
  } else {
    for (let i = 0; i < length; i += 1) {
      values[i] = Math.floor(Math.random() * chars.length);
    }
  }
  return Array.from(values, (v) => chars[v % chars.length]).join('');
}

export function AdminsPage() {
  const { profile, company, modulePermissions, refreshSession } = useAuth();
  const { language, tx } = useLanguage();
  const [admins, setAdmins] = useState<UserProfileRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [newAdminModules, setNewAdminModules] = useState<AdminModulePermissions | null>(null);

  const [newOwnPassword, setNewOwnPassword] = useState('');
  const [updatingOwnPassword, setUpdatingOwnPassword] = useState(false);

  const [creating, setCreating] = useState(false);
  const [togglingUid, setTogglingUid] = useState<string | null>(null);
  const [editingAccessAdmin, setEditingAccessAdmin] = useState<UserProfileRecord | null>(null);
  const [editingAccessMap, setEditingAccessMap] = useState<AdminModulePermissions | null>(null);
  const [savingAccess, setSavingAccess] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadAdmins = useCallback(async () => {
    if (!profile?.companyId || !company || !profile.uid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const adminList = await listCompanyAdmins({
        companyId: company.id,
        companyAdminUids: company.adminUids ?? [],
        callerUid: profile.uid,
      });
      setAdmins(adminList);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    } finally {
      setLoading(false);
    }
  }, [company, profile?.companyId, profile?.uid]);

  useEffect(() => {
    void loadAdmins();
  }, [loadAdmins]);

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
        adminModules: newAdminModules,
        actor: {
          uid: profile.uid,
          role: profile.role,
          fullName: profile.fullName,
          username: profile.username,
        },
      });

      const { enabled, total } = countEnabledAdminModules(
        modulePermissions,
        newAdminModules,
        company.enabledModules ?? null
      );
      setSuccessMsg(
        tx(
          `Administrador criado com sucesso (@${result.username} · ${enabled}/${total} blocos ativos). Já pode iniciar sessão com nome de utilizador e palavra-passe.`,
          `Administrator created successfully (@${result.username} · ${enabled}/${total} active blocks). They can now sign in with username and password.`
        )
      );
      setFullName('');
      setUsername('');
      setPassword('');
      setPhone('');
      setJobTitle('');
      setNewAdminModules(null);
      await refreshSession();
      await loadAdmins();
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err, 'PROVISION', language));
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEditedAccess = async () => {
    if (!company || !profile || !editingAccessAdmin) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSavingAccess(true);
    try {
      await updateCompanyAdminPermissions({
        companyId: company.id,
        companyName: company.name,
        companyAdminUids: company.adminUids ?? [],
        targetProfile: editingAccessAdmin,
        adminModules: editingAccessMap,
        actor: {
          uid: profile.uid,
          role: profile.role,
          fullName: profile.fullName,
          username: profile.username,
        },
      });
      setSuccessMsg(
        tx(
          `Blocos de acesso de "${editingAccessAdmin.fullName}" atualizados.`,
          `Access blocks updated for "${editingAccessAdmin.fullName}".`
        )
      );
      setEditingAccessAdmin(null);
      await loadAdmins();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : tx('Erro ao atualizar blocos de acesso.', 'Failed to update access blocks.')
      );
    } finally {
      setSavingAccess(false);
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
        nextActive
          ? tx(
              `Administrador "${target.fullName}" ativado com sucesso.`,
              `Administrator "${target.fullName}" activated successfully.`
            )
          : tx(
              `Administrador "${target.fullName}" desativado com sucesso.`,
              `Administrator "${target.fullName}" deactivated successfully.`
            )
      );
      await refreshSession();
      await loadAdmins();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : tx('Erro ao alterar estado do administrador.', 'Failed to update administrator status.')
      );
    } finally {
      setTogglingUid(null);
    }
  };

  const handleUpdateOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser || !profile || !company) return;
    if (newOwnPassword.length < 6) {
      setErrorMsg(
        tx(
          'A nova palavra-passe deve ter pelo menos 6 carateres.',
          'New password must be at least 6 characters.'
        )
      );
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setUpdatingOwnPassword(true);
    try {
      await assertActiveDeviceSession(profile.uid);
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
      setSuccessMsg(
        tx('A sua palavra-passe foi atualizada com sucesso.', 'Your password has been updated.')
      );
      await loadAdmins();
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err, 'PASSWORD_UPDATE', language));
    } finally {
      setUpdatingOwnPassword(false);
    }
  };

  const canChangeOwnPassword = Boolean(
    auth.currentUser?.providerData.some((p) => p.providerId === 'password')
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={tx('Administradores da empresa', 'Company administrators')}
        subtitle={tx(
          `Gestão de acessos administrativos e blocos modulares restritos exclusivamente a ${company?.name ?? 'esta empresa'}.`,
          `Management of administrative accounts and module access blocks restricted exclusively to ${company?.name ?? 'this company'}.`
        )}
      />

      <div className="flex items-start gap-2.5 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-950">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
        <div>
          <p className="font-bold">
            {tx('Isolamento multiempresa garantido', 'Guaranteed multi-company isolation')}
          </p>
          <p className="mt-0.5 text-indigo-900">
            {tx(
              `Todos os administradores criados nesta secção ficam obrigatoriamente vinculados a ${company?.name ?? ''} e partilham automaticamente os horários, obras e funcionários da empresa.`,
              `All administrators created here are bound exclusively to ${company?.name ?? ''} and automatically share the company's schedules, sites, and employees.`
            )}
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
        <form
          onSubmit={handleCreateAdmin}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-2"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <UserPlus className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900">
              {tx(
                `Registar novo administrador (${admins.length}/25)`,
                `Register new administrator (${admins.length}/25)`
              )}
            </h2>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-slate-700">
                {tx('Nome completo', 'Full name')} <span className="text-rose-600">*</span>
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
                {tx('Nome de utilizador individual', 'Individual username')}{' '}
                <span className="text-rose-600">*</span>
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
                {tx(
                  'Minúsculas, números, ponto, hífen ou underscore.',
                  'Lowercase letters, numbers, dot, hyphen, or underscore.'
                )}
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Palavra-passe individual', 'Individual password')}{' '}
                  <span className="text-rose-600">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setPassword(generateRandomPassword());
                    setShowPassword(true);
                  }}
                  className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  {tx('Gerar automática', 'Generate')}
                </button>
              </div>
              <div className="relative mt-1">
                <input
                  required
                  minLength={6}
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tx('Mínimo 6 carateres', 'Minimum 6 characters')}
                  className="min-h-[40px] w-full rounded-xl border border-slate-200 px-3 py-2 pr-10 text-sm outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={tx('Mostrar ou ocultar palavra-passe', 'Show or hide password')}
                  className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700">
                {tx('Cargo / Função', 'Role / Job title')}{' '}
                <span className="font-normal text-slate-400">{tx('(opcional)', '(optional)')}</span>
              </label>
              <input
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                placeholder={tx('Diretora de Recursos Humanos', 'HR Manager')}
                className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="text-xs font-semibold text-slate-700">
                {tx('Telemóvel', 'Mobile phone')}{' '}
                <span className="font-normal text-slate-400">{tx('(opcional)', '(optional)')}</span>
              </label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="910000000"
                className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500 sm:max-w-xs"
              />
            </div>
          </div>

          <AdminAccessBlocksSelector
            value={newAdminModules}
            onChange={setNewAdminModules}
            globalPermissions={modulePermissions}
            companyPermissions={company?.enabledModules ?? null}
          />

          <button
            type="submit"
            disabled={creating || !company}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            <span>
              {creating
                ? tx('A criar conta...', 'Creating account...')
                : tx('Criar administrador', 'Create administrator')}
            </span>
          </button>
        </form>

        <form
          onSubmit={handleUpdateOwnPassword}
          className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200 bg-white p-5"
        >
          <div className="space-y-3">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <KeyRound className="h-4 w-4 text-slate-600" />
              <h2 className="text-sm font-bold text-slate-900">
                {tx('A minha credencial', 'My credentials')}
              </h2>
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
                  {tx('Nova palavra-passe pessoal', 'New personal password')}
                </label>
                <input
                  required
                  minLength={6}
                  type="password"
                  value={newOwnPassword}
                  onChange={(e) => setNewOwnPassword(e.target.value)}
                  placeholder={tx('Nova palavra-passe (mín. 6)', 'New password (min. 6)')}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                {tx(
                  'Sessão autenticada via Google. A gestão de palavra-passe aplica-se a contas com utilizador e palavra-passe individual.',
                  'Signed in with Google. Password management applies to username/password accounts.'
                )}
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
              <span>{tx('Atualizar palavra-passe', 'Update password')}</span>
            </button>
          )}
        </form>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-bold text-slate-900">
            {tx(
              `Administradores vinculados a ${company?.name ?? ''} (${admins.length})`,
              `Administrators linked to ${company?.name ?? ''} (${admins.length})`
            )}
          </h2>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tx('A carregar administradores...', 'Loading administrators...')}</span>
          </div>
        ) : admins.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">
            {tx(
              'Ainda não existem administradores registados nesta empresa.',
              'No administrators registered in this company yet.'
            )}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/70 font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">{tx('Nome', 'Name')}</th>
                  <th className="px-5 py-3">{tx('Utilizador / Identificador', 'Username / ID')}</th>
                  <th className="px-5 py-3">{tx('Cargo', 'Role')}</th>
                  <th className="px-5 py-3">{tx('Blocos de acesso', 'Access blocks')}</th>
                  <th className="px-5 py-3">{tx('Último acesso', 'Last access')}</th>
                  <th className="px-5 py-3">{tx('Estado', 'Status')}</th>
                  <th className="px-5 py-3 text-right">{tx('Ações', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {admins.map((admin) => {
                  const isSelf = admin.uid === profile?.uid;
                  const isBusy = togglingUid === admin.uid;
                  const canEditBlocks = profile?.role === 'SUPERADMIN' || !isSelf;
                  const { enabled, total } = countEnabledAdminModules(
                    modulePermissions,
                    admin.adminModules,
                    company?.enabledModules ?? null
                  );
                  const isCustom = Boolean(admin.adminModules);
                  return (
                    <tr key={admin.uid}>
                      <td className="px-5 py-3.5 font-semibold text-slate-900">
                        {admin.fullName}{' '}
                        {isSelf && (
                          <span className="ml-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                            {tx('Sessão atual', 'Current session')}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-slate-700">
                        {admin.username ? `@${admin.username}` : admin.email}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600">
                        {admin.jobTitle || tx('Administrador', 'Administrator')}
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            isCustom ? 'bg-amber-50 text-amber-800' : 'bg-indigo-50 text-indigo-700'
                          }`}
                        >
                          {isCustom
                            ? tx(
                                `Personalizado (${enabled}/${total})`,
                                `Custom (${enabled}/${total})`
                              )
                            : tx(`Completo (${enabled}/${total})`, `Full (${enabled}/${total})`)}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-slate-500 tabular-nums">
                        {admin.lastLoginAtIso
                          ? formatDateTimePT(admin.lastLoginAtIso, language)
                          : tx('Sem registo', 'Never signed in')}
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            admin.active
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {admin.active ? tx('Ativo', 'Active') : tx('Desativado', 'Deactivated')}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={!canEditBlocks}
                            onClick={() => {
                              setEditingAccessAdmin(admin);
                              setEditingAccessMap(admin.adminModules ?? null);
                            }}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-indigo-200 px-3 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-40"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            <span>{tx('Acessos', 'Access')}</span>
                          </button>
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
                            <span>
                              {admin.active
                                ? tx('Desativar', 'Deactivate')
                                : tx('Ativar', 'Activate')}
                            </span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editingAccessAdmin && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe-modal shadow-xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {tx('Gerir blocos de acesso', 'Manage access blocks')}
                </h2>
                <p className="text-xs text-slate-500">
                  {editingAccessAdmin.fullName} ·{' '}
                  {editingAccessAdmin.username
                    ? `@${editingAccessAdmin.username}`
                    : editingAccessAdmin.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingAccessAdmin(null)}
                aria-label={tx('Fechar', 'Close')}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <AdminAccessBlocksSelector
                value={editingAccessMap}
                onChange={setEditingAccessMap}
                globalPermissions={modulePermissions}
                companyPermissions={company?.enabledModules ?? null}
              />

              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditingAccessAdmin(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {tx('Cancelar', 'Cancel')}
                </button>
                <button
                  type="button"
                  disabled={savingAccess}
                  onClick={() => void handleSaveEditedAccess()}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {savingAccess && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{tx('Guardar blocos de acesso', 'Save access blocks')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
