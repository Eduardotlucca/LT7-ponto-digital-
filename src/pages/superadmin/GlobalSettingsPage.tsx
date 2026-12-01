import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ChevronRight, Loader2, Save, SlidersHorizontal } from 'lucide-react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { recordAuditEntry } from '../../services/audit';
import { assertActiveDeviceSession } from '../../services/sessionGuard';
import { GlobalSettingsRecord, OperationType } from '../../types/domain';

export function GlobalSettingsPage() {
  const { profile } = useAuth();
  const { tx } = useLanguage();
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
      await assertActiveDeviceSession(profile.uid);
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
    <div className="space-y-5">
      <PageHeader
        title={tx('Configurações globais', 'Global settings')}
        subtitle={tx(
          'Parâmetros regionais, auditoria e políticas predefinidas da plataforma.',
          'Regional parameters, audit retention, and default platform policies.'
        )}
      />

      <Link
        to="/superadmin/modulos"
        className="flex max-w-2xl items-center justify-between gap-4 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 transition hover:bg-indigo-50"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <SlidersHorizontal className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900">
              {tx('Arquitetura Modular e Permissões', 'Modular Architecture & Permissions')}
            </p>
            <p className="text-xs text-slate-600">
              {tx(
                'Ative ou desative módulos individuais para Superadmin, Administrador e Funcionário.',
                'Enable or disable individual modules for Superadmin, Administrator, and Employee.'
              )}
            </p>
          </div>
        </div>
        <ChevronRight className="h-5 w-5 shrink-0 text-indigo-600" />
      </Link>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          <span>{tx('A carregar configurações...', 'Loading settings...')}</span>
        </div>
      ) : (
        <form
          onSubmit={handleSave}
          className="max-w-2xl space-y-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-slate-600">
                {tx('Fuso horário padrão', 'Default timezone')}
              </label>
              <input
                disabled
                value="Europe/Lisbon"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">
                {tx('Moeda da plataforma', 'Platform currency')}
              </label>
              <input
                disabled
                value="EUR (€)"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700">
              {tx('Retenção de registos de auditoria (dias)', 'Audit log retention (days)')}
            </label>
            <input
              type="number"
              min={30}
              max={3650}
              required
              value={auditRetentionDays}
              onChange={(e) => setAuditRetentionDays(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-indigo-500 sm:max-w-xs"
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
                {tx(
                  'Capturar GPS por omissão (informativo)',
                  'Capture GPS by default (informational)'
                )}
              </p>
              <p className="text-xs text-slate-500">
                {tx(
                  'Tenta capturar coordenadas silenciosamente no momento da batida sem bloquear registos se indisponível.',
                  'Silently attempts to capture coordinates at punch time without blocking entries if unavailable.'
                )}
              </p>
            </div>
          </label>

          {savedMessage && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span>
                {tx(
                  'Configurações globais guardadas com sucesso.',
                  'Global settings saved successfully.'
                )}
              </span>
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            <span>{tx('Guardar alterações', 'Save changes')}</span>
          </button>
        </form>
      )}
    </div>
  );
}
