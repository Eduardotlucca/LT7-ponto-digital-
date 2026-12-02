import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  UserX,
  Wand2,
  X,
} from 'lucide-react';
import {
  EmployeeModulePermissions,
  normalizeEmployeeModuleOverrides,
} from '../../../shared/modules';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import {
  EmployeeActorContext,
  deleteEmployeeAppAccess,
  forceEmployeePasswordChangeOnNextLogin,
  generateSecureTemporaryPassword,
  getEmployeeAccessStatus,
  isSyntheticAuthEmail,
  isValidEmployeeUsernameFormat,
  normalizeEmployeeUsername,
  provisionAccessForExistingEmployee,
  reissueEmployeeCredentials,
  resetEmployeePassword,
  toggleEmployeeAppAccess,
  updateEmployeeModulePermissions,
} from '../../services/employeeAccess';
import { EmployeeRecord } from '../../types/domain';
import { mapFirebaseAuthError } from '../../utils/firebaseAuthErrors';
import { formatDateTimePT } from '../../utils/formatters';
import { EmployeeAccessBlocksSelector } from './EmployeeAccessBlocksSelector';

interface EmployeeAccessModalProps {
  employee: EmployeeRecord | null;
  companyId: string;
  adminUids: string[];
  actor: EmployeeActorContext;
  onClose: () => void;
  onEmployeeUpdated: (updated: EmployeeRecord, feedback: string) => void;
}

type RecoveryMode =
  'REISSUE_CREDENTIALS' | 'WITH_CURRENT_PASSWORD' | 'FORCE_ON_NEXT_LOGIN' | 'SEND_RESET_EMAIL';

export function EmployeeAccessModal({
  employee,
  companyId,
  adminUids,
  actor,
  onClose,
  onEmployeeUpdated,
}: EmployeeAccessModalProps) {
  const { modulePermissions, company } = useAuth();
  const { language, tx } = useLanguage();
  const [submitting, setSubmitting] = useState(false);
  const [savingModules, setSavingModules] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localFeedback, setLocalFeedback] = useState<string | null>(null);

  // Exibição e cópia de credenciais criadas
  const [showStoredPassword, setShowStoredPassword] = useState(false);
  const [copiedField, setCopiedField] = useState<'username' | 'password' | 'bundle' | null>(null);
  const [lastIssuedCredentials, setLastIssuedCredentials] = useState<{
    username: string;
    password: string;
  } | null>(null);

  // Fluxo SEM ACESSO -> Criar acesso
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [forceChangeOnFirstLogin, setForceChangeOnFirstLogin] = useState(true);
  const [showCreatePassword, setShowCreatePassword] = useState(false);

  // Fluxo ATIVO / SUSPENSO -> Recuperar palavra-passe e utilizador
  const [showPasswordRecovery, setShowPasswordRecovery] = useState(false);
  const [resetMode, setResetMode] = useState<RecoveryMode>('REISSUE_CREDENTIALS');
  const [recoveryUsername, setRecoveryUsername] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showRecoveryPassword, setShowRecoveryPassword] = useState(false);
  const [resetForceChange, setResetForceChange] = useState(true);

  // Fluxo Excluir acesso
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Módulos mobile do funcionário
  const [createEmployeeModules, setCreateEmployeeModules] =
    useState<EmployeeModulePermissions | null>(null);
  const [editEmployeeModules, setEditEmployeeModules] = useState<EmployeeModulePermissions | null>(
    null
  );

  useEffect(() => {
    setError(null);
    setLocalFeedback(null);
    setShowStoredPassword(false);
    setCopiedField(null);
    setLastIssuedCredentials(null);
    setShowCreateForm(false);
    setUsername('');
    setPassword('');
    setConfirmPassword('');
    setForceChangeOnFirstLogin(true);
    setShowCreatePassword(false);
    setShowPasswordRecovery(false);
    setResetMode(employee?.temporaryPassword ? 'WITH_CURRENT_PASSWORD' : 'REISSUE_CREDENTIALS');
    setRecoveryUsername(employee?.username ?? '');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setShowRecoveryPassword(false);
    setResetForceChange(true);
    setConfirmDeleteOpen(false);
    const initialModules = normalizeEmployeeModuleOverrides(employee?.employeeModules);
    setCreateEmployeeModules(initialModules);
    setEditEmployeeModules(initialModules);
  }, [employee?.id]);

  if (!employee) return null;

  const accessStatus = getEmployeeAccessStatus(employee);
  const normalizedUsernamePreview = normalizeEmployeeUsername(username);
  const usernameFormatOk =
    normalizedUsernamePreview.length === 0 ||
    isValidEmployeeUsernameFormat(normalizedUsernamePreview);

  const normalizedRecoveryUsernamePreview = normalizeEmployeeUsername(recoveryUsername);
  const recoveryUsernameFormatOk =
    normalizedRecoveryUsernamePreview.length === 0 ||
    isValidEmployeeUsernameFormat(normalizedRecoveryUsernamePreview);

  const hasPersonalEmail = Boolean(employee.email && !isSyntheticAuthEmail(employee.email));
  const hasStoredTemporaryPassword = Boolean(employee.temporaryPassword);

  const handleCopyText = async (
    value: string,
    field: 'username' | 'password' | 'bundle'
  ): Promise<void> => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        setCopiedField(field);
        setTimeout(() => setCopiedField(null), 2000);
      }
    } catch {
      // Fallback silencioso caso o navegador bloqueie clipboard em iframe
    }
  };

  const handleGenerateCreatePassword = () => {
    const generated = generateSecureTemporaryPassword(12);
    setPassword(generated);
    setConfirmPassword(generated);
    setShowCreatePassword(true);
  };

  const handleGenerateRecoveryPassword = () => {
    const generated = generateSecureTemporaryPassword(12);
    setNewPassword(generated);
    setConfirmNewPassword(generated);
    setShowRecoveryPassword(true);
  };

  const openRecoveryPanel = (preferredMode?: RecoveryMode) => {
    setRecoveryUsername(employee.username ?? '');
    setResetMode(
      preferredMode ??
        (hasStoredTemporaryPassword ? 'WITH_CURRENT_PASSWORD' : 'REISSUE_CREDENTIALS')
    );
    setShowPasswordRecovery(true);
    setError(null);
  };

  const handleCreateAccessSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLocalFeedback(null);
    setSubmitting(true);
    try {
      const result = await provisionAccessForExistingEmployee({
        companyId,
        adminUids,
        employee,
        username,
        password,
        confirmPassword,
        accessActive: true,
        forcePasswordChange: forceChangeOnFirstLogin,
        employeeModules: createEmployeeModules,
        actor,
        language,
      });

      const updated: EmployeeRecord = {
        ...employee,
        uid: result.uid,
        username: result.username,
        temporaryPassword: result.temporaryPassword,
        accessActive: true,
        forcePasswordChange: forceChangeOnFirstLogin,
        accessCreatedAtIso: result.accessCreatedAtIso,
        accessSuspendedAtIso: null,
        accessRevokedAtIso: null,
        employeeModules: result.employeeModules,
        mobileOnly: true,
      };
      setEditEmployeeModules(result.employeeModules);
      const msg = tx(
        'Acesso criado para {{name}} (@{{username}}).',
        'Access created for {{name}} (@{{username}}).',
        { name: employee.fullName, username: result.username }
      );
      setLastIssuedCredentials({
        username: result.username,
        password: result.temporaryPassword,
      });
      setShowCreateForm(false);
      setPassword('');
      setConfirmPassword('');
      setLocalFeedback(msg);
      onEmployeeUpdated(updated, msg);
    } catch (err) {
      setError(mapFirebaseAuthError(err, 'PROVISION', language));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEmployeeModules = async () => {
    setError(null);
    setLocalFeedback(null);
    setSavingModules(true);
    try {
      const normalized = await updateEmployeeModulePermissions({
        companyId,
        adminUids,
        employee,
        employeeModules: editEmployeeModules,
        actor,
        language,
      });

      const updated: EmployeeRecord = {
        ...employee,
        employeeModules: normalized,
        mobileOnly: true,
      };
      const msg = tx(
        'Módulos mobile atualizados para {{name}}.',
        'Mobile modules updated for {{name}}.',
        { name: employee.fullName }
      );
      setLocalFeedback(msg);
      onEmployeeUpdated(updated, msg);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tx('Erro ao atualizar módulos do funcionário.', 'Error updating employee modules.')
      );
    } finally {
      setSavingModules(false);
    }
  };

  const handleSuspendOrReactivate = async (nextActive: boolean) => {
    setError(null);
    setLocalFeedback(null);
    setSubmitting(true);
    try {
      const { accessSuspendedAtIso } = await toggleEmployeeAppAccess({
        companyId,
        adminUids,
        employee,
        nextAccessActive: nextActive,
        actor,
        language,
      });

      const updated: EmployeeRecord = {
        ...employee,
        accessActive: nextActive,
        accessSuspendedAtIso,
      };
      const msg = nextActive
        ? tx(
            'Acesso de {{name}} reativado com o utilizador @{{username}}.',
            'Access for {{name}} reactivated with username @{{username}}.',
            { name: employee.fullName, username: employee.username ?? '—' }
          )
        : tx(
            'Acesso de {{name}} suspenso. Novos logins bloqueados e sessão terminada (histórico preservado).',
            'Access for {{name}} suspended. New logins blocked and session ended (history preserved).',
            { name: employee.fullName }
          );
      setConfirmDeleteOpen(false);
      setLocalFeedback(msg);
      onEmployeeUpdated(updated, msg);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tx('Erro ao atualizar estado do acesso.', 'Error updating access status.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleForcePasswordChange = async () => {
    setError(null);
    setLocalFeedback(null);
    setSubmitting(true);
    try {
      const nextForce = !employee.forcePasswordChange;
      await forceEmployeePasswordChangeOnNextLogin({
        companyId,
        adminUids,
        employee,
        force: nextForce,
        actor,
        language,
      });

      const updated: EmployeeRecord = {
        ...employee,
        forcePasswordChange: nextForce,
      };
      const msg = nextForce
        ? tx(
            '{{name}} terá de definir uma nova palavra-passe no próximo login.',
            '{{name}} will have to set a new password on next login.',
            { name: employee.fullName }
          )
        : tx(
            'Obrigatoriedade de alteração de palavra-passe removida para {{name}}.',
            'Mandatory password change removed for {{name}}.',
            { name: employee.fullName }
          );
      setLocalFeedback(msg);
      onEmployeeUpdated(updated, msg);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tx(
              'Erro ao atualizar exigência de palavra-passe.',
              'Error updating password requirement.'
            )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLocalFeedback(null);
    setSubmitting(true);
    try {
      if (resetMode === 'REISSUE_CREDENTIALS') {
        const res = await reissueEmployeeCredentials({
          companyId,
          adminUids,
          employee,
          newUsername: recoveryUsername,
          newPassword,
          confirmNewPassword,
          forcePasswordChange: resetForceChange,
          actor,
          language,
        });

        const updated: EmployeeRecord = {
          ...employee,
          uid: res.uid,
          username: res.username,
          temporaryPassword: res.temporaryPassword,
          accessActive: true,
          forcePasswordChange: resetForceChange,
          accessCreatedAtIso: res.accessCreatedAtIso,
          accessSuspendedAtIso: null,
          accessRevokedAtIso: null,
          previousUids: res.previousUids,
        };
        setLastIssuedCredentials({
          username: res.username,
          password: res.temporaryPassword,
        });
        setCurrentPassword('');
        setNewPassword('');
        setConfirmNewPassword('');
        setShowPasswordRecovery(false);
        setShowStoredPassword(true);
        setLocalFeedback(res.message);
        onEmployeeUpdated(updated, res.message);
        return;
      }

      const {
        message,
        username: updatedUsername,
        temporaryPassword: updatedTemporaryPassword,
      } = await resetEmployeePassword({
        companyId,
        adminUids,
        employee,
        mode: resetMode,
        currentPassword,
        newUsername: recoveryUsername,
        newPassword,
        confirmNewPassword,
        forcePasswordChange: resetForceChange,
        actor,
        language,
      });

      const nextForceFlag =
        resetMode === 'FORCE_ON_NEXT_LOGIN'
          ? true
          : resetMode === 'WITH_CURRENT_PASSWORD'
            ? resetForceChange
            : employee.forcePasswordChange;

      const updated: EmployeeRecord = {
        ...employee,
        username: updatedUsername,
        temporaryPassword: updatedTemporaryPassword,
        forcePasswordChange: nextForceFlag,
      };
      if (resetMode === 'WITH_CURRENT_PASSWORD' && updatedUsername && updatedTemporaryPassword) {
        setLastIssuedCredentials({
          username: updatedUsername,
          password: updatedTemporaryPassword,
        });
        setShowStoredPassword(true);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setShowPasswordRecovery(false);
      setLocalFeedback(message);
      onEmployeeUpdated(updated, message);
    } catch (err) {
      setError(mapFirebaseAuthError(err, 'PASSWORD_UPDATE', language));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeleteAccess = async () => {
    setError(null);
    setLocalFeedback(null);
    setSubmitting(true);
    try {
      const res = await deleteEmployeeAppAccess({
        companyId,
        adminUids,
        employee,
        actor,
        language,
      });

      const updated: EmployeeRecord = {
        ...employee,
        uid: `pendente-${employee.id}`,
        username: null,
        temporaryPassword: null,
        accessActive: false,
        forcePasswordChange: false,
        accessCreatedAtIso: null,
        accessSuspendedAtIso: null,
        accessRevokedAtIso: res.revokedAtIso,
        previousUids: res.previousUids,
      };
      const msg = tx(
        'Acesso excluído para {{name}}. Ficha do funcionário e todo o histórico de ponto permanecem preservados.',
        'Access deleted for {{name}}. Employee profile and full time-tracking history remain preserved.',
        { name: employee.fullName }
      );
      setLastIssuedCredentials(null);
      setConfirmDeleteOpen(false);
      setShowPasswordRecovery(false);
      setLocalFeedback(msg);
      onEmployeeUpdated(updated, msg);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tx('Não foi possível excluir o acesso.', 'Could not delete access.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const showCredentialInputs =
    resetMode === 'REISSUE_CREDENTIALS' || resetMode === 'WITH_CURRENT_PASSWORD';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="access-modal-title"
    >
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe-modal shadow-xl sm:rounded-2xl sm:p-6">
        <div className="flex items-start justify-between border-b border-slate-100 pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
              {tx('GESTÃO DE ACESSO AO APLICATIVO', 'APP ACCESS MANAGEMENT')}
            </p>
            <h2 id="access-modal-title" className="mt-0.5 text-lg font-bold text-slate-900">
              {employee.fullName}
            </h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              <span>
                {tx('Perfil:', 'Role:')}{' '}
                <span className="font-semibold text-slate-700">
                  {tx('FUNCIONÁRIO', 'EMPLOYEE')}
                </span>
                {employee.jobTitle ? ` · ${employee.jobTitle}` : ''}
              </span>
              <span className="inline-flex items-center gap-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                <Smartphone className="h-3 w-3" />
                <span>{tx('Exclusivo mobile', 'Mobile only')}</span>
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tx('Fechar janela de acesso', 'Close access dialog')}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        {localFeedback && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>{localFeedback}</span>
          </div>
        )}

        {lastIssuedCredentials && (
          <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-indigo-950">
                {tx(
                  'Credenciais prontas para entregar ao colaborador',
                  'Credentials ready to share with the employee'
                )}
              </p>
              <button
                type="button"
                onClick={() =>
                  void handleCopyText(
                    `${tx('Utilizador', 'Username')}: @${lastIssuedCredentials.username}\n${tx('Palavra-passe', 'Password')}: ${lastIssuedCredentials.password}`,
                    'bundle'
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50"
              >
                {copiedField === 'bundle' ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
                    <span>{tx('Copiado', 'Copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>{tx('Copiar utilizador e senha', 'Copy username & password')}</span>
                  </>
                )}
              </button>
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg bg-white px-2.5 py-1.5">
                <span className="text-[10px] font-semibold uppercase text-slate-500">
                  {tx('Utilizador', 'Username')}
                </span>
                <p className="font-mono font-bold text-slate-900">
                  @{lastIssuedCredentials.username}
                </p>
              </div>
              <div className="rounded-lg bg-white px-2.5 py-1.5">
                <span className="text-[10px] font-semibold uppercase text-slate-500">
                  {tx('Palavra-passe', 'Password')}
                </span>
                <p className="font-mono font-bold text-slate-900">
                  {lastIssuedCredentials.password}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* CASO 1: SEM ACESSO */}
        {accessStatus === 'SEM_ACESSO' && (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    {tx('Estado:', 'Status:')}{' '}
                    <span className="ml-1 inline-flex items-center rounded-md bg-slate-200/80 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                      {tx('SEM ACESSO', 'NO ACCESS')}
                    </span>
                  </p>
                  <p className="mt-1.5 text-xs text-slate-600">
                    {tx(
                      'Este colaborador está registado na empresa, mas ainda não possui credenciais para iniciar sessão no LT7 Ponto Digital.',
                      'This employee is registered in the company, but does not yet have credentials to sign in to LT7 Digital Timeclock.'
                    )}
                  </p>
                  {employee.accessRevokedAtIso && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      {tx('Acesso anterior revogado em:', 'Previous access revoked on:')}{' '}
                      {formatDateTimePT(employee.accessRevokedAtIso, language)}
                    </p>
                  )}
                </div>
                {!showCreateForm && (
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(true)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <UserCheck className="h-4 w-4" />
                    <span>{tx('Criar acesso', 'Create access')}</span>
                  </button>
                )}
              </div>
            </div>

            {showCreateForm && (
              <form
                onSubmit={handleCreateAccessSubmit}
                className="space-y-3.5 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4"
              >
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-900">
                    {tx('Configurar credenciais de acesso', 'Configure access credentials')}
                  </p>
                  <button
                    type="button"
                    onClick={handleGenerateCreatePassword}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                  >
                    <Wand2 className="h-3 w-3" />
                    <span>{tx('Gerar palavra-passe segura', 'Generate secure password')}</span>
                  </button>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-slate-700">
                    {tx('Nome de utilizador', 'Username')} <span className="text-rose-600">*</span>
                  </label>
                  <input
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value.toLowerCase())}
                    placeholder={tx('ex.: joao.silva', 'e.g. john.smith')}
                    className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 font-mono text-xs outline-none focus:border-indigo-500 ${
                      usernameFormatOk ? 'border-slate-200' : 'border-rose-300'
                    }`}
                  />
                  <p
                    className={`mt-1 text-[10px] ${
                      usernameFormatOk ? 'text-slate-500' : 'text-rose-600'
                    }`}
                  >
                    {tx(
                      '3 a 40 carateres únicos na plataforma (letras minúsculas, números, ".", "_" ou "-").',
                      '3 to 40 unique characters on the platform (lowercase letters, numbers, ".", "_" or "-").'
                    )}
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-700">
                      {tx('Palavra-passe inicial', 'Initial password')}{' '}
                      <span className="text-rose-600">*</span>
                    </label>
                    <div className="relative mt-1">
                      <input
                        required
                        minLength={6}
                        type={showCreatePassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={tx('Mínimo 6 carateres', 'Minimum 6 characters')}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 pr-8 text-xs outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCreatePassword((prev) => !prev)}
                        aria-label={
                          showCreatePassword
                            ? tx('Ocultar palavra-passe', 'Hide password')
                            : tx('Mostrar palavra-passe', 'Show password')
                        }
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showCreatePassword ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-slate-700">
                      {tx('Confirmar palavra-passe', 'Confirm password')}{' '}
                      <span className="text-rose-600">*</span>
                    </label>
                    <input
                      required
                      minLength={6}
                      type={showCreatePassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder={tx('Repita a palavra-passe', 'Repeat password')}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={forceChangeOnFirstLogin}
                    onChange={(e) => setForceChangeOnFirstLogin(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  <span>
                    {tx(
                      'Exigir alteração da palavra-passe no primeiro acesso',
                      'Require password change on first login'
                    )}
                  </span>
                </label>

                <EmployeeAccessBlocksSelector
                  value={createEmployeeModules}
                  onChange={setCreateEmployeeModules}
                  globalPermissions={modulePermissions}
                  companyPermissions={company?.enabledModules ?? null}
                />

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600"
                  >
                    {tx('Cancelar', 'Cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>
                      {submitting
                        ? tx('A criar...', 'Creating...')
                        : tx('Confirmar criação de acesso', 'Confirm access creation')}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* CASO 2 e 3: ATIVO ou SUSPENSO */}
        {accessStatus !== 'SEM_ACESSO' && (
          <div className="mt-4 space-y-4">
            {/* Cartão informativo de estado + credenciais criadas */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-slate-700">
                    <span>{tx('Utilizador:', 'Username:')}</span>
                    <span className="font-mono font-bold text-slate-900">
                      {employee.username
                        ? `@${employee.username}`
                        : tx('Conta vinculada', 'Linked account')}
                    </span>
                    {employee.username && (
                      <button
                        type="button"
                        onClick={() => void handleCopyText(`@${employee.username}`, 'username')}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100"
                      >
                        {copiedField === 'username' ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>
                          {copiedField === 'username'
                            ? tx('Copiado', 'Copied')
                            : tx('Copiar', 'Copy')}
                        </span>
                      </button>
                    )}
                  </div>

                  <p className="text-slate-700">
                    {tx('Estado:', 'Status:')}{' '}
                    <span
                      className={`ml-1 inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold ${
                        accessStatus === 'ATIVO'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {accessStatus === 'ATIVO'
                        ? tx('ATIVO', 'ACTIVE')
                        : tx('SUSPENSO', 'SUSPENDED')}
                    </span>
                    {employee.forcePasswordChange && (
                      <span className="ml-1.5 inline-flex items-center rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        {tx(
                          'Troca obrigatória no próximo login',
                          'Password change required on next login'
                        )}
                      </span>
                    )}
                  </p>
                </div>

                {accessStatus === 'ATIVO' ? (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSuspendOrReactivate(false)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                  >
                    <UserX className="h-3.5 w-3.5" />
                    <span>{tx('Suspender acesso', 'Suspend access')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSuspendOrReactivate(true)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{tx('Reativar acesso', 'Reactivate access')}</span>
                  </button>
                )}
              </div>

              {/* Secção de palavra-passe criada / temporária */}
              <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-700">
                    {tx('Palavra-passe criada / temporária', 'Created / temporary password')}
                  </span>
                  {hasStoredTemporaryPassword ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowStoredPassword((prev) => !prev)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        {showStoredPassword ? (
                          <>
                            <EyeOff className="h-3 w-3" />
                            <span>{tx('Ocultar', 'Hide')}</span>
                          </>
                        ) : (
                          <>
                            <Eye className="h-3 w-3" />
                            <span>{tx('Ver senha', 'Show password')}</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(employee.temporaryPassword ?? '', 'password')
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        {copiedField === 'password' ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-600" />
                            <span>{tx('Copiada', 'Copied')}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>{tx('Copiar senha', 'Copy password')}</span>
                          </>
                        )}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openRecoveryPanel('REISSUE_CREDENTIALS')}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      <KeyRound className="h-3 w-3" />
                      <span>
                        {tx('Criar nova senha / utilizador', 'Create new password / username')}
                      </span>
                    </button>
                  )}
                </div>

                {hasStoredTemporaryPassword ? (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
                    <span className="font-mono text-xs font-bold tracking-wide text-slate-900">
                      {showStoredPassword ? employee.temporaryPassword : '••••••••••••'}
                    </span>
                    <span className="text-[10px] text-slate-500">
                      {tx(
                        'Visível apenas para administração até o colaborador definir senha pessoal',
                        'Visible only to admins until the employee sets a personal password'
                      )}
                    </span>
                  </div>
                ) : (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    {tx(
                      'O colaborador já definiu uma palavra-passe pessoal (ou o acesso foi criado antes desta atualização). Em caso de esquecimento, pode criar uma nova senha e/ou nome de utilizador abaixo sem precisar da senha antiga.',
                      'The employee has already set a personal password (or access was created before this update). If forgotten, you can create a new password and/or username below without needing the old password.'
                    )}
                  </p>
                )}
              </div>

              <div className="mt-3 grid gap-2 border-t border-slate-200/80 pt-3 text-[11px] text-slate-600 sm:grid-cols-2">
                <div>
                  <span className="font-semibold text-slate-700">
                    {tx('Data de criação do acesso:', 'Access created on:')}
                  </span>{' '}
                  <span className="tabular-nums">
                    {employee.accessCreatedAtIso
                      ? formatDateTimePT(employee.accessCreatedAtIso, language)
                      : tx('Registado antes da auditoria', 'Registered before audit')}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-slate-700">
                    {tx('Último login:', 'Last login:')}
                  </span>{' '}
                  <span className="tabular-nums">
                    {employee.lastLoginAtIso
                      ? formatDateTimePT(employee.lastLoginAtIso, language)
                      : tx('Nunca iniciou sessão', 'Never signed in')}
                  </span>
                </div>
                {accessStatus === 'SUSPENSO' && employee.accessSuspendedAtIso && (
                  <div className="sm:col-span-2">
                    <span className="font-semibold text-rose-700">
                      {tx('Suspenso em:', 'Suspended on:')}
                    </span>{' '}
                    <span className="tabular-nums">
                      {formatDateTimePT(employee.accessSuspendedAtIso, language)}
                    </span>
                  </div>
                )}
              </div>

              {accessStatus === 'SUSPENSO' && (
                <p className="mt-2.5 rounded-lg bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">
                  {tx(
                    'O acesso está suspenso: novos inícios de sessão estão bloqueados, mas o utilizador @{{username}}, o vínculo com o funcionário e todos os registos de ponto foram preservados.',
                    'Access is suspended: new sign-ins are blocked, while username @{{username}}, the employee link, and all time-tracking records remain preserved.',
                    { username: employee.username ?? '—' }
                  )}
                </p>
              )}
            </div>

            {accessStatus === 'ATIVO' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    {tx('Alteração obrigatória no próximo login', 'Mandatory change on next login')}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {tx('Estado atual:', 'Current status:')}{' '}
                    <strong>
                      {employee.forcePasswordChange
                        ? tx('Exigida', 'Required')
                        : tx('Não exigida', 'Not required')}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleToggleForcePasswordChange()}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
                >
                  {employee.forcePasswordChange
                    ? tx('Remover exigência', 'Remove requirement')
                    : tx('Exigir no próximo login', 'Require on next login')}
                </button>
              </div>
            )}

            {/* Controlo granular de módulos mobile deste funcionário */}
            <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
              <EmployeeAccessBlocksSelector
                value={editEmployeeModules}
                onChange={setEditEmployeeModules}
                globalPermissions={modulePermissions}
                companyPermissions={company?.enabledModules ?? null}
                disabled={savingModules}
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={savingModules}
                  onClick={() => void handleSaveEmployeeModules()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {savingModules && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>
                    {savingModules
                      ? tx('A guardar módulos...', 'Saving modules...')
                      : tx('Guardar módulos mobile', 'Save mobile modules')}
                  </span>
                </button>
              </div>
            </div>

            {/* Recuperação de palavra-passe e nome de utilizador */}
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-indigo-600" />
                  <p className="text-xs font-bold text-slate-900">
                    {tx('Recuperar palavra-passe e utilizador', 'Recover password and username')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (showPasswordRecovery) {
                      setShowPasswordRecovery(false);
                    } else {
                      openRecoveryPanel();
                    }
                  }}
                  className="rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                >
                  {showPasswordRecovery
                    ? tx('Ocultar opções', 'Hide options')
                    : tx('Criar nova senha / utilizador', 'Create new password / username')}
                </button>
              </div>

              {!showPasswordRecovery ? (
                <p className="mt-1.5 text-[11px] text-slate-600">
                  {tx(
                    'Caso o colaborador esqueça os dados de acesso, o administrador pode emitir imediatamente uma nova palavra-passe e/ou alterar o nome de utilizador, sem depender da senha antiga.',
                    'If the employee forgets their credentials, the administrator can immediately issue a new password and/or change the username without relying on the old password.'
                  )}
                </p>
              ) : (
                <form
                  onSubmit={handleResetPasswordSubmit}
                  className="mt-3 space-y-3 border-t border-indigo-100 pt-3"
                >
                  <div className="space-y-2 text-xs">
                    {hasStoredTemporaryPassword && (
                      <label className="flex cursor-pointer items-start gap-2">
                        <input
                          type="radio"
                          name="resetMode"
                          checked={resetMode === 'WITH_CURRENT_PASSWORD'}
                          onChange={() => setResetMode('WITH_CURRENT_PASSWORD')}
                          className="mt-0.5 text-indigo-600"
                        />
                        <span>
                          <strong>
                            {tx(
                              'Atualizar palavra-passe e/ou utilizador',
                              'Update password and/or username'
                            )}
                          </strong>{' '}
                          —{' '}
                          {tx(
                            'usa automaticamente a senha temporária conhecida e mantém o mesmo ID de conta.',
                            'automatically uses the known temporary password and keeps the same account ID.'
                          )}
                        </span>
                      </label>
                    )}

                    <label className="flex cursor-pointer items-start gap-2">
                      <input
                        type="radio"
                        name="resetMode"
                        checked={resetMode === 'REISSUE_CREDENTIALS'}
                        onChange={() => setResetMode('REISSUE_CREDENTIALS')}
                        className="mt-0.5 text-indigo-600"
                      />
                      <span>
                        <strong>
                          {tx(
                            'Criar nova palavra-passe e/ou utilizador agora',
                            'Create new password and/or username now'
                          )}
                        </strong>{' '}
                        —{' '}
                        {tx(
                          'ideal em recuperação quando a senha antiga foi esquecida (preserva toda a ficha e registos da empresa).',
                          'ideal for recovery when the old password was forgotten (preserves the entire profile and company records).'
                        )}
                      </span>
                    </label>

                    {!hasStoredTemporaryPassword && (
                      <label className="flex cursor-pointer items-start gap-2">
                        <input
                          type="radio"
                          name="resetMode"
                          checked={resetMode === 'WITH_CURRENT_PASSWORD'}
                          onChange={() => setResetMode('WITH_CURRENT_PASSWORD')}
                          className="mt-0.5 text-indigo-600"
                        />
                        <span>
                          <strong>
                            {tx(
                              'Atualizar informando a palavra-passe atual',
                              'Update using current password'
                            )}
                          </strong>{' '}
                          —{' '}
                          {tx(
                            'mantém o mesmo ID de acesso se o colaborador souber a senha atual.',
                            'keeps the same access ID if the employee knows their current password.'
                          )}
                        </span>
                      </label>
                    )}

                    {accessStatus === 'ATIVO' && (
                      <label className="flex cursor-pointer items-start gap-2">
                        <input
                          type="radio"
                          name="resetMode"
                          checked={resetMode === 'FORCE_ON_NEXT_LOGIN'}
                          onChange={() => setResetMode('FORCE_ON_NEXT_LOGIN')}
                          className="mt-0.5 text-indigo-600"
                        />
                        <span>
                          <strong>
                            {tx('Exigir troca no próximo login', 'Require change on next login')}
                          </strong>{' '}
                          —{' '}
                          {tx(
                            'o colaborador escolhe uma nova palavra-passe ao entrar.',
                            'the employee chooses a new password when signing in.'
                          )}
                        </span>
                      </label>
                    )}

                    {hasPersonalEmail && (
                      <label className="flex cursor-pointer items-start gap-2">
                        <input
                          type="radio"
                          name="resetMode"
                          checked={resetMode === 'SEND_RESET_EMAIL'}
                          onChange={() => setResetMode('SEND_RESET_EMAIL')}
                          className="mt-0.5 text-indigo-600"
                        />
                        <span>
                          <strong>{tx('Enviar e-mail de reposição', 'Send reset email')}</strong>{' '}
                          {tx('para', 'to')} {employee.email}.
                        </span>
                      </label>
                    )}
                  </div>

                  {showCredentialInputs && (
                    <div className="space-y-2.5 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-semibold text-indigo-900">
                          {tx('Novas credenciais de acesso', 'New access credentials')}
                        </p>
                        <button
                          type="button"
                          onClick={handleGenerateRecoveryPassword}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                        >
                          <Wand2 className="h-3 w-3" />
                          <span>
                            {tx('Gerar palavra-passe segura', 'Generate secure password')}
                          </span>
                        </button>
                      </div>

                      <div>
                        <label className="text-[11px] font-semibold text-slate-700">
                          {tx('Nome de utilizador (@)', 'Username (@)')}{' '}
                          <span className="text-rose-600">*</span>
                        </label>
                        <input
                          required
                          value={recoveryUsername}
                          onChange={(e) => setRecoveryUsername(e.target.value.toLowerCase())}
                          placeholder={tx('ex.: joao.silva', 'e.g. john.smith')}
                          className={`mt-1 w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-xs outline-none focus:border-indigo-500 ${
                            recoveryUsernameFormatOk ? 'border-slate-200' : 'border-rose-300'
                          }`}
                        />
                        <p
                          className={`mt-1 text-[10px] ${
                            recoveryUsernameFormatOk ? 'text-slate-500' : 'text-rose-600'
                          }`}
                        >
                          {tx(
                            'Mantenha o mesmo utilizador ou altere caso o colaborador também o tenha esquecido.',
                            'Keep the same username or change it if the employee forgot it too.'
                          )}
                        </p>
                      </div>

                      {resetMode === 'WITH_CURRENT_PASSWORD' && !hasStoredTemporaryPassword && (
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700">
                            {tx('Palavra-passe atual', 'Current password')}
                          </label>
                          <input
                            type="password"
                            required
                            value={currentPassword}
                            onChange={(e) => setCurrentPassword(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-indigo-500"
                          />
                        </div>
                      )}

                      {resetMode === 'WITH_CURRENT_PASSWORD' && hasStoredTemporaryPassword && (
                        <p className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
                          {tx(
                            'A usar automaticamente a palavra-passe temporária atual para validar a alteração.',
                            'Automatically using the current temporary password to validate the change.'
                          )}
                        </p>
                      )}

                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700">
                            {tx('Nova palavra-passe (mín. 6)', 'New password (min. 6)')}{' '}
                            <span className="text-rose-600">*</span>
                          </label>
                          <div className="relative mt-1">
                            <input
                              type={showRecoveryPassword ? 'text' : 'password'}
                              required
                              minLength={6}
                              value={newPassword}
                              onChange={(e) => setNewPassword(e.target.value)}
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 pr-8 text-xs outline-none focus:border-indigo-500"
                            />
                            <button
                              type="button"
                              onClick={() => setShowRecoveryPassword((prev) => !prev)}
                              aria-label={
                                showRecoveryPassword
                                  ? tx('Ocultar palavra-passe', 'Hide password')
                                  : tx('Mostrar palavra-passe', 'Show password')
                              }
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                            >
                              {showRecoveryPassword ? (
                                <EyeOff className="h-3.5 w-3.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700">
                            {tx('Confirmar nova palavra-passe', 'Confirm new password')}{' '}
                            <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type={showRecoveryPassword ? 'text' : 'password'}
                            required
                            minLength={6}
                            value={confirmNewPassword}
                            onChange={(e) => setConfirmNewPassword(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-indigo-500"
                          />
                        </div>
                      </div>

                      <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-700">
                        <input
                          type="checkbox"
                          checked={resetForceChange}
                          onChange={(e) => setResetForceChange(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                        />
                        <span>
                          {tx(
                            'Exigir alteração para nova palavra-passe no primeiro login',
                            'Require change to new password on first login'
                          )}
                        </span>
                      </label>
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowPasswordRecovery(false)}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600"
                    >
                      {tx('Cancelar', 'Cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>
                        {resetMode === 'REISSUE_CREDENTIALS'
                          ? tx('Criar novas credenciais', 'Create new credentials')
                          : tx('Confirmar recuperação', 'Confirm recovery')}
                      </span>
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Secção Excluir Acesso (preserva ficha + histórico) */}
            <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-4">
              {!confirmDeleteOpen ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-rose-900">
                      {tx('Excluir acesso ao aplicativo', 'Delete app access')}
                    </p>
                    <p className="mt-0.5 text-[11px] text-rose-800/80">
                      {tx(
                        'Revoga as credenciais de login sem apagar o funcionário nem o seu histórico.',
                        'Revokes login credentials without deleting the employee or their history.'
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setConfirmDeleteOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{tx('Excluir acesso', 'Delete access')}</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-start gap-2 text-xs text-rose-900">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                    <div>
                      <p className="font-bold">
                        {tx(
                          'Confirmar exclusão do acesso de {{name}}?',
                          'Confirm deleting access for {{name}}?',
                          { name: employee.fullName }
                        )}
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-rose-800">
                        {tx(
                          'O utilizador @{{username}} deixará de poder iniciar sessão imediatamente e qualquer sessão ativa será terminada.',
                          'User @{{username}} will immediately lose sign-in access and any active session will be terminated.',
                          { username: employee.username ?? '—' }
                        )}{' '}
                        <strong>
                          {tx(
                            'A ficha do funcionário, registos de ponto, espelhos, assinaturas, ocorrências, transferências de obra e histórico salarial serão 100% preservados.',
                            'The employee profile, time entries, timesheets, signatures, occurrences, site transfers, and salary history will be 100% preserved.'
                          )}
                        </strong>
                      </p>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setConfirmDeleteOpen(false)}
                      className="rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      {tx('Cancelar', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleConfirmDeleteAccess()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                    >
                      {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>{tx('Confirmar exclusão do acesso', 'Confirm access deletion')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 text-indigo-600" />
            <span>
              {tx(
                'Todas as alterações de acesso ficam registadas na auditoria.',
                'All access changes are recorded in the audit log.'
              )}
            </span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {tx('Fechar', 'Close')}
          </button>
        </div>
      </div>
    </div>
  );
}
