import { useCallback, useEffect, useState } from 'react';
import { Loader2, PenTool } from 'lucide-react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { OperationType, SignatureRecord } from '../../types/domain';

export function MySignaturesPage() {
  const { profile } = useAuth();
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

  return (
    <div>
      <PageHeader
        title="Assinaturas"
        subtitle="Espelhos mensais preparados para assinatura do colaborador e do responsável da empresa."
      />

      <div className="rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>A carregar assinaturas...</span>
          </div>
        ) : signatures.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <PenTool className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              Sem espelhos a aguardar assinatura
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              O fluxo de assinatura digital definitiva será ativado na etapa seguinte, após o fecho
              dos espelhos mensais.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {signatures.map((sig) => (
              <div key={sig.id} className="flex items-center justify-between px-5 py-4">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Espelho {sig.periodLabel}
                  </p>
                  <p className="text-xs text-slate-500">
                    Colaborador: {sig.employeeSigned ? 'Assinado' : 'Pendente'} · Empresa:{' '}
                    {sig.employerSigned ? 'Assinado' : 'Pendente'}
                  </p>
                </div>
                <span className="text-xs font-semibold text-indigo-700">{sig.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
