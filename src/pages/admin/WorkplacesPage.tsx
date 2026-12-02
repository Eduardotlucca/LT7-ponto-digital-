import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Crosshair, HardHat, Loader2, Pencil, Plus, Users, X } from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { recordAuditEntry } from '../../services/audit';
import { assertActiveDeviceSession } from '../../services/sessionGuard';
import {
  EmployeeRecord,
  OperationType,
  WorkplaceRecord,
  getEmployeeAssignedWorkplaceIds,
} from '../../types/domain';
import { formatCoordinatesPT } from '../../utils/formatters';
import { captureCurrentGpsPosition } from '../../utils/geolocation';

interface WorkplaceFormState {
  name: string;
  address: string;
  postalCode: string;
  city: string;
  latitude: string;
  longitude: string;
  radiusMeters: string;
  active: boolean;
}

const EMPTY_FORM: WorkplaceFormState = {
  name: '',
  address: '',
  postalCode: '',
  city: '',
  latitude: '',
  longitude: '',
  radiusMeters: '150',
  active: true,
};

export function WorkplacesPage() {
  const { profile, company, refreshSession, isModuleEnabled } = useAuth();
  const { tx } = useLanguage();
  const canReadEmployees =
    isModuleEnabled('admin_employees') || isModuleEnabled('admin_workplaces');
  const canSyncWorkplaces =
    isModuleEnabled('admin_workplaces') || isModuleEnabled('admin_settings');
  const [workplaces, setWorkplaces] = useState<WorkplaceRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingWorkplace, setEditingWorkplace] = useState<WorkplaceRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [capturingGps, setCapturingGps] = useState(false);
  const [gpsFeedback, setGpsFeedback] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState<WorkplaceFormState>(EMPTY_FORM);

  // Modal de atribuição direta de funcionários à obra
  const [assignTarget, setAssignTarget] = useState<WorkplaceRecord | null>(null);
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);
  const [savingAssign, setSavingAssign] = useState(false);
  const [assignFeedback, setAssignFeedback] = useState<string | null>(null);

  const syncCompanyWorkplaceIds = useCallback(
    async (ids: string[]) => {
      if (!profile?.companyId || !canSyncWorkplaces) return;
      const normalized = Array.from(new Set(ids)).slice(0, 50);
      const current = Array.from(new Set(company?.workplaceIds ?? []));
      const sameLength = normalized.length === current.length;
      const sameItems = sameLength && normalized.every((id) => current.includes(id));
      if (sameItems) return;

      try {
        await assertActiveDeviceSession(profile.uid);
        await updateDoc(doc(db, 'companies', profile.companyId), {
          workplaceIds: normalized,
          updatedAt: serverTimestamp(),
        });
        await refreshSession();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `companies/${profile.companyId}`);
      }
    },
    [canSyncWorkplaces, company?.workplaceIds, profile?.companyId, profile?.uid, refreshSession]
  );

  const loadWorkplaces = useCallback(async () => {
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

      const [wpSnap, empSnap] = await Promise.all([
        getDocs(query(collection(db, 'workplaces'), scopeConstraint)),
        canReadEmployees
          ? getDocs(query(collection(db, 'employees'), scopeConstraint))
          : Promise.resolve(null),
      ]);

      const list = wpSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as WorkplaceRecord)
        .filter((item) => item.companyId === profile.companyId);
      list.sort((a, b) => a.name.localeCompare(b.name, 'pt-PT'));
      setWorkplaces(list);

      const empList = empSnap
        ? empSnap.docs
            .map((d) => ({ id: d.id, ...d.data() }) as EmployeeRecord)
            .filter((item) => item.companyId === profile.companyId)
        : [];
      empList.sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-PT'));
      setEmployees(empList);

      await syncCompanyWorkplaceIds(list.map((w) => w.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'workplaces');
    } finally {
      setLoading(false);
    }
  }, [canReadEmployees, profile?.companyId, profile?.role, profile?.uid, syncCompanyWorkplaceIds]);

  useEffect(() => {
    void loadWorkplaces();
  }, [loadWorkplaces]);

  const openCreateModal = () => {
    setEditingWorkplace(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setGpsFeedback(null);
    setModalOpen(true);
  };

  const openEditModal = (w: WorkplaceRecord) => {
    setEditingWorkplace(w);
    setForm({
      name: w.name,
      address: w.address ?? '',
      postalCode: w.postalCode ?? '',
      city: w.city ?? '',
      latitude: typeof w.latitude === 'number' ? String(w.latitude) : '',
      longitude: typeof w.longitude === 'number' ? String(w.longitude) : '',
      radiusMeters: String(w.radiusMeters),
      active: w.active,
    });
    setFormError(null);
    setGpsFeedback(null);
    setModalOpen(true);
  };

  const openAssignModal = (w: WorkplaceRecord) => {
    setAssignTarget(w);
    setSelectedEmpIds(
      employees.filter((e) => getEmployeeAssignedWorkplaceIds(e).includes(w.id)).map((e) => e.id)
    );
    setAssignFeedback(null);
  };

  const toggleEmployeeSelection = (empId: string) => {
    setSelectedEmpIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId]
    );
  };

  const handleSaveAssignments = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.companyId || !company || !assignTarget) return;

    setSavingAssign(true);
    setAssignFeedback(null);
    try {
      await assertActiveDeviceSession(profile.uid);
      const selectedSet = new Set(selectedEmpIds);
      const changedEmployees: {
        emp: EmployeeRecord;
        nextWorkplaceIds: string[];
        nextPrimaryWorkplaceId: string | null;
      }[] = [];

      for (const emp of employees) {
        const currentIds = getEmployeeAssignedWorkplaceIds(emp);
        const wasInThisObra = currentIds.includes(assignTarget.id);
        const willBeInThisObra = selectedSet.has(emp.id);

        if (!wasInThisObra && willBeInThisObra) {
          const nextIds = Array.from(new Set([...currentIds, assignTarget.id])).slice(0, 50);
          changedEmployees.push({
            emp,
            nextWorkplaceIds: nextIds,
            nextPrimaryWorkplaceId: nextIds[0] ?? null,
          });
        } else if (wasInThisObra && !willBeInThisObra) {
          const nextIds = currentIds.filter((id) => id !== assignTarget.id);
          changedEmployees.push({
            emp,
            nextWorkplaceIds: nextIds,
            nextPrimaryWorkplaceId: nextIds[0] ?? null,
          });
        }
      }

      await Promise.all(
        changedEmployees.map(({ emp, nextWorkplaceIds, nextPrimaryWorkplaceId }) =>
          updateDoc(doc(db, 'employees', emp.id), {
            workplaceId: nextPrimaryWorkplaceId,
            workplaceIds: nextWorkplaceIds,
            updatedAt: serverTimestamp(),
          })
        )
      );

      if (changedEmployees.length > 0) {
        const adminUids =
          profile.role === 'ADMINISTRADOR' && !company.adminUids.includes(profile.uid)
            ? [...company.adminUids, profile.uid].slice(0, 25)
            : company.adminUids.slice(0, 25);

        await recordAuditEntry({
          companyId: profile.companyId,
          actorUid: profile.uid,
          actorRole: profile.role,
          actorName: profile.fullName,
          actorUsername: profile.username,
          action: 'EQUIPA_OBRA_ATUALIZADA',
          targetCollection: 'workplaces',
          targetId: assignTarget.id,
          summary:
            `Equipa da obra "${assignTarget.name}" atualizada (${selectedSet.size} funcionário(s) associado(s)).`.slice(
              0,
              290
            ),
          adminUids,
        });
      }

      setAssignFeedback(
        tx(
          'Equipa da obra "{{name}}" guardada ({{count}} funcionário(s) fixo(s); os restantes permanecem na respetiva obra ou sem obra fixa).',
          'Site team "{{name}}" saved ({{count}} fixed employee(s); remaining employees stay on their respective site or unassigned).',
          { name: assignTarget.name, count: selectedSet.size }
        )
      );
      setAssignTarget(null);
      await loadWorkplaces();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'employees');
    } finally {
      setSavingAssign(false);
    }
  };

  const handleCaptureCurrentCoordinates = async () => {
    setFormError(null);
    setGpsFeedback(null);
    setCapturingGps(true);
    try {
      const pos = await captureCurrentGpsPosition();
      setForm((prev) => ({
        ...prev,
        latitude: pos.latitude.toFixed(6),
        longitude: pos.longitude.toFixed(6),
      }));
      setGpsFeedback(
        tx(
          'Coordenadas capturadas com precisão de ±{{accuracy}} m.',
          'Coordinates captured with ±{{accuracy}} m accuracy.',
          { accuracy: pos.accuracyMeters }
        )
      );
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : tx(
              'Não foi possível capturar a localização atual.',
              'Could not capture the current location.'
            )
      );
    } finally {
      setCapturingGps(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.companyId || !company) return;
    setFormError(null);

    const nameTrim = form.name.trim();
    if (nameTrim.length < 2) {
      setFormError(
        tx(
          'Indique o nome da obra ou local (mínimo 2 caracteres).',
          'Enter the site or workplace name (minimum 2 characters).'
        )
      );
      return;
    }

    const latRaw = form.latitude.trim();
    const lngRaw = form.longitude.trim();
    const hasLat = latRaw.length > 0;
    const hasLng = lngRaw.length > 0;

    if (hasLat !== hasLng) {
      setFormError(
        tx(
          'Indique tanto a latitude como a longitude ou deixe ambas em branco.',
          'Enter both latitude and longitude or leave both blank.'
        )
      );
      return;
    }

    let latitude: number | null = null;
    let longitude: number | null = null;
    if (hasLat && hasLng) {
      const parsedLat = Number(latRaw.replace(',', '.'));
      const parsedLng = Number(lngRaw.replace(',', '.'));
      if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
        setFormError(
          tx(
            'A latitude deve estar entre -90 e 90 graus.',
            'Latitude must be between -90 and 90 degrees.'
          )
        );
        return;
      }
      if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
        setFormError(
          tx(
            'A longitude deve estar entre -180 e 180 graus.',
            'Longitude must be between -180 and 180 degrees.'
          )
        );
        return;
      }
      latitude = Number(parsedLat.toFixed(6));
      longitude = Number(parsedLng.toFixed(6));
    }

    const radiusRaw = form.radiusMeters.trim();
    const radius = radiusRaw === '' ? 150 : Number(radiusRaw);
    if (!Number.isFinite(radius) || radius < 10 || radius > 5000) {
      setFormError(
        tx(
          'Se preenchido, o raio de tolerância GPS deve estar entre 10 m e 5000 m.',
          'When filled, the GPS tolerance radius must be between 10 m and 5000 m.'
        )
      );
      return;
    }

    setSubmitting(true);
    try {
      await assertActiveDeviceSession(profile.uid);
      const adminUids =
        profile.role === 'ADMINISTRADOR' && !company.adminUids.includes(profile.uid)
          ? [...company.adminUids, profile.uid].slice(0, 25)
          : company.adminUids.slice(0, 25);

      const addressTrim = form.address.trim();
      const postalTrim = form.postalCode.trim();
      const cityTrim = form.city.trim();

      if (editingWorkplace) {
        await updateDoc(doc(db, 'workplaces', editingWorkplace.id), {
          name: nameTrim,
          address: addressTrim,
          postalCode: postalTrim,
          city: cityTrim,
          latitude,
          longitude,
          radiusMeters: Math.round(radius),
          active: form.active,
          adminUids,
          updatedAt: serverTimestamp(),
        });

        await recordAuditEntry({
          companyId: profile.companyId,
          actorUid: profile.uid,
          actorRole: profile.role,
          action: 'LOCAL_TRABALHO_ATUALIZADO',
          targetCollection: 'workplaces',
          targetId: editingWorkplace.id,
          summary:
            `Obra/local ${nameTrim} atualizado (raio ${Math.round(radius)} m, GPS ${formatCoordinatesPT(latitude, longitude)}).`.slice(
              0,
              290
            ),
          adminUids,
        });
      } else {
        const ref = doc(collection(db, 'workplaces'));
        await setDoc(ref, {
          companyId: profile.companyId,
          name: nameTrim,
          address: addressTrim,
          postalCode: postalTrim,
          city: cityTrim,
          latitude,
          longitude,
          radiusMeters: Math.round(radius),
          active: form.active,
          adminUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await syncCompanyWorkplaceIds([...workplaces.map((w) => w.id), ref.id]);

        await recordAuditEntry({
          companyId: profile.companyId,
          actorUid: profile.uid,
          actorRole: profile.role,
          action: 'LOCAL_TRABALHO_CRIADO',
          targetCollection: 'workplaces',
          targetId: ref.id,
          summary:
            `Obra/local ${nameTrim}${cityTrim ? ` (${cityTrim})` : ''} registada com raio GPS de ${Math.round(radius)} m.`.slice(
              0,
              290
            ),
          adminUids,
        });
      }

      setModalOpen(false);
      setEditingWorkplace(null);
      setForm(EMPTY_FORM);
      await loadWorkplaces();
    } catch (err) {
      handleFirestoreError(
        err,
        editingWorkplace ? OperationType.UPDATE : OperationType.CREATE,
        editingWorkplace ? `workplaces/${editingWorkplace.id}` : 'workplaces'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const unassignedCount = employees.filter((e) => !e.workplaceId).length;
  const assignedCount = employees.length - unassignedCount;
  const workplaceMap = new Map(workplaces.map((w) => [w.id, w]));

  return (
    <div className="space-y-5">
      <PageHeader
        title={tx('Obras e locais de trabalho', 'Sites and workplaces')}
        subtitle={tx(
          'Registe obras e estabelecimentos com perímetro GPS e atribua funcionários a cada obra ou deixe-os sem obra fixa.',
          'Register construction sites and establishments with GPS perimeter and assign employees to each site or leave them unassigned.'
        )}
        actions={
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            <span>{tx('Nova obra / local', 'New site / workplace')}</span>
          </button>
        }
      />

      {!loading && employees.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-4">
            <span>
              <strong className="text-slate-900 tabular-nums">{assignedCount}</strong>{' '}
              {tx('funcionário(s) em obra fixa', 'employee(s) on a fixed site')}
            </span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span>
              <strong className="text-indigo-700 tabular-nums">{unassignedCount}</strong>{' '}
              {tx(
                'sem obra fixa (autorizados em qualquer obra ativa)',
                'without fixed site (authorized at any active site)'
              )}
            </span>
          </div>
          <span className="text-[11px] text-slate-500">
            {tx(
              'Clique em "Atribuir equipa" numa obra para gerir a equipa fixa.',
              'Click "Assign team" on a site to manage the fixed team.'
            )}
          </span>
        </div>
      )}

      {assignFeedback && (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{assignFeedback}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          <span>{tx('A carregar obras e locais...', 'Loading sites and workplaces...')}</span>
        </div>
      ) : workplaces.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <HardHat className="h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-700">
            {tx('Sem obras ou locais registados', 'No sites or workplaces registered')}
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-500">
            {tx(
              'Adicione as obras ou frentes de trabalho indicando apenas o nome (morada e coordenadas GPS são opcionais).',
              'Add sites or workfronts by providing just the name (address and GPS coordinates are optional).'
            )}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {workplaces.map((w) => {
            const hasCoords = typeof w.latitude === 'number' && typeof w.longitude === 'number';
            const assignedToThis = employees.filter((e) => e.workplaceId === w.id);
            return (
              <div
                key={w.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-slate-900">{w.name}</h2>
                    <span
                      className={`text-xs font-semibold ${
                        w.active ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {w.active ? tx('Ativa', 'Active') : tx('Inativa', 'Inactive')}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-slate-600">
                    {w.address || tx('Morada não indicada', 'Address not specified')}
                  </p>
                  {(w.postalCode || w.city) && (
                    <p className="text-xs text-slate-500">
                      {w.postalCode ? `${w.postalCode}` : ''}
                      {w.postalCode && w.city ? ' · ' : ''}
                      {w.city ?? ''}
                    </p>
                  )}

                  <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2 text-xs">
                    <p className="font-semibold text-slate-700 tabular-nums">
                      {tx(
                        'Equipa fixa: {{count}} funcionário(s)',
                        'Fixed team: {{count}} employee(s)',
                        {
                          count: assignedToThis.length,
                        }
                      )}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">
                      {assignedToThis.length === 0
                        ? tx('Sem funcionários fixos atribuídos', 'No fixed employees assigned')
                        : assignedToThis
                            .slice(0, 3)
                            .map((e) => e.fullName)
                            .join(', ') +
                          (assignedToThis.length > 3 ? ` +${assignedToThis.length - 3}` : '')}
                    </p>
                  </div>
                </div>

                <div className="mt-4 border-t border-slate-100 pt-3">
                  <p className="font-mono text-xs text-slate-700 tabular-nums">
                    {tx('Raio autorizado: {{radius}} m', 'Authorized radius: {{radius}} m', {
                      radius: w.radiusMeters,
                    })}
                  </p>
                  <p
                    className={`mt-1 font-mono text-xs tabular-nums ${
                      hasCoords ? 'text-slate-600' : 'text-amber-700'
                    }`}
                  >
                    {hasCoords
                      ? `GPS: ${formatCoordinatesPT(w.latitude, w.longitude)}`
                      : tx('Sem coordenadas GPS configuradas', 'No GPS coordinates configured')}
                  </p>
                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => openAssignModal(w)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      <Users className="h-3.5 w-3.5" />
                      <span>{tx('Atribuir equipa', 'Assign team')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(w)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>{tx('Editar', 'Edit')}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Criar / Editar Obra */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe-modal shadow-xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {editingWorkplace
                    ? tx('Editar obra / local', 'Edit site / workplace')
                    : tx('Nova obra / local', 'New site / workplace')}
                </h2>
                <p className="text-xs text-slate-500">
                  {tx(
                    'Apenas o nome da obra é obrigatório; os restantes campos são opcionais.',
                    'Only the site name is required; remaining fields are optional.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label={tx('Fechar', 'Close')}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                {formError}
              </div>
            )}

            {gpsFeedback && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                {gpsFeedback}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Nome da obra / local', 'Site / workplace name')}{' '}
                  <span className="text-rose-600">*</span>
                </label>
                <input
                  required
                  minLength={2}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder={tx('Obra Parque das Nações', 'Parque das Nações Site')}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Morada', 'Address')}{' '}
                  <span className="font-normal text-slate-400">
                    {tx('(opcional)', '(optional)')}
                  </span>
                </label>
                <input
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Av. da República, 45"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    {tx('Código postal', 'Postal code')}{' '}
                    <span className="font-normal text-slate-400">
                      {tx('(opcional)', '(optional)')}
                    </span>
                  </label>
                  <input
                    value={form.postalCode}
                    onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                    placeholder="1050-187"
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    {tx('Localidade', 'City')}{' '}
                    <span className="font-normal text-slate-400">
                      {tx('(opcional)', '(optional)')}
                    </span>
                  </label>
                  <input
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    placeholder={tx('Lisboa', 'Lisbon')}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-bold text-slate-800">
                      {tx('Coordenadas GPS do perímetro', 'Perimeter GPS coordinates')}{' '}
                      <span className="font-normal text-slate-400">
                        {tx('(opcional)', '(optional)')}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {tx(
                        'Opcional para obras sem perímetro fixo; necessário se pretender geofence GPS.',
                        'Optional for sites without fixed perimeter; required for GPS geofencing.'
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={capturingGps}
                    onClick={() => void handleCaptureCurrentCoordinates()}
                    className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
                  >
                    {capturingGps ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Crosshair className="h-3.5 w-3.5 text-indigo-600" />
                    )}
                    <span>
                      {capturingGps
                        ? tx('A obter GPS...', 'Getting GPS...')
                        : tx('Capturar coordenadas atuais', 'Capture current coordinates')}
                    </span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-700">
                      {tx('Latitude', 'Latitude')}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={form.latitude}
                      onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                      placeholder="38.736946"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700">
                      {tx('Longitude', 'Longitude')}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={form.longitude}
                      onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                      placeholder="-9.142685"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Raio de tolerância GPS (metros)', 'GPS tolerance radius (meters)')}{' '}
                  <span className="font-normal text-slate-400">
                    {tx('(opcional · predefinição 150 m)', '(optional · default 150 m)')}
                  </span>
                </label>
                <input
                  type="number"
                  min={10}
                  max={5000}
                  value={form.radiusMeters}
                  onChange={(e) => setForm({ ...form, radiusMeters: e.target.value })}
                  placeholder="150"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-indigo-500"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  {tx(
                    'Se deixar em branco será assumido 150 m (intervalo permitido: 10 m a 5000 m).',
                    'If left blank, 150 m will be used (allowed range: 10 m to 5000 m).'
                  )}
                </p>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 px-3.5 py-2.5">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) => setForm({ ...form, active: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                <span className="text-xs font-semibold text-slate-800">
                  {tx(
                    'Obra / local ativo para autorização de marcações',
                    'Active site / workplace for clock-in authorization'
                  )}
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600"
                >
                  {tx('Cancelar', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {submitting
                    ? tx('A guardar...', 'Saving...')
                    : editingWorkplace
                      ? tx('Atualizar obra', 'Update site')
                      : tx('Guardar obra', 'Save site')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Atribuir Funcionários à Obra */}
      {assignTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe-modal shadow-xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {tx('Atribuir equipa · {{name}}', 'Assign team · {{name}}', {
                    name: assignTarget.name,
                  })}
                </h2>
                <p className="text-xs text-slate-500">
                  {tx(
                    'Marque os funcionários fixos nesta obra. Se desmarcar um funcionário desta obra, ele passa a ficar "Sem obra fixa".',
                    'Check fixed employees on this site. Unchecking an employee sets them to "No fixed site".'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssignTarget(null)}
                aria-label={tx('Fechar', 'Close')}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAssignments} className="mt-4 space-y-3">
              {employees.length === 0 ? (
                <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                  {tx(
                    'Ainda não existem funcionários registados nesta empresa. Registe colaboradores no menu Funcionários.',
                    'No employees registered in this company yet. Register employees under the Employees menu.'
                  )}
                </p>
              ) : (
                <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                  {employees.map((emp) => {
                    const checked = selectedEmpIds.includes(emp.id);
                    const otherWorkplace =
                      emp.workplaceId && emp.workplaceId !== assignTarget.id
                        ? workplaceMap.get(emp.workplaceId)
                        : null;
                    return (
                      <label
                        key={emp.id}
                        className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleEmployeeSelection(emp.id)}
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900">
                              {emp.fullName}
                            </p>
                            <p className="truncate text-xs text-slate-500">
                              {emp.jobTitle || tx('Colaborador', 'Employee')} ·{' '}
                              {emp.department || tx('Geral', 'General')}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 text-[11px] font-medium text-slate-500">
                          {checked
                            ? tx('Fixo nesta obra', 'Fixed on this site')
                            : otherWorkplace
                              ? tx('Noutra obra: {{name}}', 'On another site: {{name}}', {
                                  name: otherWorkplace.name,
                                })
                              : tx('Sem obra fixa', 'No fixed site')}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAssignTarget(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600"
                >
                  {tx('Cancelar', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingAssign || employees.length === 0}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {savingAssign && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{tx('Guardar atribuição', 'Save assignment')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
