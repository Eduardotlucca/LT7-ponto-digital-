import { ArrowRightLeft, Coffee, Loader2, LogIn, LogOut, Play } from 'lucide-react';
import { TimeEntryType } from '../../types/domain';

interface Circular3DPunchButtonsProps {
  allowedTypes: TimeEntryType[];
  busyType: TimeEntryType | null;
  disabled?: boolean;
  onSelect: (type: TimeEntryType) => void;
}

interface PunchButtonTheme {
  type: TimeEntryType;
  label: string;
  hint: string;
  icon: typeof LogIn;
  enabledClasses: string;
  disabledClasses: string;
  ringGlow: string;
}

const PUNCH_BUTTONS: PunchButtonTheme[] = [
  {
    type: 'ENTRADA',
    label: 'Entrada',
    hint: 'Iniciar jornada',
    icon: LogIn,
    enabledClasses:
      'bg-gradient-to-b from-emerald-400 via-emerald-500 to-emerald-600 text-white border-t border-white/45 shadow-[0_10px_0_0_#047857,0_18px_30px_-6px_rgba(5,150,105,0.55)] hover:from-emerald-400 hover:to-emerald-500 active:translate-y-[6px] active:shadow-[0_4px_0_0_#047857,0_8px_16px_-4px_rgba(5,150,105,0.45)]',
    disabledClasses:
      'bg-gradient-to-b from-slate-200 to-slate-300 text-slate-400 border-t border-white/50 shadow-[0_6px_0_0_#cbd5e1] cursor-not-allowed opacity-70',
    ringGlow: 'focus-visible:ring-4 focus-visible:ring-emerald-300',
  },
  {
    type: 'PAUSA_INICIO',
    label: 'Início do intervalo',
    hint: 'Pausa / refeição',
    icon: Coffee,
    enabledClasses:
      'bg-gradient-to-b from-amber-400 via-orange-500 to-orange-600 text-white border-t border-white/45 shadow-[0_10px_0_0_#c2410c,0_18px_30px_-6px_rgba(234,88,12,0.55)] hover:from-amber-400 hover:to-orange-500 active:translate-y-[6px] active:shadow-[0_4px_0_0_#c2410c,0_8px_16px_-4px_rgba(234,88,12,0.45)]',
    disabledClasses:
      'bg-gradient-to-b from-slate-200 to-slate-300 text-slate-400 border-t border-white/50 shadow-[0_6px_0_0_#cbd5e1] cursor-not-allowed opacity-70',
    ringGlow: 'focus-visible:ring-4 focus-visible:ring-orange-300',
  },
  {
    type: 'PAUSA_FIM',
    label: 'Fim do intervalo',
    hint: 'Retomar turno',
    icon: Play,
    enabledClasses:
      'bg-gradient-to-b from-sky-400 via-blue-500 to-blue-600 text-white border-t border-white/45 shadow-[0_10px_0_0_#1d4ed8,0_18px_30px_-6px_rgba(37,99,235,0.55)] hover:from-sky-400 hover:to-blue-500 active:translate-y-[6px] active:shadow-[0_4px_0_0_#1d4ed8,0_8px_16px_-4px_rgba(37,99,235,0.45)]',
    disabledClasses:
      'bg-gradient-to-b from-slate-200 to-slate-300 text-slate-400 border-t border-white/50 shadow-[0_6px_0_0_#cbd5e1] cursor-not-allowed opacity-70',
    ringGlow: 'focus-visible:ring-4 focus-visible:ring-blue-300',
  },
  {
    type: 'TRANSFERENCIA_OBRA',
    label: 'Transferir de obra',
    hint: 'Mudar de local hoje',
    icon: ArrowRightLeft,
    enabledClasses:
      'bg-gradient-to-b from-indigo-400 via-indigo-500 to-indigo-600 text-white border-t border-white/45 shadow-[0_10px_0_0_#3730a3,0_18px_30px_-6px_rgba(79,70,229,0.55)] hover:from-indigo-400 hover:to-indigo-500 active:translate-y-[6px] active:shadow-[0_4px_0_0_#3730a3,0_8px_16px_-4px_rgba(79,70,229,0.45)]',
    disabledClasses:
      'bg-gradient-to-b from-slate-200 to-slate-300 text-slate-400 border-t border-white/50 shadow-[0_6px_0_0_#cbd5e1] cursor-not-allowed opacity-70',
    ringGlow: 'focus-visible:ring-4 focus-visible:ring-indigo-300',
  },
  {
    type: 'SAIDA',
    label: 'Saída',
    hint: 'Terminar turno',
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
  return (
    <div className="grid grid-cols-2 gap-6 py-2 sm:grid-cols-3 lg:grid-cols-5">
      {PUNCH_BUTTONS.map((btn) => {
        const Icon = btn.icon;
        const isAllowed = allowedTypes.includes(btn.type);
        const isBusy = busyType === btn.type;
        const isButtonDisabled = disabled || busyType !== null || !isAllowed;

        return (
          <div
            key={btn.type}
            className="flex flex-col items-center text-center last:col-span-2 sm:last:col-span-1"
          >
            <button
              type="button"
              disabled={isButtonDisabled}
              aria-label={btn.label}
              aria-disabled={isButtonDisabled}
              onClick={() => onSelect(btn.type)}
              className={`group relative flex h-28 w-28 select-none flex-col items-center justify-center rounded-full outline-none transition-all duration-150 sm:h-32 sm:w-32 ${btn.ringGlow} ${
                isAllowed && !disabled ? btn.enabledClasses : btn.disabledClasses
              }`}
            >
              {/* Reflexo especular superior */}
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-5 top-2 h-7 rounded-full bg-gradient-to-b ${
                  isAllowed && !disabled
                    ? 'from-white/35 to-transparent'
                    : 'from-white/25 to-transparent'
                }`}
              />

              {isBusy ? (
                <Loader2 className="relative h-9 w-9 animate-spin text-white" strokeWidth={2.25} />
              ) : (
                <Icon
                  className={`relative h-9 w-9 transition-transform duration-150 ${
                    isAllowed && !disabled ? 'text-white group-hover:scale-105' : 'text-slate-400'
                  }`}
                  strokeWidth={2.25}
                />
              )}
            </button>

            <span
              className={`mt-3.5 text-sm font-bold tracking-tight ${
                isAllowed ? 'text-slate-900' : 'text-slate-400'
              }`}
            >
              {btn.label}
            </span>
            <span className={`mt-0.5 text-xs ${isAllowed ? 'text-slate-500' : 'text-slate-400'}`}>
              {isAllowed ? btn.hint : 'Indisponível agora'}
            </span>
          </div>
        );
      })}
    </div>
  );
}
