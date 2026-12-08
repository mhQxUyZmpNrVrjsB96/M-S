import React, { useState, useMemo } from 'react';
import {
  BarChart3,
  Calendar,
  Award,
  ChevronLeft,
  ChevronRight,
  Lock,
  CheckCircle2,
  X,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { useVending } from '../context/VendingContext';
import { formatEuro, formatPercent, CATEGORY_META, getMachineDisplayName } from '../utils/vendingUtils';
import {
  ITALIAN_MONTHS,
  buildPeriodId,
  formatPeriodLabel,
  getSessionsForPeriod,
  getPreviousMonth,
  getNextMonth,
} from '../utils/monthlyPeriodUtils';
import { ProductCategory } from '../types';

const SHORT_ITALIAN_MONTHS = [
  'Gen',
  'Feb',
  'Mar',
  'Apr',
  'Mag',
  'Giu',
  'Lug',
  'Ago',
  'Set',
  'Ott',
  'Nov',
  'Dic',
] as const;

const CATEGORY_COLORS: Record<ProductCategory, string> = {
  caffe_calde: '#fbbf24',     // amber-400
  bevande_fredde: '#38bdf8',  // sky-400
  snack_dolci: '#fb7185',     // rose-400
  snack_salati: '#fb923c',    // orange-400
  freschi_healthy: '#34d399', // emerald-400
  utilities: '#a78bfa',       // violet-400
};

type PeriodFilter = 'all' | 'year' | 'month' | '30days' | '7days' | 'today';
type MonthlyChartMetric = 'financial' | 'revenue' | 'units';

interface MonthlyChartRow {
  periodId: string;
  year: number;
  month: number;
  shortMonth: string;
  fullLabel: string;
  revenue: number;
  cost: number;
  profit: number;
  units: number;
  marginPct: number;
  sessionsCount: number;
  status: 'closed' | 'open' | 'recorded' | 'empty';
}

function parsePeriodId(periodId: string): { year: number; month: number } {
  const [yStr, mStr] = periodId.split('-');
  const now = new Date();
  const year = parseInt(yStr, 10) || now.getFullYear();
  const month = Math.max(1, Math.min(12, parseInt(mStr, 10) || now.getMonth() + 1));
  return { year, month };
}

export const AnalyticsDashboard: React.FC = () => {
  const { restockHistory, machines, products, activePeriod, monthlyClosures } = useVending();

  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('all');
  const [selectedMonthId, setSelectedMonthId] = useState<string>(() => activePeriod.id);
  const [chartYear, setChartYear] = useState<number>(() => activePeriod.year);
  const [monthlyChartMetric, setMonthlyChartMetric] = useState<MonthlyChartMetric>('financial');
  const [activeMetric, setActiveMetric] = useState<'revenue' | 'profit' | 'units'>('revenue');

  // Mappa rapida chiusure mensili per periodId
  const closuresByPeriodId = useMemo(() => {
    const map = new Map<string, (typeof monthlyClosures)[number]>();
    for (const c of monthlyClosures) {
      map.set(c.periodId, c);
    }
    return map;
  }, [monthlyClosures]);

  // Anni disponibili (copre anno aperto, anno corrente, anno precedente e tutti gli anni nello storico/chiusure)
  const availableYears = useMemo(() => {
    const years = new Set<number>();
    const currentYear = new Date().getFullYear();
    years.add(currentYear);
    years.add(activePeriod.year);
    years.add(chartYear);
    for (const c of monthlyClosures) {
      if (c.year) years.add(c.year);
    }
    for (const s of restockHistory) {
      if (s.periodId) {
        const y = parseInt(s.periodId.split('-')[0], 10);
        if (!isNaN(y)) years.add(y);
      } else {
        const d = new Date(s.timestamp);
        if (!isNaN(d.getTime())) years.add(d.getFullYear());
      }
    }
    const minYear = Math.min(...Array.from(years));
    years.add(minYear - 1);
    return Array.from(years).sort((a, b) => b - a);
  }, [activePeriod.year, chartYear, monthlyClosures, restockHistory]);

  const selectedMonthParsed = useMemo(() => parsePeriodId(selectedMonthId), [selectedMonthId]);
  const selectedMonthLabel = useMemo(
    () => formatPeriodLabel(selectedMonthParsed.year, selectedMonthParsed.month),
    [selectedMonthParsed]
  );
  const selectedMonthClosure = closuresByPeriodId.get(selectedMonthId);

  const handleSelectMonth = (periodId: string) => {
    const { year } = parsePeriodId(periodId);
    setSelectedMonthId(periodId);
    setChartYear(year);
    setPeriodFilter('month');
  };

  const handleStepMonth = (delta: -1 | 1) => {
    const { year, month } = parsePeriodId(selectedMonthId);
    const next = delta === -1 ? getPreviousMonth(year, month) : getNextMonth(year, month);
    const nextId = buildPeriodId(next.year, next.month);
    handleSelectMonth(nextId);
  };

  // Dati aggregati per TUTTI I 12 MESI dell'anno selezionato (indipendente dal filtro singolo mese)
  const allMonthsChartData = useMemo<MonthlyChartRow[]>(() => {
    return Array.from({ length: 12 }, (_, idx) => {
      const month = idx + 1;
      const periodId = buildPeriodId(chartYear, month);
      const closure = closuresByPeriodId.get(periodId);

      if (closure) {
        const revenue = Number((closure.totalRevenue || 0).toFixed(2));
        const cost = Number((closure.totalCost || 0).toFixed(2));
        const profit = Number((closure.grossProfit ?? (revenue - cost)).toFixed(2));
        const units = closure.totalUnitsSold || 0;
        const marginPct = revenue > 0 ? (profit / revenue) * 100 : 0;

        return {
          periodId,
          year: chartYear,
          month,
          shortMonth: SHORT_ITALIAN_MONTHS[idx],
          fullLabel: formatPeriodLabel(chartYear, month),
          revenue,
          cost,
          profit,
          units,
          marginPct,
          sessionsCount: closure.sessionsCount || 0,
          status: 'closed',
        };
      }

      const monthSessions = getSessionsForPeriod(
        restockHistory,
        { id: periodId, year: chartYear, month },
        monthlyClosures
      );

      let revenue = 0;
      let cost = 0;
      let profit = 0;
      let units = 0;

      for (const s of monthSessions) {
        revenue += s.totalRevenue || 0;
        cost += s.totalCost || 0;
        profit += s.totalProfit !== undefined ? s.totalProfit : (s.totalRevenue || 0) - (s.totalCost || 0);
        units += s.totalSold || 0;
      }

      revenue = Number(revenue.toFixed(2));
      cost = Number(cost.toFixed(2));
      profit = Number(profit.toFixed(2));
      const marginPct = revenue > 0 ? (profit / revenue) * 100 : 0;

      const status: MonthlyChartRow['status'] =
        periodId === activePeriod.id
          ? 'open'
          : monthSessions.length > 0
          ? 'recorded'
          : 'empty';

      return {
        periodId,
        year: chartYear,
        month,
        shortMonth: SHORT_ITALIAN_MONTHS[idx],
        fullLabel: formatPeriodLabel(chartYear, month),
        revenue,
        cost,
        profit,
        units,
        marginPct,
        sessionsCount: monthSessions.length,
        status,
      };
    });
  }, [chartYear, closuresByPeriodId, restockHistory, monthlyClosures, activePeriod.id]);

  // Riepilogo annuale per la scheda "Tutti i 12 Mesi"
  const yearlyOverview = useMemo(() => {
    let totalRevenue = 0;
    let totalProfit = 0;
    let totalUnits = 0;
    let activeMonthsCount = 0;
    let bestMonth: MonthlyChartRow | null = null;

    for (const row of allMonthsChartData) {
      totalRevenue += row.revenue;
      totalProfit += row.profit;
      totalUnits += row.units;
      if (row.revenue > 0 || row.units > 0) {
        activeMonthsCount += 1;
        if (!bestMonth || row.revenue > bestMonth.revenue) {
          bestMonth = row;
        }
      }
    }

    return {
      totalRevenue: Number(totalRevenue.toFixed(2)),
      totalProfit: Number(totalProfit.toFixed(2)),
      totalUnits,
      activeMonthsCount,
      bestMonth,
    };
  }, [allMonthsChartData]);

  // Filtra sessioni per periodo selezionato (rispettando periodId contabile sul filtro Mese e Annuale)
  const filteredSessions = useMemo(() => {
    if (periodFilter === 'month') {
      return getSessionsForPeriod(
        restockHistory,
        { id: selectedMonthId, year: selectedMonthParsed.year, month: selectedMonthParsed.month },
        monthlyClosures
      );
    }

    if (periodFilter === 'year') {
      return restockHistory.filter(session => {
        if (session.periodId) {
          return session.periodId.startsWith(`${chartYear}-`);
        }
        const d = new Date(session.timestamp);
        return !isNaN(d.getTime()) && d.getFullYear() === chartYear;
      });
    }

    const now = new Date();
    const nowTime = now.getTime();

    return restockHistory.filter(session => {
      const sessionDate = new Date(session.timestamp);
      const sessionTime = sessionDate.getTime();
      const diffHours = (nowTime - sessionTime) / (1000 * 3600);

      if (periodFilter === 'today') return diffHours <= 24;
      if (periodFilter === '7days') return diffHours <= 24 * 7;
      if (periodFilter === '30days') return diffHours <= 24 * 30;
      return true;
    });
  }, [restockHistory, periodFilter, selectedMonthId, selectedMonthParsed, monthlyClosures, chartYear]);

  // KPI Numerici Globali del Periodo
  const numericalSummary = useMemo(() => {
    let totalRevenue = 0;
    let totalCost = 0;
    let totalUnits = 0;

    for (const s of filteredSessions) {
      totalRevenue += s.totalRevenue || 0;
      totalCost += s.totalCost || 0;
      totalUnits += s.totalSold || 0;
    }

    const totalProfit = totalRevenue - totalCost;
    const marginPct = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;
    const avgTicket = totalUnits > 0 ? totalRevenue / totalUnits : 0;
    const avgProfitPerUnit = totalUnits > 0 ? totalProfit / totalUnits : 0;

    // Calcolo giorni del periodo selezionato
    const now = new Date();
    const toUtcDayMs = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    let periodDays = 1;
    if (periodFilter === 'today') {
      periodDays = 1;
    } else if (periodFilter === '7days') {
      periodDays = 7;
    } else if (periodFilter === '30days') {
      periodDays = 30;
    } else if (periodFilter === 'month') {
      const daysInSelectedMonth = new Date(selectedMonthParsed.year, selectedMonthParsed.month, 0).getDate();
      const isCurrentCalendarMonth =
        selectedMonthParsed.year === now.getFullYear() &&
        selectedMonthParsed.month === now.getMonth() + 1;
      if (isCurrentCalendarMonth && !selectedMonthClosure) {
        periodDays = Math.max(1, now.getDate());
      } else {
        periodDays = daysInSelectedMonth;
      }
    } else if (periodFilter === 'year') {
      if (chartYear === now.getFullYear()) {
        periodDays = Math.max(1, Math.round((toUtcDayMs(now) - Date.UTC(chartYear, 0, 1)) / 86400000) + 1);
      } else {
        const isLeap = (chartYear % 4 === 0 && chartYear % 100 !== 0) || chartYear % 400 === 0;
        periodDays = isLeap ? 366 : 365;
      }
    } else {
      // 'all': giorni dalla prima sessione registrata ad oggi (incluso)
      if (filteredSessions.length > 0) {
        const minTs = Math.min(...filteredSessions.map(s => new Date(s.timestamp).getTime()));
        const startDayMs = toUtcDayMs(new Date(minTs));
        const endDayMs = toUtcDayMs(now);
        periodDays = Math.max(1, Math.round((endDayMs - startDayMs) / 86400000) + 1);
      } else {
        periodDays = 1;
      }
    }

    const dailyAvgRevenue = totalRevenue / periodDays;
    const dailyAvgUnits = totalUnits / periodDays;

    return {
      totalRevenue,
      totalCost,
      totalProfit,
      marginPct,
      totalUnits,
      avgTicket,
      avgProfitPerUnit,
      uniqueDays: periodDays,
      dailyAvgRevenue,
      dailyAvgUnits,
      sessionCount: filteredSessions.length,
    };
  }, [filteredSessions, periodFilter, selectedMonthParsed, selectedMonthClosure, chartYear]);

  // Dati Serie Storica per Grafico ad Area (Andamento Temporale)
  const timelineData = useMemo(() => {
    const map = new Map<string, { date: string; fullDate: string; revenue: number; cost: number; profit: number; units: number }>();

    const sorted = [...filteredSessions].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    for (const s of sorted) {
      const d = new Date(s.timestamp);
      const key = d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
      const fullDate = d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric' });

      const current = map.get(key) || { date: key, fullDate, revenue: 0, cost: 0, profit: 0, units: 0 };
      current.revenue += s.totalRevenue || 0;
      current.cost += s.totalCost || 0;
      current.profit += s.totalProfit || 0;
      current.units += s.totalSold || 0;
      map.set(key, current);
    }

    return Array.from(map.values());
  }, [filteredSessions]);

  // Dati Ripartizione per Categoria (Torta / Donut)
  const categoryData = useMemo(() => {
    const stats: Record<ProductCategory, { name: string; category: ProductCategory; value: number; cost: number; units: number }> = {
      caffe_calde: { name: 'Caffè & Calde', category: 'caffe_calde', value: 0, cost: 0, units: 0 },
      bevande_fredde: { name: 'Bevande Fredde', category: 'bevande_fredde', value: 0, cost: 0, units: 0 },
      snack_dolci: { name: 'Snack Dolci', category: 'snack_dolci', value: 0, cost: 0, units: 0 },
      snack_salati: { name: 'Snack Salati', category: 'snack_salati', value: 0, cost: 0, units: 0 },
      freschi_healthy: { name: 'Freschi & Healthy', category: 'freschi_healthy', value: 0, cost: 0, units: 0 },
      utilities: { name: 'Utilities / Varie', category: 'utilities', value: 0, cost: 0, units: 0 },
    };

    for (const s of filteredSessions) {
      const hasItems = (s.items || []).some(it => (it.unitsSold || 0) > 0 || (it.revenue || 0) > 0);
      if (s.coffeeDispenses !== undefined && !hasItems) {
        stats.caffe_calde.value += s.totalRevenue || 0;
        stats.caffe_calde.cost += s.totalCost || 0;
        stats.caffe_calde.units += s.coffeeDispenses || s.totalSold || 0;
      }

      for (const item of s.items || []) {
        const prod = products.find(p => p.id === item.productId);
        const cat = (prod?.category || 'bevande_fredde') as ProductCategory;
        if (stats[cat]) {
          stats[cat].value += item.revenue;
          stats[cat].cost += item.cost;
          stats[cat].units += item.unitsSold;
        }
      }
    }

    return Object.values(stats).filter(s => s.value > 0 || s.units > 0);
  }, [filteredSessions, products]);

  // Confronto Performance tra i Distributori (Bar Chart)
  const machineComparisonData = useMemo(() => {
    return machines.map(m => {
      const machineSessions = filteredSessions.filter(s => s.machineId === m.id);
      const revenue = machineSessions.reduce((sum, s) => sum + s.totalRevenue, 0);
      const cost = machineSessions.reduce((sum, s) => sum + s.totalCost, 0);
      const profit = revenue - cost;
      const units = machineSessions.reduce((sum, s) => sum + s.totalSold, 0);

      return {
        name: getMachineDisplayName(m),
        fullName: getMachineDisplayName(m),
        revenue,
        cost,
        profit,
        units,
      };
    });
  }, [machines, filteredSessions]);

  // Top Prodotti Bestseller per volume e utile
  const topProducts = useMemo(() => {
    const map = new Map<string, { id: string; name: string; category: ProductCategory; units: number; revenue: number; cost: number; profit: number }>();

    for (const s of filteredSessions) {
      for (const item of s.items || []) {
        const existing = map.get(item.productId) || {
          id: item.productId,
          name: item.productName,
          category: 'bevande_fredde',
          units: 0,
          revenue: 0,
          cost: 0,
          profit: 0,
        };
        const prod = products.find(p => p.id === item.productId);
        if (prod) existing.category = prod.category;

        existing.units += item.unitsSold;
        existing.revenue += item.revenue;
        existing.cost += item.cost;
        existing.profit += item.profit;
        map.set(item.productId, existing);
      }
    }

    return Array.from(map.values()).sort((a, b) => b.units - a.units).slice(0, 8);
  }, [filteredSessions, products]);

  // Etichetta leggibile del periodo attivo per le intestazioni dei grafici
  const activePeriodBadgeText = useMemo(() => {
    if (periodFilter === 'month') return selectedMonthLabel;
    if (periodFilter === 'year') return `Anno ${chartYear}`;
    if (periodFilter === '30days') return 'Ultimi 30 Giorni';
    if (periodFilter === '7days') return 'Ultimi 7 Giorni';
    if (periodFilter === 'today') return 'Ultime 24 Ore';
    return 'Tutto lo Storico';
  }, [periodFilter, selectedMonthLabel, chartYear]);

  // Tooltip custom ricco per il grafico 12 mesi
  const renderMonthlyTooltip = ({
    active,
    payload,
  }: {
    active?: boolean;
    payload?: ReadonlyArray<{ payload?: MonthlyChartRow }>;
  }) => {
    if (!active || !payload || payload.length === 0) return null;
    const row = payload[0]?.payload;
    if (!row) return null;

    const statusBadge =
      row.status === 'closed'
        ? { label: 'Chiuso', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
        : row.status === 'open'
        ? { label: 'Mese aperto', cls: 'bg-blue-50 text-blue-700 border-blue-200' }
        : row.status === 'recorded'
        ? { label: 'Registrato', cls: 'bg-stone-100 text-stone-600 border-stone-200' }
        : { label: 'Nessun dato', cls: 'bg-stone-50 text-stone-400 border-stone-200' };

    return (
      <div className="bg-white rounded-xl border border-stone-200 shadow-lg p-3 text-xs min-w-[210px]">
        <div className="flex items-center justify-between gap-3 pb-2 mb-2 border-b border-stone-100">
          <span className="font-bold text-stone-900">{row.fullLabel}</span>
          <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${statusBadge.cls}`}>
            {statusBadge.label}
          </span>
        </div>
        <div className="space-y-1.5 font-mono tabular-nums">
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-stone-500">Fatturato</span>
            <span className="font-bold text-blue-700">{formatEuro(row.revenue)}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-stone-500">Costo Merci FIFO</span>
            <span className="font-semibold text-stone-600">{formatEuro(row.cost)}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-stone-500">Utile Lordo</span>
            <span className={`font-bold ${row.profit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
              {formatEuro(row.profit)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 pt-1 border-t border-stone-100">
            <span className="font-sans text-stone-500">Pezzi venduti</span>
            <span className="font-bold text-purple-700">{row.units} pz</span>
          </div>
          {row.revenue > 0 && (
            <div className="flex items-center justify-between gap-4">
              <span className="font-sans text-stone-500">Margine</span>
              <span className="font-semibold text-stone-800">{formatPercent(row.marginPct)}</span>
            </div>
          )}
        </div>
        <p className="mt-2 pt-1.5 border-t border-stone-100 text-[10px] text-stone-400">
          Clicca sulla barra per aprire il dettaglio del mese
        </p>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Intestazione Statistiche & Filtro Periodo + Selettore Mese */}
      <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-2xs space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center space-x-2 px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 text-xs font-semibold mb-2">
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Analisi Statistica &amp; Grafici Interattivi</span>
            </div>
            <h2 className="text-xl font-bold text-stone-900">
              Statistiche, Numeriche &amp; Grafici di Rendimento
            </h2>
            <p className="text-xs text-stone-500 mt-1">
              Visualizzazione analitica dei flussi di vendita, confronto di tutti i 12 mesi, redditività per categoria e distributori.
            </p>
          </div>

          {/* Filtri Rapidi Periodo */}
          <div className="flex flex-wrap items-center gap-1.5 bg-stone-100 p-1.5 rounded-xl text-xs font-semibold">
            <button
              type="button"
              onClick={() => setPeriodFilter('all')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                periodFilter === 'all' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Tutto lo Storico
            </button>
            <button
              type="button"
              onClick={() => setPeriodFilter('year')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                periodFilter === 'year' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Anno {chartYear}
            </button>
            <button
              type="button"
              onClick={() => setPeriodFilter('30days')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                periodFilter === '30days' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Ultimi 30 Giorni
            </button>
            <button
              type="button"
              onClick={() => setPeriodFilter('7days')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                periodFilter === '7days' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Ultimi 7 Giorni
            </button>
            <button
              type="button"
              onClick={() => setPeriodFilter('today')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                periodFilter === 'today' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Ultime 24 Ore
            </button>
          </div>
        </div>

        {/* Barra Selezione Singolo Mese */}
        <div className="pt-3 border-t border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-600">
              <Calendar className="w-4 h-4 text-blue-600" />
              <span>Scegli il mese:</span>
            </span>

            <div
              className={`inline-flex items-center rounded-xl border p-1 transition-colors ${
                periodFilter === 'month'
                  ? 'bg-blue-50/70 border-blue-300 shadow-2xs'
                  : 'bg-stone-50 border-stone-200'
              }`}
            >
              <button
                type="button"
                onClick={() => handleStepMonth(-1)}
                className="p-1.5 rounded-lg text-stone-600 hover:text-stone-900 hover:bg-white transition-colors cursor-pointer"
                title="Mese precedente"
                aria-label="Mese precedente"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <select
                aria-label="Seleziona mese"
                value={selectedMonthParsed.month}
                onChange={(e) => {
                  const m = parseInt(e.target.value, 10);
                  handleSelectMonth(buildPeriodId(selectedMonthParsed.year, m));
                }}
                className="bg-transparent text-xs font-bold text-stone-900 px-2 py-1 focus:outline-none cursor-pointer"
              >
                {ITALIAN_MONTHS.map((monthName, idx) => {
                  const mNum = idx + 1;
                  const pid = buildPeriodId(selectedMonthParsed.year, mNum);
                  const isClosed = closuresByPeriodId.has(pid);
                  const isOpen = pid === activePeriod.id;
                  const suffix = isClosed ? ' (Chiuso)' : isOpen ? ' (Aperto)' : '';
                  return (
                    <option key={mNum} value={mNum}>
                      {monthName}
                      {suffix}
                    </option>
                  );
                })}
              </select>

              <select
                aria-label="Seleziona anno"
                value={selectedMonthParsed.year}
                onChange={(e) => {
                  const y = parseInt(e.target.value, 10);
                  handleSelectMonth(buildPeriodId(y, selectedMonthParsed.month));
                }}
                className="bg-transparent text-xs font-bold font-mono text-stone-800 px-1.5 py-1 border-l border-stone-200 focus:outline-none cursor-pointer"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => handleStepMonth(1)}
                className="p-1.5 rounded-lg text-stone-600 hover:text-stone-900 hover:bg-white transition-colors cursor-pointer"
                title="Mese successivo"
                aria-label="Mese successivo"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {periodFilter !== 'month' && (
              <button
                type="button"
                onClick={() => handleSelectMonth(activePeriod.id)}
                className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Vai a {activePeriod.label}
              </button>
            )}
          </div>

          {/* Indicatore filtro mese attivo */}
          <div className="flex items-center gap-2 text-xs">
            {periodFilter === 'month' ? (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-900">
                {selectedMonthClosure ? (
                  <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : selectedMonthId === activePeriod.id ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                ) : (
                  <Calendar className="w-3.5 h-3.5 text-stone-500 shrink-0" />
                )}
                <span className="font-semibold">
                  {selectedMonthLabel}
                  {selectedMonthClosure
                    ? ' · Chiuso'
                    : selectedMonthId === activePeriod.id
                    ? ' · Mese aperto'
                    : ''}
                </span>
                <span className="text-blue-700/75 font-mono">
                  ({numericalSummary.sessionCount} {numericalSummary.sessionCount === 1 ? 'sessione' : 'sessioni'})
                </span>
                <button
                  type="button"
                  onClick={() => setPeriodFilter('all')}
                  className="ml-1 p-0.5 rounded hover:bg-blue-100 text-blue-700 cursor-pointer"
                  title="Torna a tutto lo storico"
                  aria-label="Rimuovi filtro mese"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <span className="text-stone-500">
                Vista attiva: <strong className="text-stone-800">{activePeriodBadgeText}</strong>{' '}
                <span className="font-mono text-stone-400">({numericalSummary.sessionCount} sessioni)</span>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* RIEPILOGO NUMERICO A 5 METRICHE CHIAVE */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="bg-white p-4 rounded-xl border border-stone-200 shadow-2xs">
          <span className="text-3xs font-semibold uppercase text-stone-400 block tracking-wider">
            Fatturato · {activePeriodBadgeText}
          </span>
          <span className="text-2xl font-bold font-mono tabular-nums text-stone-900 mt-1 block">
            {formatEuro(numericalSummary.totalRevenue)}
          </span>
          <span className="text-2xs text-stone-500 mt-1 block">
            Media giornaliera: <strong className="font-mono tabular-nums">{formatEuro(numericalSummary.dailyAvgRevenue)}</strong>
          </span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-stone-200 shadow-2xs">
          <span className="text-3xs font-semibold uppercase text-stone-400 block tracking-wider">Pezzi Erogati</span>
          <span className="text-2xl font-bold font-mono tabular-nums text-blue-700 mt-1 block">
            {numericalSummary.totalUnits} <span className="text-xs font-normal text-stone-400">pz</span>
          </span>
          <span className="text-2xs text-stone-500 mt-1 block">
            Media: <strong className="font-mono tabular-nums">{Math.round(numericalSummary.dailyAvgUnits)} pz/giorno</strong>
          </span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-stone-200 shadow-2xs">
          <span className="text-3xs font-semibold uppercase text-stone-400 block tracking-wider">Costo Merci (COGS)</span>
          <span className="text-2xl font-bold font-mono tabular-nums text-stone-600 mt-1 block">
            {formatEuro(numericalSummary.totalCost)}
          </span>
          <span className="text-2xs text-stone-500 mt-1 block">Base FIFO su lotti acquisto</span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-stone-200 shadow-2xs">
          <span className="text-3xs font-semibold uppercase text-stone-400 block tracking-wider">Guadagno Lordo Merci</span>
          <div className="flex items-baseline space-x-1.5 mt-1">
            <span className={`text-2xl font-bold font-mono tabular-nums ${numericalSummary.totalProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
              {formatEuro(numericalSummary.totalProfit)}
            </span>
            <span className="text-2xs font-bold font-mono tabular-nums text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
              {formatPercent(numericalSummary.marginPct)}
            </span>
          </div>
          <span className="text-2xs text-stone-500 mt-1 block">Margine operativo sulle vendite</span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-stone-200 shadow-2xs col-span-2 lg:col-span-1">
          <span className="text-3xs font-semibold uppercase text-stone-400 block tracking-wider">Scontrino Medio</span>
          <span className="text-2xl font-bold font-mono tabular-nums text-purple-700 mt-1 block">
            {formatEuro(numericalSummary.avgTicket)}
          </span>
          <span className="text-2xs text-stone-500 mt-1 block">
            Utile medio/pezzo: <strong className="font-mono tabular-nums">{formatEuro(numericalSummary.avgProfitPerUnit)}</strong>
          </span>
        </div>
      </div>

      {/* NUOVO GRAFICO: CONFRONTO MENSILE — TUTTI I 12 MESI DELL'ANNO */}
      <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-2xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div>
            <h3 className="text-base font-bold text-stone-900">
              Confronto Mensile — Tutti i 12 Mesi ({chartYear})
            </h3>
            <p className="text-xs text-stone-500 mt-0.5">
              Panoramica completa da Gennaio a Dicembre. Clicca su una barra o su un mese qui sotto per filtrare l&apos;intera pagina su quel mese.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Selettore Anno Grafico */}
            <div className="inline-flex items-center rounded-lg border border-stone-200 bg-stone-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setChartYear(y => y - 1)}
                className="p-1.5 rounded-md text-stone-600 hover:text-stone-900 hover:bg-white transition-colors cursor-pointer"
                title="Anno precedente"
                aria-label="Anno precedente"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <select
                aria-label="Anno grafico mensile"
                value={chartYear}
                onChange={(e) => setChartYear(parseInt(e.target.value, 10))}
                className="bg-transparent font-bold font-mono text-stone-900 px-2 py-1 focus:outline-none cursor-pointer"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setChartYear(y => y + 1)}
                className="p-1.5 rounded-md text-stone-600 hover:text-stone-900 hover:bg-white transition-colors cursor-pointer"
                title="Anno successivo"
                aria-label="Anno successivo"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Selettore Metrica Grafico 12 Mesi */}
            <div className="inline-flex items-center gap-1 bg-stone-100 p-1 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setMonthlyChartMetric('financial')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  monthlyChartMetric === 'financial'
                    ? 'bg-white text-stone-900 shadow-2xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Fatturato &amp; Utile (€)
              </button>
              <button
                type="button"
                onClick={() => setMonthlyChartMetric('revenue')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  monthlyChartMetric === 'revenue'
                    ? 'bg-blue-600 text-white'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Solo Fatturato
              </button>
              <button
                type="button"
                onClick={() => setMonthlyChartMetric('units')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  monthlyChartMetric === 'units'
                    ? 'bg-purple-600 text-white'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Pezzi (pz)
              </button>
            </div>
          </div>
        </div>

        {/* Riepilogo sintetico Anno */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
          <div className="px-3.5 py-2.5 rounded-xl bg-stone-50 border border-stone-200/80">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 block">
              Totale Fatturato {chartYear}
            </span>
            <span className="text-base font-bold font-mono tabular-nums text-stone-900 mt-0.5 block">
              {formatEuro(yearlyOverview.totalRevenue)}
            </span>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-stone-50 border border-stone-200/80">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 block">
              Totale Utile Lordo {chartYear}
            </span>
            <span className={`text-base font-bold font-mono tabular-nums mt-0.5 block ${yearlyOverview.totalProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
              {formatEuro(yearlyOverview.totalProfit)}
            </span>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-stone-50 border border-stone-200/80">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 block">
              Pezzi Venduti {chartYear}
            </span>
            <span className="text-base font-bold font-mono tabular-nums text-purple-700 mt-0.5 block">
              {yearlyOverview.totalUnits} <span className="text-xs font-normal text-stone-400">pz</span>
            </span>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-stone-50 border border-stone-200/80">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 block">
              Mese Migliore ({chartYear})
            </span>
            {yearlyOverview.bestMonth ? (
              <span className="text-sm font-bold text-stone-900 mt-0.5 block truncate">
                {yearlyOverview.bestMonth.fullLabel.split(' ')[0]}{' '}
                <span className="font-mono tabular-nums text-blue-700">
                  {formatEuro(yearlyOverview.bestMonth.revenue)}
                </span>
              </span>
            ) : (
              <span className="text-sm font-semibold text-stone-400 mt-0.5 block">—</span>
            )}
          </div>
        </div>

        {/* BarChart 12 mesi */}
        <div className="h-76 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={allMonthsChartData}
              margin={{ top: 10, right: 12, left: -12, bottom: 4 }}
              barGap={3}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148, 184, 244, 0.18)" />
              <XAxis
                dataKey="shortMonth"
                tick={{ fontSize: 11, fill: '#e2e8f0', fontWeight: 700 }}
                tickLine={false}
                axisLine={{ stroke: 'rgba(148, 184, 244, 0.28)' }}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#cbd5e1' }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(val) => (monthlyChartMetric === 'units' ? `${val}` : `€${val}`)}
              />
              <Tooltip content={renderMonthlyTooltip} cursor={{ fill: 'rgba(56, 189, 248, 0.12)' }} />
              {monthlyChartMetric === 'financial' && (
                <Legend
                  formatter={(value) => (value === 'revenue' ? 'Fatturato (€)' : 'Utile Lordo (€)')}
                  wrapperStyle={{ fontSize: '11px', paddingTop: '8px', color: '#e2e8f0' }}
                />
              )}

              {monthlyChartMetric === 'financial' && (
                <>
                  <Bar
                    dataKey="revenue"
                    name="revenue"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={28}
                    className="cursor-pointer"
                    onClick={(barData) => {
                      const row = (barData?.payload ?? barData) as MonthlyChartRow | undefined;
                      if (row?.periodId) handleSelectMonth(row.periodId);
                    }}
                  >
                    {allMonthsChartData.map((entry) => {
                      const isSelected = periodFilter === 'month' && selectedMonthId === entry.periodId;
                      const isDimmed = periodFilter === 'month' && !isSelected;
                      return (
                        <Cell
                          key={`rev-${entry.periodId}`}
                          fill={isSelected ? '#1d4ed8' : '#3b82f6'}
                          fillOpacity={isDimmed ? 0.35 : 1}
                        />
                      );
                    })}
                  </Bar>
                  <Bar
                    dataKey="profit"
                    name="profit"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={28}
                    className="cursor-pointer"
                    onClick={(barData) => {
                      const row = (barData?.payload ?? barData) as MonthlyChartRow | undefined;
                      if (row?.periodId) handleSelectMonth(row.periodId);
                    }}
                  >
                    {allMonthsChartData.map((entry) => {
                      const isSelected = periodFilter === 'month' && selectedMonthId === entry.periodId;
                      const isDimmed = periodFilter === 'month' && !isSelected;
                      return (
                        <Cell
                          key={`prof-${entry.periodId}`}
                          fill={entry.profit >= 0 ? (isSelected ? '#047857' : '#10b981') : '#e11d48'}
                          fillOpacity={isDimmed ? 0.35 : 1}
                        />
                      );
                    })}
                  </Bar>
                </>
              )}

              {monthlyChartMetric === 'revenue' && (
                <Bar
                  dataKey="revenue"
                  name="Fatturato"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={42}
                  className="cursor-pointer"
                  onClick={(barData) => {
                    const row = (barData?.payload ?? barData) as MonthlyChartRow | undefined;
                    if (row?.periodId) handleSelectMonth(row.periodId);
                  }}
                >
                  {allMonthsChartData.map((entry) => {
                    const isSelected = periodFilter === 'month' && selectedMonthId === entry.periodId;
                    const isDimmed = periodFilter === 'month' && !isSelected;
                    return (
                      <Cell
                        key={`single-rev-${entry.periodId}`}
                        fill={isSelected ? '#1d4ed8' : '#2563eb'}
                        fillOpacity={isDimmed ? 0.3 : 0.92}
                      />
                    );
                  })}
                </Bar>
              )}

              {monthlyChartMetric === 'units' && (
                <Bar
                  dataKey="units"
                  name="Pezzi Venduti"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={42}
                  className="cursor-pointer"
                  onClick={(barData) => {
                    const row = (barData?.payload ?? barData) as MonthlyChartRow | undefined;
                    if (row?.periodId) handleSelectMonth(row.periodId);
                  }}
                >
                  {allMonthsChartData.map((entry) => {
                    const isSelected = periodFilter === 'month' && selectedMonthId === entry.periodId;
                    const isDimmed = periodFilter === 'month' && !isSelected;
                    return (
                      <Cell
                        key={`units-${entry.periodId}`}
                        fill={isSelected ? '#6d28d9' : '#8b5cf6'}
                        fillOpacity={isDimmed ? 0.3 : 0.92}
                      />
                    );
                  })}
                </Bar>
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Selettore rapido 12 mesi sotto il grafico (comodo anche per mesi a €0 o su touch) */}
        <div className="mt-4 pt-3 border-t border-stone-100">
          <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-12 gap-1.5">
            {allMonthsChartData.map((m) => {
              const isSelected = periodFilter === 'month' && selectedMonthId === m.periodId;
              const hasActivity = m.revenue > 0 || m.units > 0 || m.status === 'closed' || m.status === 'open';
              return (
                <button
                  key={m.periodId}
                  type="button"
                  onClick={() => handleSelectMonth(m.periodId)}
                  className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-lg border text-center transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                      : hasActivity
                      ? 'bg-stone-50 hover:bg-blue-50 text-stone-800 border-stone-200 hover:border-blue-300'
                      : 'bg-white hover:bg-stone-50 text-stone-400 border-stone-100'
                  }`}
                  title={`${m.fullLabel} — Fatturato: ${formatEuro(m.revenue)} • ${m.units} pz`}
                >
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] font-bold">{m.shortMonth}</span>
                    {m.status === 'closed' && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-emerald-200' : 'bg-emerald-500'}`}
                        title="Mese chiuso"
                      />
                    )}
                    {m.status === 'open' && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-amber-200' : 'bg-blue-500'}`}
                        title="Mese aperto"
                      />
                    )}
                  </div>
                  <span className={`text-[10px] font-mono tabular-nums mt-0.5 ${isSelected ? 'text-blue-100' : 'text-stone-500'}`}>
                    {m.revenue > 0 ? `€${Math.round(m.revenue)}` : '—'}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 text-[11px] text-stone-400">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                Mese chiuso
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-blue-500" />
                Mese aperto ({activePeriod.label})
              </span>
            </div>
            {periodFilter === 'month' && (
              <button
                type="button"
                onClick={() => setPeriodFilter('year')}
                className="text-blue-600 hover:text-blue-800 font-semibold cursor-pointer"
              >
                Mostra tutto l&apos;anno {chartYear}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* GRAFICO 1: TREND TEMPORALE FATTURATO & MARGINE (AreaChart) */}
      <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
          <div>
            <h3 className="text-base font-bold text-stone-900">
              Andamento Temporale Vendite e Guadagni · {activePeriodBadgeText}
            </h3>
            <p className="text-xs text-stone-500">
              Curva cronologica del fatturato e del margine netto per ciascuna giornata di carico nel periodo selezionato
            </p>
          </div>

          <div className="flex items-center space-x-2 text-xs">
            <button
              type="button"
              onClick={() => setActiveMetric('revenue')}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                activeMetric === 'revenue' ? 'bg-blue-600 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
              }`}
            >
              Fatturato (€)
            </button>
            <button
              type="button"
              onClick={() => setActiveMetric('profit')}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                activeMetric === 'profit' ? 'bg-emerald-600 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
              }`}
            >
              Utile Netto (€)
            </button>
            <button
              type="button"
              onClick={() => setActiveMetric('units')}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                activeMetric === 'units' ? 'bg-purple-600 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
              }`}
            >
              Pezzi Venduti (pz)
            </button>
          </div>
        </div>

        {timelineData.length === 0 ? (
          <div className="py-16 text-center text-stone-400 text-xs">
            Nessuna sessione di vendita registrata in <strong>{activePeriodBadgeText}</strong>.
          </div>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timelineData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorMetric" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="5%"
                      stopColor={activeMetric === 'revenue' ? '#2563eb' : activeMetric === 'profit' ? '#059669' : '#9333ea'}
                      stopOpacity={0.3}
                    />
                    <stop
                      offset="95%"
                      stopColor={activeMetric === 'revenue' ? '#2563eb' : activeMetric === 'profit' ? '#059669' : '#9333ea'}
                      stopOpacity={0}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148, 184, 244, 0.18)" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#cbd5e1' }} tickLine={false} axisLine={{ stroke: 'rgba(148, 184, 244, 0.28)' }} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#cbd5e1' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(val) => (activeMetric === 'units' ? `${val}pz` : `€${val}`)}
                />
                <Tooltip
                  formatter={(val: number) => [
                    activeMetric === 'units' ? `${val} pz` : formatEuro(val),
                    activeMetric === 'revenue' ? 'Fatturato' : activeMetric === 'profit' ? 'Guadagno Netto' : 'Pezzi Venduti',
                  ]}
                  labelFormatter={(label) => `Data: ${label}`}
                  contentStyle={{ backgroundColor: '#0b1530', borderRadius: '12px', border: '1px solid rgba(56, 189, 248, 0.45)', color: '#f8fafc', fontSize: '12px' }}
                  itemStyle={{ color: '#f8fafc', fontWeight: 700 }}
                  labelStyle={{ color: '#7dd3fc', fontWeight: 700, marginBottom: '4px' }}
                />
                <Area
                  type="monotone"
                  dataKey={activeMetric}
                  stroke={activeMetric === 'revenue' ? '#38bdf8' : activeMetric === 'profit' ? '#34d399' : '#a78bfa'}
                  strokeWidth={2.8}
                  fillOpacity={1}
                  fill="url(#colorMetric)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* DUE GRAFICI AFFIANCATI: Ripartizione Categorie & Confronto Distributori */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Grafico a Torta / Donut: Incassi per Categoria */}
        <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-2xs">
          <div className="mb-4">
            <h3 className="text-base font-bold text-stone-900">
              Spaccato per Categoria Merceologica · {activePeriodBadgeText}
            </h3>
            <p className="text-xs text-stone-500">
              Ripartizione del fatturato tra caffè, bevande, snack, freschi e utilities
            </p>
          </div>

          {categoryData.length === 0 ? (
            <div className="py-12 text-center text-stone-400 text-xs">
              Nessun dato di categoria presente nel periodo selezionato.
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="h-60 w-60 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categoryData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={55}
                      outerRadius={85}
                      paddingAngle={4}
                    >
                      {categoryData.map((entry) => (
                        <Cell key={entry.category} fill={CATEGORY_COLORS[entry.category] || '#64748b'} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: number) => [formatEuro(val), 'Fatturato']}
                      contentStyle={{ backgroundColor: '#0b1530', borderRadius: '10px', border: '1px solid rgba(56, 189, 248, 0.45)', color: '#f8fafc', fontSize: '12px' }}
                      itemStyle={{ color: '#f8fafc', fontWeight: 700 }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              {/* Legenda Dettagliata */}
              <div className="space-y-2 w-full text-xs">
                {categoryData.map(cat => {
                  const pct = numericalSummary.totalRevenue > 0 ? (cat.value / numericalSummary.totalRevenue) * 100 : 0;
                  return (
                    <div key={cat.category} className="flex items-center justify-between p-2 rounded-lg bg-stone-50 border border-stone-100">
                      <div className="flex items-center space-x-2">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: CATEGORY_COLORS[cat.category] || '#64748b' }}
                        />
                        <span className="font-semibold text-stone-800">{cat.name}</span>
                      </div>
                      <div className="text-right">
                        <span className="font-bold font-mono tabular-nums text-stone-900 block">{formatEuro(cat.value)}</span>
                        <span className="text-3xs text-stone-500 font-mono tabular-nums">{pct.toFixed(1)}% • {cat.units} pz</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Grafico a Barre: Confronto Performance tra Distributori */}
        <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-2xs">
          <div className="mb-4">
            <h3 className="text-base font-bold text-stone-900">
              Confronto Distributori Negozio H24 · {activePeriodBadgeText}
            </h3>
            <p className="text-xs text-stone-500">
              Fatturato vs Costi Merci per ciascuna macchinetta automatica
            </p>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={machineComparisonData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148, 184, 244, 0.18)" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#e2e8f0', fontWeight: 600 }} tickLine={false} axisLine={{ stroke: 'rgba(148, 184, 244, 0.28)' }} />
                <YAxis tick={{ fontSize: 11, fill: '#cbd5e1' }} tickLine={false} axisLine={false} tickFormatter={(v) => `€${v}`} />
                <Tooltip
                  formatter={(val: number, name: string) => [
                    formatEuro(val),
                    name === 'revenue' ? 'Fatturato' : name === 'cost' ? 'Costo Merci' : 'Utile Netto',
                  ]}
                  cursor={{ fill: 'rgba(56, 189, 248, 0.10)' }}
                  contentStyle={{ backgroundColor: '#0b1530', borderRadius: '10px', border: '1px solid rgba(56, 189, 248, 0.45)', color: '#f8fafc', fontSize: '12px' }}
                  itemStyle={{ color: '#f8fafc', fontWeight: 700 }}
                  labelStyle={{ color: '#7dd3fc', fontWeight: 700 }}
                />
                <Legend
                  formatter={(value) => (value === 'revenue' ? 'Fatturato' : value === 'cost' ? 'Costi Merci' : 'Guadagno')}
                  wrapperStyle={{ fontSize: '11px', paddingTop: '10px', color: '#e2e8f0' }}
                />
                <Bar dataKey="revenue" fill="#38bdf8" radius={[5, 5, 0, 0]} />
                <Bar dataKey="cost" fill="#64748b" radius={[5, 5, 0, 0]} />
                <Bar dataKey="profit" fill="#34d399" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* CLASSIFICA TOP BESTSELLER */}
      <div className="bg-white rounded-2xl p-6 border border-stone-200 shadow-2xs">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center space-x-2">
            <Award className="w-5 h-5 text-amber-500" />
            <h3 className="text-base font-bold text-stone-900">
              Classifica Top Bestseller · {activePeriodBadgeText}
            </h3>
          </div>
          <span className="text-xs text-stone-500">Ordinati per pezzi venduti</span>
        </div>

        {topProducts.length === 0 ? (
          <div className="py-8 text-center text-stone-400 text-xs">
            Nessuna vendita registrata nel periodo selezionato.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {topProducts.map((prod, idx) => {
              const meta = CATEGORY_META[prod.category];
              return (
                <div key={prod.id} className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/90 relative">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="w-5 h-5 rounded-full bg-stone-200 text-stone-700 text-2xs font-black flex items-center justify-center">
                      #{idx + 1}
                    </span>
                    {meta && (
                      <span className={`text-3xs px-2 py-0.5 rounded-full font-semibold border ${meta.bg} ${meta.color} ${meta.border}`}>
                        {meta.label}
                      </span>
                    )}
                  </div>
                  <h4 className="text-xs font-bold text-stone-900 truncate" title={prod.name}>
                    {prod.name}
                  </h4>
                  <div className="flex items-center justify-between mt-3 pt-2 border-t border-stone-200 text-xs">
                    <div>
                      <span className="text-3xs text-stone-400 block uppercase">Venduti</span>
                      <span className="font-bold font-mono tabular-nums text-stone-800">{prod.units} pz</span>
                    </div>
                    <div className="text-right">
                      <span className="text-3xs text-stone-400 block uppercase">Utile Netto</span>
                      <span className="font-bold font-mono tabular-nums text-emerald-600">{formatEuro(prod.profit)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
