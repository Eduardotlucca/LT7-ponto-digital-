import { useCallback, useEffect, useState } from 'react';
import { Loader2, PenTool } from 'lucide-react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { OperationType, SignatureRecord } from '../../types/domain';

export function MySignaturesPage() {
  const { profile } = useAuth();
  const { tx } = useLanguage();
  const [signatures, setSignatures] = useState<SignatureRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadSignatures = useCallback(async () => {
    if (!profile?.uid) return;
    setLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'signatures'), where('employeeUid', '==', profile.uid))
      );
      setSignatures(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as SignatureRecord));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'signatures');
    } finally {
      setLoading(false);
    }
  }, [profile?.uid]);

  useEffect(() => {
    void loadSignatures();
  }, [loadSignatures]);

  const formatSignatureStatus = (status: SignatureRecord['status']) => {
    if (status === 'CONCLUIDA') return tx('Concluída', 'Completed');
    if (status === 'AGUARDA_FUNCIONARIO') return tx('Aguarda colaborador', 'Awaiting employee');
    if (status === 'AGUARDA_EMPRESA') return tx('Aguarda empresa', 'Awaiting employer');
    return status;
  };

  return (
    <div>
      <PageHeader
        title={tx('Assinaturas', 'Signatures')}
        subtitle={tx(
          'Espelhos mensais preparados para assinatura do colaborador e do responsável da empresa.',
          'Monthly timesheets prepared for employee and company manager signature.'
        )}
      />

      <div className="rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tx('A carregar assinaturas...', 'Loading signatures...')}</span>
          </div>
        ) : signatures.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <PenTool className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              {tx('Sem espelhos a aguardar assinatura', 'No timesheets awaiting signature')}
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              {tx(
                'O fluxo de assinatura digital definitiva será ativado na etapa seguinte, após o fecho dos espelhos mensais.',
                'The final digital signature workflow will be activated in the next step after monthly timesheets are closed.'
              )}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {signatures.map((sig) => (
              <div key={sig.id} className="flex items-center justify-between px-5 py-4">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {tx('Espelho {{period}}', 'Timesheet {{period}}', { period: sig.periodLabel })}
                  </p>
                  <p className="text-xs text-slate-500">
                    {tx('Colaborador', 'Employee')}:{' '}
                    {sig.employeeSigned ? tx('Assinado', 'Signed') : tx('Pendente', 'Pending')} ·{' '}
                    {tx('Empresa', 'Company')}:{' '}
                    {sig.employerSigned ? tx('Assinado', 'Signed') : tx('Pendente', 'Pending')}
                  </p>
                </div>
                <span className="text-xs font-semibold text-indigo-700">
                  {formatSignatureStatus(sig.status)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
