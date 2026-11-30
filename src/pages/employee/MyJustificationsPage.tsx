import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, Loader2, Lock, Send } from 'lucide-react';
import { addDoc, collection, getDocs, query, serverTimestamp, where } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { recordAuditEntry } from '../../services/audit';
import { isRealMutationAllowed } from '../../services/impersonation';
import { OccurrenceRecord, OperationType } from '../../types/domain';
import { getLisbonDateKey } from '../../utils/geolocation';

const OCCURRENCE_TYPE_OPTIONS: Array<{
  value: OccurrenceRecord['type'];
  label: string;
}> = [
  { value: 'FALTA_JUSTIFICADA', label: 'Falta justificada' },
  { value: 'ATRASO', label: 'Atraso' },
  { value: 'BAIXA_MEDICA', label: 'Baixa médica' },
  { value: 'FERIAS', label: 'Férias / Licença' },
  { value: 'OUTRO', label: 'Outro motivo' },
];

function formatOccurrenceTypeLabel(type: OccurrenceRecord['type']): string {
  return OCCURRENCE_TYPE_OPTIONS.find((item) => item.value === type)?.label ?? type;
}

function formatDateInputToPT(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function MyJustificationsPage() {
  const { profile, company, effectiveEmployeeUid, effectiveEmployeeName, isImpersonating } =
    useAuth();

  const [occurrences, setOccurrences] = useState<OccurrenceRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [type, setType] = useState<OccurrenceRecord['type']>('FALTA_JUSTIFICADA');
  const [dateInput, setDateInput] = useState<string>(() => getLisbonDateKey());
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const isPendingAccount = Boolean(effectiveEmployeeUid?.startsWith('pendente-'));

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

    const mutationCheck = isRealMutationAllowed(isImpersonating);
    if (!mutationCheck.allowed) {
      setFeedback({
        kind: 'err',
        text:
          mutationCheck.reason ??
          'Envio de justificações bloqueado em modo de visualização administrativa.',
      });
      return;
    }

    if (!profile || !company) return;

    const cleanNotes = notes.trim();
    if (cleanNotes.length < 3) {
      setFeedback({
        kind: 'err',
        text: 'Descreva o motivo da justificação com pelo menos 3 carateres.',
      });
      return;
    }

    const dateLabel = formatDateInputToPT(dateInput);
    if (dateLabel.length < 4 || dateLabel.length > 40) {
      setFeedback({
        kind: 'err',
        text: 'Indique uma data válida para a justificação.',
      });
      return;
    }

    setSubmitting(true);
    try {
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
          `Justificação (${formatOccurrenceTypeLabel(type)}) para ${dateLabel} submetida por ${profile.fullName}.`.slice(
            0,
            295
          ),
        adminUids,
      }).catch(() => undefined);

      setNotes('');
      setFeedback({
        kind: 'ok',
        text: 'Justificação submetida com sucesso para análise do administrador da empresa.',
      });
      await loadMyOccurrences();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'occurrences');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Justificações"
        subtitle={`Submissão e acompanhamento de ausências, atrasos e baixas de ${effectiveEmployeeName || 'colaborador'}.`}
      />

      {isImpersonating && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs font-medium text-amber-950">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Modo visualização administrativa: consulta apenas em modo só de leitura. O envio de
            novas justificações só pode ser feito pelo próprio funcionário autenticado.
          </span>
        </div>
      )}

      {!isImpersonating && !isPendingAccount && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6"
        >
          <h2 className="text-sm font-bold text-slate-900">Nova justificação</h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <label htmlFor="just-type" className="text-xs font-semibold text-slate-700">
                Tipo de ocorrência
              </label>
              <select
                id="just-type"
                value={type}
                onChange={(e) => setType(e.target.value as OccurrenceRecord['type'])}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500"
              >
                {OCCURRENCE_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label htmlFor="just-date" className="text-xs font-semibold text-slate-700">
                Data da ocorrência
              </label>
              <input
                id="just-date"
                type="date"
                required
                value={dateInput}
                onChange={(e) => setDateInput(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div>
            <label htmlFor="just-notes" className="text-xs font-semibold text-slate-700">
              Motivo / observações
            </label>
            <textarea
              id="just-notes"
              required
              rows={3}
              minLength={3}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Consulta médica de urgência entre as 09:00 e as 11:00."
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
            <span>{submitting ? 'A submeter...' : 'Submeter justificação'}</span>
          </button>
        </form>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-4 sm:px-5">
          <h2 className="text-sm font-bold text-slate-900">
            Histórico de justificações ({occurrences.length})
          </h2>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>A carregar justificações...</span>
          </div>
        ) : occurrences.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center sm:p-10">
            <ClipboardCheck className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              Sem justificações registadas
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Quando enviar uma justificação de falta ou atraso, o estado de aprovação surgirá aqui.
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
                    {formatOccurrenceTypeLabel(occ.type)}{' '}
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
                    ? 'Aprovada'
                    : occ.status === 'REJEITADA'
                      ? 'Rejeitada'
                      : 'Pendente'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
