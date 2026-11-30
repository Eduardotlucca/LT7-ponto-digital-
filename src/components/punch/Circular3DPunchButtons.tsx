import { Coffee, Loader2, LogIn, LogOut, Play } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { TimeEntryType } from '../../types/domain';

interface Circular3DPunchButtonsProps {
  allowedTypes: TimeEntryType[];
  busyType: TimeEntryType | null;
  disabled?: boolean;
  onSelect: (type: TimeEntryType) => void;
}

interface PunchButtonTheme {
  type: 'ENTRADA' | 'PAUSA_INICIO' | 'PAUSA_FIM' | 'SAIDA';
  labelKey:
    | 'punch.action.ENTRADA'
    | 'punch.action.PAUSA_INICIO'
    | 'punch.action.PAUSA_FIM'
    | 'punch.action.SAIDA';
  hintKey: 'punch.sub.ENTRADA' | 'punch.sub.PAUSA_INICIO' | 'punch.sub.PAUSA_FIM' | 'punch.sub.SAIDA';
  icon: typeof LogIn;
  enabledClasses: string;
  disabledClasses: string;
  ringGlow: string;
}

const PUNCH_BUTTONS: PunchButtonTheme[] = [
  {
    type: 'ENTRADA',
    labelKey: 'punch.action.ENTRADA',
    hintKey: 'punch.sub.ENTRADA',
    icon: LogIn,
    enabledClasses:
      'bg-gradient-to-b from-emerald-400 via-emerald-500 to-emerald-600 text-white border-t border-white/45 shadow-[0_10px_0_0_#047857,0_18px_30px_-6px_rgba(5,150,105,0.55)] hover:from-emerald-400 hover:to-emerald-500 active:translate-y-[6px] active:shadow-[0_4px_0_0_#047857,0_8px_16px_-4px_rgba(5,150,105,0.45)]',
    disabledClasses:
      'bg-gradient-to-b from-slate-200 to-slate-300 text-slate-400 border-t border-white/50 shadow-[0_6px_0_0_#cbd5e1] cursor-not-allowed opacity-70',
    ringGlow: 'focus-visible:ring-4 focus-visible:ring-emerald-300',
  },
  {
    type: 'PAUSA_INICIO',
    labelKey: 'punch.action.PAUSA_INICIO',
    hintKey: 'punch.sub.PAUSA_INICIO',
    icon: Coffee,
    enabledClasses:
      'bg-gradient-to-b from-amber-400 via-orange-500 to-orange-600 text-white border-t border-white/45 shadow-[0_10px_0_0_#c2410c,0_18px_30px_-6px_rgba(234,88,12,0.55)] hover:from-amber-400 hover:to-orange-500 active:translate-y-[6px] active:shadow-[0_4px_0_0_#c2410c,0_8px_16px_-4px_rgba(234,88,12,0.45)]',
    disabledClasses:
      'bg-gradient-to-b from-slate-200 to-slate-300 text-slate-400 border-t border-white/50 shadow-[0_6px_0_0_#cbd5e1] cursor-not-allowed opacity-70',
    ringGlow: 'focus-visible:ring-4 focus-visible:ring-orange-300',
  },
  {
    type: 'PAUSA_FIM',
    labelKey: 'punch.action.PAUSA_FIM',
    hintKey: 'punch.sub.PAUSA_FIM',
    icon: Play,
    enabledClasses:
      'bg-gradient-to-b from-sky-400 via-blue-500 to-blue-600 text-white border-t border-white/45 shadow-[0_10px_0_0_#1d4ed8,0_18px_30px_-6px_rgba(37,99,235,0.55)] hover:from-sky-400 hover:to-blue-500 active:translate-y-[6px] active:shadow-[0_4px_0_0_#1d4ed8,0_8px_16px_-4px_rgba(37,99,235,0.45)]',
    disabledClasses:
      'bg-gradient-to-b from-slate-200 to-slate-300 text-slate-400 border-t border-white/50 shadow-[0_6px_0_0_#cbd5e1] cursor-not-allowed opacity-70',
    ringGlow: 'focus-visible:ring-4 focus-visible:ring-blue-300',
  },
  {
    type: 'SAIDA',
    labelKey: 'punch.action.SAIDA',
    hintKey: 'punch.sub.SAIDA',
    icon: LogOut,
    enabledClasses:
      'bg-gradient-to-b from-rose-400 via-rose-500 to-red-600 text-white border-t border-white/45 shadow-[0_10px_0_0_#be123c,0_18px_30px_-6px_rgba(225,29,72,0.55)] hover:from-rose-400 hover:to-red-500 active:translate-y-[6px] active:shadow-[0_4px_0_0_#be123c,0_8px_16px_-4px_rgba(225,29,72,0.45)]',
    disabledClasses:
      'bg-gradient-to-b from-slate-200 to-slate-300 text-slate-400 border-t border-white/50 shadow-[0_6px_0_0_#cbd5e1] cursor-not-allowed opacity-70',
    ringGlow: 'focus-visible:ring-4 focus-visible:ring-rose-300',
  },
];

export function Circular3DPunchButtons({
  allowedTypes,
  busyType,
  disabled = false,
  onSelect,
}: Circular3DPunchButtonsProps) {
  const { t } = useLanguage();
  const visibleButtons = PUNCH_BUTTONS.filter((btn) => allowedTypes.includes(btn.type));

  if (visibleButtons.length === 0) {
    return null;
  }

  const singleMode = visibleButtons.length === 1;

  return (
    <div
      className={
        singleMode
          ? 'flex justify-center py-2'
          : 'mx-auto grid max-w-sm grid-cols-2 justify-items-center gap-6 py-2'
      }
    >
      {visibleButtons.map((btn) => {
        const Icon = btn.icon;
        const label = t(btn.labelKey);
        const hint = t(btn.hintKey);
        const isBusy = busyType === btn.type;
        const isButtonDisabled = disabled || busyType !== null;

        return (
          <div key={btn.type} className="flex flex-col items-center text-center">
            <button
              type="button"
              disabled={isButtonDisabled}
              aria-label={label}
              aria-disabled={isButtonDisabled}
              onClick={() => onSelect(btn.type)}
              className={`group relative flex touch-manipulation select-none flex-col items-center justify-center rounded-full outline-none transition-all duration-150 ${
                singleMode
                  ? 'h-32 w-32 sm:h-36 sm:w-36'
                  : 'h-28 w-28 sm:h-32 sm:w-32'
              } ${btn.ringGlow} ${!disabled ? btn.enabledClasses : btn.disabledClasses}`}
            >
              {/* Reflexo especular superior */}
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-5 top-2.5 h-7 rounded-full bg-gradient-to-b ${
                  !disabled ? 'from-white/35 to-transparent' : 'from-white/25 to-transparent'
                }`}
              />

              {isBusy ? (
                <Loader2
                  className={`relative animate-spin text-white ${singleMode ? 'h-10 w-10' : 'h-8 w-8 sm:h-9 sm:w-9'}`}
                  strokeWidth={2.25}
                />
              ) : (
                <Icon
                  className={`relative transition-transform duration-150 ${
                    singleMode ? 'h-10 w-10' : 'h-8 w-8 sm:h-9 sm:w-9'
                  } ${!disabled ? 'text-white group-hover:scale-105' : 'text-slate-400'}`}
                  strokeWidth={2.25}
                />
              )}
            </button>

            <span className="mt-3.5 text-sm font-extrabold tracking-wide text-slate-900">
              {label}
            </span>
            <span className="mt-0.5 text-xs text-slate-500">{hint}</span>
          </div>
        );
      })}
    </div>
  );
}
