import { useEffect, useState } from 'react';
import { CalendarClock, Loader2 } from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { OperationType, ScheduleRecord } from '../../types/domain';

export function MySchedulePage() {
  const { employeeRecord } = useAuth();
  const [schedule, setSchedule] = useState<ScheduleRecord | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadSchedule = async () => {
      if (!employeeRecord?.scheduleId) {
        setSchedule(null);
        setLoading(false);
        return;
      }
      try {
        const snap = await getDoc(doc(db, 'schedules', employeeRecord.scheduleId));
        setSchedule(snap.exists() ? ({ id: snap.id, ...snap.data() } as ScheduleRecord) : null);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `schedules/${employeeRecord.scheduleId}`);
      } finally {
        setLoading(false);
      }
    };
    void loadSchedule();
  }, [employeeRecord?.scheduleId]);

  return (
    <div>
      <PageHeader
        title="Meu horário"
        subtitle="Jornada e dias úteis atribuídos pela sua empresa."
      />

      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>A carregar horário...</span>
          </div>
        ) : !schedule ? (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <CalendarClock className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              Sem horário atribuído neste momento
            </p>
            <p className="mt-1 text-xs text-slate-500">
              O administrador da sua empresa pode associar uma jornada à sua ficha de funcionário.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">{schedule.name}</h2>
              <p className="mt-1 font-mono text-2xl font-semibold text-indigo-600 tabular-nums">
                {schedule.startTime} — {schedule.endTime}
              </p>
            </div>
            <div className="grid gap-3 border-t border-slate-100 pt-4 text-sm text-slate-600 sm:grid-cols-3">
              <div>
                <p className="text-xs text-slate-500">Intervalo</p>
                <p className="font-semibold text-slate-900 tabular-nums">
                  {schedule.breakMinutes} minutos
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Carga diária</p>
                <p className="font-semibold text-slate-900 tabular-nums">
                  {Math.round((schedule.dailyMinutes / 60) * 10) / 10} horas
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Dias úteis</p>
                <p className="font-semibold text-slate-900">{schedule.workDays.join(' · ')}</p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
