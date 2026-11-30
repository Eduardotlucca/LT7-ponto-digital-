import { useCallback, useEffect, useState } from 'react';
import { Loader2, PenTool } from 'lucide-react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { OperationType, SignatureRecord } from '../../types/domain';

export function SignaturesPage() {
  const { profile } = useAuth();
  const { tx } = useLanguage();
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

  const formatStatusLabel = (status: SignatureRecord['status']) => {
    switch (status) {
      case 'AGUARDA_FUNCIONARIO':
        return tx('AGUARDA FUNCIONÁRIO', 'AWAITING EMPLOYEE');
      case 'AGUARDA_EMPRESA':
        return tx('AGUARDA EMPRESA', 'AWAITING EMPLOYER');
      case 'CONCLUIDA':
        return tx('CONCLUÍDA', 'COMPLETED');
      default:
        return status;
    }
  };

  return (
    <div>
      <PageHeader
        title={tx('Assinaturas', 'Signatures')}
        subtitle={tx(
          'Fluxo preparado para dupla validação digital: assinatura do funcionário e do responsável da empresa.',
          'Workflow ready for dual digital validation: employee and company representative signatures.'
        )}
      />

      <div className="rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>
              {tx('A carregar registos de assinaturas...', 'Loading signature records...')}
            </span>
          </div>
        ) : signatures.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center">
            <PenTool className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              {tx('Estrutura de assinaturas preparada', 'Signatures structure ready')}
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              {tx(
                'A coleção signatures e as regras de validação dupla (colaborador e entidade patronal) já se encontram ativas para o módulo de assinatura.',
                'The signatures collection and dual-validation rules (employee and employer) are already active for the signature module.'
              )}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3">{tx('Funcionário', 'Employee')}</th>
                  <th className="px-5 py-3">{tx('Período', 'Period')}</th>
                  <th className="px-5 py-3">
                    {tx('Assinatura funcionário', 'Employee signature')}
                  </th>
                  <th className="px-5 py-3">{tx('Assinatura empresa', 'Employer signature')}</th>
                  <th className="px-5 py-3">{tx('Estado', 'Status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {signatures.map((sig) => (
                  <tr key={sig.id}>
                    <td className="px-5 py-3.5 font-semibold text-slate-900">{sig.employeeName}</td>
                    <td className="px-5 py-3.5 text-slate-600">{sig.periodLabel}</td>
                    <td className="px-5 py-3.5 text-xs">
                      {sig.employeeSigned ? tx('Assinado', 'Signed') : tx('Pendente', 'Pending')}
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      {sig.employerSigned ? tx('Assinado', 'Signed') : tx('Pendente', 'Pending')}
                    </td>
                    <td className="px-5 py-3.5 text-xs font-semibold text-indigo-700">
                      {formatStatusLabel(sig.status)}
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
