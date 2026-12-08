import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  Check,
  Plus,
  Minus,
  Search,
  ChevronDown,
  HelpCircle,
  ChevronUp,
  Sliders,
  RotateCcw,
  X,
  PackagePlus,
  PackageX,
  AlertTriangle,
} from 'lucide-react';
import { useVending } from '../../context/VendingContext';
import { formatEuro, consumeSlotFifo, calculateFifoLoadPlan, getSlotActiveCost, getMachineDisplayName, sortMachinesDisplayOrder } from '../../utils/vendingUtils';
import { EditSpiralsModal } from '../EditSpiralsModal';
import { CoffeeRestockView } from '../coffee/CoffeeRestockView';
import { SmartNumberInput } from '../common/SmartNumberInput';
import { RestockReviewModal } from '../common/RestockReviewModal';

interface MobileQuickRestockProps {
  onRestockSuccess?: () => void;
}

/**
 * Raggruppa in modo intelligente sia spirali alfanumeriche (A1, B2 -> "A", "B")
 * sia spirali numeriche reali (11, 12, 43 -> "1x", "4x"; 931, 957 -> "93x", "95x").
 */
function getShelfGroupKey(slotLabel: string): { key: string; chipLabel: string; sectionTitle: string } {
  const clean = (slotLabel || '').trim().toUpperCase();
  if (!clean) {
    return { key: 'ALTRO', chipLabel: 'Altre', sectionTitle: 'Altre spirali' };
  }
  if (/^[A-Z]/.test(clean)) {
    const letter = clean.charAt(0);
    return { key: letter, chipLabel: `Fila ${letter}`, sectionTitle: `Ripiano ${letter}` };
  }
  const digits = clean.replace(/\D/g, '');
  if (digits.length >= 3) {
    const prefix = digits.slice(0, 2);
    return { key: `${prefix}x`, chipLabel: `${prefix}x`, sectionTitle: `Ripiano ${prefix}x` };
  }
  if (digits.length === 2) {
    const prefix = digits.charAt(0);
    return { key: `${prefix}x`, chipLabel: `${prefix}x`, sectionTitle: `Ripiano ${prefix}x` };
  }
  if (digits.length === 1) {
    return { key: '0x', chipLabel: '0x', sectionTitle: 'Ripiano 0x' };
  }
  return { key: 'ALTRO', chipLabel: 'Altre', sectionTitle: 'Altre spirali' };
}

function getShortMachineLabel(name: string, code: string, type: string): string {
  return getMachineDisplayName({ name, code, type });
}

export const MobileQuickRestock: React.FC<MobileQuickRestockProps> = ({ onRestockSuccess }) => {
  const {
    machines,
    products,
    purchases,
    recordRestock,
    restockHistory,
    restoreLastPreConfirmBackup,
  } = useVending();

  const orderedMachines = useMemo(() => sortMachinesDisplayOrder(machines), [machines]);

  // Macchina attiva (ordine Drink -> Snack -> Caffè)
  const [selectedMachineId, setSelectedMachineId] = useState<string>(() => sortMachinesDisplayOrder(machines)[0]?.id || 'mach-01');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterShelf, setFilterShelf] = useState<string>('all'); // 'all' | 'modified' | shelfKey
  const [expandedSlotIds, setExpandedSlotIds] = useState<Record<string, boolean>>({});
  const [showHelpGuide, setShowHelpGuide] = useState(false);
  const [isEditSpiralsOpen, setIsEditSpiralsOpen] = useState(false);

  // Cassa & Note
  const [cashWithdrawn, setCashWithdrawn] = useState<number | ''>('');
  const [operatorNotes, setOperatorNotes] = useState('');
  const [isSaved, setIsSaved] = useState(false);
  const [savedTimeNotice, setSavedTimeNotice] = useState<string>('');
  const [restoreFeedback, setRestoreFeedback] = useState<string | null>(null);
  const [showSummaryModal, setShowSummaryModal] = useState(false);

  const activeMachine = useMemo(() => {
    return orderedMachines.find(m => m.id === selectedMachineId) || orderedMachines[0];
  }, [orderedMachines, selectedMachineId]);

  const isCoffee = activeMachine?.type === 'caffe_calde';
  const unitTerm = isCoffee ? 'cassetto' : 'spirale';
  const unitTermPlural = isCoffee ? 'cassetti' : 'spirali';
  const unitTermPluralCap = isCoffee ? 'Cassetti' : 'Spirali';

  // Conteggi per slot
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

  // Inizializza al cambio macchina e riallinea solo gli slot la cui giacenza/configurazione cambia davvero
  useEffect(() => {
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
        initial[slot.id] = {
          counted: slot.currentStock,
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
      setExpandedSlotIds({});
      setFilterShelf('all');
      setSearchQuery('');
      setCashWithdrawn(activeMachine.cashBalance || 0);
      setIsSaved(false);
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

  // Calcola quante scorte a magazzino sono libere per uno slot specifico
  const getSlotAvailableWarehouse = useCallback((slotId: string, currentItemCounts: Record<string, any>) => {
    const slot = activeMachine?.slots.find(s => s.id === slotId);
    if (!slot) return 0;
    const prod = products.find(p => p.id === slot.productId);
    const totalWarehouse = Math.max(0, prod?.warehouseStock ?? 0);
    if (totalWarehouse <= 0) return 0;

    const otherSlotsAdded = activeMachine?.slots
      .filter(s => s.id !== slotId && s.productId === slot.productId)
      .reduce((sum, s) => sum + (currentItemCounts[s.id]?.added || 0), 0) || 0;

    return Math.max(0, totalWarehouse - otherSlotsAdded);
  }, [activeMachine, products]);

  // Calcolo dati riga per riga
  const rowData = useMemo(() => {
    if (!activeMachine) return [];

    return activeMachine.slots.map(slot => {
      const product = products.find(p => p.id === slot.productId);
      const state = itemCounts[slot.id] || {
        counted: slot.currentStock,
        removed: 0,
        returnRemovedToWarehouse: false,
        added: 0,
        price: slot.salePrice,
        showRemovedInput: false,
      };

      const previousStock = typeof slot.lastRestockStock === 'number' ? slot.lastRestockStock : slot.currentStock;
      const removed = state.removed || 0;
      const sold = Math.max(0, previousStock - state.counted - removed);
      const newStock = Math.min(slot.capacity, state.counted + state.added);
      const oldPrice = slot.salePrice;
      const revenue = Number((sold * oldPrice).toFixed(2));

      const activeCostInfo = getSlotActiveCost(slot, product, purchases);
      const fallbackCost = activeCostInfo.unitCost || (product?.unitCost && product.unitCost > 0 ? product.unitCost : 0.50);
      const slotFifo = consumeSlotFifo(slot, sold, fallbackCost);
      const costOfSold = slotFifo.costOfSold;
      const unitCostOfSold = sold > 0 ? slotFifo.avgUnitCost : fallbackCost;
      const profit = Number((revenue - costOfSold).toFixed(2));
      const marginPct = revenue > 0 ? (profit / revenue) * 100 : 0;

      const loadPlan = calculateFifoLoadPlan(slot.productId, state.added, purchases, fallbackCost);
      const loadCost = loadPlan.totalCost;
      const availableWarehouse = getSlotAvailableWarehouse(slot.id, itemCounts);
      const warehouseStock = product ? product.warehouseStock : 0;
      const shelfInfo = getShelfGroupKey(slot.label || slot.id || '');
      const isModified = state.counted !== previousStock || state.added > 0 || removed > 0;

      return {
        slotId: slot.id,
        slotLabel: slot.label || slot.id || 'Spirale',
        productId: slot.productId,
        productName: product?.name || 'Prodotto',
        category: product?.category || 'snack',
        previousStock,
        counted: state.counted,
        removed,
        returnRemovedToWarehouse: state.returnRemovedToWarehouse,
        showRemovedInput: state.showRemovedInput,
        added: state.added,
        price: state.price,
        unitCost: unitCostOfSold,
        capacity: slot.capacity,
        sold,
        newStock,
        revenue,
        cost: costOfSold,
        profit,
        marginPct,
        loadCost,
        availableWarehouse,
        warehouseStock,
        shelfKey: shelfInfo.key,
        shelfChipLabel: shelfInfo.chipLabel,
        shelfSectionTitle: shelfInfo.sectionTitle,
        isModified,
      };
    });
  }, [activeMachine, products, itemCounts, purchases, getSlotAvailableWarehouse]);

  // Totali
  const totals = useMemo(() => {
    const totalSold = rowData.reduce((acc, r) => acc + r.sold, 0);
    const totalRevenue = rowData.reduce((acc, r) => acc + r.revenue, 0);
    const totalCost = rowData.reduce((acc, r) => acc + r.cost, 0);
    const totalProfit = rowData.reduce((acc, r) => acc + r.profit, 0);
    const totalAdded = rowData.reduce((acc, r) => acc + r.added, 0);
    const totalLoadCost = rowData.reduce((acc, r) => acc + r.loadCost, 0);
    const totalRemoved = rowData.reduce((acc, r) => acc + (r.removed || 0), 0);
    const modifiedCount = rowData.filter(r => r.isModified).length;
    const marginPct = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;

    return {
      totalSold,
      totalRevenue,
      totalCost,
      totalProfit,
      totalAdded,
      totalLoadCost,
      totalRemoved,
      modifiedCount,
      marginPct,
    };
  }, [rowData]);

  // Ripiani disponibili in ordine naturale
  const availableShelves = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of rowData) {
      if (!seen.has(r.shelfKey)) {
        seen.set(r.shelfKey, r.shelfChipLabel);
      }
    }
    return Array.from(seen.entries()).map(([key, label]) => ({ key, label }));
  }, [rowData]);

  // Filtro righe e ricerca
  const filteredRows = useMemo(() => {
    const q = (searchQuery || '').trim().toLowerCase();
    return rowData.filter(r => {
      const matchSearch =
        !q ||
        (r.productName && r.productName.toLowerCase().includes(q)) ||
        (r.slotLabel && r.slotLabel.toLowerCase().includes(q));
      const matchShelf =
        filterShelf === 'all'
          ? true
          : filterShelf === 'modified'
          ? r.isModified
          : r.shelfKey === filterShelf;
      return matchSearch && matchShelf;
    });
  }, [rowData, searchQuery, filterShelf]);

  // Raggruppamento per ripiano mantenendo l'ordine naturale delle spirali
  const groupedRows = useMemo(() => {
    const map = new Map<string, { title: string; key: string; rows: typeof filteredRows }>();
    for (const r of filteredRows) {
      const existing = map.get(r.shelfKey);
      if (existing) {
        existing.rows.push(r);
      } else {
        map.set(r.shelfKey, {
          key: r.shelfKey,
          title: r.shelfSectionTitle,
          rows: [r],
        });
      }
    }
    return Array.from(map.values());
  }, [filteredRows]);

  // Toggle espansione scheda spirale
  const toggleSlotExpanded = (slotId: string) => {
    setExpandedSlotIds(prev => ({
      ...prev,
      [slotId]: !prev[slotId],
    }));
  };

  // Handlers
  const setCounted = (slotId: string, val: number) => {
    const slot = activeMachine.slots.find(s => s.id === slotId);
    if (!slot) return;
    const maxAllowed = Math.max(slot.capacity, slot.lastRestockStock ?? slot.capacity, 50);
    const clamped = Math.max(0, Math.min(maxAllowed, val));
    const prevStock = typeof slot.lastRestockStock === 'number' ? slot.lastRestockStock : slot.currentStock;
    const maxRemovable = Math.max(0, prevStock - clamped);
    setItemCounts(prev => {
      const current = prev[slotId] || { counted: slot.currentStock, removed: 0, returnRemovedToWarehouse: false, added: 0, price: slot.salePrice };
      const maxAdd = Math.max(0, slot.capacity - clamped);
      const newAdded = Math.min(current.added, maxAdd);
      const newRemoved = Math.min(current.removed || 0, maxRemovable);
      return {
        ...prev,
        [slotId]: { ...current, counted: clamped, added: newAdded, removed: newRemoved },
      };
    });
  };

  const setRemoved = (slotId: string, val: number, returnToWh?: boolean) => {
    const slot = activeMachine?.slots.find(s => s.id === slotId);
    const prevStock = typeof slot?.lastRestockStock === 'number' ? slot.lastRestockStock : (slot?.currentStock || 0);
    setItemCounts(prev => {
      const current = prev[slotId] || { counted: slot?.currentStock || 0, removed: 0, returnRemovedToWarehouse: false, added: 0, price: slot?.salePrice || 1 };
      const maxRemovable = Math.max(0, prevStock - current.counted);
      const clampedRemoved = Math.max(0, Math.min(val, maxRemovable));
      return {
        ...prev,
        [slotId]: {
          ...current,
          removed: clampedRemoved,
          returnRemovedToWarehouse: returnToWh !== undefined ? returnToWh : current.returnRemovedToWarehouse,
        },
      };
    });
  };

  const toggleShowRemovedInput = (slotId: string) => {
    setItemCounts(prev => {
      const current = prev[slotId] || { counted: 0, removed: 0, returnRemovedToWarehouse: false, added: 0, price: 1 };
      return {
        ...prev,
        [slotId]: {
          ...current,
          showRemovedInput: !current.showRemovedInput,
        },
      };
    });
  };

  const setAdded = (slotId: string, val: number) => {
    const slot = activeMachine.slots.find(s => s.id === slotId);
    if (!slot) return;
    const current = itemCounts[slotId] || { counted: slot.currentStock, removed: 0, returnRemovedToWarehouse: false, added: 0, price: slot.salePrice };
    const availableWh = getSlotAvailableWarehouse(slotId, itemCounts);
    const maxAdd = Math.min(Math.max(0, slot.capacity - current.counted), availableWh);
    const clamped = Math.max(0, Math.min(maxAdd, val));
    setItemCounts(prev => ({
      ...prev,
      [slotId]: { ...current, added: clamped },
    }));
  };

  const fillShelfMax = (shelfKey?: string) => {
    if (!activeMachine) return;
    setItemCounts(prev => {
      const next = { ...prev };
      const remainingWarehouse: Record<string, number> = {};

      products.forEach(p => {
        remainingWarehouse[p.id] = Math.max(0, p.warehouseStock || 0);
      });

      // Sottrai prima gli added già impegnati sugli altri ripiani se riempiamo un singolo ripiano
      if (shelfKey) {
        activeMachine.slots.forEach(slot => {
          const info = getShelfGroupKey(slot.label || slot.id || '');
          if (info.key !== shelfKey) {
            const existingAdded = next[slot.id]?.added || 0;
            remainingWarehouse[slot.productId] = Math.max(0, (remainingWarehouse[slot.productId] || 0) - existingAdded);
          }
        });
      }

      activeMachine.slots.forEach(slot => {
        if (shelfKey && getShelfGroupKey(slot.label || slot.id || '').key !== shelfKey) return;
        const current = next[slot.id] || { counted: slot.currentStock, removed: 0, returnRemovedToWarehouse: false, added: 0, price: slot.salePrice };
        const missing = Math.max(0, slot.capacity - current.counted);
        const availableWh = remainingWarehouse[slot.productId] || 0;
        const toAdd = Math.min(missing, availableWh);
        remainingWarehouse[slot.productId] = Math.max(0, availableWh - toAdd);

        next[slot.id] = { ...current, added: toAdd };
      });
      return next;
    });
  };

  const resetUnsavedChanges = () => {
    if (!activeMachine) return;
    const reset: typeof itemCounts = {};
    activeMachine.slots.forEach(slot => {
      reset[slot.id] = {
        counted: slot.currentStock,
        removed: 0,
        returnRemovedToWarehouse: false,
        added: 0,
        price: slot.salePrice,
        showRemovedInput: false,
      };
    });
    setItemCounts(reset);
    setExpandedSlotIds({});
  };

  const handleSaveRestock = () => {
    if (!activeMachine) return;

    const items = rowData.map(r => ({
      slotId: r.slotId,
      slotLabel: r.slotLabel,
      productId: r.productId,
      productName: r.productName,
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
      newStock: r.newStock,
      addedCost: r.loadCost,
      addedUnitCost: r.added > 0 ? Number((r.loadCost / r.added).toFixed(4)) : 0,
      marginPct: r.marginPct,
    }));

    recordRestock({
      machineId: activeMachine.id,
      machineName: activeMachine.name,
      machineCode: activeMachine.code,
      items,
      totalSold: totals.totalSold,
      totalRevenue: totals.totalRevenue,
      totalCost: totals.totalCost,
      totalProfit: totals.totalProfit,
      cashCollected: typeof cashWithdrawn === 'number' ? cashWithdrawn : 0,
      operatorNotes: operatorNotes || 'Rifornimento rapido da smartphone',
    });

    const resetAfterSave: typeof itemCounts = {};
    rowData.forEach(r => {
      resetAfterSave[r.slotId] = {
        counted: r.newStock,
        removed: 0,
        returnRemovedToWarehouse: false,
        added: 0,
        price: r.price,
        showRemovedInput: false,
      };
    });
    setItemCounts(resetAfterSave);
    setExpandedSlotIds({});
    setOperatorNotes('');

    const now = new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    setSavedTimeNotice(now);
    setIsSaved(true);
    setShowSummaryModal(false);
    if (onRestockSuccess) {
      onRestockSuccess();
    }
  };

  if (!activeMachine || !activeMachine.slots) {
    return (
      <div className="p-8 text-center text-stone-400 bg-stone-900 rounded-2xl border border-stone-800">
        <p className="text-sm font-semibold">Caricamento distributori...</p>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* 1. SELETTORE DISTRIBUTORE COMPATTO (1 RIGA PULITA) */}
      <div className="bg-stone-900/95 border border-stone-800 rounded-2xl p-1.5 grid grid-cols-3 gap-1.5">
        {orderedMachines.map(m => {
          const isSelected = m.id === activeMachine.id;
          const totalStock = Array.isArray(m.slots) ? m.slots.reduce((a, b) => a + (b.currentStock || 0), 0) : 0;
          const totalCap = Array.isArray(m.slots) ? m.slots.reduce((a, b) => a + (b.capacity || 0), 0) : 0;
          const pct = totalCap > 0 ? Math.round((totalStock / totalCap) * 100) : 0;

          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setSelectedMachineId(m.id)}
              className={`min-h-[48px] px-2 py-2 rounded-xl text-center transition-all cursor-pointer active:scale-[0.98] ${
                isSelected
                  ? 'bg-amber-400 text-stone-950 shadow-sm'
                  : 'bg-transparent text-stone-300 hover:bg-stone-800/70'
              }`}
            >
              <span className="text-[13px] font-extrabold block leading-tight truncate">
                {getShortMachineLabel(m.name, m.code, m.type)}
              </span>
              <span
                className={`text-[11px] font-mono tabular-nums block mt-0.5 leading-none ${
                  isSelected ? 'text-stone-900/80 font-bold' : 'text-stone-400'
                }`}
              >
                {m.type === 'caffe_calde' ? `${m.slots?.length || 0} cassetti` : `${pct}% scorta`}
              </span>
            </button>
          );
        })}
      </div>

      {/* Info distributore + tasti discreti Configura e Guida */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="text-xs text-stone-400 truncate">
          <span className="font-semibold text-stone-200">{activeMachine.slots.length} {unitTermPlural}</span>
          {!isCoffee && totals.modifiedCount > 0 && (
            <>
              <span className="mx-1.5 text-stone-600">·</span>
              <span className="text-amber-400 font-semibold">{totals.modifiedCount} modificate</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isCoffee && (
            <button
              type="button"
              onClick={() => setShowHelpGuide(v => !v)}
              className={`h-8 px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                showHelpGuide
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-stone-900 text-stone-400 border-stone-800 hover:text-stone-200'
              }`}
              title="Come funziona"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Guida</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsEditSpiralsOpen(true)}
            className="h-8 px-2.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-stone-200 text-xs font-semibold border border-stone-800 flex items-center gap-1.5 cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5 text-amber-400" />
            <span>Configura</span>
          </button>
        </div>
      </div>

      {/* Guida rapida (CHIUSA DI DEFAULT, si apre solo su richiesta) */}
      {!isCoffee && showHelpGuide && (
        <div className="bg-stone-900 border border-stone-700 rounded-2xl p-3.5 space-y-2 text-xs text-stone-300">
          <div className="flex items-center justify-between">
            <span className="font-bold text-white">Come registrare una carica</span>
            <button
              type="button"
              onClick={() => setShowHelpGuide(false)}
              className="p-1 text-stone-400 hover:text-white cursor-pointer"
              aria-label="Chiudi guida"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="leading-relaxed">
            <strong className="text-amber-300">1. Tocca la spirale</strong> che stai controllando e indica quanti pezzi sono <strong>rimasti</strong> (così calcola venduti e incasso).
          </p>
          <p className="leading-relaxed">
            <strong className="text-blue-300">2. Indica quanti ne carichi</strong> dal magazzino (o premi <strong>Riempi max</strong>). Alla fine premi <strong>Conferma Carico</strong> in basso.
          </p>
        </div>
      )}

      {/* Notifica ripristino */}
      {restoreFeedback && (
        <div className="bg-stone-900 border border-amber-500/50 text-amber-200 px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2">
          <span>{restoreFeedback}</span>
          <button type="button" onClick={() => setRestoreFeedback(null)} className="p-1 text-stone-400 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sezione Caffè vs Spirali */}
      {isCoffee ? (
        <CoffeeRestockView
          machine={activeMachine}
          products={products}
          purchases={purchases}
          restockHistory={restockHistory}
          onSaveRestock={(sessionData) => {
            recordRestock(sessionData);
            if (onRestockSuccess) onRestockSuccess();
            setIsSaved(true);
            setSavedTimeNotice(new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }));
          }}
          isMobile={true}
        />
      ) : (
        <>
          {/* 2. RICERCA & FILTRI RIPIANO (FUNZIONA CON SPIRALI NUMERICHE E ALFANUMERICHE) */}
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Cerca prodotto o numero spirale..."
                className="w-full h-11 bg-stone-900 border border-stone-800 rounded-xl pl-10 pr-10 text-sm text-white placeholder-stone-500 focus:outline-none focus:border-amber-400"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-stone-400 hover:text-white rounded-lg cursor-pointer"
                  aria-label="Cancella ricerca"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Filtro ripiani + Modificate + Azione rapida */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => setFilterShelf('all')}
                className={`h-9 px-3 rounded-xl text-xs font-bold shrink-0 cursor-pointer transition-colors ${
                  filterShelf === 'all'
                    ? 'bg-white text-stone-950'
                    : 'bg-stone-900 text-stone-300 border border-stone-800'
                }`}
              >
                Tutte
              </button>

              <button
                type="button"
                onClick={() => setFilterShelf('modified')}
                className={`h-9 px-3 rounded-xl text-xs font-bold shrink-0 cursor-pointer transition-colors ${
                  filterShelf === 'modified'
                    ? 'bg-amber-400 text-stone-950'
                    : totals.modifiedCount > 0
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                    : 'bg-stone-900 text-stone-400 border border-stone-800'
                }`}
              >
                Modificate ({totals.modifiedCount})
              </button>

              {availableShelves.map(shelf => (
                <button
                  key={shelf.key}
                  type="button"
                  onClick={() => setFilterShelf(shelf.key)}
                  className={`h-9 px-3 rounded-xl text-xs font-mono font-bold shrink-0 cursor-pointer transition-colors ${
                    filterShelf === shelf.key
                      ? 'bg-amber-400 text-stone-950'
                      : 'bg-stone-900 text-stone-300 border border-stone-800'
                  }`}
                >
                  {shelf.label}
                </button>
              ))}
            </div>

            {/* Azioni globali rapide (compatti su 1 riga) */}
            {activeMachine.slots.length > 0 && (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => fillShelfMax(filterShelf !== 'all' && filterShelf !== 'modified' ? filterShelf : undefined)}
                  className="h-9 px-3 rounded-xl bg-blue-500/15 border border-blue-500/35 text-blue-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98]"
                >
                  <PackagePlus className="w-3.5 h-3.5" />
                  <span>
                    {filterShelf !== 'all' && filterShelf !== 'modified'
                      ? `Riempi ${filterShelf}`
                      : 'Riempi tutto al max'}
                  </span>
                </button>

                {totals.modifiedCount > 0 && (
                  <button
                    type="button"
                    onClick={resetUnsavedChanges}
                    className="h-9 px-3 rounded-xl bg-stone-900 border border-stone-800 text-stone-400 hover:text-stone-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Annulla bozza</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 3. LISTA SPIRALI: COMPATTE E SCANSIONABILI, TOCCHI UNA SPIRALE PER MODIFICARLA */}
          <div className="space-y-5">
            {activeMachine.slots.length === 0 ? (
              <div className="p-6 text-center bg-stone-900 border border-stone-800 rounded-2xl space-y-3">
                <h4 className="text-sm font-bold text-white">Nessuna {unitTerm} configurata</h4>
                <p className="text-xs text-stone-400 leading-relaxed">
                  Aggiungi le {unitTermPlural} di questo distributore per iniziare a registrare le cariche.
                </p>
                <button
                  type="button"
                  onClick={() => setIsEditSpiralsOpen(true)}
                  className="h-11 px-4 rounded-xl bg-amber-400 text-stone-950 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Configura {unitTermPluralCap}</span>
                </button>
              </div>
            ) : filteredRows.length === 0 ? (
              <div className="p-6 text-center bg-stone-900/70 rounded-2xl border border-stone-800 space-y-2">
                <p className="text-sm font-semibold text-stone-300">
                  {filterShelf === 'modified'
                    ? 'Non hai ancora modificato nessuna spirale'
                    : 'Nessuna spirale trovata'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setFilterShelf('all');
                  }}
                  className="text-xs font-bold text-amber-400 hover:underline cursor-pointer"
                >
                  Mostra tutte le spirali
                </button>
              </div>
            ) : (
              groupedRows.map(group => (
                <section key={group.key} className="space-y-2">
                  {/* Intestazione Ripiano discreta e pulita */}
                  <div className="flex items-center justify-between px-1 pt-1">
                    <div className="flex items-baseline gap-2">
                      <h3 className="text-xs font-bold text-stone-300">
                        {group.title}
                      </h3>
                      <span className="text-[11px] text-stone-500 font-mono tabular-nums">
                        {group.rows.length} {unitTermPlural}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => fillShelfMax(group.key)}
                      className="text-[11px] font-bold text-blue-400 hover:text-blue-300 py-1 px-2 cursor-pointer"
                    >
                      + Riempi ripiano
                    </button>
                  </div>

                  {/* Schede spirali */}
                  <div className="space-y-2">
                    {group.rows.map(row => {
                      const isExpanded = !!expandedSlotIds[row.slotId];
                      const maxSpace = Math.max(0, row.capacity - row.counted);
                      const maxLoadable = Math.min(maxSpace, row.availableWarehouse);
                      const isLowStock = row.newStock <= Math.max(1, Math.floor(row.capacity * 0.25));

                      return (
                        <div
                          key={row.slotId}
                          className={`rounded-2xl border transition-colors overflow-hidden ${
                            isExpanded
                              ? 'bg-stone-900 border-amber-400/70 shadow-lg'
                              : row.isModified
                              ? 'bg-stone-900 border-emerald-500/50'
                              : 'bg-stone-900/85 border-stone-800/90'
                          }`}
                        >
                          {/* RIGA COMPATTA SEMPRE CLICCABILE (ALTEZZA ~74px) */}
                          <button
                            type="button"
                            onClick={() => toggleSlotExpanded(row.slotId)}
                            className="w-full px-3.5 py-3 min-h-[70px] flex items-center justify-between gap-3 text-left cursor-pointer active:bg-stone-800/60"
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              {/* Numero spirale ben leggibile */}
                              <div
                                className={`min-w-[46px] h-11 px-2 rounded-xl font-mono tabular-nums text-[15px] font-black flex items-center justify-center shrink-0 ${
                                  row.isModified
                                    ? 'bg-emerald-500 text-stone-950'
                                    : isExpanded
                                    ? 'bg-amber-400 text-stone-950'
                                    : 'bg-stone-800 text-amber-300 border border-stone-700'
                                }`}
                              >
                                {row.slotLabel}
                              </div>

                              {/* Nome prodotto + stato in 1 riga chiara */}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-baseline justify-between gap-2">
                                  <h4 className="text-[14px] font-bold text-white leading-snug truncate">
                                    {row.productName}
                                  </h4>
                                  <span className="text-xs font-mono tabular-nums font-semibold text-stone-300 shrink-0">
                                    {formatEuro(row.price)}
                                  </span>
                                </div>

                                {row.isModified ? (
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[11px] font-mono tabular-nums">
                                    <span className="text-amber-300 font-bold">
                                      Venduti {row.sold}
                                    </span>
                                    {row.added > 0 && (
                                      <span className="text-blue-300 font-bold">
                                        Carico +{row.added}
                                      </span>
                                    )}
                                    {row.removed > 0 && (
                                      <span className="text-rose-300 font-bold">
                                        Tolti {row.removed}
                                      </span>
                                    )}
                                    <span className="text-emerald-400 font-bold">
                                      → {row.newStock}/{row.capacity}
                                    </span>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-1.5 mt-1 text-[11px] text-stone-400 font-mono tabular-nums">
                                    <span className={isLowStock ? 'text-rose-300 font-semibold' : ''}>
                                      Dentro {row.counted}/{row.capacity}
                                    </span>
                                    <span className="text-stone-600">·</span>
                                    <span>Mag {row.warehouseStock}</span>
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="w-8 h-8 rounded-lg bg-stone-800/80 flex items-center justify-center text-stone-300 shrink-0">
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4 text-amber-400" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </div>
                          </button>

                          {/* EDITOR ESPANSO — GRANDI TASTI TOUCH PER IL POLLICE */}
                          {isExpanded && (
                            <div className="px-3.5 pb-4 pt-3 border-t border-stone-800 space-y-4 bg-stone-950/60">
                              {/* PASSO 1: RIMASTI NELLA SPIRALE */}
                              <div className="space-y-2.5">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-xs font-bold text-amber-300">
                                    1. Quanti ne trovi rimasti?
                                  </span>
                                  <span className="text-[11px] text-stone-400 font-mono tabular-nums">
                                    Prima erano {row.previousStock} pz
                                  </span>
                                </div>

                                <div className="grid grid-cols-[48px_minmax(0,1fr)_48px] items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setCounted(row.slotId, row.counted - 1)}
                                    className="w-12 h-12 rounded-xl bg-stone-800 active:bg-amber-400 active:text-stone-950 text-white flex items-center justify-center border border-stone-700 cursor-pointer transition-colors"
                                    aria-label="Diminuisci rimasti"
                                  >
                                    <Minus className="w-5 h-5" />
                                  </button>

                                  <SmartNumberInput
                                    min={0}
                                    max={Math.max(row.capacity, row.previousStock)}
                                    value={row.counted}
                                    onNumberChange={val => setCounted(row.slotId, val)}
                                    className="w-full min-w-0 h-12 text-center font-mono tabular-nums font-black text-xl text-amber-300 bg-stone-900 border border-amber-500/50 rounded-xl focus:outline-none focus:border-amber-400"
                                  />

                                  <button
                                    type="button"
                                    onClick={() => setCounted(row.slotId, row.counted + 1)}
                                    className="w-12 h-12 rounded-xl bg-stone-800 active:bg-amber-400 active:text-stone-950 text-white flex items-center justify-center border border-stone-700 cursor-pointer transition-colors"
                                    aria-label="Aumenta rimasti"
                                  >
                                    <Plus className="w-5 h-5" />
                                  </button>
                                </div>

                                <div className="grid grid-cols-2 gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setCounted(row.slotId, 0)}
                                    className={`h-10 rounded-xl text-xs font-bold border cursor-pointer active:scale-[0.98] transition-colors ${
                                      row.counted === 0
                                        ? 'bg-rose-500/25 text-rose-200 border-rose-500/60'
                                        : 'bg-stone-900 text-rose-300 border-stone-800 hover:border-rose-500/40'
                                    }`}
                                  >
                                    Vuoto (0)
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setCounted(row.slotId, row.previousStock)}
                                    className={`h-10 rounded-xl text-xs font-bold border cursor-pointer active:scale-[0.98] transition-colors ${
                                      row.counted === row.previousStock
                                        ? 'bg-stone-800 text-white border-stone-600'
                                        : 'bg-stone-900 text-stone-300 border-stone-800'
                                    }`}
                                  >
                                    Invariato ({row.previousStock})
                                  </button>
                                </div>
                              </div>

                              {/* PASSO 2: CARICA DA MAGAZZINO */}
                              <div className="pt-3 border-t border-stone-800/90 space-y-2.5">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-xs font-bold text-blue-300">
                                    2. Quanti ne carichi adesso?
                                  </span>
                                  <span className="text-[11px] text-stone-400 font-mono tabular-nums">
                                    Spazio +{maxSpace} · Mag {row.availableWarehouse}
                                  </span>
                                </div>

                                <div className="grid grid-cols-[48px_minmax(0,1fr)_48px] items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setAdded(row.slotId, row.added - 1)}
                                    className="w-12 h-12 rounded-xl bg-stone-800 active:bg-blue-500 active:text-white text-white flex items-center justify-center border border-stone-700 cursor-pointer transition-colors"
                                    aria-label="Diminuisci caricati"
                                  >
                                    <Minus className="w-5 h-5" />
                                  </button>

                                  <SmartNumberInput
                                    min={0}
                                    max={maxLoadable}
                                    value={row.added}
                                    onNumberChange={val => setAdded(row.slotId, val)}
                                    className="w-full min-w-0 h-12 text-center font-mono tabular-nums font-black text-xl text-blue-300 bg-stone-900 border border-blue-500/50 rounded-xl focus:outline-none focus:border-blue-400"
                                  />

                                  <button
                                    type="button"
                                    onClick={() => setAdded(row.slotId, row.added + 1)}
                                    className="w-12 h-12 rounded-xl bg-stone-800 active:bg-blue-500 active:text-white text-white flex items-center justify-center border border-stone-700 cursor-pointer transition-colors"
                                    aria-label="Aumenta caricati"
                                  >
                                    <Plus className="w-5 h-5" />
                                  </button>
                                </div>

                                {row.availableWarehouse === 0 && maxSpace > 0 ? (
                                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-300 font-medium">
                                    <AlertTriangle className="w-4 h-4 shrink-0" />
                                    <span>Scorta magazzino esaurita per questo prodotto.</span>
                                  </div>
                                ) : (
                                  <div className="grid grid-cols-2 gap-2">
                                    <button
                                      type="button"
                                      disabled={maxLoadable <= 0}
                                      onClick={() => setAdded(row.slotId, maxLoadable)}
                                      className={`h-10 rounded-xl text-xs font-bold border cursor-pointer active:scale-[0.98] transition-colors ${
                                        maxLoadable <= 0
                                          ? 'bg-stone-900 text-stone-600 border-stone-800 cursor-not-allowed'
                                          : 'bg-blue-500/20 text-blue-200 border-blue-500/50 hover:bg-blue-500/30'
                                      }`}
                                    >
                                      Riempi max (+{maxLoadable})
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setAdded(row.slotId, 0)}
                                      className="h-10 rounded-xl text-xs font-bold bg-stone-900 text-stone-300 border border-stone-800 cursor-pointer active:scale-[0.98]"
                                    >
                                      Non caricare (0)
                                    </button>
                                  </div>
                                )}
                              </div>

                              {/* OPZIONALE: PEZZI TOLTI / SCADUTI */}
                              {(row.showRemovedInput || row.removed > 0) && (
                                <div className="p-3 rounded-xl bg-rose-950/35 border border-rose-500/40 space-y-2.5">
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-rose-300">
                                      Pezzi tolti (scaduti o resi)
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRemoved(row.slotId, 0);
                                        toggleShowRemovedInput(row.slotId);
                                      }}
                                      className="p-1 text-stone-400 hover:text-white cursor-pointer"
                                      aria-label="Chiudi scaduti"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setRemoved(row.slotId, row.removed - 1)}
                                      className="w-11 h-11 rounded-xl bg-stone-800 text-rose-300 border border-rose-500/40 flex items-center justify-center cursor-pointer"
                                    >
                                      <Minus className="w-4 h-4" />
                                    </button>
                                    <SmartNumberInput
                                      min={0}
                                      max={Math.max(0, row.previousStock - row.counted)}
                                      value={row.removed}
                                      onNumberChange={val => setRemoved(row.slotId, val)}
                                      className="w-full min-w-0 h-11 text-center font-mono tabular-nums font-bold text-base text-white bg-stone-900 border border-rose-500/50 rounded-xl focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => setRemoved(row.slotId, row.removed + 1)}
                                      className="w-11 h-11 rounded-xl bg-stone-800 text-rose-300 border border-rose-500/40 flex items-center justify-center cursor-pointer"
                                    >
                                      <Plus className="w-4 h-4" />
                                    </button>
                                  </div>
                                  <label className="flex items-center gap-2 text-xs text-rose-200 cursor-pointer pt-1">
                                    <input
                                      type="checkbox"
                                      checked={row.returnRemovedToWarehouse}
                                      onChange={e => setRemoved(row.slotId, row.removed, e.target.checked)}
                                      className="w-4 h-4 rounded border-rose-500 accent-rose-500"
                                    />
                                    <span>Riaccredita in magazzino (reso buono)</span>
                                  </label>
                                </div>
                              )}

                              {/* RIEPILOGO RIGA + AZIONI CHIUSURA */}
                              <div className="pt-3 border-t border-stone-800/90 space-y-3">
                                <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                                  <div className="text-stone-300">
                                    Venduti: <strong className="text-amber-300">{row.sold} pz</strong>{' '}
                                    <span className="text-stone-400">({formatEuro(row.revenue)})</span>
                                  </div>
                                  <div className="text-stone-300">
                                    Finale: <strong className="text-white">{row.newStock}/{row.capacity}</strong>
                                  </div>
                                </div>

                                <div className="flex items-center justify-between gap-2">
                                  {!row.showRemovedInput && row.removed === 0 ? (
                                    <button
                                      type="button"
                                      onClick={() => toggleShowRemovedInput(row.slotId)}
                                      className="h-10 w-10 rounded-xl bg-stone-900 border border-stone-800 text-stone-400 hover:text-rose-300 hover:border-rose-500/40 flex items-center justify-center cursor-pointer active:scale-95 transition-colors"
                                      title="Segna pezzi scaduti o resi"
                                      aria-label="Segna pezzi scaduti o resi"
                                    >
                                      <PackageX className="w-4 h-4" />
                                    </button>
                                  ) : (
                                    <span />
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => toggleSlotExpanded(row.slotId)}
                                    className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer active:scale-95"
                                  >
                                    <Check className="w-4 h-4" />
                                    <span>Fatto</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))
            )}
          </div>

          {/* 4. NOTE OPERATORE (DISCRETE IN FONDO) */}
          <div className="bg-stone-900/90 border border-stone-800 rounded-2xl p-3.5 space-y-2 mt-4">
            <label htmlFor="mobile-restock-notes" className="text-xs font-bold text-stone-300 block">
              Note rifornimento (opzionale)
            </label>
            <input
              id="mobile-restock-notes"
              type="text"
              value={operatorNotes}
              onChange={e => setOperatorNotes(e.target.value)}
              placeholder="Es. pulizia fatta, monete ok..."
              className="w-full h-11 bg-stone-950 border border-stone-800 rounded-xl px-3 text-sm text-stone-100 placeholder-stone-500 focus:outline-none focus:border-amber-400"
            />
          </div>

          {/* 5. BARRA CONFERMA FISSA SOPRA LA BOTTOM NAV (THUMB ZONE) */}
          <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] left-0 right-0 z-30 px-3 py-2.5 bg-stone-950/96 backdrop-blur-xl border-t border-stone-800">
            <div className="max-w-lg mx-auto flex items-center justify-between gap-3">
              <div className="min-w-0">
                {totals.modifiedCount > 0 || totals.totalSold > 0 || totals.totalAdded > 0 ? (
                  <>
                    <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums truncate">
                      <span className="font-black text-amber-400">{totals.totalSold} vend.</span>
                      <span className="text-stone-600">·</span>
                      <span className="font-bold text-blue-300">+{totals.totalAdded} car.</span>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-emerald-400 font-semibold truncate mt-0.5">
                      Incasso {formatEuro(totals.totalRevenue)} · Utile +{formatEuro(totals.totalProfit)}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-xs font-bold text-stone-200 truncate">
                      Tocca una spirale per contarla
                    </div>
                    <div className="text-[11px] text-stone-500 truncate">
                      Nessuna modifica in bozza
                    </div>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowSummaryModal(true)}
                className="h-11 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-stone-950 font-extrabold text-xs flex items-center gap-1.5 cursor-pointer shrink-0 shadow-md transition-transform"
              >
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span className="whitespace-nowrap">Conferma Carico</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* MODALE DI RIEPILOGO E CONFERMA PRIMA DEL SALVATAGGIO */}
      {showSummaryModal && (
        <RestockReviewModal
          isOpen={showSummaryModal}
          onClose={() => setShowSummaryModal(false)}
          onConfirm={handleSaveRestock}
          machineName={getMachineDisplayName(activeMachine)}
          machineCode={activeMachine?.code || ''}
          totals={{
            totalSold: totals.totalSold,
            totalRevenue: totals.totalRevenue,
            totalCost: totals.totalCost,
            totalProfit: totals.totalProfit,
            totalAdded: totals.totalAdded,
            totalAddedCost: totals.totalLoadCost,
            totalRemoved: totals.totalRemoved,
            marginPct: totals.marginPct,
          }}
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
            newStock: r.newStock,
            salePrice: r.price,
            revenue: r.revenue,
            profit: r.profit,
            warehouseStock: r.warehouseStock,
            availableWarehouse: r.availableWarehouse,
          }))}
          unitTermLower={unitTerm}
          unitTermPluralLower={unitTermPlural}
        />
      )}

      {/* NOTIFICA SALVATAGGIO RIUSCITO CON ANNULLA/RIPRISTINO RAPIDO */}
      {isSaved && (
        <div className="fixed top-16 left-3 right-3 z-50 max-w-md mx-auto bg-stone-900 border border-emerald-500/60 text-white p-3.5 rounded-2xl shadow-2xl space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-emerald-500 text-stone-950 flex items-center justify-center shrink-0">
                <Check className="w-4 h-4 stroke-[3]" />
              </div>
              <div>
                <span className="text-xs font-bold block text-emerald-300">
                  Carico registrato con successo
                </span>
                <span className="text-[11px] text-stone-400">
                  Salvato alle {savedTimeNotice || 'ora'} · Copia di sicurezza creata
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsSaved(false)}
              className="p-1 text-stone-400 hover:text-white cursor-pointer"
              aria-label="Chiudi"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              const res = restoreLastPreConfirmBackup();
              setIsSaved(false);
              setRestoreFeedback(res.success ? 'Stato precedente ripristinato correttamente' : res.message);
              setTimeout(() => setRestoreFeedback(null), 3500);
            }}
            className="w-full h-10 px-3 rounded-xl bg-stone-800 hover:bg-stone-700 text-amber-300 font-bold text-xs flex items-center justify-center gap-1.5 border border-stone-700 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Annulla e ripristina stato precedente</span>
          </button>
        </div>
      )}

      {/* MODALE CONFIGURAZIONE SPIRALI */}
      {isEditSpiralsOpen && activeMachine && (
        <EditSpiralsModal
          machine={activeMachine}
          onClose={() => setIsEditSpiralsOpen(false)}
        />
      )}
    </div>
  );
};
