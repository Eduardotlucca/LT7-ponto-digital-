import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Loader2, Plus, X } from 'lucide-react';
import { collection, doc, getDocs, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { recordAuditEntry } from '../../services/audit';
import { OperationType, ScheduleRecord } from '../../types/domain';

export function SchedulesPage() {
  const { profile, company } = useAuth();
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    name: '',
    startTime: '09:00',
    endTime: '18:00',
    breakMinutes: '60',
    dailyMinutes: '480',
  });

  const loadSchedules = useCallback(async () => {
    if (!profile?.companyId) return;
    setLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'schedules'), where('companyId', '==', profile.companyId))
      );
      setSchedules(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as ScheduleRecord));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'schedules');
    } finally {
      setLoading(false);
    }
  }, [profile?.companyId]);

  useEffect(() => {
    void loadSchedules();
  }, [loadSchedules]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.companyId || !company) return;
    setSubmitting(true);
    try {
      const adminUids = company.adminUids.includes(profile.uid)
        ? company.adminUids
        : [...company.adminUids, profile.uid].slice(0, 10);

      const ref = doc(collection(db, 'schedules'));
      await setDoc(ref, {
        companyId: profile.companyId,
        name: form.name.trim(),
        startTime: form.startTime,
        endTime: form.endTime,
        breakMinutes: Number(form.breakMinutes),
        dailyMinutes: Number(form.dailyMinutes),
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
        action: 'HORARIO_CRIADO',
        targetCollection: 'schedules',
        targetId: ref.id,
        summary: `Jornada ${form.name.trim()} (${form.startTime}-${form.endTime}) configurada.`,
        adminUids,
      });

      setModalOpen(false);
      setForm({
        name: '',
        startTime: '09:00',
        endTime: '18:00',
        breakMinutes: '60',
        dailyMinutes: '480',
      });
      await loadSchedules();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'schedules');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Jornadas e horários"
        subtitle="Configuração base de turnos e horários de trabalho em formato 24h."
        actions={
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            <span>Nova jornada</span>
          </button>
        }
      />

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          <span>A carregar horários...</span>
        </div>
      ) : schedules.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <CalendarClock className="h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-700">Sem jornadas configuradas</p>
          <p className="mt-1 text-xs text-slate-500">
            Crie os modelos de horário para associar aos colaboradores da empresa.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {schedules.map((s) => (
            <div key={s.id} className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">{s.name}</h2>
                <span className="text-xs font-semibold text-emerald-700">
                  {s.active ? 'Ativo' : 'Inativo'}
                </span>
              </div>
              <p className="mt-3 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                {s.startTime} — {s.endTime}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                Pausa: {s.breakMinutes} min · Carga diária: {Math.round((s.dailyMinutes / 60) * 10) / 10}h
              </p>
              <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
                {s.workDays.join(' · ')}
              </p>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <h2 className="text-lg font-bold text-slate-900">Criar jornada de trabalho</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Fechar"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="mt-4 space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-slate-700">Nome do horário</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Horário Geral 40h"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700">Entrada (24h)</label>
                  <input
                    required
                    type="time"
                    value={form.startTime}
                    onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">Saída (24h)</label>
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
                  <label className="text-xs font-semibold text-slate-700">Pausa (min)</label>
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
                  <label className="text-xs font-semibold text-slate-700">Carga diária (min)</label>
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
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  {submitting ? 'A guardar...' : 'Guardar horário'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
