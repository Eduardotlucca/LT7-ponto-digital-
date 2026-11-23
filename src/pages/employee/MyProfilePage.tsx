import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, LogOut, Save } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { PWAInstallButton } from '../../components/pwa/PWAInstallButton';
import { PushNotificationsPanel } from '../../components/pwa/PushNotificationsPanel';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { OperationType } from '../../types/domain';
import { formatRoleLabel } from '../../utils/formatters';

export function MyProfilePage() {
  const { profile, company, logout, refreshSession } = useAuth();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (profile) {
      setFullName(profile.fullName);
      setPhone(profile.phone ?? '');
    }
  }, [profile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setSaved(false);
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        fullName: fullName.trim(),
        phone: phone.trim(),
        updatedAt: serverTimestamp(),
      });
      await refreshSession();
      setSaved(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Meu perfil"
        subtitle="Dados pessoais, associação empresarial e instalação PWA."
        actions={<PWAInstallButton />}
      />

      <form
        onSubmit={handleSave}
        className="max-w-xl space-y-4 rounded-2xl border border-slate-200 bg-white p-6"
      >
        <div>
          <label className="text-xs font-semibold text-slate-700">Nome completo</label>
          <input
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-700">Telemóvel</label>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="910000000"
            className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
        </div>

        <div className="grid gap-4 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs text-slate-500">E-mail</p>
            <p className="font-medium text-slate-900">{profile?.email}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Perfil</p>
            <p className="font-medium text-slate-900">
              {profile ? formatRoleLabel(profile.role) : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Empresa</p>
            <p className="font-medium text-slate-900">{company?.name ?? '—'}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Fuso horário</p>
            <p className="font-medium text-slate-900">Europe/Lisbon</p>
          </div>
        </div>

        {saved && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>Perfil atualizado com sucesso.</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            <span>Guardar perfil</span>
          </button>

          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-rose-600 hover:bg-rose-50"
          >
            <LogOut className="h-4 w-4" />
            <span>Terminar sessão</span>
          </button>
        </div>
      </form>

      <div className="max-w-xl">
        <PushNotificationsPanel />
      </div>
    </div>
  );
}
