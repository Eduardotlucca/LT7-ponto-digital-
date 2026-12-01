import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { auth, db } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { recordAuditEntry } from '../../services/audit';
import { assertActiveDeviceSession } from '../../services/sessionGuard';
import { extractFirebaseAuthErrorCode, mapFirebaseAuthError } from '../../utils/firebaseAuthErrors';
import { Logo } from '../common/Logo';
import { UserLanguageCorner } from '../common/UserLanguageCorner';

export function ForcePasswordChangeScreen() {
  const { profile, company, employeeRecord, refreshSession, logout } = useAuth();
  const { language, t, tx } = useLanguage();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [currentPasswordForReauth, setCurrentPasswordForReauth] = useState('');
  const [needsReauth, setNeedsReauth] = useState(false);
  const [showPasswords, setShowPasswords] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!profile) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (newPassword.length < 6) {
      setErrorMsg(t('auth.forcePassword.minLength'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg(t('auth.forcePassword.mismatch'));
      return;
    }

    const user = auth.currentUser;
    if (!user) {
      setErrorMsg(t('auth.login.sessionExpired'));
      return;
    }

    setSubmitting(true);
    try {
      await assertActiveDeviceSession(profile.uid);
      if (needsReauth && currentPasswordForReauth && user.email) {
        const cred = EmailAuthProvider.credential(user.email, currentPasswordForReauth);
        await reauthenticateWithCredential(user, cred);
      }

      await updatePassword(user, newPassword);

      const batch = writeBatch(db);
      batch.update(doc(db, 'users', profile.uid), {
        forcePasswordChange: false,
        updatedAt: serverTimestamp(),
      });
      if (employeeRecord && employeeRecord.uid === profile.uid) {
        batch.update(doc(db, 'employees', employeeRecord.id), {
          forcePasswordChange: false,
          temporaryPassword: null,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();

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
          summary: `Palavra-passe inicial atualizada obrigatoriamente no acesso por "${profile.fullName}".`,
          adminUids: (company.adminUids ?? []).slice(0, 25),
        }).catch(() => undefined);
      }

      await refreshSession();
    } catch (err) {
      const code = extractFirebaseAuthErrorCode(err);
      if (code === 'auth/requires-recent-login') {
        setNeedsReauth(true);
      }
      setErrorMsg(mapFirebaseAuthError(err, 'PASSWORD_UPDATE', language));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[#020D2B] px-safe py-6 pt-safe pb-safe-screen sm:p-6">
      <div className="w-full max-w-md rounded-2xl border border-sky-900/50 bg-white p-5 shadow-2xl sm:p-7">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <Logo />
          <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-800">
            <KeyRound className="h-3.5 w-3.5" />
            {tx('Primeiro acesso', 'First access')}
          </span>
        </div>

        <h1 className="text-lg font-bold text-slate-900">{t('auth.forcePassword.title')}</h1>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          {tx('Olá', 'Hello')}, <strong>{profile.fullName}</strong>
          {profile.username ? ` (@${profile.username})` : ''}. {t('auth.forcePassword.subtitle')}
        </p>

        {errorMsg && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {needsReauth && (
            <div>
              <label
                htmlFor="force-current-password"
                className="block text-xs font-semibold text-slate-700"
              >
                {tx('Palavra-passe atual', 'Current password')}
              </label>
              <input
                id="force-current-password"
                type={showPasswords ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={currentPasswordForReauth}
                onChange={(e) => setCurrentPasswordForReauth(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-sky-600"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="force-new-password"
              className="block text-xs font-semibold text-slate-700"
            >
              {t('auth.forcePassword.newLabel')} ({tx('mínimo 6 carateres', 'minimum 6 characters')}
              )
            </label>
            <div className="relative mt-1">
              <input
                id="force-new-password"
                type={showPasswords ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                className="min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 pr-11 text-sm outline-none focus:border-sky-600"
              />
              <button
                type="button"
                onClick={() => setShowPasswords((prev) => !prev)}
                aria-label={tx('Mostrar ou ocultar palavra-passe', 'Show or hide password')}
                className="absolute right-1.5 top-1 flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
              >
                {showPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="force-confirm-password"
              className="block text-xs font-semibold text-slate-700"
            >
              {t('auth.forcePassword.confirmLabel')}
            </label>
            <input
              id="force-confirm-password"
              type={showPasswords ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••"
              className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-sky-600"
            />
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-emerald-100 bg-emerald-50/70 p-3 text-[11px] text-emerald-900">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              {tx(
                'A sua palavra-passe nunca é guardada em texto simples e é gerida de forma segura pelo Firebase Authentication.',
                'Your password is never stored in plain text and is securely managed by Firebase Authentication.'
              )}
            </span>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#062463] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0B3B8C] disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            <span>{submitting ? t('app.saving') : t('auth.forcePassword.submit')}</span>
          </button>

          <button
            type="button"
            onClick={() => void logout()}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>{tx('Sair e entrar com outra conta', 'Sign out and switch account')}</span>
          </button>
        </form>
      </div>

      <UserLanguageCorner />
    </div>
  );
}
