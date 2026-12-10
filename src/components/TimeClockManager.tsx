import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Calendar,
  Users,
  User,
  Plus,
  Pencil,
  Trash2,
  Square,
  Play,
  X,
  Check,
  TrendingUp,
  Timer,
  AlertCircle,
} from 'lucide-react';
import { useVending } from '../context/VendingContext';
import { TimeClockEntry, TimeClockOperator } from '../types';
import {
  TIME_CLOCK_OPERATORS,
  formatDurationMinutes,
  formatElapsedHMS,
  formatTimeHM,
  getOperatorConfig,
} from './QuickTimeClockBar';

type PeriodFilter = 'active_month' | 'last_7_days' | 'last_30_days' | 'current_year' | 'all';
type OperatorFilter = 'all' | TimeClockOperator;

function toLocalDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toLocalTimeInputValue(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function toDayKey(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  return toLocalDateInputValue(d);
}

function formatDateFull(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '-';
  return d.toLocaleDateString('it-IT', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function combineDateAndTime(dateStr: string, timeStr: string): Date | null {
  if (!dateStr || !timeStr) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  if (!y || !m || !d || !Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

interface EntryFormState {
  operator: TimeClockOperator;
  date: string;
  startTime: string;
  endDate: string;
  endTime: string;
  notes: string;
}

export const TimeClockManager: React.FC = () => {
  const {
    timeClockEntries,
    activeTimeClock,
    activePeriod,
    clockIn,
    clockOut,
    cancelActiveClock,
    addManualTimeClockEntry,
    updateTimeClockEntry,
    deleteTimeClockEntry,
  } = useVending();

  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('active_month');
  const [operatorFilter, setOperatorFilter] = useState<OperatorFilter>('all');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Modal aggiunta / modifica timbratura
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formState, setFormState] = useState<EntryFormState>(() => {
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    return {
      operator: 'insieme',
      date: toLocalDateInputValue(oneHourAgo),
      startTime: toLocalTimeInputValue(oneHourAgo),
      endDate: toLocalDateInputValue(now),
      endTime: toLocalTimeInputValue(now),
      notes: '',
    };
  });

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmCancelActive, setConfirmCancelActive] = useState(false);

  useEffect(() => {
    if (!activeTimeClock) {
      setConfirmCancelActive(false);
      return;
    }
    setNowMs(Date.now());
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [activeTimeClock]);

  // Calcolo intervallo temporale del filtro
  const periodRange = useMemo(() => {
    const now = new Date();
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    if (periodFilter === 'active_month') {
      const start = new Date(activePeriod.year, activePeriod.month - 1, 1, 0, 0, 0, 0);
      const endOfMonth = new Date(activePeriod.year, activePeriod.month, 0, 23, 59, 59, 999);
      const effectiveEnd = endOfMonth.getTime() < endOfToday.getTime() ? endOfMonth : endOfToday;
      const elapsedDays = Math.max(
        1,
        Math.floor((effectiveEnd.getTime() - start.getTime()) / (24 * 3600 * 1000)) + 1
      );
      return {
        label: activePeriod.label,
        startMs: start.getTime(),
        endMs: endOfMonth.getTime(),
        calendarDays: elapsedDays,
      };
    }

    if (periodFilter === 'last_7_days') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0);
      return {
        label: 'Ultimi 7 giorni',
        startMs: start.getTime(),
        endMs: endOfToday.getTime(),
        calendarDays: 7,
      };
    }

    if (periodFilter === 'last_30_days') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29, 0, 0, 0, 0);
      return {
        label: 'Ultimi 30 giorni',
        startMs: start.getTime(),
        endMs: endOfToday.getTime(),
        calendarDays: 30,
      };
    }

    if (periodFilter === 'current_year') {
      const start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      const elapsedDays = Math.max(
        1,
        Math.floor((endOfToday.getTime() - start.getTime()) / (24 * 3600 * 1000)) + 1
      );
      return {
        label: `Anno ${now.getFullYear()}`,
        startMs: start.getTime(),
        endMs: endOfToday.getTime(),
        calendarDays: elapsedDays,
      };
    }

    return {
      label: 'Tutto lo storico',
      startMs: null as number | null,
      endMs: null as number | null,
      calendarDays: null as number | null,
    };
  }, [periodFilter, activePeriod]);

  // Filtra voci per periodo (prima del filtro operatore, utile per la ripartizione)
  const entriesInPeriod = useMemo(() => {
    return timeClockEntries
      .filter(entry => {
        const ms = new Date(entry.startTime).getTime();
        if (!Number.isFinite(ms)) return false;
        if (periodRange.startMs !== null && ms < periodRange.startMs) return false;
        if (periodRange.endMs !== null && ms > periodRange.endMs) return false;
        return true;
      })
      .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
  }, [timeClockEntries, periodRange]);

  const filteredEntries = useMemo(() => {
    if (operatorFilter === 'all') return entriesInPeriod;
    return entriesInPeriod.filter(e => e.operator === operatorFilter);
  }, [entriesInPeriod, operatorFilter]);

  // Calcolo statistiche KPI (Insieme = durata effettiva 1x, es. 2h insieme = 2h)
  const stats = useMemo(() => {
    let totalMinutes = 0;
    const byOperator: Record<TimeClockOperator, { minutes: number; count: number }> = {
      sara: { minutes: 0, count: 0 },
      mattia: { minutes: 0, count: 0 },
      insieme: { minutes: 0, count: 0 },
    };
    const activeDaySet = new Set<string>();
    const perDayMinutes: Record<string, number> = {};

    for (const entry of filteredEntries) {
      const mins = Math.max(0, Number(entry.durationMinutes) || 0);
      totalMinutes += mins;
      if (byOperator[entry.operator]) {
        byOperator[entry.operator].minutes += mins;
        byOperator[entry.operator].count += 1;
      }
      const dayKey = toDayKey(entry.startTime);
      if (dayKey) {
        activeDaySet.add(dayKey);
        perDayMinutes[dayKey] = (perDayMinutes[dayKey] || 0) + mins;
      }
    }

    const totalSessions = filteredEntries.length;
    const activeDaysCount = activeDaySet.size;
    const avgMinutesPerActiveDay = activeDaysCount > 0 ? totalMinutes / activeDaysCount : 0;
    const avgMinutesPerSession = totalSessions > 0 ? totalMinutes / totalSessions : 0;

    // Giorni di calendario nel periodo (per media su tutti i giorni, compresi quelli senza accessi)
    let calendarDays = periodRange.calendarDays;
    if (calendarDays === null) {
      if (filteredEntries.length > 0) {
        const timestamps = filteredEntries.map(e => new Date(e.startTime).getTime());
        const minMs = Math.min(...timestamps);
        const maxMs = Math.max(Date.now(), ...timestamps);
        calendarDays = Math.max(1, Math.floor((maxMs - minMs) / (24 * 3600 * 1000)) + 1);
      } else {
        calendarDays = 1;
      }
    }
    const avgMinutesPerCalendarDay = calendarDays > 0 ? totalMinutes / calendarDays : 0;

    // Ripartizione sul periodo completo (così il confronto Sara/Mattia/Insieme resta leggibile)
    const periodSplit: Record<TimeClockOperator, { minutes: number; count: number }> = {
      sara: { minutes: 0, count: 0 },
      mattia: { minutes: 0, count: 0 },
      insieme: { minutes: 0, count: 0 },
    };
    let periodTotalMinutes = 0;
    for (const e of entriesInPeriod) {
      const m = Math.max(0, Number(e.durationMinutes) || 0);
      periodTotalMinutes += m;
      if (periodSplit[e.operator]) {
        periodSplit[e.operator].minutes += m;
        periodSplit[e.operator].count += 1;
      }
    }

    return {
      totalMinutes,
      totalSessions,
      activeDaysCount,
      calendarDays,
      avgMinutesPerActiveDay,
      avgMinutesPerCalendarDay,
      avgMinutesPerSession,
      byOperator,
      periodSplit,
      periodTotalMinutes,
    };
  }, [filteredEntries, entriesInPeriod, periodRange]);

  const openAddModal = () => {
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    setEditingEntryId(null);
    setFormError(null);
    setFormState({
      operator: operatorFilter === 'all' ? 'insieme' : operatorFilter,
      date: toLocalDateInputValue(oneHourAgo),
      startTime: toLocalTimeInputValue(oneHourAgo),
      endDate: toLocalDateInputValue(now),
      endTime: toLocalTimeInputValue(now),
      notes: '',
    });
    setIsModalOpen(true);
  };

  const openEditModal = (entry: TimeClockEntry) => {
    const start = new Date(entry.startTime);
    const end = new Date(entry.endTime);
    setEditingEntryId(entry.id);
    setFormError(null);
    setFormState({
      operator: entry.operator,
      date: toLocalDateInputValue(start),
      startTime: toLocalTimeInputValue(start),
      endDate: toLocalDateInputValue(end),
      endTime: toLocalTimeInputValue(end),
      notes: entry.notes || '',
    });
    setIsModalOpen(true);
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const startObj = combineDateAndTime(formState.date, formState.startTime);
    const endObj = combineDateAndTime(formState.endDate || formState.date, formState.endTime);

    if (!startObj || !endObj) {
      setFormError('Inserisci data, ora di entrata e ora di uscita valide.');
      return;
    }

    if (endObj.getTime() <= startObj.getTime()) {
      setFormError("L'ora di uscita deve essere successiva all'ora di entrata.");
      return;
    }

    if (editingEntryId) {
      updateTimeClockEntry(editingEntryId, {
        operator: formState.operator,
        startTime: startObj.toISOString(),
        endTime: endObj.toISOString(),
        notes: formState.notes,
      });
    } else {
      addManualTimeClockEntry({
        operator: formState.operator,
        startTime: startObj.toISOString(),
        endTime: endObj.toISOString(),
        notes: formState.notes,
      });
    }

    setIsModalOpen(false);
    setEditingEntryId(null);
  };

  const formPreviewMinutes = useMemo(() => {
    const s = combineDateAndTime(formState.date, formState.startTime);
    const e = combineDateAndTime(formState.endDate || formState.date, formState.endTime);
    if (!s || !e || e.getTime() <= s.getTime()) return null;
    return Math.max(1, Math.round((e.getTime() - s.getTime()) / 60000));
  }, [formState]);

  const activeOp = activeTimeClock ? getOperatorConfig(activeTimeClock.operator) : null;

  return (
    <div className="space-y-6 pb-8">
      {/* Header & Azioni Rapide */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5 text-sky-300" />
            </span>
            Timbrature &amp; Ore Negozio
          </h2>
          <p className="text-sm text-slate-300 mt-1">
            Panoramica delle ore dedicate alla gestione del negozio (Sara, Mattia e Insieme).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-sm shadow-lg shadow-sky-950/40 transition-all whitespace-nowrap"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            Inserisci Timbratura
          </button>
        </div>
      </div>

      {/* Sessione Live Attiva oppure Avvio Rapido anche da Finanza */}
      {activeTimeClock && activeOp ? (
        <div
          className={`rounded-2xl border bg-[#0d152a]/95 p-4 sm:p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between ${activeOp.activeBorderClass}`}
        >
          <div className="flex flex-wrap items-center gap-3.5">
            <span className="relative flex h-3.5 w-3.5 shrink-0">
              <span
                className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
                style={{ backgroundColor: activeOp.dotColor }}
              />
              <span
                className="relative inline-flex rounded-full h-3.5 w-3.5"
                style={{ backgroundColor: activeOp.dotColor }}
              />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Turno in corso
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-extrabold border ${activeOp.badgeClass}`}
                >
                  {activeTimeClock.operator === 'insieme' ? (
                    <Users className="w-3.5 h-3.5" />
                  ) : (
                    <User className="w-3.5 h-3.5" />
                  )}
                  {activeOp.label}
                </span>
              </div>
              <div className="flex items-baseline gap-3 mt-1">
                <span className="font-mono tabular-nums text-3xl font-black text-white">
                  {formatElapsedHMS(activeTimeClock.startTime, nowMs)}
                </span>
                <span className="text-xs font-semibold text-slate-300">
                  Entrata alle {formatTimeHM(activeTimeClock.startTime)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!confirmCancelActive ? (
              <button
                type="button"
                onClick={() => setConfirmCancelActive(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-800/80 hover:bg-rose-500/15 text-slate-300 hover:text-rose-200 border border-slate-600/70 hover:border-rose-400/50 text-xs font-bold whitespace-nowrap"
              >
                <X className="w-4 h-4" />
                Annulla
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 bg-rose-500/15 border border-rose-400/50 rounded-xl px-3 py-2">
                <span className="text-xs font-bold text-rose-200 whitespace-nowrap">
                  Scartare turno?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    cancelActiveClock();
                    setConfirmCancelActive(false);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
                >
                  Sì
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmCancelActive(false)}
                  className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-bold"
                >
                  No
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => clockOut()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-sm shadow-lg border border-rose-400/40 whitespace-nowrap"
            >
              <Square className="w-4 h-4 fill-current" />
              Timbra Uscita
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-700/80 bg-[#0d152a]/85 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm font-semibold text-slate-200">
            Nessuna timbratura attiva al momento. Puoi avviarla da qui o dalla pagina{' '}
            <span className="font-extrabold text-white">Carica Rapida</span>.
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {TIME_CLOCK_OPERATORS.map(op => (
              <button
                key={op.id}
                type="button"
                onClick={() => clockIn(op.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-extrabold transition-all whitespace-nowrap ${op.buttonClass}`}
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Timbra {op.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Filtri Periodo & Operatore */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between bg-[#0c1428]/90 border border-slate-700/80 rounded-2xl p-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'active_month', label: activePeriod.label },
              { id: 'last_7_days', label: '7 giorni' },
              { id: 'last_30_days', label: '30 giorni' },
              { id: 'current_year', label: `Anno ${new Date().getFullYear()}` },
              { id: 'all', label: 'Tutto' },
            ] as { id: PeriodFilter; label: string }[]
          ).map(p => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriodFilter(p.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition-colors whitespace-nowrap ${
                periodFilter === p.id
                  ? 'bg-sky-500 text-slate-950 shadow-sm'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700/80 hover:text-white border border-slate-700/70'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOperatorFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition-colors whitespace-nowrap ${
              operatorFilter === 'all'
                ? 'bg-white text-slate-950'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700/80 border border-slate-700/70'
            }`}
          >
            Tutti
          </button>
          {TIME_CLOCK_OPERATORS.map(op => (
            <button
              key={op.id}
              type="button"
              onClick={() => setOperatorFilter(op.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-all whitespace-nowrap ${
                operatorFilter === op.id
                  ? `${op.badgeClass} ring-1 ring-white/40`
                  : 'bg-slate-800/80 text-slate-300 border-slate-700/70 hover:bg-slate-700/80'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: op.dotColor }}
              />
              {op.label}
            </button>
          ))}
        </div>
      </div>

      {/* 4 KPI Cards Principali */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* KPI 1: Ore Totali */}
        <div className="rounded-2xl border border-slate-700/80 bg-[#0d152a]/90 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Ore Totali
            </span>
            <Clock className="w-4.5 h-4.5 text-sky-400" />
          </div>
          <div className="mt-3">
            <p className="font-mono tabular-nums text-3xl font-black text-white">
              {formatDurationMinutes(stats.totalMinutes)}
            </p>
            <p className="text-xs font-semibold text-slate-400 mt-1">
              Periodo: <span className="text-slate-200">{periodRange.label}</span>
            </p>
          </div>
        </div>

        {/* KPI 2: Media Giornaliera */}
        <div className="rounded-2xl border border-slate-700/80 bg-[#0d152a]/90 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Media per Giornata
            </span>
            <TrendingUp className="w-4.5 h-4.5 text-emerald-400" />
          </div>
          <div className="mt-3">
            <p className="font-mono tabular-nums text-3xl font-black text-emerald-300">
              {formatDurationMinutes(stats.avgMinutesPerActiveDay)}
            </p>
            <p className="text-xs font-semibold text-slate-300 mt-1">
              Su {stats.activeDaysCount} {stats.activeDaysCount === 1 ? 'giorno' : 'giorni'} di
              presenza
              <span className="text-slate-400">
                {' '}
                · {formatDurationMinutes(stats.avgMinutesPerCalendarDay)}/gg su {stats.calendarDays}{' '}
                gg
              </span>
            </p>
          </div>
        </div>

        {/* KPI 3: Accessi & Durata Media */}
        <div className="rounded-2xl border border-slate-700/80 bg-[#0d152a]/90 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Accessi &amp; Durata Media
            </span>
            <Timer className="w-4.5 h-4.5 text-fuchsia-400" />
          </div>
          <div className="mt-3">
            <div className="flex items-baseline gap-2.5">
              <p className="font-mono tabular-nums text-3xl font-black text-white">
                {stats.totalSessions}
              </p>
              <span className="text-xs font-bold text-slate-300">
                {stats.totalSessions === 1 ? 'accesso' : 'accessi'}
              </span>
            </div>
            <p className="text-xs font-semibold text-slate-300 mt-1">
              Media a turno:{' '}
              <span className="font-mono tabular-nums text-fuchsia-300 font-bold">
                {formatDurationMinutes(stats.avgMinutesPerSession)}
              </span>
            </p>
          </div>
        </div>

        {/* KPI 4: Ripartizione Sara / Mattia / Insieme */}
        <div className="rounded-2xl border border-slate-700/80 bg-[#0d152a]/90 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Ripartizione ({periodRange.label})
            </span>
            <Users className="w-4.5 h-4.5 text-indigo-300" />
          </div>

          <div className="mt-3 space-y-2">
            {TIME_CLOCK_OPERATORS.map(op => {
              const opData = stats.periodSplit[op.id];
              const pct =
                stats.periodTotalMinutes > 0
                  ? Math.round((opData.minutes / stats.periodTotalMinutes) * 100)
                  : 0;
              return (
                <div key={op.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-200 flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: op.dotColor }}
                      />
                      {op.label}
                    </span>
                    <span className="font-mono tabular-nums font-bold text-white">
                      {formatDurationMinutes(opData.minutes)}{' '}
                      <span className="text-slate-400 font-normal">({pct}%)</span>
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${pct}%`, backgroundColor: op.barColor }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Registro Cronologico Presenze */}
      <div className="rounded-2xl border border-slate-700/80 bg-[#0d152a]/90 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-700/80 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <Calendar className="w-5 h-5 text-sky-400" />
            <h3 className="text-base font-extrabold text-white">
              Registro Presenze
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-600/70 text-xs font-mono font-bold text-slate-200">
              {filteredEntries.length}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            In modalità <span className="text-emerald-300 font-bold">Insieme</span> viene conteggiata
            la durata effettiva della permanenza (es. 2h = 2h).
          </p>
        </div>

        {filteredEntries.length === 0 ? (
          <div className="p-10 text-center">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-800/90 border border-slate-700 flex items-center justify-center mb-3">
              <Clock className="w-6 h-6 text-slate-400" />
            </div>
            <p className="text-base font-bold text-white">
              Nessuna timbratura registrata per questo filtro
            </p>
            <p className="text-sm text-slate-400 mt-1 max-w-md mx-auto">
              Usa i tasti Sara, Mattia o Insieme nella pagina Carica Rapida quando entri in negozio,
              oppure inserisci un turno manualmente.
            </p>
            <button
              type="button"
              onClick={openAddModal}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-extrabold border border-slate-600 transition-colors"
            >
              <Plus className="w-4 h-4 text-sky-400" />
              Aggiungi una timbratura manuale
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/90">
            {filteredEntries.map(entry => {
              const op = getOperatorConfig(entry.operator);
              const isDeleting = confirmDeleteId === entry.id;

              return (
                <div
                  key={entry.id}
                  className="px-4 sm:px-5 py-3.5 hover:bg-slate-800/40 transition-colors flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
                >
                  <div className="flex flex-wrap items-center gap-3 sm:gap-4 min-w-0">
                    {/* Data */}
                    <div className="min-w-[130px]">
                      <p className="text-sm font-extrabold text-white capitalize">
                        {formatDateFull(entry.startTime)}
                      </p>
                      <p className="text-xs font-mono tabular-nums text-slate-300 mt-0.5">
                        {formatTimeHM(entry.startTime)} &rarr; {formatTimeHM(entry.endTime)}
                      </p>
                    </div>

                    {/* Chi */}
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-extrabold border shrink-0 ${op.badgeClass}`}
                    >
                      {entry.operator === 'insieme' ? (
                        <Users className="w-3.5 h-3.5" />
                      ) : (
                        <User className="w-3.5 h-3.5" />
                      )}
                      {op.label}
                    </span>

                    {/* Note */}
                    {entry.notes && (
                      <p className="text-xs text-slate-300 bg-slate-900/70 border border-slate-700/70 rounded-lg px-2.5 py-1 truncate max-w-md">
                        {entry.notes}
                      </p>
                    )}
                  </div>

                  {/* Durata + Azioni */}
                  <div className="flex items-center justify-between md:justify-end gap-3 shrink-0">
                    <span className="font-mono tabular-nums text-base sm:text-lg font-black text-white bg-slate-900/80 border border-slate-700/80 px-3 py-1 rounded-xl">
                      {formatDurationMinutes(entry.durationMinutes)}
                    </span>

                    {!isDeleting ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(entry)}
                          className="p-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition-colors"
                          title="Modifica orari o operatore"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(entry.id)}
                          className="p-2 rounded-xl bg-slate-800/80 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 border border-slate-700 hover:border-rose-400/50 transition-colors"
                          title="Elimina timbratura"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 bg-rose-500/15 border border-rose-400/50 rounded-xl px-2.5 py-1.5">
                        <span className="text-xs font-bold text-rose-200 whitespace-nowrap">
                          Eliminare?
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            deleteTimeClockEntry(entry.id);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2 py-0.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
                        >
                          Sì
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-0.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-bold"
                        >
                          No
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Aggiunta / Modifica Timbratura */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-600/80 bg-[#0d152a] shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-700/80 flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">
                {editingEntryId ? 'Modifica Timbratura' : 'Inserisci Timbratura Manuale'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="p-5 space-y-4">
              {/* Chi */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-2">
                  Chi era in negozio
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {TIME_CLOCK_OPERATORS.map(op => (
                    <button
                      key={op.id}
                      type="button"
                      onClick={() => setFormState(prev => ({ ...prev, operator: op.id }))}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 ${
                        formState.operator === op.id
                          ? `${op.badgeClass} ring-2 ring-white/40`
                          : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:bg-slate-800'
                      }`}
                    >
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: op.dotColor }}
                      />
                      {op.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Entrata */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">
                    Data Entrata
                  </label>
                  <input
                    type="date"
                    required
                    value={formState.date}
                    onChange={e =>
                      setFormState(prev => ({
                        ...prev,
                        date: e.target.value,
                        endDate: prev.endDate === prev.date ? e.target.value : prev.endDate,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-600 text-sm text-white focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">
                    Ora Entrata
                  </label>
                  <input
                    type="time"
                    required
                    value={formState.startTime}
                    onChange={e => setFormState(prev => ({ ...prev, startTime: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-600 text-sm text-white font-mono focus:outline-none focus:border-sky-400"
                  />
                </div>
              </div>

              {/* Uscita */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">
                    Data Uscita
                  </label>
                  <input
                    type="date"
                    required
                    value={formState.endDate}
                    onChange={e => setFormState(prev => ({ ...prev, endDate: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-600 text-sm text-white focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">
                    Ora Uscita
                  </label>
                  <input
                    type="time"
                    required
                    value={formState.endTime}
                    onChange={e => setFormState(prev => ({ ...prev, endTime: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-600 text-sm text-white font-mono focus:outline-none focus:border-sky-400"
                  />
                </div>
              </div>

              {/* Anteprima Durata */}
              <div className="rounded-xl bg-slate-900/90 border border-slate-700/80 px-3.5 py-2.5 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-300">Durata calcolata</span>
                <span className="font-mono tabular-nums text-sm font-black text-sky-300">
                  {formPreviewMinutes !== null ? formatDurationMinutes(formPreviewMinutes) : '—'}
                </span>
              </div>

              {/* Note */}
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  Note (facoltativo)
                </label>
                <input
                  type="text"
                  value={formState.notes}
                  onChange={e => setFormState(prev => ({ ...prev, notes: e.target.value }))}
                  placeholder="Es. Ricarica settimanale, pulizia macchine, consegna..."
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-600 text-sm text-white placeholder-slate-400 focus:outline-none focus:border-sky-400"
                />
              </div>

              {formError && (
                <div className="flex items-center gap-2 text-xs font-bold text-rose-300 bg-rose-500/15 border border-rose-400/50 rounded-xl px-3 py-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-600"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold shadow-lg"
                >
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  {editingEntryId ? 'Salva Modifiche' : 'Registra Timbratura'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
