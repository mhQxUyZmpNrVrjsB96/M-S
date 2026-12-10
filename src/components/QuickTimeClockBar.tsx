import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  Play,
  Square,
  User,
  Users,
  X,
  BarChart3,
  CheckCircle2,
  ChevronDown,
} from 'lucide-react';
import { useVending } from '../context/VendingContext';
import { TimeClockOperator } from '../types';

interface QuickTimeClockBarProps {
  onOpenLog?: () => void;
  compact?: boolean;
}

export const TIME_CLOCK_OPERATORS: {
  id: TimeClockOperator;
  label: string;
  badgeClass: string;
  buttonClass: string;
  activeBorderClass: string;
  dotColor: string;
  barColor: string;
}[] = [
  {
    id: 'sara',
    label: 'Sara',
    badgeClass: 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-400/50',
    buttonClass:
      'bg-fuchsia-500/15 hover:bg-fuchsia-500/30 text-fuchsia-200 border-fuchsia-400/50 hover:border-fuchsia-300',
    activeBorderClass: 'border-fuchsia-400/70 shadow-[0_0_24px_rgba(255,43,214,0.22)]',
    dotColor: '#ff2bd6',
    barColor: '#ff2bd6',
  },
  {
    id: 'mattia',
    label: 'Mattia',
    badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-400/50',
    buttonClass:
      'bg-sky-500/15 hover:bg-sky-500/30 text-sky-200 border-sky-400/50 hover:border-sky-300',
    activeBorderClass: 'border-sky-400/70 shadow-[0_0_24px_rgba(56,189,248,0.22)]',
    dotColor: '#38bdf8',
    barColor: '#38bdf8',
  },
  {
    id: 'insieme',
    label: 'Insieme',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50',
    buttonClass:
      'bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-200 border-emerald-400/50 hover:border-emerald-300',
    activeBorderClass: 'border-emerald-400/70 shadow-[0_0_24px_rgba(52,211,153,0.22)]',
    dotColor: '#34d399',
    barColor: '#34d399',
  },
];

export function getOperatorConfig(operator: TimeClockOperator) {
  return (
    TIME_CLOCK_OPERATORS.find(op => op.id === operator) || TIME_CLOCK_OPERATORS[0]
  );
}

export function formatDurationMinutes(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const minutes = safe % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

export function formatElapsedHMS(startIso: string, nowMs: number): string {
  const startMs = new Date(startIso).getTime();
  if (!Number.isFinite(startMs)) return '00:00:00';
  const totalSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatTimeHM(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '--:--';
  return d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
}

export const QuickTimeClockBar: React.FC<QuickTimeClockBarProps> = ({
  onOpenLog,
  compact = false,
}) => {
  const {
    activeTimeClock,
    clockIn,
    clockOut,
    cancelActiveClock,
    updateActiveClockNotes,
  } = useVending();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!activeTimeClock) {
      setConfirmCancel(false);
      return;
    }
    setNowMs(Date.now());
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, [activeTimeClock]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setConfirmCancel(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        setConfirmCancel(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 3500);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const handleStart = (operator: TimeClockOperator) => {
    clockIn(operator);
    setIsOpen(false);
  };

  const handleStop = () => {
    const saved = clockOut();
    setIsOpen(false);
    setConfirmCancel(false);
    if (saved) {
      const op = getOperatorConfig(saved.operator);
      setToastMsg(`${op.label}: ${formatDurationMinutes(saved.durationMinutes)} registrati`);
    }
  };

  const activeOp = activeTimeClock ? getOperatorConfig(activeTimeClock.operator) : null;
  const elapsed = activeTimeClock ? formatElapsedHMS(activeTimeClock.startTime, nowMs) : null;

  return (
    <div ref={containerRef} className="relative shrink-0">
      {/* Tasto Compatto "Timbrature" in alto a destra */}
      <button
        id="btn-time-clock-dropdown"
        type="button"
        onClick={() => setIsOpen(v => !v)}
        className={`inline-flex items-center gap-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer active:scale-95 whitespace-nowrap ${
          compact ? 'h-10 px-2.5' : 'px-3 py-1.5'
        } ${
          activeTimeClock && activeOp
            ? `bg-[#0d1730] text-white ${activeOp.activeBorderClass}`
            : isOpen
            ? 'bg-indigo-500/25 text-white border-sky-400/60'
            : 'bg-slate-900/80 hover:bg-slate-800/90 text-slate-100 border-slate-600/70 hover:border-sky-400/50'
        }`}
        title={
          activeTimeClock && activeOp
            ? `Timbratura attiva (${activeOp.label}) · Entrata ${formatTimeHM(activeTimeClock.startTime)}`
            : 'Apri menu Timbrature (Sara, Mattia, Insieme)'
        }
      >
        {activeTimeClock && activeOp ? (
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span
              className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
              style={{ backgroundColor: activeOp.dotColor }}
            />
            <span
              className="relative inline-flex rounded-full h-2.5 w-2.5"
              style={{ backgroundColor: activeOp.dotColor }}
            />
          </span>
        ) : (
          <Clock className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        )}

        <span>Timbrature</span>

        {activeTimeClock && elapsed && !compact && (
          <span className="font-mono tabular-nums text-[11px] font-extrabold px-1.5 py-0.5 rounded-md bg-slate-950/80 border border-slate-700/80 text-white">
            {elapsed}
          </span>
        )}

        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 shrink-0 ${
            isOpen ? 'rotate-180 text-sky-300' : ''
          }`}
        />
      </button>

      {/* Menu a tendina Timbrature */}
      {isOpen && (
        <div className="absolute right-0 top-full mt-2 w-72 max-w-[calc(100vw-1.5rem)] bg-[#0c142a]/98 backdrop-blur-xl rounded-2xl shadow-2xl border border-slate-600/80 p-3 z-50 text-white">
          {activeTimeClock && activeOp ? (
            <div className="space-y-3">
              {/* Stato turno in corso */}
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-700/80">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-extrabold border ${activeOp.badgeClass}`}
                >
                  {activeTimeClock.operator === 'insieme' ? (
                    <Users className="w-3.5 h-3.5" />
                  ) : (
                    <User className="w-3.5 h-3.5" />
                  )}
                  {activeOp.label} in negozio
                </span>
                <span className="text-[11px] font-semibold text-slate-300">
                  Entrata {formatTimeHM(activeTimeClock.startTime)}
                </span>
              </div>

              {/* Cronometro live */}
              <div className="rounded-xl bg-slate-950/90 border border-slate-700/80 py-3 px-3 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Tempo trascorso
                </p>
                <p className="font-mono tabular-nums text-3xl font-black text-white mt-0.5">
                  {elapsed}
                </p>
              </div>

              {/* Nota rapida */}
              <input
                type="text"
                value={activeTimeClock.notes || ''}
                onChange={e => updateActiveClockNotes(e.target.value)}
                placeholder="Nota facoltativa..."
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-sky-400"
              />

              {/* Pulsante Timbra Uscita */}
              <button
                type="button"
                onClick={handleStop}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-extrabold shadow-lg border border-rose-400/40 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Timbra Uscita
              </button>

              {/* Azioni secondarie: Annulla + Registro */}
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
                {!confirmCancel ? (
                  <button
                    type="button"
                    onClick={() => setConfirmCancel(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-400 hover:text-rose-300 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Annulla turno
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-rose-300">Annullare?</span>
                    <button
                      type="button"
                      onClick={() => {
                        cancelActiveClock();
                        setConfirmCancel(false);
                        setIsOpen(false);
                      }}
                      className="px-2 py-0.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Sì
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmCancel(false)}
                      className="px-2 py-0.5 rounded-md bg-slate-700 hover:bg-slate-600 text-slate-200 text-[11px] font-bold cursor-pointer"
                    >
                      No
                    </button>
                  </div>
                )}

                {onOpenLog && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onOpenLog();
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-300 hover:text-sky-200 cursor-pointer whitespace-nowrap"
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    Registro ore
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Chi entra in negozio?
              </p>

              <div className="space-y-1.5">
                {TIME_CLOCK_OPERATORS.map(op => (
                  <button
                    key={op.id}
                    type="button"
                    onClick={() => handleStart(op.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-sm font-extrabold transition-all active:scale-[0.98] cursor-pointer ${op.buttonClass}`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: op.dotColor }}
                      />
                      <span>{op.label}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold opacity-90">
                      <Play className="w-3 h-3 fill-current" />
                      Avvia
                    </span>
                  </button>
                ))}
              </div>

              {onOpenLog && (
                <div className="pt-2 mt-1 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onOpenLog();
                    }}
                    className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-900/90 hover:bg-slate-800 text-sky-300 hover:text-sky-200 border border-slate-700/80 text-xs font-bold transition-colors cursor-pointer"
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    <span>Statistiche &amp; Registro Ore</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Mini toast conferma dopo Timbra Uscita */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#0d1730] border border-emerald-400/60 text-emerald-200 px-3.5 py-2.5 rounded-xl shadow-2xl flex items-center gap-2 text-xs font-bold">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
};
