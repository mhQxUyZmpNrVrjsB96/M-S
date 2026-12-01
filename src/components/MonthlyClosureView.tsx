import React, { useState, useMemo, useEffect } from 'react';
import {
  CalendarCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Coffee,
  Download,
  Lock,
  Minus,
  Package,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Unlock,
  AlertCircle,
  X,
  ArrowUpDown,
  ClipboardCheck,
  History,
} from 'lucide-react';
import { useVending } from '../context/VendingContext';
import {
  MonthlyClosureReport,
  MonthEndMachineClosingInput,
  VendingMachine,
} from '../types';
import {
  buildMonthlyAggregatedMetrics,
  exportMonthlyClosureCSV,
  formatPeriodLabel,
  getNextMonth,
  getSessionsForPeriod,
  ITALIAN_MONTHS,
} from '../utils/monthlyPeriodUtils';
import { formatEuro, sortSlotsByNumericOrder, getSlotActiveCost } from '../utils/vendingUtils';
import { SmartNumberInput } from './common/SmartNumberInput';

type ViewSection = 'current' | 'archive';
type ProductFilterMode = 'all' | 'sold' | 'low' | 'zero';
type ProductSortMode = 'sold_desc' | 'sold_asc' | 'revenue_desc' | 'profit_desc' | 'name_asc';

interface DraftSlotCount {
  counted: number;
  added: number;
}

interface DraftCoffeeCount {
  counterCurrent: number;
  avgCupPrice: number;
  estCostPerCup: number;
}

export const MonthlyClosureView: React.FC = () => {
  const {
    machines,
    products,
    purchases,
    restockHistory,
    fixedCosts,
    activePeriod,
    monthlyClosures,
    openAccountingPeriod,
    closeAccountingMonth,
    reopenLastClosedMonth,
  } = useVending();

  const [section, setSection] = useState<ViewSection>('current');
  const [selectedClosureId, setSelectedClosureId] = useState<string | null>(
    () => monthlyClosures[0]?.id || null
  );

  // Cambio mese aperto (es. per chiudere il mese appena trascorso)
  const [isPeriodPickerOpen, setIsPeriodPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(activePeriod.year);
  const [pickerMonth, setPickerMonth] = useState(activePeriod.month);

  // Procedura guidata di conteggio fine mese
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [wizardMachineId, setWizardMachineId] = useState<string>(() => machines[0]?.id || '');
  const [wizardSearch, setWizardSearch] = useState('');
  const [showRestockInputsInWizard, setShowRestockInputsInWizard] = useState(false);
  const [verifiedMachineIds, setVerifiedMachineIds] = useState<Record<string, boolean>>({});
  const [slotDrafts, setSlotDrafts] = useState<Record<string, Record<string, DraftSlotCount>>>({});
  const [coffeeDrafts, setCoffeeDrafts] = useState<Record<string, DraftCoffeeCount>>({});
  const [closingNotes, setClosingNotes] = useState('');
  const [isConfirmCloseOpen, setIsConfirmCloseOpen] = useState(false);
  const [isConfirmReopenOpen, setIsConfirmReopenOpen] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'info'; text: string } | null>(null);

  // Filtri tabella prodotti (usati sia in anteprima mese aperto che in archivio mesi chiusi)
  const [productSearch, setProductSearch] = useState('');
  const [productFilter, setProductFilter] = useState<ProductFilterMode>('all');
  const [productSort, setProductSort] = useState<ProductSortMode>('sold_desc');

  useEffect(() => {
    setPickerYear(activePeriod.year);
    setPickerMonth(activePeriod.month);
  }, [activePeriod.year, activePeriod.month]);

  useEffect(() => {
    if (!selectedClosureId && monthlyClosures.length > 0) {
      setSelectedClosureId(monthlyClosures[0].id);
    } else if (selectedClosureId && !monthlyClosures.some(c => c.id === selectedClosureId)) {
      setSelectedClosureId(monthlyClosures[0]?.id || null);
    }
  }, [monthlyClosures, selectedClosureId]);

  useEffect(() => {
    if (!feedbackBanner) return;
    const t = setTimeout(() => setFeedbackBanner(null), 6000);
    return () => clearTimeout(t);
  }, [feedbackBanner]);

  // Sessioni già registrate nel mese contabile aperto
  const currentPeriodSessions = useMemo(
    () => getSessionsForPeriod(restockHistory, activePeriod, monthlyClosures),
    [restockHistory, activePeriod, monthlyClosures]
  );

  // Metriche live del mese aperto (prima del conteggio di chiusura)
  const liveCurrentMetrics = useMemo(
    () =>
      buildMonthlyAggregatedMetrics(
        currentPeriodSessions,
        machines,
        products,
        purchases,
        fixedCosts
      ),
    [currentPeriodSessions, machines, products, purchases, fixedCosts]
  );

  // Inizializza la bozza del conteggio di fine mese partendo dalle giacenze attuali di tutti i distributori
  const startMonthEndWizard = () => {
    const nextSlotDrafts: Record<string, Record<string, DraftSlotCount>> = {};
    const nextCoffeeDrafts: Record<string, DraftCoffeeCount> = {};

    for (const m of machines) {
      if (m.type === 'caffe_calde') {
        const curr = m.coffeeCounterCurrent ?? m.coffeeCounterLastRestock ?? 0;
        nextCoffeeDrafts[m.id] = {
          counterCurrent: curr,
          avgCupPrice: 0.6,
          estCostPerCup: 0.12,
        };
      } else {
        const mMap: Record<string, DraftSlotCount> = {};
        for (const sl of m.slots || []) {
          const expected = typeof sl.lastRestockStock === 'number' ? sl.lastRestockStock : sl.currentStock;
          mMap[sl.id] = { counted: expected, added: 0 };
        }
        nextSlotDrafts[m.id] = mMap;
      }
    }

    setSlotDrafts(nextSlotDrafts);
    setCoffeeDrafts(nextCoffeeDrafts);
    setVerifiedMachineIds({});
    setWizardMachineId(machines[0]?.id || '');
    setWizardSearch('');
    setShowRestockInputsInWizard(false);
    setClosingNotes('');
    setIsWizardOpen(true);
  };

  // Calcola in tempo reale le NUOVE vendite rilevate dal conteggio di fine mese
  const wizardDeltaPreview = useMemo(() => {
    if (!isWizardOpen) {
      return { newUnitsSold: 0, newRevenue: 0, newCost: 0, newAddedUnits: 0, changedSlotsCount: 0, perMachine: {} as Record<string, { sold: number; revenue: number; changed: number }> };
    }

    let newUnitsSold = 0;
    let newRevenue = 0;
    let newCost = 0;
    let newAddedUnits = 0;
    let changedSlotsCount = 0;
    const perMachine: Record<string, { sold: number; revenue: number; changed: number }> = {};

    for (const m of machines) {
      let mSold = 0;
      let mRev = 0;
      let mChanged = 0;

      if (m.type === 'caffe_calde') {
        const prevCounter = m.coffeeCounterCurrent ?? m.coffeeCounterLastRestock ?? 0;
        const draft = coffeeDrafts[m.id];
        if (draft) {
          const dispenses = Math.max(0, draft.counterCurrent - prevCounter);
          if (dispenses > 0) {
            const rev = Number((dispenses * draft.avgCupPrice).toFixed(2));
            const cst = Number((dispenses * draft.estCostPerCup).toFixed(2));
            mSold += dispenses;
            mRev += rev;
            mChanged += 1;
            newCost += cst;
          }
        }
      } else {
        const mDrafts = slotDrafts[m.id] || {};
        for (const sl of m.slots || []) {
          const prevStock = typeof sl.lastRestockStock === 'number' ? sl.lastRestockStock : sl.currentStock;
          const draft = mDrafts[sl.id] || { counted: prevStock, added: 0 };
          const sold = Math.max(0, prevStock - draft.counted);
          if (sold > 0 || draft.added > 0 || draft.counted !== prevStock) {
            mChanged += 1;
          }
          if (sold > 0) {
            const prod = products.find(p => p.id === sl.productId);
            const activeCostInfo = getSlotActiveCost(sl, prod, purchases);
            mSold += sold;
            mRev += Number((sold * sl.salePrice).toFixed(2));
            newCost += Number((sold * (activeCostInfo.unitCost || prod?.unitCost || 0)).toFixed(2));
          }
          newAddedUnits += Math.max(0, draft.added || 0);
        }
      }

      newUnitsSold += mSold;
      newRevenue = Number((newRevenue + mRev).toFixed(2));
      changedSlotsCount += mChanged;
      perMachine[m.id] = { sold: mSold, revenue: mRev, changed: mChanged };
    }

    return { newUnitsSold, newRevenue, newCost: Number(newCost.toFixed(2)), newAddedUnits, changedSlotsCount, perMachine };
  }, [isWizardOpen, machines, slotDrafts, coffeeDrafts, products, purchases]);

  const activeWizardMachine: VendingMachine | undefined = useMemo(
    () => machines.find(m => m.id === wizardMachineId) || machines[0],
    [machines, wizardMachineId]
  );

  const sortedWizardSlots = useMemo(() => {
    if (!activeWizardMachine || activeWizardMachine.type === 'caffe_calde') return [];
    const sorted = sortSlotsByNumericOrder(activeWizardMachine.slots || []);
    const q = wizardSearch.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(sl => {
      const prod = products.find(p => p.id === sl.productId);
      const prodName = (prod?.name || '').toLowerCase();
      return prodName.includes(q) || sl.label.toLowerCase().includes(q);
    });
  }, [activeWizardMachine, wizardSearch, products]);

  const updateDraftSlot = (machineId: string, slotId: string, patch: Partial<DraftSlotCount>) => {
    setSlotDrafts(prev => {
      const mMap = prev[machineId] || {};
      const current = mMap[slotId] || { counted: 0, added: 0 };
      return {
        ...prev,
        [machineId]: {
          ...mMap,
          [slotId]: {
            ...current,
            ...patch,
          },
        },
      };
    });
  };

  const markAllMachineSlotsUnchanged = (machine: VendingMachine) => {
    const mMap: Record<string, DraftSlotCount> = {};
    for (const sl of machine.slots || []) {
      const expected = typeof sl.lastRestockStock === 'number' ? sl.lastRestockStock : sl.currentStock;
      mMap[sl.id] = { counted: expected, added: 0 };
    }
    setSlotDrafts(prev => ({ ...prev, [machine.id]: mMap }));
    setVerifiedMachineIds(prev => ({ ...prev, [machine.id]: true }));
  };

  const confirmWizardMachineAndNext = (machineId: string) => {
    const nextVerified = { ...verifiedMachineIds, [machineId]: true };
    setVerifiedMachineIds(nextVerified);
    const nextUnverified = machines.find(m => m.id !== machineId && !nextVerified[m.id]);
    if (nextUnverified) {
      setWizardMachineId(nextUnverified.id);
      setWizardSearch('');
    }
  };

  const handleConfirmCloseMonth = () => {
    const machineClosings: MonthEndMachineClosingInput[] = machines.map(m => {
      if (m.type === 'caffe_calde') {
        const cDraft = coffeeDrafts[m.id];
        return {
          machineId: m.id,
          coffeeCounterCurrent: cDraft?.counterCurrent ?? (m.coffeeCounterCurrent ?? 0),
          coffeeAverageCupPrice: cDraft?.avgCupPrice ?? 0.6,
          coffeeEstimatedCostPerCup: cDraft?.estCostPerCup ?? 0.12,
          notes: closingNotes,
        };
      }

      const mDrafts = slotDrafts[m.id] || {};
      return {
        machineId: m.id,
        slots: (m.slots || []).map(sl => {
          const expected = typeof sl.lastRestockStock === 'number' ? sl.lastRestockStock : sl.currentStock;
          const draft = mDrafts[sl.id] || { counted: expected, added: 0 };
          return {
            slotId: sl.id,
            countedRemaining: draft.counted,
            addedStock: draft.added,
          };
        }),
        notes: closingNotes,
      };
    });

    const report = closeAccountingMonth({
      machineClosings,
      notes: closingNotes,
    });

    setIsConfirmCloseOpen(false);
    setIsWizardOpen(false);
    setSelectedClosureId(report.id);
    setSection('archive');
    const nextYm = getNextMonth(report.year, report.month);
    setFeedbackBanner({
      type: 'success',
      text: `Chiusura di ${report.label} salvata (${report.totalUnitsSold} pezzi venduti, ${formatEuro(report.totalRevenue)}). Ora è aperto ${formatPeriodLabel(nextYm.year, nextYm.month)}.`,
    });
  };

  const handleReopenLatest = () => {
    const res = reopenLastClosedMonth();
    setIsConfirmReopenOpen(false);
    if (res.success) {
      setSection('current');
      setFeedbackBanner({ type: 'info', text: res.message });
    }
  };

  const selectedClosure: MonthlyClosureReport | null = useMemo(() => {
    if (monthlyClosures.length === 0) return null;
    return monthlyClosures.find(c => c.id === selectedClosureId) || monthlyClosures[0];
  }, [monthlyClosures, selectedClosureId]);

  const filterAndSortProducts = (list: MonthlyClosureReport['productSummaries']) => {
    const q = productSearch.trim().toLowerCase();
    return list
      .filter(p => {
        if (productFilter === 'sold' && p.unitsSold <= 0) return false;
        if (productFilter === 'low' && (p.unitsSold < 1 || p.unitsSold > 3)) return false;
        if (productFilter === 'zero' && p.unitsSold !== 0) return false;
        if (!q) return true;
        return (
          p.productName.toLowerCase().includes(q) ||
          p.spiralLabels.some(s => s.toLowerCase().includes(q)) ||
          p.machineNames.some(m => m.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        switch (productSort) {
          case 'sold_asc':
            return a.unitsSold - b.unitsSold || a.productName.localeCompare(b.productName, 'it');
          case 'revenue_desc':
            return b.revenue - a.revenue || b.unitsSold - a.unitsSold;
          case 'profit_desc':
            return b.profit - a.profit || b.unitsSold - a.unitsSold;
          case 'name_asc':
            return a.productName.localeCompare(b.productName, 'it');
          case 'sold_desc':
          default:
            return b.unitsSold - a.unitsSold || b.revenue - a.revenue;
        }
      });
  };

  const nextMonthInfo = getNextMonth(activePeriod.year, activePeriod.month);
  const nextMonthLabel = formatPeriodLabel(nextMonthInfo.year, nextMonthInfo.month);
  const verifiedCount = machines.filter(m => verifiedMachineIds[m.id]).length;

  const yearOptions = useMemo(() => {
    const currY = new Date().getFullYear();
    return [currY - 1, currY, currY + 1];
  }, []);

  const renderProductTable = (
    items: MonthlyClosureReport['productSummaries'],
    emptyMessage: string
  ) => {
    const filtered = filterAndSortProducts(items);
    const soldCount = items.filter(p => p.unitsSold > 0).length;
    const lowCount = items.filter(p => p.unitsSold >= 1 && p.unitsSold <= 3).length;
    const zeroCount = items.filter(p => p.unitsSold === 0).length;

    return (
      <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-2xs">
        <div className="px-4 sm:px-5 py-3.5 border-b border-stone-200 bg-stone-50 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-stone-900">
              Dettaglio Vendite per Prodotto ({items.length} prodotti monitorati)
            </h3>
            <p className="text-2xs text-stone-500 mt-0.5">
              Include anche i prodotti con 1 sola vendita o fermi a 0 nel mese.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={productSearch}
                onChange={e => setProductSearch(e.target.value)}
                placeholder="Cerca prodotto o spirale..."
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-stone-200 rounded-lg text-stone-900 placeholder:text-stone-400 focus:outline-hidden focus:border-amber-500"
              />
              {productSearch && (
                <button
                  type="button"
                  onClick={() => setProductSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="inline-flex items-center gap-1 text-2xs bg-white border border-stone-200 rounded-lg px-2 py-1">
              <ArrowUpDown className="w-3 h-3 text-stone-400" />
              <select
                value={productSort}
                onChange={e => setProductSort(e.target.value as ProductSortMode)}
                className="text-xs font-semibold text-stone-700 bg-transparent focus:outline-hidden cursor-pointer"
              >
                <option value="sold_desc">Più venduti</option>
                <option value="sold_asc">Meno venduti</option>
                <option value="revenue_desc">Incasso maggiore</option>
                <option value="profit_desc">Utile maggiore</option>
                <option value="name_asc">Nome A–Z</option>
              </select>
            </div>
          </div>
        </div>

        {/* Filtri rapidi stato vendite */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-stone-100 bg-white flex flex-wrap items-center gap-1.5 text-xs">
          {(
            [
              { id: 'all', label: `Tutti (${items.length})` },
              { id: 'sold', label: `Venduti ≥ 1 (${soldCount})` },
              { id: 'low', label: `Lenti 1–3 pz (${lowCount})` },
              { id: 'zero', label: `0 venduti (${zeroCount})` },
            ] as const
          ).map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setProductFilter(tab.id)}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                productFilter === tab.id
                  ? 'bg-stone-900 text-amber-300'
                  : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-stone-500">{emptyMessage}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-200 text-2xs uppercase tracking-wider text-stone-500 font-bold">
                  <th className="py-2.5 px-4">Prodotto &amp; Spirale</th>
                  <th className="py-2.5 px-3 text-right">Venduti</th>
                  <th className="py-2.5 px-3 text-right">Incasso</th>
                  <th className="py-2.5 px-3 text-right hidden sm:table-cell">Costo FIFO</th>
                  <th className="py-2.5 px-3 text-right">Utile</th>
                  <th className="py-2.5 px-4 text-right hidden md:table-cell">Scorta Fine Mese</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-xs">
                {filtered.map(item => (
                  <tr key={item.productId} className="hover:bg-stone-50/70 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-bold text-stone-950 text-sm leading-snug">
                        {item.productName}
                      </div>
                      <div className="text-2xs text-stone-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                        {item.spiralLabels.length > 0 && (
                          <span className="font-mono font-bold text-stone-700">
                            Spirale: {item.spiralLabels.join(', ')}
                          </span>
                        )}
                        {item.machineNames.length > 0 && (
                          <span>{item.machineNames.join(' · ')}</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md font-black text-sm ${
                          item.unitsSold > 0
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-stone-100 text-stone-400'
                        }`}
                      >
                        {item.unitsSold} pz
                      </span>
                      {item.unitsRemoved > 0 && (
                        <span className="block text-3xs text-rose-600 font-semibold mt-0.5">
                          −{item.unitsRemoved} scarti
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-stone-900">
                      {formatEuro(item.revenue)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-stone-600 hidden sm:table-cell">
                      {formatEuro(item.cost)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      <span className={`font-extrabold ${item.profit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {item.profit >= 0 ? '+' : ''}
                        {formatEuro(item.profit)}
                      </span>
                      {item.revenue > 0 && (
                        <span className="block text-3xs text-stone-500">
                          {item.marginPct.toFixed(0)}%
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-2xs text-stone-600 hidden md:table-cell">
                      <div>
                        Macchina: <strong className="text-stone-900">{item.closingMachineStock} pz</strong>
                      </div>
                      <div>
                        Magazzino: <strong className="text-stone-700">{item.closingWarehouseStock} pz</strong>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Feedback banner */}
      {feedbackBanner && (
        <div
          className={`p-4 rounded-2xl border flex items-center justify-between gap-3 shadow-xs animate-in fade-in ${
            feedbackBanner.type === 'success'
              ? 'bg-emerald-950/90 border-emerald-500/60 text-emerald-100'
              : 'bg-stone-900 border-amber-500/50 text-amber-100'
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span>{feedbackBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="text-stone-400 hover:text-white p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Header Card */}
      <div className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 shadow-2xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-stone-900 text-amber-300 flex items-center justify-center shrink-0">
              <CalendarCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-extrabold text-stone-950 tracking-tight">
                  Apertura &amp; Chiusura Mese
                </h1>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold">
                  <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                  Mese Aperto: {activePeriod.label}
                </span>
              </div>
              <p className="text-xs text-stone-500 mt-1 max-w-2xl">
                Tutte le cariche fatte in Carica Rapida confluiscono in <strong>{activePeriod.label}</strong> finché non esegui la chiusura (anche se la fai nei primi giorni del mese successivo).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Cambio mese aperto */}
            <button
              type="button"
              onClick={() => setIsPeriodPickerOpen(prev => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-200 text-xs font-bold transition-colors cursor-pointer"
              title="Imposta quale mese contabile tenere aperto (es. per chiudere il mese appena trascorso)"
            >
              <CalendarDays className="w-3.5 h-3.5 text-stone-600" />
              <span>Cambia Mese Aperto</span>
            </button>

            {!isWizardOpen && (
              <button
                type="button"
                onClick={() => {
                  setSection('current');
                  startMonthEndWizard();
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-amber-300 text-xs sm:text-sm font-extrabold shadow-xs transition-colors cursor-pointer"
              >
                <ClipboardCheck className="w-4 h-4" />
                <span>Avvia Chiusura {activePeriod.label}</span>
              </button>
            )}
          </div>
        </div>

        {/* Pannellino compatto per cambiare il mese aperto */}
        {isPeriodPickerOpen && (
          <div className="mt-4 pt-4 border-t border-stone-200 flex flex-wrap items-end gap-3 bg-stone-50 p-3.5 rounded-xl">
            <div>
              <label className="block text-2xs font-bold text-stone-600 mb-1">Mese da tenere aperto</label>
              <select
                value={pickerMonth}
                onChange={e => setPickerMonth(parseInt(e.target.value, 10))}
                className="px-3 py-1.5 text-xs font-bold bg-white border border-stone-300 rounded-lg text-stone-900"
              >
                {ITALIAN_MONTHS.map((mName, idx) => (
                  <option key={mName} value={idx + 1}>
                    {mName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-2xs font-bold text-stone-600 mb-1">Anno</label>
              <select
                value={pickerYear}
                onChange={e => setPickerYear(parseInt(e.target.value, 10))}
                className="px-3 py-1.5 text-xs font-bold bg-white border border-stone-300 rounded-lg text-stone-900 font-mono"
              >
                {yearOptions.map(y => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                openAccountingPeriod(pickerYear, pickerMonth);
                setIsPeriodPickerOpen(false);
                setFeedbackBanner({
                  type: 'info',
                  text: `Mese contabile aperto impostato su ${formatPeriodLabel(pickerYear, pickerMonth)}.`,
                });
              }}
              className="px-4 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
            >
              Imposta Mese Aperto
            </button>
            <button
              type="button"
              onClick={() => setIsPeriodPickerOpen(false)}
              className="px-3 py-1.5 text-xs text-stone-500 hover:text-stone-800 font-semibold cursor-pointer"
            >
              Annulla
            </button>
          </div>
        )}

        {/* Selettore schede interne: Mese in Corso vs Storico */}
        <div className="flex items-center gap-2 mt-5 pt-4 border-t border-stone-100">
          <button
            type="button"
            onClick={() => setSection('current')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              section === 'current'
                ? 'bg-stone-900 text-white'
                : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
            }`}
          >
            <Unlock className="w-3.5 h-3.5 text-amber-400" />
            <span>Mese in Corso ({activePeriod.label})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsWizardOpen(false);
              setSection('archive');
            }}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              section === 'archive'
                ? 'bg-stone-900 text-white'
                : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
            }`}
          >
            <History className="w-3.5 h-3.5 text-emerald-400" />
            <span>Storico Mesi Chiusi ({monthlyClosures.length})</span>
          </button>
        </div>
      </div>

      {/* ===================== SEZIONE 1: MESE IN CORSO & PROCEDURA CHIUSURA ===================== */}
      {section === 'current' && !isWizardOpen && (
        <div className="space-y-5">
          {/* KPI Live del mese aperto */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-2xs">
              <span className="text-2xs font-bold text-stone-500 uppercase tracking-wider block">
                Venduti Finora ({activePeriod.label})
              </span>
              <span className="text-2xl font-black text-stone-950 font-mono tabular-nums mt-1.5 block">
                {liveCurrentMetrics.totalUnitsSold} <span className="text-xs font-semibold text-stone-400">pz</span>
              </span>
              <span className="text-2xs text-stone-500 mt-1 block">
                {liveCurrentMetrics.sessionsCount} cariche registrate nel mese
              </span>
            </div>

            <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-2xs">
              <span className="text-2xs font-bold text-stone-500 uppercase tracking-wider block">
                Incasso Lordo Finora
              </span>
              <span className="text-2xl font-black text-stone-950 font-mono tabular-nums mt-1.5 block">
                {formatEuro(liveCurrentMetrics.totalRevenue)}
              </span>
              <span className="text-2xs text-stone-500 mt-1 block">
                Costo FIFO: {formatEuro(liveCurrentMetrics.totalCost)}
              </span>
            </div>

            <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-2xs">
              <span className="text-2xs font-bold text-stone-500 uppercase tracking-wider block">
                Utile Lordo Prodotti
              </span>
              <span className="text-2xl font-black text-emerald-700 font-mono tabular-nums mt-1.5 block">
                +{formatEuro(liveCurrentMetrics.grossProfit)}
              </span>
              <span className="text-2xs text-stone-500 mt-1 block">
                Dopo costi fissi ({formatEuro(liveCurrentMetrics.fixedCostsMonthlyEstimate)}):{' '}
                <strong className={liveCurrentMetrics.netProfitAfterFixedCosts >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                  {formatEuro(liveCurrentMetrics.netProfitAfterFixedCosts)}
                </strong>
              </span>
            </div>

            <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-2xs">
              <span className="text-2xs font-bold text-stone-500 uppercase tracking-wider block">
                Merce Attualmente Presente
              </span>
              <span className="text-2xl font-black text-stone-900 font-mono tabular-nums mt-1.5 block">
                {liveCurrentMetrics.machinesClosingUnits} <span className="text-xs font-semibold text-stone-400">pz macch.</span>
              </span>
              <span className="text-2xs text-stone-500 mt-1 block">
                Magazzino: {liveCurrentMetrics.warehouseClosingUnits} pz ({formatEuro(liveCurrentMetrics.warehouseClosingValue)})
              </span>
            </div>
          </div>

          {/* Box invito al conteggio fine mese */}
          <div className="bg-stone-900 text-white rounded-2xl border border-stone-800 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-amber-300 font-extrabold text-sm">
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>Pronto per fare il fine mese di {activePeriod.label}?</span>
              </div>
              <p className="text-xs text-stone-300 max-w-2xl leading-relaxed">
                La chiusura guidata ti fa scorrere velocemente tutte le spirali di Bevande, Snack e Caffè: segni le spirali invariate con un tocco e correggi solo quelle in cui manca qualche pezzo (anche solo 1). Al termine sigilla il report di <strong>{activePeriod.label}</strong> e apre <strong>{nextMonthLabel}</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={startMonthEndWizard}
              className="px-5 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 font-black text-xs sm:text-sm whitespace-nowrap shrink-0 flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>Inizia Conteggio Fine Mese</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Riepilogo live per distributore */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {liveCurrentMetrics.machineSummaries.map(ms => (
              <div key={ms.machineId} className="bg-white rounded-2xl border border-stone-200 p-4 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-stone-900 text-sm">{ms.machineName}</span>
                  <span className="font-mono text-2xs font-bold text-stone-500 bg-stone-100 px-2 py-0.5 rounded">
                    {ms.machineCode}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-stone-100 text-xs">
                  <div>
                    <span className="text-3xs text-stone-500 block">Venduti</span>
                    <strong className="font-mono tabular-nums text-stone-900">{ms.unitsSold} pz</strong>
                  </div>
                  <div>
                    <span className="text-3xs text-stone-500 block">Incasso</span>
                    <strong className="font-mono tabular-nums text-stone-900">{formatEuro(ms.revenue)}</strong>
                  </div>
                  <div>
                    <span className="text-3xs text-stone-500 block">Utile</span>
                    <strong className="font-mono tabular-nums text-emerald-700">+{formatEuro(ms.profit)}</strong>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Tabella live prodotti nel mese aperto */}
          {renderProductTable(
            liveCurrentMetrics.productSummaries,
            'Nessun prodotto corrisponde ai filtri selezionati.'
          )}
        </div>
      )}

      {/* ===================== PROCEDURA GUIDATA CONTEGGIO FINE MESE ===================== */}
      {section === 'current' && isWizardOpen && (
        <div className="space-y-4">
          {/* Barra avanzamento distributori */}
          <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-2xs font-extrabold text-amber-700 uppercase tracking-wider block">
                  Inventario Fine Mese · {activePeriod.label}
                </span>
                <h2 className="text-base sm:text-lg font-extrabold text-stone-950 mt-0.5">
                  Controlla le giacenze rimaste su ogni distributore
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsWizardOpen(false)}
                className="self-start sm:self-auto px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold cursor-pointer"
              >
                Esci dal conteggio
              </button>
            </div>

            {/* Switch distributori con stato verifica */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {machines.map(m => {
                const isSelected = activeWizardMachine?.id === m.id;
                const isVerified = !!verifiedMachineIds[m.id];
                const mDelta = wizardDeltaPreview.perMachine[m.id] || { sold: 0, revenue: 0, changed: 0 };

                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setWizardMachineId(m.id);
                      setWizardSearch('');
                    }}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                        : isVerified
                        ? 'bg-emerald-50/70 text-stone-900 border-emerald-300 hover:bg-emerald-50'
                        : 'bg-stone-50 text-stone-800 border-stone-200 hover:border-stone-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs sm:text-sm truncate">{m.name}</span>
                      {isVerified ? (
                        <span className="inline-flex items-center gap-1 text-3xs font-bold px-2 py-0.5 rounded bg-emerald-600 text-white shrink-0">
                          <Check className="w-3 h-3" />
                          Verificato
                        </span>
                      ) : (
                        <span
                          className={`text-3xs font-semibold px-2 py-0.5 rounded shrink-0 ${
                            isSelected ? 'bg-amber-400/20 text-amber-300' : 'bg-stone-200 text-stone-600'
                          }`}
                        >
                          Da controllare
                        </span>
                      )}
                    </div>
                    <div className={`text-2xs mt-1.5 font-mono tabular-nums ${isSelected ? 'text-stone-300' : 'text-stone-500'}`}>
                      {m.type === 'caffe_calde'
                        ? `Battute rilevate: +${mDelta.sold}`
                        : `${m.slots.length} spirali · Nuovi venduti: +${mDelta.sold} pz`}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Lista spirali / contatore caffè del distributore selezionato */}
          {activeWizardMachine && (
            <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-2xs">
              <div className="px-4 sm:px-5 py-3.5 border-b border-stone-200 bg-stone-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-stone-950">
                    {activeWizardMachine.name} ({activeWizardMachine.code})
                  </h3>
                  <p className="text-2xs text-stone-500">
                    {activeWizardMachine.type === 'caffe_calde'
                      ? 'Inserisci la lettura attuale del contatore battute per chiudere il mese del caffè.'
                      : 'Inserisci quanti pezzi trovi dentro: la differenza rispetto agli attesi viene registrata come venduta.'}
                  </p>
                </div>

                {activeWizardMachine.type !== 'caffe_calde' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => markAllMachineSlotsUnchanged(activeWizardMachine)}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-stone-100 text-stone-800 border border-stone-300 text-xs font-bold cursor-pointer transition-colors"
                    >
                      Segna tutte invariate (0 vendite)
                    </button>
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-stone-200 text-2xs font-semibold text-stone-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={showRestockInputsInWizard}
                        onChange={e => setShowRestockInputsInWizard(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      <span>Ricarica anche da magazzino</span>
                    </label>
                  </div>
                )}
              </div>

              {activeWizardMachine.type === 'caffe_calde' ? (
                (() => {
                  const prevCounter =
                    activeWizardMachine.coffeeCounterCurrent ??
                    activeWizardMachine.coffeeCounterLastRestock ??
                    0;
                  const draft = coffeeDrafts[activeWizardMachine.id] || {
                    counterCurrent: prevCounter,
                    avgCupPrice: 0.6,
                    estCostPerCup: 0.12,
                  };
                  const dispenses = Math.max(0, draft.counterCurrent - prevCounter);
                  const estRev = dispenses * draft.avgCupPrice;
                  const estCost = dispenses * draft.estCostPerCup;

                  return (
                    <div className="p-5 space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="bg-stone-50 p-3.5 rounded-xl border border-stone-200">
                          <span className="text-2xs font-bold text-stone-500 uppercase block">
                            Contatore Precedente
                          </span>
                          <span className="text-xl font-black font-mono tabular-nums text-stone-900 mt-1 block">
                            {prevCounter}
                          </span>
                        </div>

                        <div className="bg-amber-50/70 p-3.5 rounded-xl border border-amber-300">
                          <label className="text-2xs font-bold text-amber-950 uppercase block mb-1">
                            Lettura Contatore Fine Mese
                          </label>
                          <SmartNumberInput
                            min={prevCounter}
                            value={draft.counterCurrent}
                            defaultValueIfEmpty={prevCounter}
                            onChange={val =>
                              setCoffeeDrafts(prev => ({
                                ...prev,
                                [activeWizardMachine.id]: { ...draft, counterCurrent: Number(val) },
                              }))
                            }
                            className="w-full px-3 py-1.5 text-base font-mono font-black text-stone-950 bg-white border border-amber-400 rounded-lg text-center"
                          />
                        </div>

                        <div className="bg-emerald-50/70 p-3.5 rounded-xl border border-emerald-200">
                          <span className="text-2xs font-bold text-emerald-900 uppercase block">
                            Erogazioni Rilevate
                          </span>
                          <span className="text-xl font-black font-mono tabular-nums text-emerald-800 mt-1 block">
                            +{dispenses} tazze
                          </span>
                          <span className="text-2xs text-emerald-700 font-mono">
                            Incasso: {formatEuro(estRev)} · Utile: +{formatEuro(estRev - estCost)}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4 max-w-md">
                        <div>
                          <label className="block text-2xs font-bold text-stone-600 mb-1">
                            Prezzo medio tazza (€)
                          </label>
                          <SmartNumberInput
                            allowDecimals={true}
                            min={0.1}
                            value={draft.avgCupPrice}
                            defaultValueIfEmpty={0.6}
                            onChange={val =>
                              setCoffeeDrafts(prev => ({
                                ...prev,
                                [activeWizardMachine.id]: { ...draft, avgCupPrice: Number(val) },
                              }))
                            }
                            className="w-full px-3 py-1.5 text-xs font-mono font-bold bg-white border border-stone-300 rounded-lg text-stone-900"
                          />
                        </div>
                        <div>
                          <label className="block text-2xs font-bold text-stone-600 mb-1">
                            Costo medio tazza (€)
                          </label>
                          <SmartNumberInput
                            allowDecimals={true}
                            min={0}
                            value={draft.estCostPerCup}
                            defaultValueIfEmpty={0.12}
                            onChange={val =>
                              setCoffeeDrafts(prev => ({
                                ...prev,
                                [activeWizardMachine.id]: { ...draft, estCostPerCup: Number(val) },
                              }))
                            }
                            className="w-full px-3 py-1.5 text-xs font-mono font-bold bg-white border border-stone-300 rounded-lg text-stone-900"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })()
              ) : (
                <>
                  {/* Ricerca rapida spirale/prodotto dentro il conteggio */}
                  <div className="px-4 sm:px-5 py-2.5 border-b border-stone-100 bg-white">
                    <div className="relative max-w-md">
                      <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={wizardSearch}
                        onChange={e => setWizardSearch(e.target.value)}
                        placeholder="Filtra per nome prodotto o numero spirale..."
                        className="w-full pl-9 pr-8 py-1.5 text-xs bg-stone-50 border border-stone-200 rounded-xl text-stone-900 focus:bg-white focus:border-amber-500 focus:outline-hidden"
                      />
                      {wizardSearch && (
                        <button
                          type="button"
                          onClick={() => setWizardSearch('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {sortedWizardSlots.length === 0 ? (
                    <div className="p-8 text-center text-xs text-stone-500">
                      Nessuna spirale configurata o trovata per questo distributore.
                    </div>
                  ) : (
                    <div className="divide-y divide-stone-100">
                      {sortedWizardSlots.map(slot => {
                        const prod = products.find(p => p.id === slot.productId);
                        const expected =
                          typeof slot.lastRestockStock === 'number'
                            ? slot.lastRestockStock
                            : slot.currentStock;
                        const draft = slotDrafts[activeWizardMachine.id]?.[slot.id] || {
                          counted: expected,
                          added: 0,
                        };
                        const detectedSold = Math.max(0, expected - draft.counted);
                        const detectedRev = detectedSold * slot.salePrice;
                        const warehouseStock = prod?.warehouseStock ?? 0;

                        return (
                          <div
                            key={slot.id}
                            className={`px-4 sm:px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 transition-colors ${
                              detectedSold > 0 ? 'bg-emerald-50/40' : 'hover:bg-stone-50/60'
                            }`}
                          >
                            {/* Spirale + Nome Prodotto ben visibili */}
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <span className="font-mono tabular-nums text-base font-black bg-stone-900 text-amber-300 px-3 py-1.5 rounded-xl shrink-0 min-w-[64px] text-center">
                                {slot.label}
                              </span>
                              <div className="min-w-0">
                                <div className="text-base font-extrabold text-stone-950 leading-snug">
                                  {prod?.name || 'Prodotto'}
                                </div>
                                <div className="text-xs text-stone-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                                  <span>
                                    Attesi dentro: <strong className="text-stone-900 font-mono tabular-nums">{expected} pz</strong>
                                  </span>
                                  <span className="text-stone-300">·</span>
                                  <span>
                                    Prezzo: <strong className="text-stone-800 font-mono tabular-nums">{formatEuro(slot.salePrice)}</strong>
                                  </span>
                                  <span className="text-stone-300">·</span>
                                  <span>Capienza: {slot.capacity} pz</span>
                                </div>
                              </div>
                            </div>

                            {/* Controlli Rimasti + Venduti rilevati + eventuale Carica */}
                            <div className="flex flex-wrap items-center gap-3 sm:gap-4 shrink-0">
                              <div className="flex flex-col items-center">
                                <span className="text-3xs font-bold text-amber-900 uppercase tracking-wide mb-1">
                                  Rimasti effettivi
                                </span>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateDraftSlot(activeWizardMachine.id, slot.id, {
                                        counted: Math.max(0, draft.counted - 1),
                                      })
                                    }
                                    className="w-8 h-8 rounded-lg bg-white border border-stone-300 hover:bg-stone-100 flex items-center justify-center text-stone-700 cursor-pointer active:scale-95"
                                  >
                                    <Minus className="w-4 h-4" />
                                  </button>
                                  <SmartNumberInput
                                    min={0}
                                    max={Math.max(slot.capacity, expected, 50)}
                                    value={draft.counted}
                                    defaultValueIfEmpty={0}
                                    onChange={val =>
                                      updateDraftSlot(activeWizardMachine.id, slot.id, {
                                        counted: Math.max(0, Number(val)),
                                      })
                                    }
                                    className="w-14 h-8 text-center font-mono tabular-nums font-extrabold text-sm text-amber-950 bg-amber-50 border border-amber-300 rounded-lg"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateDraftSlot(activeWizardMachine.id, slot.id, {
                                        counted: Math.min(Math.max(slot.capacity, expected, 50), draft.counted + 1),
                                      })
                                    }
                                    className="w-8 h-8 rounded-lg bg-white border border-stone-300 hover:bg-stone-100 flex items-center justify-center text-stone-700 cursor-pointer active:scale-95"
                                  >
                                    <Plus className="w-4 h-4" />
                                  </button>
                                  {draft.counted !== expected && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateDraftSlot(activeWizardMachine.id, slot.id, {
                                          counted: expected,
                                        })
                                      }
                                      className="ml-1 px-2 py-1 rounded-md text-3xs font-bold bg-stone-100 hover:bg-stone-200 text-stone-600 cursor-pointer"
                                      title="Ripristina al valore atteso (0 venduti)"
                                    >
                                      Invariato
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* Venduto rilevato */}
                              <div className="min-w-[88px] text-right">
                                <span className="text-3xs font-bold text-stone-500 uppercase block">
                                  Venduti ora
                                </span>
                                {detectedSold > 0 ? (
                                  <div>
                                    <span className="font-mono tabular-nums font-black text-sm text-emerald-700">
                                      +{detectedSold} pz
                                    </span>
                                    <span className="block text-2xs font-mono text-emerald-700">
                                      {formatEuro(detectedRev)}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="font-mono text-xs text-stone-400">0 pz</span>
                                )}
                              </div>

                              {/* Opzionale: Carica da magazzino durante chiusura */}
                              {showRestockInputsInWizard && (
                                <div className="flex flex-col items-center pl-3 border-l border-stone-200">
                                  <span className="text-3xs font-bold text-blue-900 uppercase mb-1">
                                    Carica ({warehouseStock} mag.)
                                  </span>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={draft.added <= 0}
                                      onClick={() =>
                                        updateDraftSlot(activeWizardMachine.id, slot.id, {
                                          added: Math.max(0, draft.added - 1),
                                        })
                                      }
                                      className="w-7 h-7 rounded-lg bg-white border border-stone-300 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <SmartNumberInput
                                      min={0}
                                      max={Math.max(0, Math.min(slot.capacity - draft.counted, warehouseStock))}
                                      value={draft.added}
                                      defaultValueIfEmpty={0}
                                      onChange={val =>
                                        updateDraftSlot(activeWizardMachine.id, slot.id, {
                                          added: Math.max(
                                            0,
                                            Math.min(Number(val), Math.max(0, slot.capacity - draft.counted), warehouseStock)
                                          ),
                                        })
                                      }
                                      className="w-12 h-7 text-center font-mono font-bold text-xs text-blue-950 bg-blue-50 border border-blue-300 rounded-lg"
                                    />
                                    <button
                                      type="button"
                                      disabled={
                                        warehouseStock <= 0 ||
                                        draft.added >= warehouseStock ||
                                        draft.counted + draft.added >= slot.capacity
                                      }
                                      onClick={() =>
                                        updateDraftSlot(activeWizardMachine.id, slot.id, {
                                          added: draft.added + 1,
                                        })
                                      }
                                      className="w-7 h-7 rounded-lg bg-white border border-stone-300 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {/* Footer distributore corrente */}
              <div className="px-4 sm:px-5 py-3 bg-stone-50 border-t border-stone-200 flex items-center justify-between gap-3">
                <span className="text-2xs text-stone-500">
                  Distributori verificati: <strong className="text-stone-900">{verifiedCount}/{machines.length}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => confirmWizardMachineAndNext(activeWizardMachine.id)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {verifiedMachineIds[activeWizardMachine.id]
                      ? 'Confermato · Vai al prossimo'
                      : `Segna "${activeWizardMachine.name}" Verificato`}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Barra finale riepilogo e chiusura mese */}
          <div className="bg-stone-900 text-white rounded-2xl border border-stone-800 p-5 space-y-4 shadow-md">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="bg-stone-950/80 p-3.5 rounded-xl border border-stone-800">
                <span className="text-3xs text-stone-400 uppercase font-bold block">Già registrato nel mese</span>
                <span className="text-lg font-mono tabular-nums font-black text-white mt-0.5 block">
                  {liveCurrentMetrics.totalUnitsSold} pz · {formatEuro(liveCurrentMetrics.totalRevenue)}
                </span>
              </div>

              <div className="bg-stone-950/80 p-3.5 rounded-xl border border-amber-500/40">
                <span className="text-3xs text-amber-300 uppercase font-bold block">Nuove vendite dal conteggio</span>
                <span className="text-lg font-mono tabular-nums font-black text-amber-300 mt-0.5 block">
                  +{wizardDeltaPreview.newUnitsSold} pz · +{formatEuro(wizardDeltaPreview.newRevenue)}
                </span>
              </div>

              <div className="bg-emerald-950/60 p-3.5 rounded-xl border border-emerald-500/50">
                <span className="text-3xs text-emerald-300 uppercase font-bold block">Totale Definitivo {activePeriod.label}</span>
                <span className="text-lg font-mono tabular-nums font-black text-emerald-300 mt-0.5 block">
                  {liveCurrentMetrics.totalUnitsSold + wizardDeltaPreview.newUnitsSold} pz ·{' '}
                  {formatEuro(liveCurrentMetrics.totalRevenue + wizardDeltaPreview.newRevenue)}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-2xs font-bold text-stone-300 mb-1">
                Note chiusura mese (opzionale)
              </label>
              <input
                type="text"
                value={closingNotes}
                onChange={e => setClosingNotes(e.target.value)}
                placeholder={`Es. Chiusura ${activePeriod.label} eseguita il ${new Date().toLocaleDateString('it-IT')}...`}
                className="w-full px-3 py-2 text-xs bg-stone-950 border border-stone-700 rounded-xl text-white placeholder:text-stone-500 focus:outline-hidden focus:border-amber-400"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-stone-800">
              <div className="text-2xs text-stone-400 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  Prima di chiudere viene salvato un backup automatico. Le giacenze appena contate diventeranno la partenza di <strong>{nextMonthLabel}</strong>.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsConfirmCloseOpen(true)}
                className="px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs sm:text-sm whitespace-nowrap shrink-0 flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Lock className="w-4 h-4" />
                <span>Chiudi {activePeriod.label} e Apri {nextMonthLabel}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================== SEZIONE 2: STORICO MESI CHIUSI ===================== */}
      {section === 'archive' && (
        <div className="space-y-5">
          {monthlyClosures.length === 0 ? (
            <div className="bg-white rounded-2xl border border-stone-200 p-10 text-center space-y-3 shadow-2xs">
              <div className="w-12 h-12 rounded-2xl bg-stone-100 text-stone-500 flex items-center justify-center mx-auto">
                <History className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-stone-900">
                Nessun mese ancora chiuso in archivio
              </h3>
              <p className="text-xs text-stone-500 max-w-md mx-auto">
                Appena chiudi il primo mese (es. <strong>{activePeriod.label}</strong>), qui troverai lo storico completo mese per mese con tutti i prodotti venduti, gli incassi e l&apos;esportazione in Excel.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSection('current');
                  startMonthEndWizard();
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-amber-300 font-bold text-xs cursor-pointer"
              >
                <ClipboardCheck className="w-4 h-4" />
                <span>Avvia la prima chiusura ({activePeriod.label})</span>
              </button>
            </div>
          ) : (
            <>
              {/* Selettore Mesi Archiviati */}
              <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-2xs">
                <span className="text-2xs font-bold text-stone-500 uppercase tracking-wider block mb-2.5">
                  Seleziona un mese archiviato
                </span>
                <div className="flex flex-wrap gap-2">
                  {monthlyClosures.map(c => {
                    const isSelected = selectedClosure?.id === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedClosureId(c.id)}
                        className={`px-3.5 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-stone-900 text-white border-stone-900 shadow-xs'
                            : 'bg-stone-50 text-stone-800 border-stone-200 hover:border-stone-400'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-extrabold">
                          <Lock className={`w-3 h-3 ${isSelected ? 'text-amber-300' : 'text-stone-400'}`} />
                          <span>{c.label}</span>
                        </div>
                        <div className={`text-3xs font-mono tabular-nums mt-0.5 ${isSelected ? 'text-stone-300' : 'text-stone-500'}`}>
                          {c.totalUnitsSold} pz · {formatEuro(c.totalRevenue)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {selectedClosure && (
                <div className="space-y-5">
                  {/* Intestazione del mese selezionato + Export CSV + Riapri ultimo */}
                  <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-stone-900 text-amber-300 font-mono text-2xs font-bold">
                          {selectedClosure.periodId}
                        </span>
                        <h2 className="text-lg font-extrabold text-stone-950">
                          Bilancio Mensile · {selectedClosure.label}
                        </h2>
                      </div>
                      <p className="text-xs text-stone-500 mt-1">
                        Chiuso il{' '}
                        <strong className="text-stone-700">
                          {new Date(selectedClosure.closedAt).toLocaleDateString('it-IT', {
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric',
                          })}
                        </strong>{' '}
                        alle{' '}
                        {new Date(selectedClosure.closedAt).toLocaleTimeString('it-IT', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        {selectedClosure.notes ? ` · "${selectedClosure.notes}"` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => exportMonthlyClosureCSV(selectedClosure)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Esporta Excel (.CSV)</span>
                      </button>

                      {monthlyClosures[0]?.id === selectedClosure.id && (
                        <button
                          type="button"
                          onClick={() => setIsConfirmReopenOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold cursor-pointer transition-colors"
                          title="Annulla questa chiusura e riapri il mese se devi correggere un conteggio"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Riapri {selectedClosure.label}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* KPI Mese Chiuso */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                    <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-2xs">
                      <span className="text-2xs font-bold text-stone-500 uppercase tracking-wider block">
                        Pezzi Venduti
                      </span>
                      <span className="text-2xl font-black text-stone-950 font-mono tabular-nums mt-1.5 block">
                        {selectedClosure.totalUnitsSold} <span className="text-xs font-semibold text-stone-400">pz</span>
                      </span>
                      <span className="text-2xs text-stone-500 mt-1 block">
                        {selectedClosure.sessionsCount} registrazioni nel mese
                      </span>
                    </div>

                    <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-2xs">
                      <span className="text-2xs font-bold text-stone-500 uppercase tracking-wider block">
                        Incasso Lordo
                      </span>
                      <span className="text-2xl font-black text-stone-950 font-mono tabular-nums mt-1.5 block">
                        {formatEuro(selectedClosure.totalRevenue)}
                      </span>
                      <span className="text-2xs text-stone-500 mt-1 block">
                        Costo FIFO: {formatEuro(selectedClosure.totalCost)}
                      </span>
                    </div>

                    <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-2xs">
                      <span className="text-2xs font-bold text-stone-500 uppercase tracking-wider block">
                        Utile Lordo Prodotti
                      </span>
                      <span className="text-2xl font-black text-emerald-700 font-mono tabular-nums mt-1.5 block">
                        +{formatEuro(selectedClosure.grossProfit)}
                      </span>
                      <span className="text-2xs text-stone-500 mt-1 block">
                        Netto dopo costi fissi ({formatEuro(selectedClosure.fixedCostsMonthlyEstimate)}):{' '}
                        <strong className={selectedClosure.netProfitAfterFixedCosts >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                          {formatEuro(selectedClosure.netProfitAfterFixedCosts)}
                        </strong>
                      </span>
                    </div>

                    <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-2xs">
                      <span className="text-2xs font-bold text-stone-500 uppercase tracking-wider block">
                        Giacenza a Fine Mese
                      </span>
                      <span className="text-2xl font-black text-stone-900 font-mono tabular-nums mt-1.5 block">
                        {selectedClosure.machinesClosingUnits} <span className="text-xs font-semibold text-stone-400">pz macch.</span>
                      </span>
                      <span className="text-2xs text-stone-500 mt-1 block">
                        Magazzino: {selectedClosure.warehouseClosingUnits} pz ({formatEuro(selectedClosure.warehouseClosingValue)})
                      </span>
                    </div>
                  </div>

                  {/* Divisione per distributore */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                    {selectedClosure.machineSummaries.map(ms => (
                      <div key={ms.machineId} className="bg-white rounded-2xl border border-stone-200 p-4 shadow-2xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-stone-900 text-sm">{ms.machineName}</span>
                          <span className="font-mono text-2xs font-bold text-stone-500 bg-stone-100 px-2 py-0.5 rounded">
                            {ms.machineCode}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-stone-100 text-xs">
                          <div>
                            <span className="text-3xs text-stone-500 block">Venduti</span>
                            <strong className="font-mono tabular-nums text-stone-900">{ms.unitsSold} pz</strong>
                          </div>
                          <div>
                            <span className="text-3xs text-stone-500 block">Incasso</span>
                            <strong className="font-mono tabular-nums text-stone-900">{formatEuro(ms.revenue)}</strong>
                          </div>
                          <div>
                            <span className="text-3xs text-stone-500 block">Utile</span>
                            <strong className="font-mono tabular-nums text-emerald-700">+{formatEuro(ms.profit)}</strong>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Tabella completa prodotti del mese chiuso */}
                  {renderProductTable(
                    selectedClosure.productSummaries,
                    'Nessun prodotto trovato per questo filtro nel mese selezionato.'
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ===================== MODALE CONFERMA CHIUSURA MESE ===================== */}
      {isConfirmCloseOpen && (
        <div className="fixed inset-0 z-50 bg-stone-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 shadow-2xl max-w-md w-full p-5 sm:p-6 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-stone-900 text-amber-300 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-stone-950">
                  Confermi la chiusura di {activePeriod.label}?
                </h3>
                <p className="text-xs text-stone-600 mt-1">
                  Verrà salvato il bilancio definitivo di <strong>{activePeriod.label}</strong> e si aprirà automaticamente <strong>{nextMonthLabel}</strong>.
                </p>
              </div>
            </div>

            {verifiedCount < machines.length && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Hai segnato come verificati <strong>{verifiedCount} su {machines.length}</strong> distributori. Le spirali non modificate verranno considerate con 0 nuove vendite.
                </span>
              </div>
            )}

            <div className="bg-stone-50 rounded-xl border border-stone-200 p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-stone-500">Venduti già registrati nel mese:</span>
                <strong className="font-mono text-stone-900">{liveCurrentMetrics.totalUnitsSold} pz</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Nuovi venduti da conteggio finale:</span>
                <strong className="font-mono text-emerald-700">+{wizardDeltaPreview.newUnitsSold} pz</strong>
              </div>
              <div className="flex justify-between pt-1.5 border-t border-stone-200 text-sm">
                <span className="font-bold text-stone-900">Totale definitivo {activePeriod.label}:</span>
                <strong className="font-mono text-stone-950">
                  {liveCurrentMetrics.totalUnitsSold + wizardDeltaPreview.newUnitsSold} pz ({formatEuro(liveCurrentMetrics.totalRevenue + wizardDeltaPreview.newRevenue)})
                </strong>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setIsConfirmCloseOpen(false)}
                className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold cursor-pointer"
              >
                Torna al conteggio
              </button>
              <button
                type="button"
                onClick={handleConfirmCloseMonth}
                className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold shadow-xs cursor-pointer flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>Sì, Chiudi Mese</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================== MODALE CONFERMA RIAPERTURA ULTIMO MESE ===================== */}
      {isConfirmReopenOpen && selectedClosure && (
        <div className="fixed inset-0 z-50 bg-stone-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 shadow-2xl max-w-md w-full p-5 sm:p-6 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-stone-950">
                  Riaprire {selectedClosure.label}?
                </h3>
                <p className="text-xs text-stone-600 mt-1">
                  La chiusura di <strong>{selectedClosure.label}</strong> verrà annullata e il mese tornerà aperto (ripristinando le giacenze al momento precedente la chiusura se il backup è disponibile).
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setIsConfirmReopenOpen(false)}
                className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold cursor-pointer"
              >
                Annulla
              </button>
              <button
                type="button"
                onClick={handleReopenLatest}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-extrabold shadow-xs cursor-pointer"
              >
                Sì, Riapri Mese
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
