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
import { recordAuditEntry } from '../../services/audit';
import { extractFirebaseAuthErrorCode, mapFirebaseAuthError } from '../../utils/firebaseAuthErrors';
import { Logo } from '../common/Logo';

export function ForcePasswordChangeScreen() {
  const { profile, company, employeeRecord, refreshSession, logout } = useAuth();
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
      setErrorMsg('A nova palavra-passe deve ter pelo menos 6 carateres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('A confirmação da palavra-passe não coincide.');
      return;
    }

    const user = auth.currentUser;
    if (!user) {
      setErrorMsg('Sessão expirada. Inicie sessão novamente.');
      return;
    }

    setSubmitting(true);
    try {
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
      setErrorMsg(mapFirebaseAuthError(err, 'PASSWORD_UPDATE'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[#020D2B] px-safe py-6 pt-safe pb-safe sm:p-6">
      <div className="w-full max-w-md rounded-2xl border border-sky-900/50 bg-white p-5 shadow-2xl sm:p-7">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <Logo />
          <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-800">
            <KeyRound className="h-3.5 w-3.5" />
            Primeiro acesso
          </span>
        </div>

        <h1 className="text-lg font-bold text-slate-900">Definir nova palavra-passe</h1>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          Olá, <strong>{profile.fullName}</strong>
          {profile.username ? ` (@${profile.username})` : ''}. Por segurança, altere a palavra-passe
          inicial antes de aceder ao LT7 Ponto Digital.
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
                Palavra-passe atual
              </label>
              <input
                id="force-current-password"
                type={showPasswords ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={currentPasswordForReauth}
                onChange={(e) => setCurrentPasswordForReauth(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-sky-600"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="force-new-password"
              className="block text-xs font-semibold text-slate-700"
            >
              Nova palavra-passe (mínimo 6 carateres)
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
                className="min-h-[42px] w-full rounded-xl border border-slate-200 px-3 py-2 pr-10 text-sm outline-none focus:border-sky-600"
              />
              <button
                type="button"
                onClick={() => setShowPasswords((prev) => !prev)}
                aria-label="Mostrar ou ocultar palavra-passe"
                className="absolute right-2.5 top-2 flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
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
              Confirmar nova palavra-passe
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
              className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-sky-600"
            />
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-emerald-100 bg-emerald-50/70 p-3 text-[11px] text-emerald-900">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              A sua palavra-passe nunca é guardada em texto simples e é gerida de forma segura pelo
              Firebase Authentication.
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
            <span>{submitting ? 'A atualizar...' : 'Guardar nova palavra-passe e continuar'}</span>
          </button>

          <button
            type="button"
            onClick={() => void logout()}
            className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sair e entrar com outra conta</span>
          </button>
        </form>
      </div>
    </div>
  );
}
