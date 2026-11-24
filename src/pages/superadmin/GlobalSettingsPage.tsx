import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Save } from 'lucide-react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { recordAuditEntry } from '../../services/audit';
import { GlobalSettingsRecord, OperationType } from '../../types/domain';

export function GlobalSettingsPage() {
  const { profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMessage, setSavedMessage] = useState(false);

  const [auditRetentionDays, setAuditRetentionDays] = useState('1825');
  const [requireGpsByDefault, setRequireGpsByDefault] = useState(true);

  useEffect(() => {
    const loadSettings = async () => {
      try {
        const snap = await getDoc(doc(db, 'globalSettings', 'default'));
        if (snap.exists()) {
          const data = snap.data() as GlobalSettingsRecord;
          setAuditRetentionDays(String(data.auditRetentionDays));
          setRequireGpsByDefault(data.requireGpsByDefault);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, 'globalSettings/default');
      } finally {
        setLoading(false);
      }
    };
    void loadSettings();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setSavedMessage(false);
    try {
      await setDoc(doc(db, 'globalSettings', 'default'), {
        defaultTimezone: 'Europe/Lisbon',
        defaultCurrency: 'EUR',
        auditRetentionDays: Number(auditRetentionDays),
        requireGpsByDefault,
        updatedByUid: profile.uid,
        updatedAt: serverTimestamp(),
      });

      await recordAuditEntry({
        companyId: null,
        actorUid: profile.uid,
        actorRole: profile.role,
        action: 'CONFIGURACOES_GLOBAIS_ATUALIZADAS',
        targetCollection: 'globalSettings',
        targetId: 'default',
        summary: `Retenção de auditoria definida para ${auditRetentionDays} dias.`,
      });

      setSavedMessage(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'globalSettings/default');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Configurações globais"
        subtitle="Parâmetros regionais, auditoria e políticas predefinidas da plataforma."
      />

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          <span>A carregar configurações...</span>
        </div>
      ) : (
        <form
          onSubmit={handleSave}
          className="max-w-2xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-slate-600">Fuso horário padrão</label>
              <input
                disabled
                value="Europe/Lisbon"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">Moeda da plataforma</label>
              <input
                disabled
                value="EUR (€)"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700">
              Retenção de registos de auditoria (dias)
            </label>
            <input
              type="number"
              min={30}
              max={3650}
              required
              value={auditRetentionDays}
              onChange={(e) => setAuditRetentionDays(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-indigo-500 sm:max-w-xs"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 p-3.5">
            <input
              type="checkbox"
              checked={requireGpsByDefault}
              onChange={(e) => setRequireGpsByDefault(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Exigir captura de GPS por omissão
              </p>
              <p className="text-xs text-slate-500">
                Prepara novas empresas com validação geográfica ativa quando o módulo GPS for
                ativado.
              </p>
            </div>
          </label>

          {savedMessage && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span>Configurações globais guardadas com sucesso.</span>
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            <span>Guardar alterações</span>
          </button>
        </form>
      )}
    </div>
  );
}
