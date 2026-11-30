import { useEffect, useState } from 'react';
import { CalendarClock, Loader2 } from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { PageHeader } from '../../components/common/PageHeader';
import { db, handleFirestoreError } from '../../config/firebase';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { OperationType, ScheduleRecord } from '../../types/domain';

export function MySchedulePage() {
  const { employeeRecord } = useAuth();
  const { tx } = useLanguage();
  const [schedule, setSchedule] = useState<ScheduleRecord | null>(null);
  const [loading, setLoading] = useState(true);

  const formatWorkDayCode = (code: string) => {
    const map: Record<string, string> = {
      SEG: tx('SEG', 'MON'),
      TER: tx('TER', 'TUE'),
      QUA: tx('QUA', 'WED'),
      QUI: tx('QUI', 'THU'),
      SEX: tx('SEX', 'FRI'),
      SAB: tx('SÁB', 'SAT'),
      DOM: tx('DOM', 'SUN'),
    };
    return map[code.toUpperCase()] ?? code;
  };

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
        title={tx('Meu horário', 'My schedule')}
        subtitle={tx(
          'Jornada e dias úteis atribuídos pela sua empresa.',
          'Shift schedule and working days assigned by your company.'
        )}
      />

      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            <span>{tx('A carregar horário...', 'Loading schedule...')}</span>
          </div>
        ) : !schedule ? (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <CalendarClock className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              {tx('Sem horário atribuído neste momento', 'No schedule assigned right now')}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {tx(
                'O administrador da sua empresa pode associar uma jornada à sua ficha de funcionário.',
                'Your company administrator can assign a schedule to your employee record.'
              )}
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
                <p className="text-xs text-slate-500">{tx('Intervalo', 'Break')}</p>
                <p className="font-semibold text-slate-900 tabular-nums">
                  {schedule.breakMinutes} {tx('minutos', 'minutes')}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">{tx('Carga diária', 'Daily hours')}</p>
                <p className="font-semibold text-slate-900 tabular-nums">
                  {Math.round((schedule.dailyMinutes / 60) * 10) / 10} {tx('horas', 'hours')}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">{tx('Dias úteis', 'Working days')}</p>
                <p className="font-semibold text-slate-900">
                  {schedule.workDays.map(formatWorkDayCode).join(' · ')}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
