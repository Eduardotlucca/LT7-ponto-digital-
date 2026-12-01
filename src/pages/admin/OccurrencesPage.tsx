import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Loader2, X } from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { recordAuditEntry } from '../../services/audit';
import { assertActiveDeviceSession } from '../../services/sessionGuard';
import { OccurrenceRecord, OperationType } from '../../types/domain';

export function OccurrencesPage() {
  const { profile } = useAuth();
  const { tx } = useLanguage();
  const [occurrences, setOccurrences] = useState<OccurrenceRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadOccurrences = useCallback(async () => {
    if (!profile?.companyId || !profile.uid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const scopeConstraint =
        profile.role === 'SUPERADMIN'
          ? where('companyId', '==', profile.companyId)
          : where('adminUids', 'array-contains', profile.uid);
      const snap = await getDocs(query(collection(db, 'occurrences'), scopeConstraint));
      setOccurrences(
        snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as OccurrenceRecord)
          .filter((item) => item.companyId === profile.companyId)
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'occurrences');
    } finally {
      setLoading(false);
    }
  }, [profile?.companyId, profile?.role, profile?.uid]);

  useEffect(() => {
    void loadOccurrences();
  }, [loadOccurrences]);

  const handleDecision = async (occ: OccurrenceRecord, nextStatus: 'APROVADA' | 'REJEITADA') => {
    if (!profile?.companyId) return;
    try {
      await assertActiveDeviceSession(profile.uid);
      await updateDoc(doc(db, 'occurrences', occ.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await recordAuditEntry({
        companyId: profile.companyId,
        actorUid: profile.uid,
        actorRole: profile.role,
        action: `OCORRENCIA_${nextStatus}`,
        targetCollection: 'occurrences',
        targetId: occ.id,
        summary: `Ocorrência de ${occ.employeeName} (${occ.dateLabel}) marcada como ${nextStatus}.`,
        adminUids: occ.adminUids,
      });
      await loadOccurrences();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `occurrences/${occ.id}`);
    }
  };

  const formatTypeLabel = (type: OccurrenceRecord['type']) => {
    switch (type) {
      case 'ATRASO':
        return tx('Atraso', 'Late arrival');
      case 'FALTA_JUSTIFICADA':
        return tx('Falta justificada', 'Justified absence');
      case 'FERIAS':
        return tx('Férias', 'Vacation');
      case 'BAIXA_MEDICA':
        return tx('Baixa médica', 'Sick leave');
      case 'OUTRO':
        return tx('Outro', 'Other');
      default:
        return type;
    }
  };

  const formatStatusLabel = (status: OccurrenceRecord['status']) => {
    switch (status) {
      case 'PENDENTE':
        return tx('PENDENTE', 'PENDING');
      case 'APROVADA':
        return tx('APROVADA', 'APPROVED');
      case 'REJEITADA':
        return tx('REJEITADA', 'REJECTED');
      default:
        return status;
    }
  };

  return (
    <div>
      <PageHeader
        title={tx('Ocorrências', 'Occurrences')}
        subtitle={tx(
          'Gestão de faltas, férias, atrasos e justificações submetidas na empresa.',
          'Manage absences, leave, delays, and justifications submitted across the company.'
        )}
      />

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tx('A carregar ocorrências...', 'Loading occurrences...')}</span>
          </div>
        ) : occurrences.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <AlertTriangle className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              {tx('Sem ocorrências registadas', 'No occurrences recorded')}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {tx(
                'Pedidos de férias, ausências e justificações dos colaboradores surgirão aqui.',
                'Employee leave requests, absences, and justifications will appear here.'
              )}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">{tx('Funcionário', 'Employee')}</th>
                  <th className="px-5 py-3">{tx('Tipo', 'Type')}</th>
                  <th className="px-5 py-3">{tx('Data', 'Date')}</th>
                  <th className="px-5 py-3">
                    {tx('Justificação / Motivo', 'Justification / Reason')}
                  </th>
                  <th className="px-5 py-3">{tx('Estado', 'Status')}</th>
                  <th className="px-5 py-3 text-right">{tx('Decisão', 'Decision')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {occurrences.map((occ) => (
                  <tr key={occ.id}>
                    <td className="px-5 py-3.5 font-semibold text-slate-900">{occ.employeeName}</td>
                    <td className="px-5 py-3.5 text-slate-700">{formatTypeLabel(occ.type)}</td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600 tabular-nums">
                      {occ.dateLabel}
                    </td>
                    <td className="max-w-xs px-5 py-3.5 text-xs text-slate-600">
                      {occ.notes || '—'}
                    </td>
                    <td className="px-5 py-3.5 text-xs font-semibold text-slate-700">
                      {formatStatusLabel(occ.status)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {occ.status === 'PENDENTE' ? (
                        <div className="inline-flex gap-2">
                          <button
                            type="button"
                            onClick={() => void handleDecision(occ, 'APROVADA')}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>{tx('Aprovar', 'Approve')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDecision(occ, 'REJEITADA')}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>{tx('Rejeitar', 'Reject')}</span>
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">
                          {tx('Concluída', 'Completed')}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
