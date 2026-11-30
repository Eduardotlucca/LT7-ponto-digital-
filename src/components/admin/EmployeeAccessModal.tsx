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
  Trash2,
  UserCheck,
  UserX,
  Wand2,
  X,
} from 'lucide-react';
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
} from '../../services/employeeAccess';
import { EmployeeRecord } from '../../types/domain';
import { mapFirebaseAuthError } from '../../utils/firebaseAuthErrors';
import { formatDateTimePT } from '../../utils/formatters';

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
  const [submitting, setSubmitting] = useState(false);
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
        actor,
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
      };
      const msg = `Acesso criado para ${employee.fullName} (@${result.username}).`;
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
      setError(mapFirebaseAuthError(err, 'PROVISION'));
    } finally {
      setSubmitting(false);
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
      });

      const updated: EmployeeRecord = {
        ...employee,
        accessActive: nextActive,
        accessSuspendedAtIso,
      };
      const msg = nextActive
        ? `Acesso de ${employee.fullName} reativado com o utilizador @${employee.username ?? '—'}.`
        : `Acesso de ${employee.fullName} suspenso. Novos logins bloqueados e sessão terminada (histórico preservado).`;
      setConfirmDeleteOpen(false);
      setLocalFeedback(msg);
      onEmployeeUpdated(updated, msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar estado do acesso.');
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
      });

      const updated: EmployeeRecord = {
        ...employee,
        forcePasswordChange: nextForce,
      };
      const msg = nextForce
        ? `${employee.fullName} terá de definir uma nova palavra-passe no próximo login.`
        : `Obrigatoriedade de alteração de palavra-passe removida para ${employee.fullName}.`;
      setLocalFeedback(msg);
      onEmployeeUpdated(updated, msg);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao atualizar exigência de palavra-passe.'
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
      setError(mapFirebaseAuthError(err, 'PASSWORD_UPDATE'));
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
      const msg = `Acesso excluído para ${employee.fullName}. Ficha do funcionário e todo o histórico de ponto permanecem preservados.`;
      setLastIssuedCredentials(null);
      setConfirmDeleteOpen(false);
      setShowPasswordRecovery(false);
      setLocalFeedback(msg);
      onEmployeeUpdated(updated, msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível excluir o acesso.');
    } finally {
      setSubmitting(false);
    }
  };

  const showCredentialInputs =
    resetMode === 'REISSUE_CREDENTIALS' || resetMode === 'WITH_CURRENT_PASSWORD';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="access-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between border-b border-slate-100 pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
              GESTÃO DE ACESSO AO APLICATIVO
            </p>
            <h2 id="access-modal-title" className="mt-0.5 text-lg font-bold text-slate-900">
              {employee.fullName}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Perfil: <span className="font-semibold text-slate-700">FUNCIONÁRIO</span>
              {employee.jobTitle ? ` · ${employee.jobTitle}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de acesso"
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
                Credenciais prontas para entregar ao colaborador
              </p>
              <button
                type="button"
                onClick={() =>
                  void handleCopyText(
                    `Utilizador: @${lastIssuedCredentials.username}\nPalavra-passe: ${lastIssuedCredentials.password}`,
                    'bundle'
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50"
              >
                {copiedField === 'bundle' ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copiar utilizador e senha</span>
                  </>
                )}
              </button>
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg bg-white px-2.5 py-1.5">
                <span className="text-[10px] font-semibold uppercase text-slate-500">
                  Utilizador
                </span>
                <p className="font-mono font-bold text-slate-900">
                  @{lastIssuedCredentials.username}
                </p>
              </div>
              <div className="rounded-lg bg-white px-2.5 py-1.5">
                <span className="text-[10px] font-semibold uppercase text-slate-500">
                  Palavra-passe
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
                    Estado:{' '}
                    <span className="ml-1 inline-flex items-center rounded-md bg-slate-200/80 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                      SEM ACESSO
                    </span>
                  </p>
                  <p className="mt-1.5 text-xs text-slate-600">
                    Este colaborador está registado na empresa, mas ainda não possui credenciais
                    para iniciar sessão no LT7 Ponto Digital.
                  </p>
                  {employee.accessRevokedAtIso && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Acesso anterior revogado em: {formatDateTimePT(employee.accessRevokedAtIso)}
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
                    <span>Criar acesso</span>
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
                    Configurar credenciais de acesso
                  </p>
                  <button
                    type="button"
                    onClick={handleGenerateCreatePassword}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                  >
                    <Wand2 className="h-3 w-3" />
                    <span>Gerar palavra-passe segura</span>
                  </button>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-slate-700">
                    Nome de utilizador <span className="text-rose-600">*</span>
                  </label>
                  <input
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value.toLowerCase())}
                    placeholder="ex.: joao.silva"
                    className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 font-mono text-xs outline-none focus:border-indigo-500 ${
                      usernameFormatOk ? 'border-slate-200' : 'border-rose-300'
                    }`}
                  />
                  <p
                    className={`mt-1 text-[10px] ${
                      usernameFormatOk ? 'text-slate-500' : 'text-rose-600'
                    }`}
                  >
                    3 a 40 carateres únicos na plataforma (letras minúsculas, números,
                    &ldquo;.&rdquo;, &ldquo;_&rdquo; ou &ldquo;-&rdquo;).
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-700">
                      Palavra-passe inicial <span className="text-rose-600">*</span>
                    </label>
                    <div className="relative mt-1">
                      <input
                        required
                        minLength={6}
                        type={showCreatePassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Mínimo 6 carateres"
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 pr-8 text-xs outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCreatePassword((prev) => !prev)}
                        aria-label={
                          showCreatePassword ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'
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
                      Confirmar palavra-passe <span className="text-rose-600">*</span>
                    </label>
                    <input
                      required
                      minLength={6}
                      type={showCreatePassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repita a palavra-passe"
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
                  <span>Exigir alteração da palavra-passe no primeiro acesso</span>
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{submitting ? 'A criar...' : 'Confirmar criação de acesso'}</span>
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
                    <span>Utilizador:</span>
                    <span className="font-mono font-bold text-slate-900">
                      {employee.username ? `@${employee.username}` : 'Conta vinculada'}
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
                        <span>{copiedField === 'username' ? 'Copiado' : 'Copiar'}</span>
                      </button>
                    )}
                  </div>

                  <p className="text-slate-700">
                    Estado:{' '}
                    <span
                      className={`ml-1 inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold ${
                        accessStatus === 'ATIVO'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {accessStatus === 'ATIVO' ? 'ATIVO' : 'SUSPENSO'}
                    </span>
                    {employee.forcePasswordChange && (
                      <span className="ml-1.5 inline-flex items-center rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        Troca obrigatória no próximo login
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
                    <span>Suspender acesso</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSuspendOrReactivate(true)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Reativar acesso</span>
                  </button>
                )}
              </div>

              {/* Secção de palavra-passe criada / temporária */}
              <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-700">
                    Palavra-passe criada / temporária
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
                            <span>Ocultar</span>
                          </>
                        ) : (
                          <>
                            <Eye className="h-3 w-3" />
                            <span>Ver senha</span>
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
                            <span>Copiada</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>Copiar senha</span>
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
                      <span>Criar nova senha / utilizador</span>
                    </button>
                  )}
                </div>

                {hasStoredTemporaryPassword ? (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
                    <span className="font-mono text-xs font-bold tracking-wide text-slate-900">
                      {showStoredPassword ? employee.temporaryPassword : '••••••••••••'}
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Visível apenas para administração até o colaborador definir senha pessoal
                    </span>
                  </div>
                ) : (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    O colaborador já definiu uma palavra-passe pessoal (ou o acesso foi criado antes
                    desta atualização). Em caso de esquecimento, pode criar uma nova senha e/ou nome
                    de utilizador abaixo sem precisar da senha antiga.
                  </p>
                )}
              </div>

              <div className="mt-3 grid gap-2 border-t border-slate-200/80 pt-3 text-[11px] text-slate-600 sm:grid-cols-2">
                <div>
                  <span className="font-semibold text-slate-700">Data de criação do acesso:</span>{' '}
                  <span className="tabular-nums">
                    {employee.accessCreatedAtIso
                      ? formatDateTimePT(employee.accessCreatedAtIso)
                      : 'Registado antes da auditoria'}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-slate-700">Último login:</span>{' '}
                  <span className="tabular-nums">
                    {employee.lastLoginAtIso
                      ? formatDateTimePT(employee.lastLoginAtIso)
                      : 'Nunca iniciou sessão'}
                  </span>
                </div>
                {accessStatus === 'SUSPENSO' && employee.accessSuspendedAtIso && (
                  <div className="sm:col-span-2">
                    <span className="font-semibold text-rose-700">Suspenso em:</span>{' '}
                    <span className="tabular-nums">
                      {formatDateTimePT(employee.accessSuspendedAtIso)}
                    </span>
                  </div>
                )}
              </div>

              {accessStatus === 'SUSPENSO' && (
                <p className="mt-2.5 rounded-lg bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">
                  O acesso está suspenso: novos inícios de sessão estão bloqueados, mas o utilizador{' '}
                  <span className="font-mono">@{employee.username}</span>, o vínculo com o
                  funcionário e todos os registos de ponto foram preservados.
                </p>
              )}
            </div>

            {accessStatus === 'ATIVO' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Alteração obrigatória no próximo login
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Estado atual:{' '}
                    <strong>{employee.forcePasswordChange ? 'Exigida' : 'Não exigida'}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleToggleForcePasswordChange()}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
                >
                  {employee.forcePasswordChange ? 'Remover exigência' : 'Exigir no próximo login'}
                </button>
              </div>
            )}

            {/* Recuperação de palavra-passe e nome de utilizador */}
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-indigo-600" />
                  <p className="text-xs font-bold text-slate-900">
                    Recuperar palavra-passe e utilizador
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
                  {showPasswordRecovery ? 'Ocultar opções' : 'Criar nova senha / utilizador'}
                </button>
              </div>

              {!showPasswordRecovery ? (
                <p className="mt-1.5 text-[11px] text-slate-600">
                  Caso o colaborador esqueça os dados de acesso, o administrador pode emitir
                  imediatamente uma nova palavra-passe e/ou alterar o nome de utilizador, sem
                  depender da senha antiga.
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
                          <strong>Atualizar palavra-passe e/ou utilizador</strong> — usa
                          automaticamente a senha temporária conhecida e mantém o mesmo ID de conta.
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
                        <strong>Criar nova palavra-passe e/ou utilizador agora</strong> — ideal em
                        recuperação quando a senha antiga foi esquecida (preserva toda a ficha e
                        registos da empresa).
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
                          <strong>Atualizar informando a palavra-passe atual</strong> — mantém o
                          mesmo ID de acesso se o colaborador souber a senha atual.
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
                          <strong>Exigir troca no próximo login</strong> — o colaborador escolhe uma
                          nova palavra-passe ao entrar.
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
                          <strong>Enviar e-mail de reposição</strong> para {employee.email}.
                        </span>
                      </label>
                    )}
                  </div>

                  {showCredentialInputs && (
                    <div className="space-y-2.5 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-semibold text-indigo-900">
                          Novas credenciais de acesso
                        </p>
                        <button
                          type="button"
                          onClick={handleGenerateRecoveryPassword}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                        >
                          <Wand2 className="h-3 w-3" />
                          <span>Gerar palavra-passe segura</span>
                        </button>
                      </div>

                      <div>
                        <label className="text-[11px] font-semibold text-slate-700">
                          Nome de utilizador (@) <span className="text-rose-600">*</span>
                        </label>
                        <input
                          required
                          value={recoveryUsername}
                          onChange={(e) => setRecoveryUsername(e.target.value.toLowerCase())}
                          placeholder="ex.: joao.silva"
                          className={`mt-1 w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-xs outline-none focus:border-indigo-500 ${
                            recoveryUsernameFormatOk ? 'border-slate-200' : 'border-rose-300'
                          }`}
                        />
                        <p
                          className={`mt-1 text-[10px] ${
                            recoveryUsernameFormatOk ? 'text-slate-500' : 'text-rose-600'
                          }`}
                        >
                          Mantenha o mesmo utilizador ou altere caso o colaborador também o tenha
                          esquecido.
                        </p>
                      </div>

                      {resetMode === 'WITH_CURRENT_PASSWORD' && !hasStoredTemporaryPassword && (
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700">
                            Palavra-passe atual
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
                          A usar automaticamente a palavra-passe temporária atual para validar a
                          alteração.
                        </p>
                      )}

                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700">
                            Nova palavra-passe (mín. 6) <span className="text-rose-600">*</span>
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
                                  ? 'Ocultar palavra-passe'
                                  : 'Mostrar palavra-passe'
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
                            Confirmar nova palavra-passe <span className="text-rose-600">*</span>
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
                        <span>Exigir alteração para nova palavra-passe no primeiro login</span>
                      </label>
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowPasswordRecovery(false)}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>
                        {resetMode === 'REISSUE_CREDENTIALS'
                          ? 'Criar novas credenciais'
                          : 'Confirmar recuperação'}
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
                    <p className="text-xs font-bold text-rose-900">Excluir acesso ao aplicativo</p>
                    <p className="mt-0.5 text-[11px] text-rose-800/80">
                      Revoga as credenciais de login sem apagar o funcionário nem o seu histórico.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setConfirmDeleteOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Excluir acesso</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-start gap-2 text-xs text-rose-900">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                    <div>
                      <p className="font-bold">
                        Confirmar exclusão do acesso de {employee.fullName}?
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-rose-800">
                        O utilizador <span className="font-mono">@{employee.username}</span> deixará
                        de poder iniciar sessão imediatamente e qualquer sessão ativa será
                        terminada.{' '}
                        <strong>
                          A ficha do funcionário, registos de ponto, espelhos, assinaturas,
                          ocorrências, transferências de obra e histórico salarial serão 100%
                          preservados.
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
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleConfirmDeleteAccess()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                    >
                      {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>Confirmar exclusão do acesso</span>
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
            <span>Todas as alterações de acesso ficam registadas na auditoria.</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
