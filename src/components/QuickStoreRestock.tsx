import React, { useState, useMemo, useCallback, useRef } from 'react';
import { 
  Check, 
  CheckCircle2,
  Package, 
  PackageX,
  TrendingUp, 
  Coffee, 
  Sparkles, 
  AlertCircle, 
  Tag, 
  Layers, 
  Warehouse,
  Plus,
  Minus,
  ArrowRight,
  Sliders,
  Edit3,
  Trash2,
  ShieldCheck,
  RotateCcw,
  Undo2,
  ChevronDown,
  ChevronUp,
  Search,
  X
} from 'lucide-react';
import { useVending } from '../context/VendingContext';
import { formatEuro, formatPercent, calculateFifoLoadPlan, consumeSlotFifo, getSlotActiveCost, costoUnitarioLotto, getMachineDisplayName, sortMachinesDisplayOrder } from '../utils/vendingUtils';
import { EditSpiralsModal } from './EditSpiralsModal';
import { CoffeeRestockView } from './coffee/CoffeeRestockView';
import { SmartNumberInput } from './common/SmartNumberInput';
import { RestockReviewModal } from './common/RestockReviewModal';

export const QuickStoreRestock: React.FC = () => {
  const { 
    machines, 
    products, 
    purchases, 
    recordRestock, 
    updateMachineSlot, 
    deleteSlotFromMachine, 
    restockHistory,
    lastPreConfirmBackup,
    restoreCheckpoint,
    restoreLastPreConfirmBackup
  } = useVending();

  const orderedMachines = useMemo(() => sortMachinesDisplayOrder(machines), [machines]);

  // Macchina selezionata (default Drink -> Snack -> Caffè)
  const [selectedMachineId, setSelectedMachineId] = useState<string>(() => sortMachinesDisplayOrder(machines)[0]?.id || 'mach-01');
  const [cashWithdrawn, setCashWithdrawn] = useState<number | ''>('');
  const [operatorNotes, setOperatorNotes] = useState<string>('');
  const [isSaved, setIsSaved] = useState<boolean>(false);
  const [savedCheckpointId, setSavedCheckpointId] = useState<string | null>(null);
  const [savedTimeNotice, setSavedTimeNotice] = useState<string>('');
  const [isReviewModalOpen, setIsReviewModalOpen] = useState<boolean>(false);
  const [restoreFeedback, setRestoreFeedback] = useState<string | null>(null);
  const [isEditSpiralsOpen, setIsEditSpiralsOpen] = useState<boolean>(false);
  const [initialFocusSlotId, setInitialFocusSlotId] = useState<string | undefined>(undefined);
  const [slotIdConfirmingDelete, setSlotIdConfirmingDelete] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expandedBatchSlots, setExpandedBatchSlots] = useState<Record<string, boolean>>({});

  const toggleBatchDetails = useCallback((slotId: string) => {
    setExpandedBatchSlots(prev => ({
      ...prev,
      [slotId]: !prev[slotId],
    }));
  }, []);

  const activeMachine = useMemo(() => {
    return orderedMachines.find(m => m.id === selectedMachineId) || orderedMachines[0];
  }, [orderedMachines, selectedMachineId]);

  const isCoffee = activeMachine?.type === 'caffe_calde';
  const unitTerm = isCoffee ? 'Cassetto' : 'Spirale';
  const unitTermPlural = isCoffee ? 'Cassetti' : 'Spirali';
  const unitTermLower = isCoffee ? 'cassetto' : 'spirale';
  const unitTermPluralLower = isCoffee ? 'cassetti' : 'spirali';

  // Stato delle righe del distributore selezionato
  const [itemCounts, setItemCounts] = useState<Record<string, { 
    counted: number; 
    removed: number; 
    returnRemovedToWarehouse: boolean; 
    added: number; 
    price: number;
    showRemovedInput?: boolean;
  }>>({});

  const prevMachineIdRef = useRef<string | null>(null);
  const prevSlotMetaRef = useRef<Record<string, { stock: number; lastRestockStock?: number; productId: string; salePrice: number }>>({});

  // Inizializza al cambio distributore e riallinea solo gli slot la cui giacenza/configurazione cambia davvero (es. carica da modale, annulla, backup, sync cloud)
  React.useEffect(() => {
    if (!activeMachine) return;

    const buildMeta = () => {
      const meta: Record<string, { stock: number; lastRestockStock?: number; productId: string; salePrice: number }> = {};
      activeMachine.slots.forEach(slot => {
        meta[slot.id] = {
          stock: slot.currentStock,
          lastRestockStock: slot.lastRestockStock,
          productId: slot.productId,
          salePrice: slot.salePrice,
        };
      });
      return meta;
    };

    if (prevMachineIdRef.current !== activeMachine.id) {
      const initial: Record<string, { 
        counted: number; 
        removed: number; 
        returnRemovedToWarehouse: boolean; 
        added: number; 
        price: number;
        showRemovedInput?: boolean;
      }> = {};

      activeMachine.slots.forEach(slot => {
        // Rimanenza precedentemente nota nello scomparto
        const counted = slot.currentStock;
        // IMPORTANTE: added parte da 0! L'operatore in negozio prima conta i pezzi trovati.
        initial[slot.id] = {
          counted,
          removed: 0,
          returnRemovedToWarehouse: false,
          added: 0,
          price: slot.salePrice,
          showRemovedInput: false,
        };
      });

      prevMachineIdRef.current = activeMachine.id;
      prevSlotMetaRef.current = buildMeta();
      setItemCounts(initial);
      setCashWithdrawn(activeMachine.cashBalance || 0);
      setIsSaved(false);
      setSavedCheckpointId(null);
      setSearchQuery('');
      return;
    }

    const prevMeta = prevSlotMetaRef.current;
    const nextMeta = buildMeta();
    const currentSlotIds = new Set(activeMachine.slots.map(s => s.id));
    let hasSlotChanges = Object.keys(prevMeta).some(id => !currentSlotIds.has(id));

    if (!hasSlotChanges) {
      for (const slot of activeMachine.slots) {
        const prev = prevMeta[slot.id];
        if (
          !prev ||
          prev.stock !== slot.currentStock ||
          prev.lastRestockStock !== slot.lastRestockStock ||
          prev.productId !== slot.productId ||
          prev.salePrice !== slot.salePrice
        ) {
          hasSlotChanges = true;
          break;
        }
      }
    }

    if (!hasSlotChanges) return;

    prevSlotMetaRef.current = nextMeta;
    setItemCounts(prevCounts => {
      const updated: typeof prevCounts = {};
      activeMachine.slots.forEach(slot => {
        const prev = prevMeta[slot.id];
        const existing = prevCounts[slot.id];
        const stockOrProductChanged =
          !prev ||
          !existing ||
          prev.stock !== slot.currentStock ||
          prev.lastRestockStock !== slot.lastRestockStock ||
          prev.productId !== slot.productId;

        if (stockOrProductChanged) {
          updated[slot.id] = {
            counted: slot.currentStock,
            removed: 0,
            returnRemovedToWarehouse: false,
            added: 0,
            price: slot.salePrice,
            showRemovedInput: false,
          };
        } else if (prev.salePrice !== slot.salePrice) {
          updated[slot.id] = {
            ...existing,
            price: slot.salePrice,
          };
        } else {
          updated[slot.id] = existing;
        }
      });
      return updated;
    });
  }, [activeMachine]);

  // Nasconde automaticamente il banner di conferma dopo 30 secondi
  React.useEffect(() => {
    if (!isSaved) return;
    const timer = setTimeout(() => {
      setIsSaved(false);
    }, 30000);
    return () => clearTimeout(timer);
  }, [isSaved]);

  // Calcola quante scorte a magazzino sono effettivamente disponibili per uno slot specifico
  const getSlotAvailableWarehouse = useCallback((slotId: string, currentItemCounts: Record<string, { counted: number; removed: number; returnRemovedToWarehouse: boolean; added: number; price: number; showRemovedInput?: boolean }>) => {
    const slot = activeMachine?.slots.find(s => s.id === slotId);
    if (!slot) return 0;
    const prod = products.find(p => p.id === slot.productId);
    const totalWarehouse = Math.max(0, prod?.warehouseStock ?? 0);
    if (totalWarehouse <= 0) return 0;

    // Sottrai i pezzi dello stesso prodotto già aggiunti nelle ALTRE spirali della macchina
    const otherSlotsAdded = activeMachine?.slots
      .filter(s => s.id !== slotId && s.productId === slot.productId)
      .reduce((sum, s) => sum + (currentItemCounts[s.id]?.added || 0), 0) || 0;

    return Math.max(0, totalWarehouse - otherSlotsAdded);
  }, [activeMachine, products]);

  // Calcoli riga per riga con FIFO rigoroso sia sulle vendite che sui carichi
  const rowData = useMemo(() => {
    if (!activeMachine) return [];

    return activeMachine.slots.map(slot => {
      const prod = products.find(p => p.id === slot.productId);
      const state = itemCounts[slot.id] || { counted: slot.currentStock, removed: 0, returnRemovedToWarehouse: false, added: 0, price: slot.salePrice };
      
      const prevStock = typeof slot.lastRestockStock === 'number' ? slot.lastRestockStock : slot.currentStock;
      const removed = state.removed || 0;
      // Venduti = PreviousStock - Counted - Removed (i pezzi tolti per scadenza o reso non sono vendite!)
      const sold = Math.max(0, prevStock - state.counted - removed);
      const oldPrice = slot.salePrice;
      const price = state.price;

      // Determina il costo unitario reale di acquisto del lotto attualmente attivo nella spirale
      const activeCostInfo = getSlotActiveCost(slot, prod, purchases);
      const fallbackCost = activeCostInfo.unitCost || (prod?.unitCost && prod.unitCost > 0 ? prod.unitCost : 0);

      // 1. Calcolo del costo reale del venduto consumando i lotti precedentemente presenti nello slot (FIFO)
      const slotFifo = consumeSlotFifo(slot, sold, fallbackCost);
      const costOfSold = slotFifo.costOfSold;

      // Costo unitario e lotto di riferimento per la riga:
      const activeUnitCost = (slotFifo.remainingBatches && slotFifo.remainingBatches.length > 0 && slotFifo.remainingBatches[0].units > 0)
        ? slotFifo.remainingBatches[0].unitCost
        : (slotFifo.avgUnitCost > 0 ? slotFifo.avgUnitCost : fallbackCost);

      const unitCostOfSold = sold > 0 ? slotFifo.avgUnitCost : activeUnitCost;
      const currentActiveBatchNumber = (slotFifo.remainingBatches && slotFifo.remainingBatches.length > 0 && slotFifo.remainingBatches[0].batchNumber)
        ? slotFifo.remainingBatches[0].batchNumber
        : (activeCostInfo.batchNumber || slot.activeBatchNumber);

      // 2. Calcolo del piano di carico e costo per le unità caricate da magazzino (FIFO: dal lotto più vecchio)
      const loadPlan = calculateFifoLoadPlan(slot.productId, state.added, purchases, fallbackCost);

      const revenue = Number((sold * oldPrice).toFixed(2));
      const profit = Number((revenue - costOfSold).toFixed(2));
      const marginPct = revenue > 0 
        ? (profit / revenue) * 100 
        : (price > 0 ? ((price - activeUnitCost) / price) * 100 : 0);
      const resultingStock = state.counted + state.added;
      const warehouseStock = prod?.warehouseStock ?? 0;
      const availableWarehouse = getSlotAvailableWarehouse(slot.id, itemCounts);

      // Margine e utile atteso sui pezzi che si stanno caricando ora in base ai lotti prelevati
      const addedCost = loadPlan.totalCost;
      const addedAvgCost = loadPlan.avgUnitCost;
      const expectedProfitOnAdded = state.added > 0 ? (state.added * price) - addedCost : 0;
      const expectedMarginOnAdded = price > 0 ? ((price - addedAvgCost) / price) * 100 : 0;

      return {
        slotId: slot.id,
        slotLabel: slot.label,
        productId: slot.productId,
        productName: prod ? prod.name : 'Prodotto',
        category: prod ? prod.category : 'snack_bevande',
        capacity: slot.capacity,
        previousStock: prevStock,
        counted: state.counted,
        removed,
        returnRemovedToWarehouse: state.returnRemovedToWarehouse,
        showRemovedInput: state.showRemovedInput,
        added: state.added,
        price,
        unitCost: unitCostOfSold,
        batchNumber: currentActiveBatchNumber || loadPlan.allocations[0]?.batchNumber,
        warehouseStock,
        availableWarehouse,
        sold,
        revenue,
        cost: costOfSold,
        profit,
        marginPct,
        resultingStock,
        // Dettagli FIFO Vendita & Carico
        consumptions: slotFifo.consumptions,
        loadPlan,
        addedCost,
        addedAvgCost,
        expectedProfitOnAdded,
        expectedMarginOnAdded,
      };
    });
  }, [activeMachine, products, purchases, itemCounts, getSlotAvailableWarehouse]);

  // Spirali filtrate per ricerca prodotto o numero spirale (solo visualizzazione: totali e salvataggio restano invariati)
  const filteredRowData = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rowData
      .map((row, idx) => ({ row, originalIndex: idx }))
      .filter(({ row }) => {
        if (!q) return true;
        return (
          row.productName.toLowerCase().includes(q) ||
          row.slotLabel.toLowerCase().includes(q)
        );
      });
  }, [rowData, searchQuery]);

  // Totali complessivi della sessione
  const totals = useMemo(() => {
    let totalSold = 0;
    let totalRevenue = 0;
    let totalCost = 0;
    let totalAdded = 0;
    let totalAddedCost = 0;
    let totalRemoved = 0;

    rowData.forEach(r => {
      totalSold += r.sold;
      totalRevenue += r.revenue;
      totalCost += r.cost;
      totalAdded += r.added;
      totalAddedCost += r.addedCost;
      totalRemoved += r.removed;
    });

    const totalProfit = totalRevenue - totalCost;
    const marginPct = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;

    return {
      totalSold,
      totalRevenue,
      totalCost,
      totalProfit,
      marginPct,
      totalAdded,
      totalAddedCost,
      totalRemoved,
    };
  }, [rowData]);

  // Aggiornamento rimanenza contata (trovata nel distributore)
  const setCounted = (slotId: string, val: number) => {
    const slot = activeMachine?.slots.find(s => s.id === slotId);
    const cap = slot?.capacity || 20;
    const maxAllowed = Math.max(cap, slot?.lastRestockStock ?? cap, 50);
    const clamped = Math.max(0, Math.min(val, maxAllowed));
    setItemCounts(prevCounts => {
      const current = prevCounts[slotId] || { counted: clamped, removed: 0, returnRemovedToWarehouse: false, added: 0, price: slot?.salePrice || 1 };
      // Mantieni rigorosamente il valore di added specificato dall'utente senza forzature!
      // Se counted + current.added > cap, riduci added solo per non eccedere la capienza
      const spaceLeft = Math.max(0, cap - clamped);
      const safeAdded = Math.min(current.added, spaceLeft);
      // Se prevStock - clamped è minore di removed, clamp removed
      const prevStock = typeof slot?.lastRestockStock === 'number' ? slot.lastRestockStock : (slot?.currentStock || 0);
      const maxRemovable = Math.max(0, prevStock - clamped);
      const safeRemoved = Math.min(current.removed || 0, maxRemovable);

      return {
        ...prevCounts,
        [slotId]: {
          ...current,
          counted: clamped,
          added: safeAdded,
          removed: safeRemoved,
        },
      };
    });
  };

  // Aggiornamento pezzi tolti dal distributore (scaduti, difettosi o resi a magazzino)
  const setRemoved = (slotId: string, val: number, returnToWarehouse?: boolean) => {
    const slot = activeMachine?.slots.find(s => s.id === slotId);
    const prevStock = typeof slot?.lastRestockStock === 'number' ? slot.lastRestockStock : (slot?.currentStock || 0);
    setItemCounts(prevCounts => {
      const current = prevCounts[slotId] || { counted: slot?.currentStock || 0, removed: 0, returnRemovedToWarehouse: false, added: 0, price: slot?.salePrice || 1 };
      const maxRemovable = Math.max(0, prevStock - current.counted);
      const clampedRemoved = Math.max(0, Math.min(val, maxRemovable));
      return {
        ...prevCounts,
        [slotId]: {
          ...current,
          removed: clampedRemoved,
          returnRemovedToWarehouse: returnToWarehouse !== undefined ? returnToWarehouse : current.returnRemovedToWarehouse,
        },
      };
    });
  };

  const toggleShowRemovedInput = (slotId: string) => {
    setItemCounts(prevCounts => {
      const current = prevCounts[slotId] || { counted: 0, removed: 0, returnRemovedToWarehouse: false, added: 0, price: 1 };
      return {
        ...prevCounts,
        [slotId]: {
          ...current,
          showRemovedInput: !current.showRemovedInput,
        },
      };
    });
  };

  // Aggiornamento quantità caricata da magazzino
  const setAdded = (slotId: string, val: number) => {
    const slot = activeMachine?.slots.find(s => s.id === slotId);
    const cap = slot?.capacity || 20;
    setItemCounts(prevCounts => {
      const current = prevCounts[slotId] || { counted: 0, removed: 0, returnRemovedToWarehouse: false, added: 0, price: slot?.salePrice || 1 };
      const availableWh = getSlotAvailableWarehouse(slotId, prevCounts);

      // Se non ci sono scorte in magazzino, non permettere di aggiungere alcunché (0)
      if (availableWh <= 0 && val > 0) {
        return {
          ...prevCounts,
          [slotId]: {
            ...current,
            added: 0,
          },
        };
      }

      const spaceInSlot = Math.max(0, cap - current.counted);
      const maxAddable = Math.min(spaceInSlot, availableWh);

      return {
        ...prevCounts,
        [slotId]: {
          ...current,
          added: Math.max(0, Math.min(val, maxAddable)),
        },
      };
    });
  };

  // Ricarica al massimo questo singolo slot
  const fillSlotMax = (slotId: string) => {
    const slot = activeMachine?.slots.find(s => s.id === slotId);
    if (!slot) return;
    const cap = slot.capacity || 20;
    setItemCounts(prevCounts => {
      const current = prevCounts[slotId] || { counted: slot.currentStock, removed: 0, returnRemovedToWarehouse: false, added: 0, price: slot.salePrice };
      const availableWh = getSlotAvailableWarehouse(slotId, prevCounts);
      const spaceInSlot = Math.max(0, cap - current.counted);
      const maxAddable = Math.min(spaceInSlot, availableWh);
      return {
        ...prevCounts,
        [slotId]: {
          ...current,
          added: maxAddable,
        },
      };
    });
  };

  // Modifica prezzo rapido
  const setPrice = (slotId: string, val: number) => {
    setItemCounts(prevCounts => {
      const current = prevCounts[slotId] || { counted: 0, removed: 0, returnRemovedToWarehouse: false, added: 0, price: 1 };
      return {
        ...prevCounts,
        [slotId]: {
          ...current,
          price: Math.max(0.1, Number(val.toFixed(2))),
        },
      };
    });
  };

  // Riempi tutti al massimo nel limite rigoroso delle scorte presenti a magazzino
  const handleFillAllMax = () => {
    if (!activeMachine) return;
    setItemCounts(prevCounts => {
      const next = { ...prevCounts };
      const remainingWarehouse: Record<string, number> = {};

      products.forEach(p => {
        remainingWarehouse[p.id] = Math.max(0, p.warehouseStock || 0);
      });

      activeMachine.slots.forEach(s => {
        const current = next[s.id] || { counted: s.currentStock, removed: 0, returnRemovedToWarehouse: false, added: 0, price: s.salePrice };
        const missing = Math.max(0, s.capacity - current.counted);
        const availableWh = remainingWarehouse[s.productId] || 0;
        const toAdd = Math.min(missing, availableWh);

        remainingWarehouse[s.productId] = Math.max(0, availableWh - toAdd);

        next[s.id] = {
          ...current,
          added: toAdd,
        };
      });
      return next;
    });
  };

  // Salva carico (invocato dalla conferma del report)
  const handleSaveRestock = () => {
    if (!activeMachine) return;

    const items = rowData.map(r => ({
      slotId: r.slotId,
      slotLabel: r.slotLabel,
      productId: r.productId,
      productName: r.productName,
      batchId: r.loadPlan.allocations[0]?.batchId,
      batchNumber: r.batchNumber,
      previousStock: r.previousStock,
      countedRemaining: r.counted,
      unitsSold: r.sold,
      unitsRemoved: r.removed,
      returnToWarehouse: r.returnRemovedToWarehouse,
      salePrice: r.price,
      unitCost: r.unitCost,
      revenue: r.revenue,
      cost: r.cost,
      profit: r.profit,
      addedStock: r.added,
      newStock: r.resultingStock,
      batchConsumptions: r.consumptions,
      loadedAllocations: r.loadPlan.allocations,
      addedCost: r.addedCost,
      addedUnitCost: r.addedAvgCost,
      addedBatches: r.loadPlan.allocations,
      potentialProfit: r.expectedProfitOnAdded,
      marginPct: r.marginPct,
    }));

    const savedCp = recordRestock({
      machineId: activeMachine.id,
      machineName: activeMachine.name,
      machineCode: activeMachine.code,
      items,
      totalSold: totals.totalSold,
      totalRevenue: totals.totalRevenue,
      totalCost: totals.totalCost,
      totalProfit: totals.totalProfit,
      cashCollected: typeof cashWithdrawn === 'number' ? cashWithdrawn : 0,
      operatorNotes: operatorNotes || 'Rifornimento rapido in negozio registrato con successo',
    });

    // Allinea le righe alle nuove giacenze post-carico senza attendere il cambio macchina
    const resetAfterSave: typeof itemCounts = {};
    rowData.forEach(r => {
      resetAfterSave[r.slotId] = {
        counted: r.resultingStock,
        removed: 0,
        returnRemovedToWarehouse: false,
        added: 0,
        price: r.price,
        showRemovedInput: false,
      };
    });
    setItemCounts(resetAfterSave);

    const nowFormatted = new Date().toLocaleTimeString('it-IT');
    setSavedCheckpointId(savedCp?.id || null);
    setSavedTimeNotice(nowFormatted);
    setIsReviewModalOpen(false);
    setIsSaved(true);
  };

  const handleRestorePreviousCopy = () => {
    const res = savedCheckpointId
      ? restoreCheckpoint(savedCheckpointId)
      : restoreLastPreConfirmBackup();
    if (res.success) {
      setRestoreFeedback(res.message);
      setIsSaved(false);
      setSavedCheckpointId(null);
      setTimeout(() => setRestoreFeedback(null), 5000);
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-150">

      {/* Selezione dei 3 Distributori del Negozio (Drink -> Snack -> Caffè) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        {orderedMachines.map((m) => {
          const isSelected = m.id === selectedMachineId;
          const totalUnits = m.slots.reduce((acc, s) => acc + s.currentStock, 0);
          const maxUnits = m.slots.reduce((acc, s) => acc + s.capacity, 0);
          const pct = maxUnits > 0 ? Math.round((totalUnits / maxUnits) * 100) : 0;
          const lowSlotsCount = m.slots.filter(s => s.currentStock <= (s.alertThreshold ?? Math.max(2, Math.floor(s.capacity * 0.25)))).length;

          const displayName = getMachineDisplayName(m);
          const machineIcon = displayName === 'Caffè'
            ? '☕'
            : displayName === 'Snack'
              ? '🍪'
              : '🥤';

          return (
            <button
              key={m.id}
              onClick={() => setSelectedMachineId(m.id)}
              className={`text-left p-4 rounded-2xl transition-all cursor-pointer ${
                isSelected
                  ? 'midnight-card-active text-white scale-[1.01]'
                  : 'midnight-card text-slate-100 hover:border-sky-400/60 hover:text-white'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center space-x-2.5 min-w-0">
                  <span className="text-xl leading-none shrink-0">{machineIcon}</span>
                  <h3 className="font-outfit font-extrabold text-base leading-none text-white truncate">
                    {displayName}
                  </h3>
                </div>
                <span className={`text-xs font-mono tabular-nums font-extrabold px-2 py-0.5 rounded-md border shrink-0 ${
                  pct <= 30
                    ? 'bg-rose-500/22 border-rose-400/55 text-rose-200'
                    : pct <= 60
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                    : 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                }`}>
                  {pct}% pieno
                </span>
              </div>
              <div className="mt-3 flex items-center justify-between gap-3">
                <div className="flex-1 h-2 rounded-full bg-slate-950/90 border border-slate-700/70 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      pct <= 30
                        ? 'bg-gradient-to-r from-rose-500 to-amber-400'
                        : 'bg-gradient-to-r from-indigo-400 via-sky-400 to-emerald-400'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(4, pct))}%` }}
                  />
                </div>
                <span className="text-xs font-mono tabular-nums font-semibold text-slate-200 shrink-0">
                  {m.slots?.length || 0} {m.type === 'caffe_calde' ? 'cassetti' : 'spirali'}
                </span>
              </div>
              {lowSlotsCount > 0 && (
                <div className="mt-2 flex items-center justify-between text-[11px] font-semibold">
                  <span className="text-amber-300">
                    {lowSlotsCount} {m.type === 'caffe_calde' ? 'cassetti bassi' : 'spirali da ricaricare'}
                  </span>
                  {isSelected && <span className="text-sky-300 font-bold">Attivo</span>}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Vista Specializzata per Macchina del Caffè vs Macchine Snack & Bevande */}
      {isCoffee ? (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setIsEditSpiralsOpen(true)}
              className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-200 border border-indigo-400/35 text-xs font-bold transition-all cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5 text-sky-400" />
              <span>Configura Cassetti a Mano</span>
            </button>
          </div>

          <CoffeeRestockView
            machine={activeMachine}
            products={products}
            purchases={purchases}
            restockHistory={restockHistory}
            onSaveRestock={recordRestock}
          />
        </div>
      ) : (
        <>
          {/* Lista Prodotti e Compilazione Touch - Midnight Glass High Contrast */}
          <div className="midnight-card rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-sky-300/20 bg-[#081026]/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-2.5">
            <h2 className="font-outfit font-extrabold text-white text-base sm:text-lg">
              {getMachineDisplayName(activeMachine)}
            </h2>
            <span className="text-xs font-mono tabular-nums font-semibold px-2 py-0.5 rounded-md bg-slate-800/90 border border-slate-600/60 text-slate-200">
              {rowData.length} {unitTermPluralLower}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleFillAllMax}
              className="inline-flex items-center justify-center space-x-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/22 hover:bg-emerald-500/32 text-emerald-100 border border-emerald-400/55 font-bold text-xs transition-colors cursor-pointer whitespace-nowrap shadow-xs"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
              <span>Riempi tutti al massimo</span>
            </button>

            <button
              type="button"
              onClick={() => setIsEditSpiralsOpen(true)}
              className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-indigo-500/22 hover:bg-indigo-500/32 text-indigo-100 border border-indigo-400/50 text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
            >
              <Sliders className="w-3.5 h-3.5 text-sky-300" />
              <span>Configura {unitTermPlural} a Mano</span>
            </button>
          </div>
        </div>

        {/* Barra di Ricerca Prodotto o Numero Spirale */}
        {rowData.length > 0 && (
          <div className="px-5 py-3 border-b border-sky-300/18 bg-[#070e21]/85 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-sky-300 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Cerca prodotto per nome o numero ${unitTermLower}...`}
                className="w-full pl-9 pr-9 py-2 text-xs sm:text-sm bg-[#040917] border border-sky-400/35 rounded-xl text-white placeholder:text-slate-400 focus:border-sky-400 focus:ring-2 focus:ring-sky-400/30 focus:outline-hidden transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded-md cursor-pointer transition-colors"
                  title="Cancella ricerca"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {searchQuery.trim() && (
              <span className="text-xs text-slate-400 font-medium tabular-nums">
                Trovate <strong className="text-white">{filteredRowData.length}</strong> su {rowData.length} {unitTermPluralLower}
              </span>
            )}
          </div>
        )}

        {rowData.length === 0 ? (
          <div className="p-10 text-center bg-slate-950/30 space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 text-sky-400 border border-indigo-400/30 flex items-center justify-center mx-auto">
              <Sliders className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-white">
              Nessun {unitTermLower} configurato per questo distributore
            </h3>
            <button
              type="button"
              onClick={() => setIsEditSpiralsOpen(true)}
              className="inline-flex items-center space-x-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-sky-500 hover:from-indigo-400 hover:to-sky-400 text-white font-bold text-xs transition-all shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Aggiungi {unitTermPlural} Ora</span>
            </button>
          </div>
        ) : filteredRowData.length === 0 ? (
          <div className="p-10 text-center bg-slate-950/30 space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-slate-800/70 text-slate-400 flex items-center justify-center mx-auto">
              <Search className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-white">
              Nessun risultato per &ldquo;{searchQuery.trim()}&rdquo;
            </h3>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              <span>Mostra tutte le {unitTermPluralLower}</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/70">
          {filteredRowData.map(({ row }) => {
            // Calcolo previsione scarico FIFO per i pezzi ricaricati (row.added)
            const availableBatches = purchases
              .filter(p => p.productId === row.productId && p.remainingUnits > 0)
              .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

            let remainingToDeduct = row.added;
            const fifoDeductionPlan: { batchNumber: string; invoiceRef?: string; date: string; cost: number; qty: number }[] = [];
            for (const b of availableBatches) {
              if (remainingToDeduct <= 0) break;
              const take = Math.min(remainingToDeduct, b.remainingUnits);
              fifoDeductionPlan.push({
                batchNumber: b.batchNumber,
                invoiceRef: b.invoiceRef,
                date: b.date,
                cost: costoUnitarioLotto(b),
                qty: take
              });
              remainingToDeduct -= take;
            }

            const isBatchOpen = !!expandedBatchSlots[row.slotId];
            const isEmptySlot = row.counted === 0 && row.added === 0;
            const isLowSlot = !isEmptySlot && row.counted <= Math.max(2, Math.floor(row.capacity * 0.25)) && row.added === 0;
            const rowAccentClass =
              row.added > 0
                ? 'border-l-4 border-l-emerald-400 bg-emerald-500/[0.06]'
                : isEmptySlot
                ? 'border-l-4 border-l-rose-400 bg-rose-500/[0.07]'
                : isLowSlot
                ? 'border-l-4 border-l-amber-400 bg-amber-500/[0.05]'
                : 'border-l-4 border-l-transparent';

            return (
              <div
                key={row.slotId}
                className={`p-4 sm:px-5 sm:py-4 hover:bg-sky-500/[0.06] transition-colors flex flex-col gap-3 ${rowAccentClass}`}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  {/* Info Prodotto e Prezzo */}
                  <div className="flex-1 min-w-[240px]">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="text"
                          defaultValue={row.slotLabel}
                          key={`${row.slotId}-${row.slotLabel}`}
                          onFocus={(e) => e.target.select()}
                          onBlur={(e) => {
                            const newLabel = e.target.value.trim();
                            if (newLabel && newLabel !== row.slotLabel) {
                              updateMachineSlot(activeMachine.id, row.slotId, { label: newLabel });
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              (e.target as HTMLInputElement).blur();
                            }
                          }}
                          className="font-mono tabular-nums text-base sm:text-lg font-extrabold bg-indigo-500/25 text-sky-200 px-2.5 py-1.5 rounded-xl border border-sky-400/50 hover:border-sky-300 focus:bg-slate-950 focus:text-white focus:border-sky-300 focus:ring-2 focus:ring-sky-400/40 w-20 sm:w-22 text-center transition-all shrink-0"
                          placeholder="N°"
                          title="Numero spirale a piacere (tocca per modificare; si riordina automaticamente)"
                        />
                        <h3 className="text-base sm:text-[17px] font-extrabold text-white tracking-tight leading-snug">
                          {row.productName}
                        </h3>
                      </div>

                      <div className="flex items-center gap-1 shrink-0 pt-0.5">
                        {slotIdConfirmingDelete === row.slotId ? (
                          <div className="flex items-center space-x-1 bg-slate-950 border border-rose-500/50 rounded-lg px-2 py-1 animate-in fade-in">
                            <span className="text-3xs font-bold text-rose-300">Eliminare?</span>
                            <button
                              type="button"
                              onClick={() => setSlotIdConfirmingDelete(null)}
                              className="text-3xs text-slate-400 hover:text-white px-1 font-semibold cursor-pointer"
                            >
                              No
                            </button>
                            <button
                              type="button"
                              id={`btn-confirm-delete-quick-${row.slotId}`}
                              onClick={() => {
                                deleteSlotFromMachine(activeMachine.id, row.slotId);
                                setSlotIdConfirmingDelete(null);
                              }}
                              className="text-3xs text-white bg-rose-600 hover:bg-rose-500 font-bold px-1.5 py-0.5 rounded cursor-pointer"
                            >
                              Sì
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center space-x-0.5">
                            <button
                              type="button"
                              id={`btn-edit-quick-${row.slotId}`}
                              onClick={() => {
                                setInitialFocusSlotId(row.slotId);
                                setIsEditSpiralsOpen(true);
                              }}
                              className="p-1.5 text-slate-400 hover:text-sky-300 hover:bg-slate-800/80 rounded-lg transition-colors cursor-pointer"
                              title={`Configura prodotto, capienza e allarmi di questo ${unitTermLower}`}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              id={`btn-delete-quick-${row.slotId}`}
                              onClick={() => setSlotIdConfirmingDelete(row.slotId)}
                              className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 rounded-lg transition-colors cursor-pointer"
                              title={`Elimina questo ${unitTermLower} dal distributore`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 mt-2.5 text-xs text-slate-300">
                      <span className="inline-flex items-center">
                        Prezzo ivato:
                        <SmartNumberInput
                          allowDecimals={true}
                          min={0.1}
                          defaultValueIfEmpty={0.1}
                          value={row.price}
                          onChange={(val) => setPrice(row.slotId, Number(val))}
                          className="w-15 ml-1.5 px-1.5 py-0.5 text-center font-mono tabular-nums font-extrabold text-white border border-sky-400/40 rounded-md focus:ring-2 focus:ring-sky-400/40 focus:border-sky-300 bg-[#050b1c] text-xs"
                          title="Tocca per cambiare prezzo di vendita al volo (IVA compresa)"
                        />
                        <span className="ml-1 text-slate-200 font-semibold">€</span>
                      </span>

                      <span className="text-slate-500">·</span>
                      <span>Capienza: <strong className="text-white font-mono tabular-nums">{row.capacity} pz</strong></span>

                      <span className="text-slate-500">·</span>
                      <span>
                        Margine: <strong className="text-emerald-300 font-mono tabular-nums">+{formatEuro(Math.max(0, row.price - row.unitCost))}</strong> <span className="text-slate-300">({row.price > 0 ? (((row.price - row.unitCost) / row.price) * 100).toFixed(0) : 0}%)</span>
                      </span>

                      <span className="text-slate-500">·</span>
                      <span>
                        Magazzino:{' '}
                        <strong className={`font-mono tabular-nums ${row.warehouseStock <= 0 ? 'text-rose-300' : 'text-white'}`}>
                          {row.warehouseStock} pz
                          {row.availableWarehouse < row.warehouseStock && (
                            <span className="text-sky-300 font-normal ml-1">
                              ({row.availableWarehouse} liberi)
                            </span>
                          )}
                        </strong>
                      </span>

                      <span className="text-slate-500">·</span>
                      <button
                        type="button"
                        onClick={() => toggleBatchDetails(row.slotId)}
                        aria-expanded={isBatchOpen}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-2xs font-semibold transition-colors cursor-pointer select-none ${
                          isBatchOpen
                            ? 'bg-indigo-500/28 border-sky-400/55 text-white'
                            : 'bg-slate-900/80 border-slate-600/60 text-slate-200 hover:text-white hover:border-sky-400/50'
                        }`}
                        title="Mostra o nascondi le informazioni sul lotto"
                      >
                        <Layers className="w-3 h-3 text-sky-300" />
                        <span>{isBatchOpen ? 'Nascondi lotto' : 'Dettagli lotto'}</span>
                        {isBatchOpen ? (
                          <ChevronUp className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                      </button>

                      {row.added > 0 && remainingToDeduct > 0 && !isBatchOpen && (
                        <span className="text-amber-200 text-2xs font-bold">
                          ⚠️ {remainingToDeduct} pz oltre scorte
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Blocco Input Rimasti e Caricati - High Contrast Functional Zone */}
                  <div className="flex flex-wrap items-center gap-4 sm:gap-5 bg-[#050b1c] p-3.5 rounded-xl border border-sky-400/32 shadow-inner">
                    {/* 1. Rimasti dentro */}
                    <div className="flex flex-col items-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <span className="text-2xs font-black text-[#ff2bd6] drop-shadow-[0_0_8px_rgba(255,43,214,0.55)] uppercase tracking-wide">
                          1. Rimasti dentro
                        </span>
                        {!row.showRemovedInput && (row.removed || 0) === 0 && (
                          <button
                            type="button"
                            onClick={() => toggleShowRemovedInput(row.slotId)}
                            className="p-1 rounded-md text-slate-300 hover:text-rose-300 hover:bg-rose-500/20 border border-transparent hover:border-rose-400/40 transition-colors cursor-pointer"
                            title="Segna pezzi scaduti o resi (non verranno contati come venduti)"
                            aria-label="Segna pezzi scaduti o resi"
                          >
                            <PackageX className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="flex items-center space-x-1.5 mt-1.5">
                        <button
                          type="button"
                          onClick={() => setCounted(row.slotId, row.counted - 1)}
                          className="w-8 h-8 rounded-lg bg-slate-800 border border-[#ff2bd6]/60 hover:bg-[#ff2bd6]/25 hover:border-[#ff2bd6] active:scale-95 flex items-center justify-center font-bold text-white cursor-pointer transition-colors"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <SmartNumberInput
                          min={0}
                          max={Math.max(row.capacity, row.previousStock, 50)}
                          value={row.counted}
                          defaultValueIfEmpty={0}
                          onChange={(val) => setCounted(row.slotId, val)}
                          className="w-16 h-8 text-center font-mono tabular-nums font-black text-base text-white bg-[#ff2bd6]/25 border-2 border-[#ff2bd6] shadow-[0_0_12px_-2px_rgba(255,43,214,0.55)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#ff2bd6]"
                        />
                        <button
                          type="button"
                          onClick={() => setCounted(row.slotId, row.counted + 1)}
                          className="w-8 h-8 rounded-lg bg-slate-800 border border-[#ff2bd6]/60 hover:bg-[#ff2bd6]/25 hover:border-[#ff2bd6] active:scale-95 flex items-center justify-center font-bold text-white cursor-pointer transition-colors"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                      <span className="text-2xs text-slate-300 font-mono tabular-nums mt-1">da prec. <strong className="text-white">{row.previousStock}</strong></span>

                      {/* Controllo Prodotti Tolti/Rimossi non venduti (scaduti/resi) */}
                      {(row.showRemovedInput || (row.removed || 0) > 0) && (
                        <div className="mt-1.5 p-2 bg-rose-950/75 border border-rose-400/60 rounded-lg flex flex-col items-center animate-in fade-in text-3xs">
                          <div className="flex items-center justify-between w-full space-x-1 text-rose-200 font-bold">
                            <span>Tolti (non venduti):</span>
                            <button
                              type="button"
                              onClick={() => {
                                setRemoved(row.slotId, 0);
                                toggleShowRemovedInput(row.slotId);
                              }}
                              className="text-slate-300 hover:text-white cursor-pointer"
                              title="Chiudi"
                            >
                              ✕
                            </button>
                          </div>
                          <div className="flex items-center space-x-1 mt-1">
                            <button
                              type="button"
                              onClick={() => setRemoved(row.slotId, (row.removed || 0) - 1)}
                              className="w-5 h-5 rounded bg-slate-900 border border-rose-400/60 text-rose-200 font-bold flex items-center justify-center cursor-pointer"
                            >
                              −
                            </button>
                            <input
                              type="number"
                              min={0}
                              value={row.removed}
                              onChange={(e) => setRemoved(row.slotId, parseInt(e.target.value) || 0)}
                              className="w-9 h-5 text-center font-mono font-bold text-white bg-slate-950 border border-rose-400/60 rounded"
                            />
                            <button
                              type="button"
                              onClick={() => setRemoved(row.slotId, (row.removed || 0) + 1)}
                              className="w-5 h-5 rounded bg-slate-900 border border-rose-400/60 text-rose-200 font-bold flex items-center justify-center cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                          <label className="flex items-center space-x-1 text-3xs text-rose-100 mt-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.returnRemovedToWarehouse}
                              onChange={(e) => setRemoved(row.slotId, row.removed, e.target.checked)}
                              className="rounded text-rose-500"
                            />
                            <span>Reso a magazzino</span>
                          </label>
                        </div>
                      )}
                    </div>

                    {/* 2. Risultato Venduto & Guadagno Netto FIFO */}
                    <div
                      className={`flex flex-col items-center justify-center min-w-[96px] px-3.5 py-2 rounded-xl border transition-all ${
                        row.sold > 0
                          ? 'bg-emerald-500/15 border-emerald-400/45'
                          : 'bg-slate-900/55 border-slate-700/55'
                      }`}
                    >
                      <span className={`text-2xs font-extrabold uppercase tracking-wide ${row.sold > 0 ? 'text-emerald-200' : 'text-slate-300'}`}>
                        Venduto
                      </span>
                      <span className="text-base font-mono tabular-nums font-black text-white mt-0.5">
                        {row.sold} pz
                      </span>
                      <span className="text-xs font-mono tabular-nums font-bold text-slate-200">
                        {formatEuro(row.revenue)}
                      </span>
                      {row.sold > 0 && (
                        <div className="mt-1 text-center">
                          <span className="text-xs font-mono tabular-nums font-black text-emerald-300 block">
                            +{formatEuro(row.profit)}
                          </span>
                          <span className="text-3xs text-emerald-200 font-semibold">
                            ({row.marginPct.toFixed(0)}%)
                          </span>
                          {row.consumptions && row.consumptions.length > 1 && (
                            <span
                              className="text-3xs text-amber-200 block mt-0.5 font-semibold"
                              title={`Multi-lotto FIFO: ${row.consumptions.map(c => `${c.units}pz @ ${formatEuro(c.unitCost)}`).join(' + ')}`}
                            >
                              FIFO Multi-lotto
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* 3. Aggiunti / Ricaricati */}
                    <div className="flex flex-col items-center">
                      <div className="flex items-center justify-between w-full gap-2">
                        <span className={`text-2xs font-extrabold uppercase tracking-wide ${row.warehouseStock <= 0 ? 'text-slate-400' : 'text-sky-300'}`}>
                          2. Carica ora
                        </span>
                        <button
                          type="button"
                          disabled={row.availableWarehouse <= 0}
                          onClick={() => fillSlotMax(row.slotId)}
                          className={`text-2xs font-extrabold px-2 py-0.5 rounded-md border transition-colors ${
                            row.availableWarehouse <= 0
                              ? 'bg-slate-900/50 border-slate-800 text-slate-500 cursor-not-allowed'
                              : 'bg-sky-500/22 border-sky-400/55 text-sky-100 hover:bg-sky-500/35 hover:text-white cursor-pointer'
                          }`}
                          title={
                            row.warehouseStock <= 0
                              ? 'Nessuna scorta disponibile in magazzino'
                              : row.availableWarehouse <= 0
                              ? 'Tutte le scorte sono già state assegnate ad altre spirali'
                              : 'Carica fino al massimo consentito dalle scorte'
                          }
                        >
                          + Max
                        </button>
                      </div>
                      <div className="flex items-center space-x-1.5 mt-1.5">
                        <button
                          type="button"
                          disabled={row.added <= 0}
                          onClick={() => setAdded(row.slotId, row.added - 1)}
                          className={`w-8 h-8 rounded-lg border flex items-center justify-center font-bold active:scale-95 transition-colors ${
                            row.added <= 0
                              ? 'bg-slate-900/40 border-slate-800 text-slate-600 cursor-not-allowed'
                              : 'bg-slate-800 border-slate-500/70 hover:bg-slate-700 hover:border-sky-300 text-white cursor-pointer'
                          }`}
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <SmartNumberInput
                          min={0}
                          max={Math.min(row.capacity - row.counted, row.availableWarehouse + row.added)}
                          value={row.added}
                          defaultValueIfEmpty={0}
                          disabled={row.warehouseStock <= 0 || (row.availableWarehouse <= 0 && row.added === 0)}
                          onChange={(val) => setAdded(row.slotId, val)}
                          className={`w-16 h-8 text-center font-mono tabular-nums font-black text-base rounded-lg ${
                            row.warehouseStock <= 0 || (row.availableWarehouse <= 0 && row.added === 0)
                              ? 'bg-slate-900/50 text-slate-500 border border-slate-800 cursor-not-allowed'
                              : 'text-sky-100 bg-sky-500/20 border border-sky-400/65 focus:outline-none focus:ring-2 focus:ring-sky-300/60'
                          }`}
                          title={
                            row.warehouseStock <= 0
                              ? 'Scorte esaurite a magazzino: impossibile aggiungere pezzi'
                              : row.availableWarehouse <= 0 && row.added === 0
                              ? 'Tutte le scorte sono già state assegnate'
                              : 'Quantità da caricare'
                          }
                        />
                        <button
                          type="button"
                          disabled={
                            row.warehouseStock <= 0 ||
                            row.availableWarehouse <= 0 ||
                            (row.counted + row.added) >= row.capacity
                          }
                          onClick={() => setAdded(row.slotId, row.added + 1)}
                          className={`w-8 h-8 rounded-lg border flex items-center justify-center font-bold active:scale-95 transition-colors ${
                            row.warehouseStock <= 0 ||
                            row.availableWarehouse <= 0 ||
                            (row.counted + row.added) >= row.capacity
                              ? 'bg-slate-900/40 border-slate-800 text-slate-600 cursor-not-allowed'
                              : 'bg-sky-500/25 border-sky-400/60 hover:bg-sky-500/40 text-white cursor-pointer'
                          }`}
                          title={
                            row.warehouseStock <= 0
                              ? 'Magazzino vuoto: non ci sono scorte per caricare questo prodotto'
                              : row.availableWarehouse <= 0
                              ? 'Scorte disponibili a magazzino già assegnate'
                              : (row.counted + row.added) >= row.capacity
                              ? 'Spirale già al massimo della capienza'
                              : 'Aggiungi 1 pezzo'
                          }
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>

                      {row.warehouseStock <= 0 ? (
                        <span className="text-3xs font-semibold text-rose-300 mt-1">
                          Magazzino 0 pz
                        </span>
                      ) : row.availableWarehouse <= 0 && row.added === 0 ? (
                        <span className="text-3xs font-semibold text-amber-200 mt-1">
                          Scorte già assegnate
                        </span>
                      ) : (
                        <span className="text-2xs text-slate-300 font-mono tabular-nums mt-1">
                          Nuova: <strong className="text-white">{row.resultingStock}</strong>/{row.capacity}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Tendina a scomparsa per dettagli lotto e prelievo FIFO */}
                {isBatchOpen && (
                  <div className="bg-slate-950/70 px-3.5 py-2.5 rounded-xl border border-slate-700/45 flex flex-col gap-2 text-2xs">
                    <div className="flex flex-wrap items-center gap-2 text-slate-300">
                      <span className="font-bold text-slate-200 flex items-center gap-1">
                        <Layers className="w-3.5 h-3.5 text-emerald-400" />
                        Lotto in spirale:
                      </span>
                      {row.batchNumber ? (
                        <span className="text-emerald-300 font-mono tabular-nums font-semibold">
                          {row.batchNumber} · costo ivato {formatEuro(row.unitCost)}
                        </span>
                      ) : (
                        <span className="text-slate-400 font-mono tabular-nums">
                          Costo rif. ivato: {formatEuro(row.unitCost)}
                        </span>
                      )}
                    </div>

                    {row.added > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-slate-300 pt-1.5 border-t border-slate-800">
                        <span className="font-bold text-emerald-400">
                          Prelievo da Magazzino:
                        </span>
                        {fifoDeductionPlan.length > 0 ? (
                          fifoDeductionPlan.map((plan, idx) => (
                            <span 
                              key={idx} 
                              className="bg-slate-900 px-2 py-0.5 rounded border border-emerald-500/35 font-mono tabular-nums text-emerald-200 font-medium"
                            >
                              <strong>{plan.qty} pz</strong> da {plan.batchNumber} {plan.invoiceRef ? `(Fatt. ${plan.invoiceRef})` : ''} @ {formatEuro(plan.cost)} del {new Date(plan.date).toLocaleDateString('it-IT')}
                            </span>
                          ))
                        ) : (
                          <span className="text-slate-500 italic">Nessun lotto fornitore presente a magazzino</span>
                        )}
                        {remainingToDeduct > 0 && (
                          <span className="text-amber-300 font-semibold">
                            ⚠️ {remainingToDeduct} pz oltre le scorte registrate
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          </div>
        )}

        {/* Footer con Cassa e Totali */}
        <div className="p-5 bg-[#060d20] border-t border-sky-400/28 flex flex-col md:flex-row md:items-center justify-between gap-5">
          {/* Info distributore */}
          <div className="flex items-center space-x-2.5 text-slate-200">
            <span className="p-2 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-400/45">
              <CheckCircle2 className="w-4 h-4" />
            </span>
            <div>
              <span className="text-sm font-extrabold text-white block">
                {getMachineDisplayName(activeMachine)}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-300">
                {activeMachine?.slots.length || 0} {unitTermPluralLower} · +{totals.totalAdded} pz caricati
              </span>
            </div>
          </div>

          {/* Riepilogo Vendite del distributore */}
          <div className="flex flex-wrap items-center gap-6">
            <div>
              <span className="text-2xs text-slate-300 block uppercase font-bold">Venduto</span>
              <span className="text-base font-mono tabular-nums font-black text-white">{totals.totalSold} pz</span>
            </div>
            <div>
              <span className="text-2xs text-sky-300 block uppercase font-bold">Incasso (Ivato)</span>
              <span className="text-lg font-mono tabular-nums font-black text-white">{formatEuro(totals.totalRevenue)}</span>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-emerald-500/18 border border-emerald-400/45">
              <span className="text-2xs text-emerald-200 block uppercase font-bold">Guadagno Ivato</span>
              <span className="text-lg font-mono tabular-nums font-black text-emerald-300">+{formatEuro(totals.totalProfit)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Tasto Gigante di Salvataggio con feedback */}
      <div className="flex justify-end pt-1">
        <button
          id="btn-confirm-quick-restock"
          type="button"
          onClick={() => setIsReviewModalOpen(true)}
          className={`w-full sm:w-auto px-7 py-3.5 rounded-2xl font-extrabold text-sm sm:text-base shadow-lg transition-all flex items-center justify-center space-x-2.5 cursor-pointer ${
            isSaved
              ? 'bg-emerald-500 text-slate-950 scale-[1.01]'
              : 'bg-gradient-to-r from-emerald-500 via-teal-500 to-sky-500 hover:from-emerald-400 hover:via-teal-400 hover:to-sky-400 text-slate-950 shadow-emerald-950/50'
          }`}
        >
          {isSaved ? (
            <>
              <Check className="w-5 h-5 animate-bounce" />
              <span>CARICO REGISTRATO &amp; COPIA PRECEDENTE SALVATA!</span>
            </>
          ) : (
            <>
              <Check className="w-5 h-5" />
              <span>CONFERMA &amp; REPORT RIEPILOGO ({formatEuro(totals.totalRevenue)})</span>
            </>
          )}
        </button>
      </div>

      {/* Modale Report di Riepilogo prima della conferma finale */}
      <RestockReviewModal
        isOpen={isReviewModalOpen}
        onClose={() => setIsReviewModalOpen(false)}
        onConfirm={handleSaveRestock}
        machineName={getMachineDisplayName(activeMachine)}
        machineCode={activeMachine.code}
        totals={totals}
        cashWithdrawn={cashWithdrawn}
        items={rowData.map(r => ({
          slotId: r.slotId,
          slotLabel: r.slotLabel,
          productName: r.productName,
          previousStock: r.previousStock,
          countedRemaining: r.counted,
          unitsSold: r.sold,
          unitsRemoved: r.removed,
          returnToWarehouse: r.returnRemovedToWarehouse,
          addedStock: r.added,
          newStock: r.resultingStock,
          salePrice: r.price,
          revenue: r.revenue,
          profit: r.profit,
          warehouseStock: r.warehouseStock,
          availableWarehouse: r.availableWarehouse,
        }))}
        unitTermLower={unitTermLower}
        unitTermPluralLower={unitTermPluralLower}
      />

      {/* Notifica Flottante Salvataggio Automatico */}
      {isSaved && (
        <div className="fixed bottom-6 right-6 z-50 max-w-md bg-stone-900 border-2 border-emerald-500 p-4 rounded-2xl shadow-2xl flex items-start space-x-3 text-white animate-in slide-in-from-bottom-5 duration-200">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5 border border-emerald-500/40">
            <Check className="w-5 h-5 text-emerald-400" />
          </div>
          <div className="flex-1">
            <h4 className="font-extrabold text-sm text-emerald-300">
              Operazione Confermata &amp; Copia Precedente Salvata!
            </h4>
            <p className="text-2xs text-stone-300 mt-0.5 leading-relaxed">
              Dati registrati alle ore {savedTimeNotice || 'recenti'}. Il sistema ha archiviato automaticamente una copia identica dello stato precedente nei punti di ripristino.
            </p>
            {(savedCheckpointId || lastPreConfirmBackup) && (
              <button
                type="button"
                onClick={handleRestorePreviousCopy}
                className="mt-2.5 inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-stone-800 hover:bg-stone-700 text-amber-300 text-2xs font-bold border border-amber-500/40 cursor-pointer transition-colors shadow-2xs"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Annulla / Ripristina copia precedente</span>
              </button>
            )}
          </div>
        </div>
      )}

      {restoreFeedback && (
        <div className="fixed bottom-6 right-6 z-50 max-w-md bg-amber-950 border-2 border-amber-400 p-4 rounded-2xl shadow-2xl flex items-start space-x-3 text-white animate-in slide-in-from-bottom-5 duration-200">
          <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 mt-0.5 border border-amber-500/40">
            <RotateCcw className="w-5 h-5 text-amber-400" />
          </div>
          <div>
            <h4 className="font-extrabold text-sm text-amber-300">
              Copia Precedente Ripristinata!
            </h4>
            <p className="text-2xs text-amber-100 mt-0.5 leading-relaxed">
              {restoreFeedback}
            </p>
          </div>
        </div>
      )}
      </>
      )}

      {/* Modale configurazione spirali a mano */}
      {isEditSpiralsOpen && activeMachine && (
        <EditSpiralsModal
          machine={activeMachine}
          initialFocusSlotId={initialFocusSlotId}
          onClose={() => {
            setIsEditSpiralsOpen(false);
            setInitialFocusSlotId(undefined);
          }}
        />
      )}
    </div>
  );
};
