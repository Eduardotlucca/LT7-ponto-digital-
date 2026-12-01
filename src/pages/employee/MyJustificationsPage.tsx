import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, Loader2, Lock, Send } from 'lucide-react';
import { addDoc, collection, getDocs, query, serverTimestamp, where } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { SupportedLanguage } from '../../i18n/translations';
import { recordAuditEntry } from '../../services/audit';
import { isRealMutationAllowed } from '../../services/impersonation';
import { assertActiveDeviceSession } from '../../services/sessionGuard';
import { OccurrenceRecord, OperationType } from '../../types/domain';
import { getLisbonDateKey } from '../../utils/geolocation';

function formatOccurrenceTypeLabel(
  type: OccurrenceRecord['type'],
  language: SupportedLanguage
): string {
  const en = language === 'en';
  switch (type) {
    case 'FALTA_JUSTIFICADA':
      return en ? 'Justified absence' : 'Falta justificada';
    case 'ATRASO':
      return en ? 'Late arrival' : 'Atraso';
    case 'BAIXA_MEDICA':
      return en ? 'Medical leave' : 'Baixa médica';
    case 'FERIAS':
      return en ? 'Vacation / Leave' : 'Férias / Licença';
    case 'OUTRO':
      return en ? 'Other reason' : 'Outro motivo';
  }
}

function formatDateInputToPT(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function MyJustificationsPage() {
  const { profile, company, effectiveEmployeeUid, effectiveEmployeeName, isImpersonating } =
    useAuth();
  const { language, t, tx } = useLanguage();

  const [occurrences, setOccurrences] = useState<OccurrenceRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [type, setType] = useState<OccurrenceRecord['type']>('FALTA_JUSTIFICADA');
  const [dateInput, setDateInput] = useState<string>(() => getLisbonDateKey());
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const isPendingAccount = Boolean(effectiveEmployeeUid?.startsWith('pendente-'));

  const typeOptions: Array<{ value: OccurrenceRecord['type']; label: string }> = [
    {
      value: 'FALTA_JUSTIFICADA',
      label: formatOccurrenceTypeLabel('FALTA_JUSTIFICADA', language),
    },
    { value: 'ATRASO', label: formatOccurrenceTypeLabel('ATRASO', language) },
    { value: 'BAIXA_MEDICA', label: formatOccurrenceTypeLabel('BAIXA_MEDICA', language) },
    { value: 'FERIAS', label: formatOccurrenceTypeLabel('FERIAS', language) },
    { value: 'OUTRO', label: formatOccurrenceTypeLabel('OUTRO', language) },
  ];

  const loadMyOccurrences = useCallback(async () => {
    if (!effectiveEmployeeUid || !company?.id || effectiveEmployeeUid.startsWith('pendente-')) {
      setOccurrences([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'occurrences'), where('employeeUid', '==', effectiveEmployeeUid))
      );
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as OccurrenceRecord)
        .filter((item) => item.companyId === company.id)
        .reverse();
      setOccurrences(list);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'occurrences');
    } finally {
      setLoading(false);
    }
  }, [company?.id, effectiveEmployeeUid]);

  useEffect(() => {
    void loadMyOccurrences();
  }, [loadMyOccurrences]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const mutationCheck = isRealMutationAllowed(isImpersonating, language);
    if (!mutationCheck.allowed) {
      setFeedback({
        kind: 'err',
        text:
          mutationCheck.reason ??
          tx(
            'Envio de justificações bloqueado em modo de visualização administrativa.',
            'Submitting justifications is blocked in administrative view mode.'
          ),
      });
      return;
    }

    if (!profile || !company) return;

    const cleanNotes = notes.trim();
    if (cleanNotes.length < 3) {
      setFeedback({
        kind: 'err',
        text: tx(
          'Descreva o motivo da justificação com pelo menos 3 carateres.',
          'Please describe the reason with at least 3 characters.'
        ),
      });
      return;
    }

    const dateLabel = formatDateInputToPT(dateInput);
    if (dateLabel.length < 4 || dateLabel.length > 40) {
      setFeedback({
        kind: 'err',
        text: tx('Indique uma data válida para a justificação.', 'Enter a valid date.'),
      });
      return;
    }

    setSubmitting(true);
    try {
      await assertActiveDeviceSession(profile.uid);
      const adminUids = (company.adminUids ?? []).slice(0, 25);
      const ref = await addDoc(collection(db, 'occurrences'), {
        companyId: company.id,
        employeeUid: profile.uid,
        employeeName: profile.fullName,
        type,
        dateLabel,
        notes: cleanNotes.slice(0, 500),
        status: 'PENDENTE',
        adminUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await recordAuditEntry({
        companyId: company.id,
        actorUid: profile.uid,
        actorRole: profile.role,
        actorName: profile.fullName,
        actorUsername: profile.username,
        action: 'JUSTIFICACAO_SUBMETIDA',
        targetCollection: 'occurrences',
        targetId: ref.id,
        summary:
          `Justificação (${formatOccurrenceTypeLabel(type, 'pt')}) para ${dateLabel} submetida por ${profile.fullName}.`.slice(
            0,
            295
          ),
        adminUids,
      }).catch(() => undefined);

      setNotes('');
      setFeedback({
        kind: 'ok',
        text: tx(
          'Justificação submetida com sucesso para análise do administrador da empresa.',
          'Justification submitted successfully for company administrator review.'
        ),
      });
      await loadMyOccurrences();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'occurrences');
    } finally {
      setSubmitting(false);
    }
  };

  const employeeDisplayName = effectiveEmployeeName || t('employee.defaultName');

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('justifications.title')}
        subtitle={tx(
          'Submissão e acompanhamento de ausências, atrasos e baixas de {name}.',
          'Submit and track absences, delays, and medical leaves for {name}.',
          { name: employeeDisplayName }
        )}
      />

      {isImpersonating && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs font-medium text-amber-950">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <span>
            {tx(
              'Modo visualização administrativa: consulta apenas em modo só de leitura. O envio de novas justificações só pode ser feito pelo próprio funcionário autenticado.',
              'Administrative view mode: read-only access. New justifications can only be submitted by the authenticated employee.'
            )}
          </span>
        </div>
      )}

      {!isImpersonating && !isPendingAccount && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6"
        >
          <h2 className="text-sm font-bold text-slate-900">{t('justifications.new')}</h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <label htmlFor="just-type" className="text-xs font-semibold text-slate-700">
                {tx('Tipo de ocorrência', 'Occurrence type')}
              </label>
              <select
                id="just-type"
                value={type}
                onChange={(e) => setType(e.target.value as OccurrenceRecord['type'])}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500"
              >
                {typeOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label htmlFor="just-date" className="text-xs font-semibold text-slate-700">
                {tx('Data da ocorrência', 'Occurrence date')}
              </label>
              <input
                id="just-date"
                type="date"
                required
                value={dateInput}
                onChange={(e) => setDateInput(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div>
            <label htmlFor="just-notes" className="text-xs font-semibold text-slate-700">
              {tx('Motivo / observações', 'Reason / notes')}
            </label>
            <textarea
              id="just-notes"
              required
              rows={3}
              minLength={3}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={tx(
                'Ex.: Consulta médica de urgência entre as 09:00 e as 11:00.',
                'e.g. Urgent medical appointment between 09:00 and 11:00.'
              )}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500"
            />
          </div>

          {feedback && (
            <div
              className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
                feedback.kind === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {feedback.kind === 'ok' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !company}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            <span>
              {submitting ? tx('A submeter...', 'Submitting...') : t('justifications.submit')}
            </span>
          </button>
        </form>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-4 sm:px-5">
          <h2 className="text-sm font-bold text-slate-900">
            {tx('Histórico de justificações ({count})', 'Justification history ({count})', {
              count: occurrences.length,
            })}
          </h2>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tx('A carregar justificações...', 'Loading justifications...')}</span>
          </div>
        ) : occurrences.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center sm:p-10">
            <ClipboardCheck className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">{t('justifications.empty')}</p>
            <p className="mt-1 text-xs text-slate-500">
              {tx(
                'Quando enviar uma justificação de falta ou atraso, o estado de aprovação surgirá aqui.',
                'When you submit a justification for an absence or delay, its approval status will appear here.'
              )}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {occurrences.map((occ) => (
              <li
                key={occ.id}
                className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">
                    {formatOccurrenceTypeLabel(occ.type, language)}{' '}
                    <span className="font-mono text-xs font-medium text-slate-500 tabular-nums">
                      · {occ.dateLabel}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">{occ.notes}</p>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center self-start rounded-lg px-2.5 py-1 text-xs font-semibold sm:self-center ${
                    occ.status === 'APROVADA'
                      ? 'bg-emerald-50 text-emerald-700'
                      : occ.status === 'REJEITADA'
                        ? 'bg-rose-50 text-rose-700'
                        : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  {occ.status === 'APROVADA'
                    ? tx('Aprovada', 'Approved')
                    : occ.status === 'REJEITADA'
                      ? tx('Rejeitada', 'Rejected')
                      : tx('Pendente', 'Pending')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
