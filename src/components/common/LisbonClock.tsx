import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatDatePT, formatTime24PT } from '../../utils/formatters';

export function LisbonClock({ large = false }: { large?: boolean }) {
  const { language } = useLanguage();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  if (large) {
    return (
      <div className="flex flex-col items-center text-center">
        <span className="font-mono text-3xl font-semibold tracking-tight text-slate-900 tabular-nums sm:text-4xl lg:text-5xl">
          {formatTime24PT(now, true, language)}
        </span>
        <span className="mt-1.5 text-xs font-medium text-slate-500 sm:text-sm">
          {formatDatePT(now, language)} · Europe/Lisbon
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 text-xs text-slate-600 whitespace-nowrap">
      <Clock className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
      <span className="font-mono font-semibold text-slate-800 tabular-nums">
        {formatTime24PT(now, false, language)}
      </span>
      <span className="hidden text-slate-400 sm:inline" aria-hidden="true">
        ·
      </span>
      <span className="hidden text-slate-500 sm:inline">{formatDatePT(now, language)}</span>
    </div>
  );
}
