import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Loader2, Pencil, Plus, Power, X } from 'lucide-react';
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
import { OperationType, ScheduleRecord } from '../../types/domain';

const DEFAULT_FORM = {
  name: '',
  startTime: '09:00',
  endTime: '18:00',
  breakMinutes: '60',
  dailyMinutes: '480',
};

const WEEKDAY_EN_MAP: Record<string, string> = {
  SEG: 'MON',
  TER: 'TUE',
  QUA: 'WED',
  QUI: 'THU',
  SEX: 'FRI',
  SAB: 'SAT',
  DOM: 'SUN',
};

export function SchedulesPage() {
  const { profile, company } = useAuth();
  const { language, tx } = useLanguage();
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<ScheduleRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [form, setForm] = useState(DEFAULT_FORM);

  const loadSchedules = useCallback(async () => {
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
      const snap = await getDocs(query(collection(db, 'schedules'), scopeConstraint));
      setSchedules(
        snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as ScheduleRecord)
          .filter((item) => item.companyId === profile.companyId)
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'schedules');
    } finally {
      setLoading(false);
    }
  }, [profile?.companyId, profile?.role, profile?.uid]);

  useEffect(() => {
    void loadSchedules();
  }, [loadSchedules]);

  const openCreateModal = () => {
    setEditingSchedule(null);
    setForm(DEFAULT_FORM);
    setModalOpen(true);
  };

  const openEditModal = (schedule: ScheduleRecord) => {
    setEditingSchedule(schedule);
    setForm({
      name: schedule.name,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      breakMinutes: String(schedule.breakMinutes),
      dailyMinutes: String(schedule.dailyMinutes),
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.companyId || !company) return;
    setSubmitting(true);
    try {
      await assertActiveDeviceSession(profile.uid);
      const adminUids = company.adminUids.includes(profile.uid)
        ? company.adminUids.slice(0, 25)
        : [...company.adminUids, profile.uid].slice(0, 25);

      const trimmedName = form.name.trim();
      const breakMinutes = Number(form.breakMinutes);
      const dailyMinutes = Number(form.dailyMinutes);

      if (editingSchedule) {
        await updateDoc(doc(db, 'schedules', editingSchedule.id), {
          name: trimmedName,
          startTime: form.startTime,
          endTime: form.endTime,
          breakMinutes,
          dailyMinutes,
          adminUids,
          updatedAt: serverTimestamp(),
        });

        await recordAuditEntry({
          companyId: profile.companyId,
          actorUid: profile.uid,
          actorRole: profile.role,
          actorName: profile.fullName,
          actorUsername: profile.username,
          action: 'HORARIO_ATUALIZADO',
          targetCollection: 'schedules',
          targetId: editingSchedule.id,
          summary:
            `Jornada "${trimmedName}" alterada para ${form.startTime}-${form.endTime} (pausa ${breakMinutes}m, carga ${dailyMinutes}m).`.slice(
              0,
              290
            ),
          adminUids,
        });
      } else {
        const ref = doc(collection(db, 'schedules'));
        await setDoc(ref, {
          companyId: profile.companyId,
          name: trimmedName,
          startTime: form.startTime,
          endTime: form.endTime,
          breakMinutes,
          dailyMinutes,
          workDays: ['SEG', 'TER', 'QUA', 'QUI', 'SEX'],
          active: true,
          adminUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await recordAuditEntry({
          companyId: profile.companyId,
          actorUid: profile.uid,
          actorRole: profile.role,
          actorName: profile.fullName,
          actorUsername: profile.username,
          action: 'HORARIO_CRIADO',
          targetCollection: 'schedules',
          targetId: ref.id,
          summary: `Jornada ${trimmedName} (${form.startTime}-${form.endTime}) configurada.`.slice(
            0,
            290
          ),
          adminUids,
        });
      }

      setModalOpen(false);
      setEditingSchedule(null);
      setForm(DEFAULT_FORM);
      await loadSchedules();
    } catch (err) {
      handleFirestoreError(
        err,
        editingSchedule ? OperationType.UPDATE : OperationType.CREATE,
        editingSchedule ? `schedules/${editingSchedule.id}` : 'schedules'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (schedule: ScheduleRecord) => {
    if (!profile?.companyId || !company) return;
    setTogglingId(schedule.id);
    try {
      await assertActiveDeviceSession(profile.uid);
      const adminUids = company.adminUids.includes(profile.uid)
        ? company.adminUids.slice(0, 25)
        : [...company.adminUids, profile.uid].slice(0, 25);
      const nextActive = !schedule.active;

      await updateDoc(doc(db, 'schedules', schedule.id), {
        active: nextActive,
        adminUids,
        updatedAt: serverTimestamp(),
      });

      await recordAuditEntry({
        companyId: profile.companyId,
        actorUid: profile.uid,
        actorRole: profile.role,
        actorName: profile.fullName,
        actorUsername: profile.username,
        action: 'HORARIO_ESTADO_ALTERADO',
        targetCollection: 'schedules',
        targetId: schedule.id,
        summary: `Jornada "${schedule.name}" ${nextActive ? 'ativada' : 'desativada'}.`.slice(
          0,
          290
        ),
        adminUids,
      });

      setSchedules((prev) =>
        prev.map((item) => (item.id === schedule.id ? { ...item, active: nextActive } : item))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `schedules/${schedule.id}`);
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title={tx('Jornadas e horários', 'Shifts & schedules')}
        subtitle={tx(
          'Configuração base de turnos e horários de trabalho em formato 24h.',
          'Base configuration of work shifts and schedules in 24h format.'
        )}
        actions={
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            <span>{tx('Nova jornada', 'New schedule')}</span>
          </button>
        }
      />

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          <span>{tx('A carregar horários...', 'Loading schedules...')}</span>
        </div>
      ) : schedules.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <CalendarClock className="h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-700">
            {tx('Sem jornadas configuradas', 'No schedules configured')}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {tx(
              'Crie os modelos de horário para associar aos colaboradores da empresa.',
              'Create schedule templates to assign to company employees.'
            )}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {schedules.map((s) => (
            <div key={s.id} className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">{s.name}</h2>
                <span
                  className={`text-xs font-semibold ${
                    s.active ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  {s.active ? tx('Ativo', 'Active') : tx('Inativo', 'Inactive')}
                </span>
              </div>
              <p className="mt-3 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                {s.startTime} — {s.endTime}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {tx(
                  'Pausa: {break} min · Carga diária: {hours}h',
                  'Break: {break} min · Daily workload: {hours}h',
                  {
                    break: s.breakMinutes,
                    hours: Math.round((s.dailyMinutes / 60) * 10) / 10,
                  }
                )}
              </p>
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <span className="text-xs text-slate-600">
                  {s.workDays
                    .map((d) => (language === 'en' ? (WEEKDAY_EN_MAP[d] ?? d) : d))
                    .join(' · ')}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditModal(s)}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-3 w-3" />
                    <span>{tx('Editar', 'Edit')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={togglingId === s.id}
                    onClick={() => void handleToggleActive(s)}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Power className="h-3 w-3" />
                    <span>
                      {s.active ? tx('Desativar', 'Deactivate') : tx('Ativar', 'Activate')}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-safe-modal shadow-xl sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <h2 className="text-lg font-bold text-slate-900">
                {editingSchedule
                  ? tx('Editar jornada de trabalho', 'Edit work schedule')
                  : tx('Criar jornada de trabalho', 'Create work schedule')}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingSchedule(null);
                }}
                aria-label={tx('Fechar', 'Close')}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-slate-700">
                  {tx('Nome do horário', 'Schedule name')}
                </label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder={tx('Horário Geral 40h', 'General 40h Schedule')}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    {tx('Entrada (24h)', 'Start (24h)')}
                  </label>
                  <input
                    required
                    type="time"
                    value={form.startTime}
                    onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    {tx('Saída (24h)', 'End (24h)')}
                  </label>
                  <input
                    required
                    type="time"
                    value={form.endTime}
                    onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    {tx('Pausa (min)', 'Break (min)')}
                  </label>
                  <input
                    required
                    type="number"
                    min={0}
                    max={240}
                    value={form.breakMinutes}
                    onChange={(e) => setForm({ ...form, breakMinutes: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    {tx('Carga diária (min)', 'Daily load (min)')}
                  </label>
                  <input
                    required
                    type="number"
                    min={60}
                    max={720}
                    value={form.dailyMinutes}
                    onChange={(e) => setForm({ ...form, dailyMinutes: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setModalOpen(false);
                    setEditingSchedule(null);
                  }}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600"
                >
                  {tx('Cancelar', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  {submitting
                    ? tx('A guardar...', 'Saving...')
                    : editingSchedule
                      ? tx('Guardar alterações', 'Save changes')
                      : tx('Guardar horário', 'Save schedule')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
