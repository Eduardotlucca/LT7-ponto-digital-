import React, { useEffect, useState } from 'react';
import { CheckCircle2, Euro, Loader2, Save } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { SidebarAvatar } from '../../components/common/SidebarAvatar';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { recordAuditEntry } from '../../services/audit';
import { assertActiveDeviceSession } from '../../services/sessionGuard';
import { OperationType } from '../../types/domain';
import { formatCurrencyEUR } from '../../utils/formatters';

export function CompanySettingsPage() {
  const { profile, company, refreshSession } = useAuth();
  const { tx } = useLanguage();
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [city, setCity] = useState('');
  const [toleranceMinutes, setToleranceMinutes] = useState('10');
  const [normalHourlyRateEur, setNormalHourlyRateEur] = useState('8.50');
  const [overtimeHourlyRateEur, setOvertimeHourlyRateEur] = useState('12.75');
  const [requireGpsOnClock, setRequireGpsOnClock] = useState(true);
  const [maxGpsAccuracyMeters, setMaxGpsAccuracyMeters] = useState('30');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (company) {
      setPhone(company.phone);
      setAddress(company.address);
      setPostalCode(company.postalCode);
      setCity(company.city);
      setToleranceMinutes(String(company.toleranceMinutes));
      setNormalHourlyRateEur(
        (typeof company.normalHourlyRateEur === 'number'
          ? company.normalHourlyRateEur
          : 8.5
        ).toFixed(2)
      );
      setOvertimeHourlyRateEur(
        (typeof company.overtimeHourlyRateEur === 'number'
          ? company.overtimeHourlyRateEur
          : 12.75
        ).toFixed(2)
      );
      setRequireGpsOnClock(company.requireGpsOnClock);
      setMaxGpsAccuracyMeters(String(company.maxGpsAccuracyMeters ?? 30));
    }
  }, [company]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.companyId || !company) return;
    setError(null);
    setSaved(false);

    const parsedNormalRate = Number(normalHourlyRateEur.replace(',', '.'));
    const parsedOvertimeRate = Number(overtimeHourlyRateEur.replace(',', '.'));
    if (!Number.isFinite(parsedNormalRate) || parsedNormalRate < 0 || parsedNormalRate > 5000) {
      setError(
        tx(
          'O valor da hora normal deve situar-se entre 0,00 € e 5 000,00 €.',
          'The regular hourly rate must be between €0.00 and €5,000.00.'
        )
      );
      return;
    }
    if (
      !Number.isFinite(parsedOvertimeRate) ||
      parsedOvertimeRate < 0 ||
      parsedOvertimeRate > 5000
    ) {
      setError(
        tx(
          'O valor da hora extra deve situar-se entre 0,00 € e 5 000,00 €.',
          'The overtime hourly rate must be between €0.00 and €5,000.00.'
        )
      );
      return;
    }

    const roundedNormalRate = Math.round(parsedNormalRate * 100) / 100;
    const roundedOvertimeRate = Math.round(parsedOvertimeRate * 100) / 100;

    setSaving(true);
    try {
      await assertActiveDeviceSession(profile.uid);
      const clampedAccuracy = Math.min(
        2000,
        Math.max(5, Math.round(Number(maxGpsAccuracyMeters) || 30))
      );
      await updateDoc(doc(db, 'companies', profile.companyId), {
        phone: phone.trim(),
        address: address.trim(),
        postalCode: postalCode.trim(),
        city: city.trim(),
        toleranceMinutes: Number(toleranceMinutes),
        normalHourlyRateEur: roundedNormalRate,
        overtimeHourlyRateEur: roundedOvertimeRate,
        requireGpsOnClock,
        maxGpsAccuracyMeters: clampedAccuracy,
        updatedAt: serverTimestamp(),
      });

      await recordAuditEntry({
        companyId: profile.companyId,
        actorUid: profile.uid,
        actorRole: profile.role,
        actorName: profile.fullName,
        actorUsername: profile.username,
        action: 'EMPRESA_CONFIGURACAO_ATUALIZADA',
        targetCollection: 'companies',
        targetId: profile.companyId,
        summary:
          `Definições de ${company.name} atualizadas: hora normal ${formatCurrencyEUR(roundedNormalRate)}/h, hora extra ${formatCurrencyEUR(roundedOvertimeRate)}/h, GPS máx. ±${clampedAccuracy} m.`.slice(
            0,
            290
          ),
        adminUids: company.adminUids,
      });

      await refreshSession();
      setSaved(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `companies/${profile.companyId}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={tx('Configurações da empresa', 'Company settings')}
        subtitle={tx(
          'Dados fiscais, valorização de horas normais/extras em EUR e regras informativas de geolocalização.',
          'Fiscal details, regular/overtime hourly rates in EUR, and informational geolocation rules.'
        )}
      />

      <form
        onSubmit={handleSave}
        className="max-w-2xl space-y-4 rounded-2xl border border-slate-200 bg-white p-6"
      >
        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
            {error}
          </div>
        )}

        <div className="flex items-center gap-3.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <SidebarAvatar
            src={company?.logoUrl}
            alt={company?.name ?? tx('Logo da empresa', 'Company logo')}
            fallbackLabel={company?.name}
            kind="company"
            size="lg"
          />
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900">
              {company?.name ?? tx('Empresa', 'Company')}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {tx(
                'Logótipo exibido na barra lateral da empresa (definido pelo Superadmin na gestão de empresas).',
                'Logo displayed on the company sidebar (configured by Superadmin in company management).'
              )}
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-slate-600">
              {tx('Denominação social', 'Company legal name')}
            </label>
            <input
              disabled
              value={company?.name ?? ''}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">{tx('NIF', 'Tax ID')}</label>
            <input
              disabled
              value={company?.nif ?? ''}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-600"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-slate-700">
              {tx('Telefone / Telemóvel', 'Phone / Mobile')}
            </label>
            <input
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-700">
              {tx('Tolerância de atraso (min)', 'Late tolerance (min)')}
            </label>
            <input
              required
              type="number"
              min={0}
              max={60}
              value={toleranceMinutes}
              onChange={(e) => setToleranceMinutes(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-700">{tx('Morada', 'Address')}</label>
          <input
            required
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-slate-700">
              {tx('Código postal', 'Postal code')}
            </label>
            <input
              required
              value={postalCode}
              onChange={(e) => setPostalCode(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-700">
              {tx('Localidade', 'City')}
            </label>
            <input
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-4">
          <div className="flex items-center gap-2">
            <Euro className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900">
              {tx(
                'Valor de horas normais e horas extras (EUR €)',
                'Regular & overtime hourly rates (EUR €)'
              )}
            </h2>
          </div>
          <p className="text-xs text-slate-600">
            {tx(
              'Estes valores por hora definidos pela empresa são utilizados no apuramento mensal e nos relatórios em PDF.',
              'These hourly rates set by the company are used in monthly payroll calculation and PDF reports.'
            )}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-slate-700">
                {tx('Valor hora normal (€ / hora)', 'Regular hourly rate (€ / hour)')}
              </label>
              <input
                required
                type="number"
                step="0.01"
                min={0}
                max={5000}
                value={normalHourlyRateEur}
                onChange={(e) => setNormalHourlyRateEur(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-700">
                {tx('Valor hora extra (€ / hora)', 'Overtime hourly rate (€ / hour)')}
              </label>
              <input
                required
                type="number"
                step="0.01"
                min={0}
                max={5000}
                value={overtimeHourlyRateEur}
                onChange={(e) => setOvertimeHourlyRateEur(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-slate-200 p-4">
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={requireGpsOnClock}
              onChange={(e) => setRequireGpsOnClock(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            <div>
              <p className="text-sm font-semibold text-slate-900">
                {tx(
                  'Registar referência GPS e perímetro ao bater ponto',
                  'Record GPS reference and perimeter on clock-in'
                )}
              </p>
              <p className="text-xs text-slate-500">
                {tx(
                  'Quando autorizado no dispositivo, regista as coordenadas e calcula a distância informativa até ao local de trabalho, sem impedir a marcação de ponto.',
                  'When authorized on the device, logs coordinates and computes informational distance to the workplace without blocking clock-ins.'
                )}
              </p>
            </div>
          </label>

          <div className="border-t border-slate-100 pt-3">
            <label className="text-xs font-semibold text-slate-700">
              {tx('Referência de precisão GPS (metros)', 'GPS accuracy reference (meters)')}
            </label>
            <input
              required
              type="number"
              min={5}
              max={2000}
              value={maxGpsAccuracyMeters}
              onChange={(e) => setMaxGpsAccuracyMeters(e.target.value)}
              className="mt-1 w-full max-w-[200px] rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-indigo-500"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              {tx(
                'Valor de referência recomendado: 30 m (5 m a 2000 m) para classificação informativa nos registos.',
                'Recommended reference: 30 m (5 m to 2000 m) for informational status classification on time entries.'
              )}
            </p>
          </div>
        </div>

        {saved && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>{tx('Configurações da empresa atualizadas.', 'Company settings updated.')}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          <span>{tx('Guardar alterações', 'Save changes')}</span>
        </button>
      </form>
    </div>
  );
}
