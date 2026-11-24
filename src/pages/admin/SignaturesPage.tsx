import { useCallback, useEffect, useState } from 'react';
import { Loader2, PenTool } from 'lucide-react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { OperationType, SignatureRecord } from '../../types/domain';

export function SignaturesPage() {
  const { profile } = useAuth();
  const [signatures, setSignatures] = useState<SignatureRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadSignatures = useCallback(async () => {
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
      const snap = await getDocs(query(collection(db, 'signatures'), scopeConstraint));
      setSignatures(
        snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as SignatureRecord)
          .filter((item) => item.companyId === profile.companyId)
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'signatures');
    } finally {
      setLoading(false);
    }
  }, [profile?.companyId, profile?.role, profile?.uid]);

  useEffect(() => {
    void loadSignatures();
  }, [loadSignatures]);

  return (
    <div>
      <PageHeader
        title="Assinaturas"
        subtitle="Fluxo preparado para dupla validação digital: assinatura do funcionário e do responsável da empresa."
      />

      <div className="rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>A carregar registos de assinaturas...</span>
          </div>
        ) : signatures.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <PenTool className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              Estrutura de assinaturas preparada
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              A coleção <code className="font-mono">signatures</code> e as regras de validação dupla
              (colaborador e entidade patronal) já se encontram ativas para o módulo de assinatura.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">Funcionário</th>
                  <th className="px-5 py-3">Período</th>
                  <th className="px-5 py-3">Funcionário</th>
                  <th className="px-5 py-3">Empresa</th>
                  <th className="px-5 py-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {signatures.map((sig) => (
                  <tr key={sig.id}>
                    <td className="px-5 py-3.5 font-semibold text-slate-900">{sig.employeeName}</td>
                    <td className="px-5 py-3.5 text-slate-600">{sig.periodLabel}</td>
                    <td className="px-5 py-3.5 text-xs">
                      {sig.employeeSigned ? 'Assinado' : 'Pendente'}
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      {sig.employerSigned ? 'Assinado' : 'Pendente'}
                    </td>
                    <td className="px-5 py-3.5 text-xs font-semibold text-indigo-700">
                      {sig.status}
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
