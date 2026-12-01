import React, { useEffect, useState } from 'react';
import { CheckCircle2, Globe, KeyRound, Loader2, Lock, LogOut, Save } from 'lucide-react';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { PWAInstallButton } from '../../components/pwa/PWAInstallButton';
import { auth, db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { recordAuditEntry } from '../../services/audit';
import { isSyntheticAuthEmail } from '../../services/employeeAccess';
import { isRealMutationAllowed } from '../../services/impersonation';
import { SessionGuardError, assertActiveDeviceSession } from '../../services/sessionGuard';
import { OperationType } from '../../types/domain';
import { mapFirebaseAuthError } from '../../utils/firebaseAuthErrors';
import { formatRoleLabel } from '../../utils/formatters';

export function MyProfilePage() {
  const {
    profile,
    company,
    effectiveEmployeeRecord,
    effectiveEmployeeName,
    isImpersonating,
    logout,
    refreshSession,
  } = useAuth();
  const { language, setLanguage, savingLanguage, t, tx } = useLanguage();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (isImpersonating) {
      setFullName(effectiveEmployeeName || effectiveEmployeeRecord?.fullName || '');
      setPhone(effectiveEmployeeRecord?.phone ?? '');
    } else if (profile) {
      setFullName(profile.fullName);
      setPhone(profile.phone ?? '');
    }
  }, [
    effectiveEmployeeName,
    effectiveEmployeeRecord?.fullName,
    effectiveEmployeeRecord?.phone,
    isImpersonating,
    profile,
  ]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isRealMutationAllowed(isImpersonating, language).allowed || !profile) return;
    setSaving(true);
    setSaved(false);
    try {
      await assertActiveDeviceSession(profile.uid);
      await updateDoc(doc(db, 'users', profile.uid), {
        fullName: fullName.trim(),
        phone: phone.trim(),
        updatedAt: serverTimestamp(),
      });
      await refreshSession();
      setSaved(true);
    } catch (err) {
      if (err instanceof SessionGuardError) {
        return;
      }
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    } finally {
      setSaving(false);
    }
  };

  const canChangePassword =
    !isImpersonating &&
    Boolean(auth.currentUser?.providerData.some((p) => p.providerId === 'password'));

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isRealMutationAllowed(isImpersonating, language).allowed) return;
    setPasswordError(null);
    setPasswordSaved(false);

    if (newPassword.length < 6) {
      setPasswordError(t('auth.forcePassword.minLength'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(t('auth.forcePassword.mismatch'));
      return;
    }

    const user = auth.currentUser;
    if (!user || !profile) return;

    setUpdatingPassword(true);
    try {
      await assertActiveDeviceSession(profile.uid);
      if (currentPassword && user.email) {
        const cred = EmailAuthProvider.credential(user.email, currentPassword);
        await reauthenticateWithCredential(user, cred);
      }
      await updatePassword(user, newPassword);
      if (company) {
        await recordAuditEntry({
          companyId: company.id,
          actorUid: profile.uid,
          actorRole: profile.role,
          actorName: profile.fullName,
          actorUsername: profile.username,
          action: 'FUNCIONARIO_PASSWORD_ALTERADA',
          targetCollection: 'users',
          targetId: profile.uid,
          summary: `Palavra-passe atualizada pelo próprio colaborador (${profile.fullName}).`,
          adminUids: (company.adminUids ?? []).slice(0, 25),
        }).catch(() => undefined);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSaved(true);
    } catch (err) {
      setPasswordError(mapFirebaseAuthError(err, 'PASSWORD_UPDATE', language));
    } finally {
      setUpdatingPassword(false);
    }
  };

  const visibleEmail =
    effectiveEmployeeRecord?.email && !isSyntheticAuthEmail(effectiveEmployeeRecord.email)
      ? effectiveEmployeeRecord.email
      : !isImpersonating && profile?.email && !isSyntheticAuthEmail(profile.email)
        ? profile.email
        : null;

  const displayedUsername = isImpersonating
    ? effectiveEmployeeRecord?.username
    : (profile?.username ?? effectiveEmployeeRecord?.username);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('profile.title')}
        subtitle={tx(
          'Dados pessoais, associação empresarial, idioma e instalação PWA.',
          'Personal details, company association, language, and PWA installation.'
        )}
        actions={<PWAInstallButton />}
      />

      {isImpersonating && (
        <div className="flex max-w-xl items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs font-medium text-amber-950">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <span>
            {tx(
              'Visualização administrativa — os dados da conta de {name} estão em modo só de leitura para proteção da identidade e credenciais originais.',
              'Administrative view — account details for {name} are read-only to protect identity and credentials.',
              { name: effectiveEmployeeName || t('employee.defaultName') }
            )}
          </span>
        </div>
      )}

      <form
        onSubmit={handleSave}
        className="max-w-xl space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6"
      >
        <div>
          <label className="text-xs font-semibold text-slate-700">{t('profile.fullName')}</label>
          <input
            required
            disabled={isImpersonating}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500 disabled:bg-slate-50 disabled:text-slate-600"
          />
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-700">{t('profile.phone')}</label>
          <input
            disabled={isImpersonating}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="910000000"
            className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500 disabled:bg-slate-50 disabled:text-slate-600"
          />
        </div>

        <div className="grid gap-4 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2">
          {displayedUsername && (
            <div className="min-w-0">
              <p className="text-xs text-slate-500">{t('profile.username')}</p>
              <p className="break-all font-mono font-semibold text-slate-900">
                @{displayedUsername}
              </p>
            </div>
          )}
          <div className="min-w-0">
            <p className="text-xs text-slate-500">{t('profile.email')}</p>
            <p className="break-words font-medium text-slate-900">
              {visibleEmail ?? tx('Não associado', 'Not associated')}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs text-slate-500">{tx('Perfil', 'Role')}</p>
            <p className="font-medium text-slate-900">
              {isImpersonating
                ? formatRoleLabel('FUNCIONARIO', language)
                : profile
                  ? formatRoleLabel(profile.role, language)
                  : '—'}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs text-slate-500">{t('profile.company')}</p>
            <p className="break-words font-medium text-slate-900">{company?.name ?? '—'}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">{tx('Fuso horário', 'Time zone')}</p>
            <p className="font-medium text-slate-900">Europe/Lisbon</p>
          </div>
        </div>

        {saved && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>{tx('Perfil atualizado com sucesso.', 'Profile updated successfully.')}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          {!isImpersonating && (
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>{tx('Guardar perfil', 'Save profile')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-rose-600 hover:bg-rose-50"
          >
            <LogOut className="h-4 w-4" />
            <span>{t('app.logout')}</span>
          </button>
        </div>
      </form>

      {/* Preferência persistente de idioma do utilizador */}
      <section className="max-w-xl rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Globe className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-bold text-slate-900">{t('profile.languageCard')}</h2>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          {tx(
            'A preferência de idioma é guardada na sua conta e aplicada automaticamente em cada sessão.',
            'Your language preference is saved to your account and applied automatically on every session.'
          )}
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={savingLanguage}
            onClick={() => void setLanguage('pt')}
            className={`min-h-[44px] rounded-xl border px-4 py-2 text-xs font-bold transition ${
              language === 'pt'
                ? 'border-[#020D2B] bg-[#020D2B] text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {t('app.language.portuguese')} (PT)
          </button>
          <button
            type="button"
            disabled={savingLanguage}
            onClick={() => void setLanguage('en')}
            className={`min-h-[44px] rounded-xl border px-4 py-2 text-xs font-bold transition ${
              language === 'en'
                ? 'border-[#020D2B] bg-[#020D2B] text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {t('app.language.english')} (EN)
          </button>
        </div>
      </section>

      {canChangePassword && (
        <form
          onSubmit={handlePasswordChange}
          className="max-w-xl space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <KeyRound className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900">{t('profile.passwordCard')}</h2>
          </div>

          {passwordError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
              {passwordError}
            </div>
          )}
          {passwordSaved && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span>
                {tx('Palavra-passe atualizada com sucesso.', 'Password updated successfully.')}
              </span>
            </div>
          )}

          <div>
            <label className="text-xs font-semibold text-slate-700">
              {tx('Palavra-passe atual', 'Current password')}{' '}
              <span className="font-normal text-slate-400">
                ({tx('recomendado', 'recommended')})
              </span>
            </label>
            <input
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="••••••••"
              className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-slate-700">
                {t('auth.forcePassword.newLabel')}
              </label>
              <input
                required
                minLength={6}
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={tx('Mín. 6 carateres', 'Min. 6 characters')}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-700">
                {t('auth.forcePassword.confirmLabel')}
              </label>
              <input
                required
                minLength={6}
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder={tx('Repetir palavra-passe', 'Repeat password')}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={updatingPassword}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {updatingPassword ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <KeyRound className="h-4 w-4" />
            )}
            <span>
              {updatingPassword
                ? tx('A atualizar...', 'Updating...')
                : tx('Atualizar palavra-passe', 'Update password')}
            </span>
          </button>
        </form>
      )}
    </div>
  );
}
