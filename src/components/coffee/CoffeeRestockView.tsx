import React, { useState, useMemo, useEffect } from 'react';
import { 
  Coffee, 
  Sparkles, 
  Package, 
  TrendingUp, 
  Check, 
  AlertCircle, 
  Plus, 
  Minus, 
  Settings2, 
  Info, 
  HelpCircle,
  BarChart3,
  Scale,
  Euro,
  ArrowRight,
  PieChart as PieIcon
} from 'lucide-react';
import { VendingMachine, Product, PurchaseBatch, MachineSlot, RestockSession } from '../../types';
import { formatEuro, formatPercent, calculateFifoLoadPlan, getSlotActiveCost, getMachineDisplayName } from '../../utils/vendingUtils';
import { calculateCoffeeMachineAnalytics, DEFAULT_COFFEE_PRESETS, BeverageBreakdownItem } from '../../utils/coffeeUtils';
import { ManageDosagePresetsModal } from './ManageDosagePresetsModal';
import { SmartNumberInput } from '../common/SmartNumberInput';

interface CoffeeRestockViewProps {
  machine: VendingMachine;
  products: Product[];
  purchases: PurchaseBatch[];
  restockHistory: RestockSession[];
  onSaveRestock: (sessionData: Omit<RestockSession, 'id' | 'timestamp'>) => void;
  isMobile?: boolean;
}

export const CoffeeRestockView: React.FC<CoffeeRestockViewProps> = ({
  machine,
  products,
  purchases,
  restockHistory,
  onSaveRestock,
  isMobile = false,
}) => {
  const [isDosageModalOpen, setIsDosageModalOpen] = useState(false);
  // 1. Contatore battute erogazioni
  const previousCounter = machine.coffeeCounterCurrent || machine.coffeeCounterLastRestock || 0;
  const [currentCounterInput, setCurrentCounterInput] = useState<number | ''>(() => previousCounter);

  const dispensesDelta = useMemo(() => {
    if (typeof currentCounterInput !== 'number') return 0;
    return Math.max(0, currentCounterInput - previousCounter);
  }, [currentCounterInput, previousCounter]);

  // 2. Buste/pezzi aggiunti per ogni cassetto
  // Per polveri/grani: espresso in numero di buste (es. 1, 2)
  // Per bicchieri/palette: espresso in numero di pezzi (es. 100, 200)
  const [addedItems, setAddedItems] = useState<Record<string, number>>({});

  // 3. Incasso rilevato
  const [revenueInput, setRevenueInput] = useState<number | ''>('');
  const [revenueManuallyEdited, setRevenueManuallyEdited] = useState<boolean>(false);
  const [cashCollected, setCashCollected] = useState<number | ''>('');
  const [operatorNotes, setOperatorNotes] = useState<string>('');
  const [isSaved, setIsSaved] = useState(false);
  const [showDosageConfig, setShowDosageConfig] = useState(false);
  const [customDosages, setCustomDosages] = useState<Record<string, number>>({});

  // Inizializza i cassetti al cambio macchina o dopo un salvataggio
  useEffect(() => {
    const initialAdded: Record<string, number> = {};
    const initialDosages: Record<string, number> = {};

    machine.slots.forEach(slot => {
      const isUtility = slot.productId === 'prod-bicchieri' || slot.productId === 'prod-palette';
      initialAdded[slot.id] = 0;
      initialDosages[slot.id] = slot.dosageConfig?.gramsPerDose || (isUtility ? 1 : 10);
    });

    const resetPrev = machine.coffeeCounterCurrent || machine.coffeeCounterLastRestock || 0;
    setCurrentCounterInput(resetPrev);
    setRevenueInput('');
    setRevenueManuallyEdited(false);
    setCashCollected('');
    setAddedItems(initialAdded);
    setCustomDosages(initialDosages);
    setIsSaved(false);
  }, [machine]);

  // Stima automatica dell'incasso in base alle erogazioni solo se l'utente non ha inserito un incasso manuale
  useEffect(() => {
    if (revenueManuallyEdited) return;
    if (dispensesDelta > 0) {
      const estimatedRev = Number((dispensesDelta * 0.55).toFixed(2));
      setRevenueInput(estimatedRev);
      setCashCollected(estimatedRev);
    } else {
      setRevenueInput('');
      setCashCollected('');
    }
  }, [dispensesDelta, revenueManuallyEdited]);

  // Calcolo delle disponibilità a magazzino
  const getAvailableWarehouse = (productId: string, currentSlotId: string) => {
    const prod = products.find(p => p.id === productId);
    const totalWh = Math.max(0, prod?.warehouseStock || 0);
    const otherUsed = machine.slots
      .filter(s => s.id !== currentSlotId && s.productId === productId)
      .reduce((sum, s) => sum + (addedItems[s.id] || 0), 0);
    return Math.max(0, totalWh - otherUsed);
  };

  // Calcolo analitico del carico di ciascun cassetto
  const slotCalculations = useMemo(() => {
    return machine.slots.map(slot => {
      const prod = products.find(p => p.id === slot.productId);
      const addedQty = addedItems[slot.id] || 0;
      const isUtility = slot.productId === 'prod-bicchieri' || slot.productId === 'prod-palette';
      
      const availableWh = getAvailableWarehouse(slot.productId, slot.id);
      const fallbackCost = prod?.unitCost || (isUtility ? 0.02 : 10.00);

      // Calcola il piano FIFO di prelievo dal magazzino
      const loadPlan = calculateFifoLoadPlan(slot.productId, addedQty, purchases, fallbackCost);
      const addedCost = loadPlan.totalCost;
      const addedUnitCost = addedQty > 0 ? addedCost / addedQty : fallbackCost;

      // Dosaggio e stima porzioni
      const gramsPerDose = customDosages[slot.id] || slot.dosageConfig?.gramsPerDose || (isUtility ? 1 : 10);
      const packageGrams = slot.dosageConfig?.packageGrams || (isUtility ? 100 : 1000);
      const dosesPerPackage = gramsPerDose > 0 ? Math.floor(packageGrams / gramsPerDose) : 100;
      const potentialServings = addedQty * dosesPerPackage;

      return {
        slot,
        prod,
        addedQty,
        isUtility,
        availableWh,
        loadPlan,
        addedCost,
        addedUnitCost,
        gramsPerDose,
        packageGrams,
        dosesPerPackage,
        potentialServings,
      };
    });
  }, [machine, products, purchases, addedItems, customDosages]);

  // Totali finanziari certi del rifornimento
  const totalAddedCost = useMemo(() => {
    return slotCalculations.reduce((sum, item) => sum + item.addedCost, 0);
  }, [slotCalculations]);

  const effectiveRevenue = typeof revenueInput === 'number' ? revenueInput : (dispensesDelta * 0.55);
  const netProfit = effectiveRevenue - totalAddedCost;
  const marginPct = effectiveRevenue > 0 ? (netProfit / effectiveRevenue) * 100 : 0;
  const avgCostPerCup = dispensesDelta > 0 ? totalAddedCost / dispensesDelta : 0;

  // Stima scomposizione erogazioni bevande ("Cosa va di più")
  const coffeeAnalytics = useMemo(() => {
    return calculateCoffeeMachineAnalytics(
      machine.slots,
      products,
      restockHistory,
      typeof currentCounterInput === 'number' ? currentCounterInput : previousCounter,
      previousCounter,
      dispensesDelta,
      effectiveRevenue
    );
  }, [machine, products, restockHistory, currentCounterInput, previousCounter, dispensesDelta, effectiveRevenue]);

  // Gestione modifica quantità caricate
  const handleUpdateAdded = (slotId: string, val: number) => {
    const item = slotCalculations.find(sc => sc.slot.id === slotId);
    if (!item) return;

    const maxAllowed = item.availableWh;
    const clamped = Math.max(0, Math.min(val, maxAllowed));

    setAddedItems(prev => ({
      ...prev,
      [slotId]: clamped,
    }));
  };

  // Salva Rifornimento Caffè
  const handleSave = () => {
    const finalDispenses = dispensesDelta;
    const finalCounter = typeof currentCounterInput === 'number' ? currentCounterInput : previousCounter;
    const finalRevenue = Number(effectiveRevenue.toFixed(2));
    const finalCost = Number(totalAddedCost.toFixed(2));
    const finalProfit = Number((finalRevenue - finalCost).toFixed(2));

    // Ripartisci il venduto teorico sulle singole bevande e accessori convertendo le tazze in confezioni o grammi
    const items = slotCalculations.map(sc => {
      const breakdownMatch = coffeeAnalytics.drinksBreakdown.find(d => d.slotId === sc.slot.id) 
        || coffeeAnalytics.utilitiesBreakdown.find(u => u.slotId === sc.slot.id);

      const estimatedCups = breakdownMatch ? breakdownMatch.estimatedCupsSold : 0;
      const estimatedRev = breakdownMatch ? breakdownMatch.estimatedRevenue : 0;

      // Conversione tazze -> confezioni consumate (o grammi se gestito a grammi)
      const prodCfg = sc.prod?.coffeeConfig || sc.slot.dosageConfig;
      const unitLower = (sc.prod?.unit || '').trim().toLowerCase();
      const isGramsUnit = unitLower === 'g' || unitLower === 'gr' || unitLower === 'grammi' || unitLower === 'grammo';
      const gramsPerDose = customDosages[sc.slot.id] || prodCfg?.gramsPerDose || sc.gramsPerDose || (sc.isUtility ? 1 : 7);
      const packageGrams = prodCfg?.packageGrams || sc.packageGrams || (sc.isUtility ? 100 : 1000);

      let consumedUnits = 0;
      if (estimatedCups > 0) {
        if (isGramsUnit) {
          consumedUnits = estimatedCups * gramsPerDose;
        } else if (prodCfg?.dosesPerPackage && prodCfg.dosesPerPackage > 0) {
          consumedUnits = estimatedCups / prodCfg.dosesPerPackage;
        } else if (packageGrams > 0) {
          consumedUnits = (estimatedCups * gramsPerDose) / packageGrams;
        } else {
          consumedUnits = estimatedCups;
        }
      }
      const unitsSold = Number(consumedUnits.toFixed(4));

      const slotActiveCost = getSlotActiveCost(sc.slot, sc.prod, purchases).unitCost || sc.prod?.unitCost || sc.addedUnitCost || 0;
      const estimatedCost = Number((unitsSold * slotActiveCost).toFixed(2));
      const countedAfterConsumption = Math.max(0, Number((sc.slot.currentStock - unitsSold).toFixed(4)));
      const newStockAfterRefill = Math.max(0, Number((countedAfterConsumption + sc.addedQty).toFixed(4)));

      return {
        slotId: sc.slot.id,
        slotLabel: sc.slot.label,
        productId: sc.slot.productId,
        productName: sc.prod?.name || sc.slot.label,
        batchId: sc.loadPlan.allocations[0]?.batchId,
        batchNumber: sc.loadPlan.allocations[0]?.batchNumber,
        previousStock: sc.slot.currentStock,
        countedRemaining: countedAfterConsumption,
        unitsSold,
        salePrice: sc.slot.salePrice || 0.50,
        unitCost: slotActiveCost,
        revenue: estimatedRev,
        cost: estimatedCost,
        profit: Number((estimatedRev - estimatedCost).toFixed(2)),
        addedStock: sc.addedQty,
        newStock: newStockAfterRefill,
        loadedAllocations: sc.loadPlan.allocations,
        addedCost: sc.addedCost,
        addedUnitCost: sc.addedUnitCost,
      };
    });

    onSaveRestock({
      machineId: machine.id,
      machineName: machine.name,
      machineCode: machine.code,
      items,
      totalSold: finalDispenses,
      totalRevenue: finalRevenue,
      totalCost: finalCost,
      totalProfit: finalProfit,
      cashCollected: typeof cashCollected === 'number' ? cashCollected : finalRevenue,
      operatorNotes: operatorNotes || `Ricarica caffè - Contatore ${previousCounter} ➔ ${finalCounter} (+${finalDispenses} battute)`,
      coffeeCounterPrevious: previousCounter,
      coffeeCounterCurrent: finalCounter,
      coffeeDispenses: finalDispenses,
    });

    setIsSaved(true);
    setTimeout(() => {
      setIsSaved(false);
    }, 2500);
  };

  return (
    <div className="space-y-5">
      {/* Rilevazione Contatore Battute & Incasso */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Contatore Erogazioni */}
        <div className="midnight-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center space-x-2.5 min-w-0">
              <div className="p-2 bg-indigo-500/15 text-sky-300 border border-indigo-400/25 rounded-lg shrink-0">
                <BarChart3 className="w-4 h-4" />
              </div>
              <span className="font-bold text-white text-sm truncate">Contatore Erogazioni Macchina</span>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold px-2.5 py-0.5 rounded-md bg-slate-900/70 text-slate-300 border border-slate-700/60 shrink-0">
              Prec: {previousCounter.toLocaleString('it-IT')}
            </span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Nuova Lettura Contatore Display
            </label>
            <div className="relative">
              <SmartNumberInput
                min={previousCounter}
                value={currentCounterInput === '' ? 0 : currentCounterInput}
                onNumberChange={val => setCurrentCounterInput(val)}
                placeholder={`Es. ${previousCounter + 150}`}
                className="w-full pl-3.5 pr-20 py-2.5 bg-slate-950/75 border border-slate-700/70 rounded-xl text-base font-mono tabular-nums font-bold text-white placeholder-slate-500 focus:bg-slate-950 focus:ring-2 focus:ring-sky-400/40 focus:border-sky-400 transition-colors"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                battute
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2.5 border-t border-slate-800/80">
            <span className="text-xs text-slate-400">Bevande erogate nel periodo:</span>
            <span className="text-sm font-mono tabular-nums font-bold text-amber-300 bg-amber-500/15 px-2.5 py-1 rounded-lg border border-amber-400/30">
              +{dispensesDelta.toLocaleString('it-IT')} erogazioni
            </span>
          </div>
        </div>

        {/* Incasso e Ritiro Monete */}
        <div className="midnight-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center space-x-2.5 min-w-0">
              <div className="p-2 bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 rounded-lg shrink-0">
                <Euro className="w-4 h-4" />
              </div>
              <span className="font-bold text-white text-sm truncate">Incasso Totale Distributore</span>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold px-2.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 shrink-0">
              Stima: ~{formatEuro(dispensesDelta * 0.55)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Incasso Rilevato (€)
              </label>
              <SmartNumberInput
                min={0}
                allowDecimals={true}
                value={revenueInput === '' ? 0 : revenueInput}
                onNumberChange={val => {
                  setRevenueManuallyEdited(true);
                  setRevenueInput(val);
                }}
                placeholder="0.00"
                className="w-full px-3.5 py-2.5 bg-slate-950/75 border border-slate-700/70 rounded-xl text-base font-mono tabular-nums font-bold text-white placeholder-slate-500 focus:bg-slate-950 focus:ring-2 focus:ring-emerald-400/40 focus:border-emerald-400 transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Denaro Ritirato (€)
              </label>
              <SmartNumberInput
                min={0}
                allowDecimals={true}
                value={cashCollected === '' ? 0 : cashCollected}
                onNumberChange={val => setCashCollected(val)}
                placeholder="0.00"
                className="w-full px-3.5 py-2.5 bg-slate-950/75 border border-slate-700/70 rounded-xl text-base font-mono tabular-nums font-bold text-white placeholder-slate-500 focus:bg-slate-950 focus:ring-2 focus:ring-emerald-400/40 focus:border-emerald-400 transition-colors"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2.5 border-t border-slate-800/80 text-xs">
            <span className="text-slate-400">Prezzo medio per erogazione:</span>
            <span className="font-mono tabular-nums font-bold text-slate-100">
              {dispensesDelta > 0 ? formatEuro(effectiveRevenue / dispensesDelta) : '0,55 €'} / tazza
            </span>
          </div>
        </div>
      </div>

      {/* Ricarica Cassetti Materie Prime (Buste e Confezioni) */}
      <div className="midnight-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Package className="w-5 h-5 text-amber-400" />
              Carica Cassetti (Buste Polveri, Chicchi & Accessori)
            </h3>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setIsDosageModalOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-200 hover:text-white bg-amber-500/15 hover:bg-amber-500/25 px-3 py-1.5 rounded-lg border border-amber-400/30 transition-colors cursor-pointer whitespace-nowrap"
              title="Personalizza, aggiungi o modifica i preset di grammatura e dosaggio tazzine"
            >
              <Scale className="w-3.5 h-3.5 text-amber-300" />
              <span>Preset Grammature</span>
            </button>
            <button
              type="button"
              onClick={() => setShowDosageConfig(!showDosageConfig)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white bg-slate-900/70 hover:bg-slate-800/80 px-3 py-1.5 rounded-lg border border-slate-700/70 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Settings2 className="w-3.5 h-3.5 text-sky-300" />
              {showDosageConfig ? 'Nascondi dosaggi' : 'Dosaggi ricette'}
            </button>
          </div>
        </div>

        {/* Cassetti Grid */}
        {slotCalculations.length === 0 ? (
          <div className="p-8 text-center bg-slate-950/50 rounded-xl border border-dashed border-slate-700/80">
            <Coffee className="w-10 h-10 text-slate-500 mx-auto mb-2" />
            <h4 className="text-sm font-bold text-slate-200">Nessun Cassetto Configurato nel Distributore Caffè</h4>
            <p className="text-xs text-slate-400 mt-1.5 max-w-md mx-auto">
              Puoi associare prodotti e miscele dalla sezione Spirali & Cassetti.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-1">
            {slotCalculations.map(sc => {
              const added = sc.addedQty;
              const available = sc.availableWh;
              const isOut = available <= 0;

              return (
                <div
                  key={sc.slot.id}
                  className={`rounded-xl border p-4 transition-all ${
                    added > 0
                      ? 'border-sky-400/55 bg-indigo-950/55 shadow-[0_0_24px_-10px_rgba(56,189,248,0.45)]'
                      : 'border-slate-700/60 bg-slate-950/45 hover:bg-slate-900/65 hover:border-slate-600/80'
                  }`}
                >
                  {/* Intestazione cassetto */}
                  <div className="flex items-start justify-between gap-2 mb-2.5">
                    <div className="min-w-0">
                      <span className="text-[11px] font-bold text-sky-300 uppercase tracking-wider block truncate">
                        {sc.slot.label}
                      </span>
                      <span className="text-xs font-semibold text-white block truncate" title={sc.prod?.name || sc.slot.label}>
                        {sc.prod?.name || sc.slot.label}
                      </span>
                    </div>
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md border shrink-0 ${
                      sc.isUtility
                        ? 'bg-sky-500/15 text-sky-300 border-sky-400/30'
                        : 'bg-slate-800/80 text-slate-300 border-slate-700/70'
                    }`}>
                      {sc.prod?.unit || 'busta'}
                    </span>
                  </div>

                  {/* Giacenza Magazzino */}
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mb-3 bg-slate-900/75 px-2.5 py-1.5 rounded-lg border border-slate-800/80">
                    <span>Magazzino:</span>
                    <span className={`font-mono tabular-nums font-bold ${isOut ? 'text-rose-400' : 'text-slate-100'}`}>
                      {available} {sc.prod?.unit || 'pz'}
                    </span>
                  </div>

                  {/* Controlli Aggiunta */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between bg-slate-950/80 border border-slate-700/70 rounded-xl p-1">
                      <button
                        type="button"
                        onClick={() => handleUpdateAdded(sc.slot.id, Math.max(0, added - (sc.isUtility ? 50 : 1)))}
                        disabled={added <= 0}
                        className="w-8 h-8 flex items-center justify-center rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <div className="text-center px-2">
                        <span className="text-base font-mono tabular-nums font-extrabold text-white">
                          {added}
                        </span>
                        <span className="text-[10px] text-slate-400 block -mt-1">
                          {sc.isUtility ? 'pezzi' : 'buste'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUpdateAdded(sc.slot.id, added + (sc.isUtility ? 50 : 1))}
                        disabled={added >= available}
                        className="w-8 h-8 flex items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-sky-500 hover:from-indigo-400 hover:to-sky-400 text-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors shadow-xs cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Pulsanti Rapidi */}
                    <div className="flex items-center gap-1.5 justify-center">
                      {sc.isUtility ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleUpdateAdded(sc.slot.id, 0)}
                            className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-900/90 text-slate-300 border border-slate-700/60 hover:bg-slate-800 hover:text-white cursor-pointer"
                          >
                            0
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateAdded(sc.slot.id, 50)}
                            className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-900/90 text-slate-300 border border-slate-700/60 hover:bg-slate-800 hover:text-white cursor-pointer"
                          >
                            +50
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateAdded(sc.slot.id, 100)}
                            className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-900/90 text-slate-300 border border-slate-700/60 hover:bg-slate-800 hover:text-white cursor-pointer"
                          >
                            +100
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleUpdateAdded(sc.slot.id, 0)}
                            className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-900/90 text-slate-300 border border-slate-700/60 hover:bg-slate-800 hover:text-white cursor-pointer"
                          >
                            0
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateAdded(sc.slot.id, 1)}
                            className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-900/90 text-slate-300 border border-slate-700/60 hover:bg-slate-800 hover:text-white cursor-pointer"
                          >
                            +1 busta
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateAdded(sc.slot.id, 2)}
                            className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-900/90 text-slate-300 border border-slate-700/60 hover:bg-slate-800 hover:text-white cursor-pointer"
                          >
                            +2 buste
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Subtotale Costo Carico */}
                  <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">Costo carico:</span>
                    <span className={`font-mono tabular-nums font-bold ${added > 0 ? 'text-amber-300' : 'text-slate-500'}`}>
                      {formatEuro(sc.addedCost)}
                    </span>
                  </div>

                  {/* Info dosaggio se mostrato */}
                  {showDosageConfig && (
                    <div className="mt-2 pt-2 border-t border-dashed border-slate-800 text-[10px] text-slate-400 space-y-1">
                      <div className="flex justify-between">
                        <span>Dose per tazza:</span>
                        <span className="font-mono font-semibold text-slate-200">{sc.gramsPerDose}g</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Resa busta:</span>
                        <span className="font-mono font-semibold text-slate-200">~{sc.dosesPerPackage} tazze</span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Spaccato di Gradimento e Consumi Stimati ("Cosa va di più") */}
      <div className="midnight-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <PieIcon className="w-5 h-5 text-indigo-400" />
            Gradimento Bevande & Margine per Tazzina
          </h3>
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono tabular-nums font-semibold px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
              Margine Medio: {formatPercent(coffeeAnalytics.overallMarginPct)}
            </span>
          </div>
        </div>

        {/* Tabella / Schede Bevande */}
        <div className="overflow-x-auto rounded-xl border border-slate-800/80">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/75 text-slate-400 border-b border-slate-800 uppercase text-[10px] font-bold tracking-wider">
              <tr>
                <th className="py-2.5 px-3">Bevanda / Selezione</th>
                <th className="py-2.5 px-3 text-center">Popolarità (%)</th>
                <th className="py-2.5 px-3 text-center">Tazze Stimate</th>
                <th className="py-2.5 px-3 text-right">Prezzo Tazza</th>
                <th className="py-2.5 px-3 text-right">Costo Unitario</th>
                <th className="py-2.5 px-3 text-right">Utile Stimato</th>
                <th className="py-2.5 px-3 text-center">Margine %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {coffeeAnalytics.drinksBreakdown.map((drink, idx) => {
                return (
                  <tr key={drink.slotId} className="hover:bg-indigo-950/35 transition-colors">
                    <td className="py-3 px-3 font-semibold text-white">
                      <div className="flex items-center space-x-2">
                        <span className={`w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-mono font-bold ${
                          idx === 0
                            ? 'bg-gradient-to-br from-indigo-500 to-sky-400 text-white'
                            : idx === 1
                              ? 'bg-slate-700 text-slate-100'
                              : 'bg-slate-800/80 text-slate-400'
                        }`}>
                          {idx + 1}
                        </span>
                        <div>
                          <span>{drink.productName}</span>
                          <span className="text-[10px] text-slate-400 block">{drink.label}</span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <div className="inline-flex items-center space-x-1.5">
                        <div className="w-16 bg-slate-800/90 rounded-full h-1.5 overflow-hidden">
                          <div
                            className="bg-gradient-to-r from-indigo-500 to-sky-400 h-full rounded-full"
                            style={{ width: `${Math.min(100, drink.popularitySharePct)}%` }}
                          />
                        </div>
                        <span className="font-mono tabular-nums font-bold text-slate-200">{drink.popularitySharePct}%</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center font-mono tabular-nums font-bold text-slate-200">
                      ~{drink.estimatedCupsSold}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-300">
                      {formatEuro(drink.averageSalePrice)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-white">
                      {formatEuro(drink.unitCostPerCup)}
                      <span className="text-[9px] text-slate-400 block">
                        polvere {formatEuro(drink.unitCostPerCup - 0.03)} + 0,03€
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-emerald-300">
                      {formatEuro(drink.estimatedProfit)}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span className="font-mono tabular-nums font-bold text-emerald-300 bg-emerald-500/15 px-2 py-0.5 rounded border border-emerald-400/25">
                        {formatPercent(drink.estimatedMarginPct)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Riepilogo Economico & Pulsante di Registrazione */}
      <div className="midnight-card-active rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Metriche Rapide */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 flex-1">
            <div>
              <span className="text-[11px] uppercase tracking-wider text-slate-400 block">Erogazioni</span>
              <span className="text-xl font-mono tabular-nums font-black text-amber-300">
                +{dispensesDelta} <span className="text-xs font-sans font-normal text-slate-400">battute</span>
              </span>
            </div>
            <div>
              <span className="text-[11px] uppercase tracking-wider text-slate-400 block">Incasso Totale</span>
              <span className="text-xl font-mono tabular-nums font-black text-white">
                {formatEuro(effectiveRevenue)}
              </span>
            </div>
            <div>
              <span className="text-[11px] uppercase tracking-wider text-slate-400 block">Costo Merci (FIFO)</span>
              <span className="text-xl font-mono tabular-nums font-black text-rose-300">
                {formatEuro(totalAddedCost)}
              </span>
            </div>
            <div>
              <span className="text-[11px] uppercase tracking-wider text-slate-400 block">Guadagno Netto</span>
              <span className="text-xl font-mono tabular-nums font-black text-emerald-300">
                {formatEuro(netProfit)}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-emerald-300/80 block">
                {formatPercent(marginPct)} margine
              </span>
            </div>
          </div>

          {/* Azione di Salvataggio */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaved}
              className={`w-full sm:w-auto px-6 py-3.5 rounded-xl font-bold text-sm shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
                isSaved
                  ? 'bg-emerald-600 text-white cursor-default'
                  : 'bg-gradient-to-r from-emerald-500 via-teal-500 to-sky-500 hover:from-emerald-400 hover:via-teal-400 hover:to-sky-400 text-slate-950 active:scale-[0.98]'
              }`}
            >
              {isSaved ? (
                <>
                  <Check className="w-5 h-5" />
                  Ricarica Registrata!
                </>
              ) : (
                <>
                  <Coffee className="w-5 h-5" />
                  Conferma Ricarica Caffè ({dispensesDelta} Battute)
                </>
              )}
            </button>
          </div>
        </div>

        {/* Note operatore facoltative */}
        <div className="pt-2.5 border-t border-slate-700/50">
          <input
            type="text"
            value={operatorNotes}
            onChange={e => setOperatorNotes(e.target.value)}
            placeholder="Note opzionali (es. pulizia gruppo, macinatura, filtro acqua...)"
            className="w-full px-3.5 py-2 bg-slate-950/70 border border-slate-700/70 rounded-xl text-xs text-slate-100 placeholder-slate-500 focus:outline-hidden focus:border-sky-400"
          />
        </div>
      </div>

      {/* Modale Gestione Preset Grammature & Tazzine */}
      <ManageDosagePresetsModal
        isOpen={isDosageModalOpen}
        onClose={() => setIsDosageModalOpen(false)}
      />
    </div>
  );
};
