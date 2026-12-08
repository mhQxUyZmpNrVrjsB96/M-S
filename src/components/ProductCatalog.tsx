import React, { useState, useMemo } from 'react';
import {
  Search,
  Plus,
  Edit3,
  Check,
  X,
  Coffee,
  Package,
  Trash2,
  Scale,
  AlertTriangle,
  TrendingUp,
  Calculator,
  Award,
  Tag,
  ArrowRight,
  Store,
} from 'lucide-react';
import { useVending } from '../context/VendingContext';
import { formatEuro, formatPercent, CATEGORY_META } from '../utils/vendingUtils';
import { Product, ProductCategory, PurchaseBatch } from '../types';
import { SmartNumberInput } from './common/SmartNumberInput';
import { BestPricesView } from './BestPricesView';

type CatalogSubView = 'margins' | 'best_prices';
type FinanceFilter = 'all' | 'low_margin' | 'cost_up' | 'top_sellers';

interface ProductFinanceMetrics {
  product: Product;
  isGrams: boolean;
  warehouseStock: number;
  activeBatch?: PurchaseBatch;
  bestNetCost: number | null; // per unit (or per kg if grams)
  bestSupplier: string | null;
  latestCostNet: number; // per unit (or per kg if grams)
  latestCostIvato: number; // per unit (or per kg if grams)
  hasPurchaseHistory: boolean;
  costRisePct: number; // % increase of latest net vs best net
  effectiveUnitCostForMargin: number; // cost per sold item / cup (ivato)
  unitProfit: number;
  marginPct: number;
  isLowMargin: boolean;
  isCostUp: boolean;
  soldLast30Days: number;
}

function formatSmartUnitEuro(val: number): string {
  if (!Number.isFinite(val)) return '€0,00';
  const r2 = Math.round(val * 100) / 100;
  const needs3 = Math.abs(val - r2) >= 0.0005;
  return new Intl.NumberFormat('it-IT', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: needs3 ? 3 : 2,
    maximumFractionDigits: needs3 ? 3 : 2,
  }).format(val);
}

function extractBatchUnitCosts(batch: PurchaseBatch): { ivato: number; netto: number } {
  const vatRate = Number(batch.vatRate) || 0;
  let ivato = Number(batch.unitCostWithVat) || 0;
  let netto = Number(batch.unitCostNet) || 0;

  if (ivato <= 0 && netto > 0) ivato = netto * (1 + vatRate / 100);
  if (netto <= 0 && ivato > 0) netto = ivato / (1 + vatRate / 100);

  if (ivato <= 0 && netto <= 0 && (Number(batch.totalUnits) || 0) > 0) {
    const gross = Number(batch.totalGross) || 0;
    const taxable = Number(batch.totalTaxable) || 0;
    if (gross > 0) {
      ivato = gross / batch.totalUnits;
      netto = taxable > 0 ? taxable / batch.totalUnits : ivato / (1 + vatRate / 100);
    } else if (taxable > 0) {
      netto = taxable / batch.totalUnits;
      ivato = netto * (1 + vatRate / 100);
    }
  }
  return { ivato, netto };
}

export const ProductCatalog: React.FC = () => {
  const { products, purchases, restockHistory, updateProduct, addProduct, deleteProduct } = useVending();

  const [subView, setSubView] = useState<CatalogSubView>('margins');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [financeFilter, setFinanceFilter] = useState<FinanceFilter>('all');
  const [editingProductId, setEditingProductId] = useState<string | null>(null);

  // Edit fields
  const [editPrice, setEditPrice] = useState<number>(0);
  const [editCost, setEditCost] = useState<number>(0);
  const [editName, setEditName] = useState<string>('');
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const [catalogNotice, setCatalogNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // Price Simulator state ("Se cambio il prezzo...")
  const [simulatingProductId, setSimulatingProductId] = useState<string | null>(null);
  const [simNewPrice, setSimNewPrice] = useState<number>(0);
  const [simFallbackMonthlyUnits, setSimFallbackMonthlyUnits] = useState<number>(30);

  // New product modal state
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<ProductCategory>('caffe_calde');
  const [newCost, setNewCost] = useState(0.40);
  const [newPrice, setNewPrice] = useState(1.00);
  const [newUnit, setNewUnit] = useState('g');
  const [newDescription, setNewDescription] = useState('');
  const [newAlertThreshold, setNewAlertThreshold] = useState(500);
  const [newGramsPerDose, setNewGramsPerDose] = useState<number>(7.0);
  const [newPackageGrams, setNewPackageGrams] = useState<number>(1000);

  const activeProducts = useMemo(() => products.filter(p => !p.archived), [products]);

  // Vendite ultimi 30 giorni per prodotto
  const salesLast30DaysByProduct = useMemo(() => {
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const map: Record<string, number> = {};
    restockHistory.forEach((session) => {
      const ts = Date.parse(session.timestamp);
      if (!Number.isFinite(ts) || ts < cutoff) return;
      (session.items || []).forEach((item) => {
        map[item.productId] = (map[item.productId] || 0) + (item.unitsSold || 0);
      });
    });
    return map;
  }, [restockHistory]);

  // Metriche finanziarie per ogni prodotto
  const productMetrics = useMemo<ProductFinanceMetrics[]>(() => {
    const batchesByProduct = new Map<string, PurchaseBatch[]>();
    purchases.forEach((b) => {
      if (!b.productId) return;
      const arr = batchesByProduct.get(b.productId) || [];
      arr.push(b);
      batchesByProduct.set(b.productId, arr);
    });

    return activeProducts.map((product) => {
      const rawUnit = (product.unit || 'pz').trim().toLowerCase();
      const isGrams = rawUnit === 'g' || rawUnit === 'grammi';
      const mult = isGrams ? 1000 : 1;

      const prodBatches = batchesByProduct.get(product.id) || [];
      const validEntries = prodBatches
        .map((batch) => {
          const { ivato, netto } = extractBatchUnitCosts(batch);
          return {
            batch,
            ivato,
            netto,
            ts: Date.parse(batch.date) || 0,
          };
        })
        .filter((e) => e.netto > 0 || e.ivato > 0);

      const sortedByNet = [...validEntries].sort((a, b) => {
        if (Math.abs(a.netto - b.netto) > 0.00001) return a.netto - b.netto;
        return b.ts - a.ts;
      });
      const sortedByDate = [...validEntries].sort((a, b) => b.ts - a.ts);

      const best = sortedByNet[0] || null;
      const latest = sortedByDate[0] || null;

      const bestNetCost = best ? best.netto * mult : null;
      const bestSupplier = best ? best.batch.supplier?.trim() || 'Fornitore N/D' : null;

      const latestRawIvato = latest ? latest.ivato : product.unitCost;
      const latestRawNet = latest ? latest.netto : product.unitCost;
      const latestCostIvato = latestRawIvato * mult;
      const latestCostNet = latestRawNet * mult;

      let costRisePct = 0;
      if (best && latest && best.netto > 0) {
        costRisePct = ((latest.netto - best.netto) / best.netto) * 100;
      }

      // Costo effettivo per singola vendita / erogazione
      let effectiveUnitCostForMargin = latestRawIvato;
      if (isGrams && product.coffeeConfig && product.coffeeConfig.gramsPerDose > 0) {
        effectiveUnitCostForMargin = latestRawIvato * product.coffeeConfig.gramsPerDose;
      }

      const unitProfit = product.defaultPrice - effectiveUnitCostForMargin;
      const marginPct = product.defaultPrice > 0 ? (unitProfit / product.defaultPrice) * 100 : 0;

      const activeBatch = prodBatches.find(
        (b) => b.id === product.activeBatchId || b.remainingUnits > 0
      );
      const warehouseStock =
        product.warehouseStock ??
        prodBatches.reduce((sum, b) => sum + (b.remainingUnits || 0), 0);

      return {
        product,
        isGrams,
        warehouseStock,
        activeBatch,
        bestNetCost,
        bestSupplier,
        latestCostNet,
        latestCostIvato,
        hasPurchaseHistory: validEntries.length > 0,
        costRisePct,
        effectiveUnitCostForMargin,
        unitProfit,
        marginPct,
        isLowMargin: product.defaultPrice > 0 && marginPct < 35,
        isCostUp: costRisePct > 1.5,
        soldLast30Days: salesLast30DaysByProduct[product.id] || 0,
      };
    });
  }, [activeProducts, purchases, salesLast30DaysByProduct]);

  // KPI Riepilogo Finanza Prezzi
  const financeKpis = useMemo(() => {
    const withPrice = productMetrics.filter((m) => m.product.defaultPrice > 0);
    const avgMarginPct =
      withPrice.length > 0
        ? withPrice.reduce((sum, m) => sum + m.marginPct, 0) / withPrice.length
        : 0;
    const lowMarginCount = productMetrics.filter((m) => m.isLowMargin).length;
    const costUpCount = productMetrics.filter((m) => m.isCostUp).length;
    return {
      total: productMetrics.length,
      avgMarginPct,
      lowMarginCount,
      costUpCount,
    };
  }, [productMetrics]);

  const filteredMetrics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = productMetrics.filter((m) => {
      if (selectedCategory !== 'all' && m.product.category !== selectedCategory) return false;
      if (financeFilter === 'low_margin' && !m.isLowMargin) return false;
      if (financeFilter === 'cost_up' && !m.isCostUp) return false;
      if (financeFilter === 'top_sellers' && m.soldLast30Days <= 0) return false;

      if (q) {
        const matchName = m.product.name.toLowerCase().includes(q);
        const matchDesc = (m.product.description || '').toLowerCase().includes(q);
        const matchSup = (m.bestSupplier || '').toLowerCase().includes(q);
        return matchName || matchDesc || matchSup;
      }
      return true;
    });

    if (financeFilter === 'low_margin') {
      return [...list].sort((a, b) => a.marginPct - b.marginPct);
    }
    if (financeFilter === 'cost_up') {
      return [...list].sort((a, b) => b.costRisePct - a.costRisePct);
    }
    if (financeFilter === 'top_sellers') {
      return [...list].sort((a, b) => b.soldLast30Days - a.soldLast30Days);
    }
    return list;
  }, [productMetrics, searchQuery, selectedCategory, financeFilter]);

  const startEdit = (p: Product) => {
    setSimulatingProductId(null);
    setEditingProductId(p.id);
    setEditPrice(p.defaultPrice);
    setEditCost(p.unitCost);
    setEditName(p.name);
  };

  const cancelEdit = () => {
    setEditingProductId(null);
  };

  const saveEdit = (original: Product) => {
    updateProduct({
      ...original,
      name: editName.trim() || original.name,
      defaultPrice: editPrice,
      unitCost: editCost,
    });
    setEditingProductId(null);
    setCatalogNotice({
      type: 'success',
      text: `Prezzo di "${editName.trim() || original.name}" aggiornato a ${formatEuro(editPrice)} (propagato ai distributori).`,
    });
  };

  const toggleSimulator = (m: ProductFinanceMetrics) => {
    if (simulatingProductId === m.product.id) {
      setSimulatingProductId(null);
      return;
    }
    setEditingProductId(null);
    setSimulatingProductId(m.product.id);
    setSimNewPrice(Math.round((m.product.defaultPrice + 0.1) * 100) / 100);
  };

  const applySimulatedPrice = (m: ProductFinanceMetrics) => {
    if (simNewPrice <= 0) return;
    updateProduct({
      ...m.product,
      defaultPrice: Math.round(simNewPrice * 100) / 100,
    });
    setSimulatingProductId(null);
    setCatalogNotice({
      type: 'success',
      text: `Nuovo prezzo ${formatEuro(simNewPrice)} applicato a "${m.product.name}" e sincronizzato sulle spirali.`,
    });
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    const isCoffeeOrGrams =
      newCategory === 'caffe_calde' ||
      newUnit.toLowerCase().includes('g') ||
      newUnit.toLowerCase().includes('gramm');

    const coffeeConfig = isCoffeeOrGrams
      ? {
          gramsPerDose: newGramsPerDose > 0 ? newGramsPerDose : 7.0,
          packageGrams: newPackageGrams > 0 ? newPackageGrams : 1000,
          dosesPerPackage: Math.max(
            1,
            Math.floor(
              (newPackageGrams > 0 ? newPackageGrams : 1000) /
                (newGramsPerDose > 0 ? newGramsPerDose : 7.0)
            )
          ),
          averageCupPrice: newPrice,
        }
      : undefined;

    addProduct({
      name: newName.trim(),
      category: newCategory,
      unitCost: newCost,
      defaultPrice: newPrice,
      unit: newUnit.trim() || 'pz',
      description: newDescription.trim(),
      warehouseAlertThreshold: newAlertThreshold,
      coffeeConfig,
    });

    setIsAddOpen(false);
    setNewName('');
    setNewDescription('');
    setNewCost(0.40);
    setNewPrice(1.00);
    setNewUnit(newCategory === 'caffe_calde' ? 'g' : 'pz');
    setNewAlertThreshold(newCategory === 'caffe_calde' ? 500 : 8);
    setNewGramsPerDose(7.0);
    setNewPackageGrams(1000);
  };

  const renderSimulatorPanel = (m: ProductFinanceMetrics) => {
    const currentPrice = m.product.defaultPrice;
    const priceDiff = simNewPrice - currentPrice;
    const newProfit = simNewPrice - m.effectiveUnitCostForMargin;
    const newMarginPct = simNewPrice > 0 ? (newProfit / simNewPrice) * 100 : 0;
    const marginDeltaPct = newMarginPct - m.marginPct;
    const baseMonthlyUnits = m.soldLast30Days > 0 ? m.soldLast30Days : simFallbackMonthlyUnits;
    const monthlyExtraProfit = priceDiff * baseMonthlyUnits;

    return (
      <div className="p-3.5 sm:p-4 rounded-xl bg-amber-50/75 border border-amber-300 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Calculator className="w-4 h-4 text-amber-700 shrink-0" />
            <span className="text-xs font-extrabold text-stone-900">
              Simulatore prezzo: &ldquo;{m.product.name}&rdquo;
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSimulatingProductId(null)}
            className="text-stone-400 hover:text-stone-700 p-1 cursor-pointer"
            aria-label="Chiudi simulatore"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          {/* Input nuovo prezzo + pulsanti rapidi */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-stone-700">
              Nuovo prezzo di vendita (€)
            </label>
            <div className="flex items-center gap-1.5">
              <SmartNumberInput
                allowDecimals={true}
                min={0.1}
                defaultValueIfEmpty={0.1}
                value={simNewPrice}
                onChange={(val) => setSimNewPrice(Number(val))}
                className="w-24 px-2.5 py-2 text-sm font-mono font-extrabold text-stone-900 bg-white border border-stone-300 rounded-lg focus:outline-none focus:border-stone-900"
              />
              <div className="flex flex-wrap gap-1">
                {[-0.1, 0.1, 0.2, 0.3].map((step) => (
                  <button
                    key={step}
                    type="button"
                    onClick={() =>
                      setSimNewPrice(
                        Math.max(0.1, Math.round((currentPrice + step) * 100) / 100)
                      )
                    }
                    className={`px-2 py-1.5 rounded-lg text-[11px] font-mono font-bold border cursor-pointer transition-colors ${
                      Math.abs(simNewPrice - (currentPrice + step)) < 0.005
                        ? 'bg-stone-900 text-white border-stone-900'
                        : 'bg-white hover:bg-stone-100 text-stone-700 border-stone-200'
                    }`}
                  >
                    {step > 0 ? `+${step.toFixed(2).replace('.', ',')}` : step.toFixed(2).replace('.', ',')}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Impatto su margine & utile mensile */}
          <div className="p-2.5 rounded-xl bg-white border border-amber-200/90 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-stone-500">Nuovo margine:</span>
              <span
                className={`font-mono font-extrabold tabular-nums ${
                  newMarginPct < 35 ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                {formatEuro(newProfit)} ({formatPercent(newMarginPct)}
                {Math.abs(marginDeltaPct) >= 0.1 && (
                  <span className="ml-1 text-[10px]">
                    {marginDeltaPct > 0 ? `+${marginDeltaPct.toFixed(1)}%` : `${marginDeltaPct.toFixed(1)}%`}
                  </span>
                )}
                )
              </span>
            </div>
            <div className="flex items-center justify-between text-xs pt-1 border-t border-stone-100">
              <span className="text-stone-500">
                {m.soldLast30Days > 0
                  ? `Impatto su ${m.soldLast30Days} pz/mese:`
                  : `Stima su ${simFallbackMonthlyUnits} pz/mese:`}
              </span>
              <span
                className={`font-mono font-extrabold tabular-nums ${
                  monthlyExtraProfit > 0
                    ? 'text-emerald-700'
                    : monthlyExtraProfit < 0
                    ? 'text-rose-700'
                    : 'text-stone-600'
                }`}
              >
                {monthlyExtraProfit >= 0 ? '+' : ''}
                {formatEuro(monthlyExtraProfit)}/mese
              </span>
            </div>
            {m.soldLast30Days === 0 && (
              <div className="flex items-center justify-between text-[11px] pt-1 border-t border-stone-100 text-stone-500">
                <span>Nessuna vendita negli ultimi 30gg · pz stimati:</span>
                <input
                  type="number"
                  min={1}
                  value={simFallbackMonthlyUnits}
                  onChange={(e) =>
                    setSimFallbackMonthlyUnits(Math.max(1, parseInt(e.target.value, 10) || 1))
                  }
                  className="w-14 px-1.5 py-0.5 text-right font-mono font-bold text-stone-800 border border-stone-200 rounded bg-stone-50"
                />
              </div>
            )}
          </div>

          {/* Pulsante Applica */}
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setSimulatingProductId(null)}
              className="px-3 py-2 rounded-lg text-xs font-semibold text-stone-600 hover:bg-stone-200/70 cursor-pointer"
            >
              Annulla
            </button>
            <button
              type="button"
              onClick={() => applySimulatedPrice(m)}
              disabled={Math.abs(simNewPrice - currentPrice) < 0.005 || simNewPrice <= 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-stone-300 disabled:text-stone-500 text-white text-xs font-bold cursor-pointer transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Applica {formatEuro(simNewPrice)}</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Switch interno Finanza: Listino & Margini vs Migliori Prezzi d'Acquisto */}
      <div className="bg-white rounded-2xl border border-stone-200 p-1.5 shadow-2xs flex items-center gap-1 overflow-x-auto">
        <button
          type="button"
          onClick={() => setSubView('margins')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
            subView === 'margins'
              ? 'bg-stone-900 text-white shadow-xs'
              : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
          }`}
        >
          <Tag className="w-3.5 h-3.5 shrink-0" />
          <span>Listino, Prezzi &amp; Margini</span>
          {financeKpis.lowMarginCount > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-black leading-none ${
                subView === 'margins'
                  ? 'bg-rose-500 text-white'
                  : 'bg-rose-100 text-rose-800 border border-rose-200'
              }`}
            >
              {financeKpis.lowMarginCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSubView('best_prices')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
            subView === 'best_prices'
              ? 'bg-emerald-700 text-white shadow-xs'
              : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
          }`}
        >
          <Award className="w-3.5 h-3.5 shrink-0" />
          <span>Migliori Prezzi d&apos;Acquisto (Senza IVA)</span>
        </button>
      </div>

      {subView === 'best_prices' ? (
        <BestPricesView />
      ) : (
        <>
          {/* Header & KPI Finanza Prezzi */}
          <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-stone-900 tracking-tight">
                  Finanza Prezzi, Costi &amp; Margini Prodotti
                </h2>
                <p className="text-xs text-stone-500 mt-0.5">
                  Confronta costo minimo d&apos;acquisto (senza IVA), ultimo costo pagato e prezzo al distributore. Simula i ritocchi di prezzo e controlla i margini bassi.
                </p>
              </div>

              <button
                id="btn-add-product"
                type="button"
                onClick={() => setIsAddOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-bold bg-stone-900 hover:bg-stone-800 text-white rounded-xl transition-colors whitespace-nowrap cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Nuovo Prodotto</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-3 border-t border-stone-100">
              <button
                type="button"
                onClick={() => setFinanceFilter('all')}
                className={`text-left p-2.5 sm:p-3 rounded-xl border transition-colors cursor-pointer ${
                  financeFilter === 'all'
                    ? 'bg-stone-900 text-white border-stone-900'
                    : 'bg-stone-50 hover:bg-stone-100 border-stone-200/80'
                }`}
              >
                <span
                  className={`text-[11px] font-bold uppercase tracking-wide block ${
                    financeFilter === 'all' ? 'text-stone-300' : 'text-stone-500'
                  }`}
                >
                  Articoli a Listino
                </span>
                <span className="text-xl font-extrabold font-mono tabular-nums mt-1 block">
                  {financeKpis.total}
                </span>
              </button>

              <div className="p-2.5 sm:p-3 bg-stone-50 rounded-xl border border-stone-200/80">
                <span className="text-[11px] font-bold text-stone-500 uppercase tracking-wide block">
                  Margine Medio
                </span>
                <span className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 mt-1 block">
                  {formatPercent(financeKpis.avgMarginPct)}
                </span>
              </div>

              <button
                type="button"
                onClick={() =>
                  setFinanceFilter((prev) => (prev === 'low_margin' ? 'all' : 'low_margin'))
                }
                className={`text-left p-2.5 sm:p-3 rounded-xl border transition-colors cursor-pointer ${
                  financeFilter === 'low_margin'
                    ? 'bg-rose-700 text-white border-rose-700'
                    : financeKpis.lowMarginCount > 0
                    ? 'bg-rose-50/70 hover:bg-rose-100/70 border-rose-200'
                    : 'bg-stone-50 hover:bg-stone-100 border-stone-200/80'
                }`}
              >
                <span
                  className={`text-[11px] font-bold uppercase tracking-wide block ${
                    financeFilter === 'low_margin'
                      ? 'text-rose-100'
                      : financeKpis.lowMarginCount > 0
                      ? 'text-rose-700'
                      : 'text-stone-500'
                  }`}
                >
                  Margini Bassi (&lt;35%)
                </span>
                <span
                  className={`text-xl font-extrabold font-mono tabular-nums mt-1 block ${
                    financeFilter === 'low_margin'
                      ? 'text-white'
                      : financeKpis.lowMarginCount > 0
                      ? 'text-rose-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {financeKpis.lowMarginCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setFinanceFilter((prev) => (prev === 'cost_up' ? 'all' : 'cost_up'))
                }
                className={`text-left p-2.5 sm:p-3 rounded-xl border transition-colors cursor-pointer ${
                  financeFilter === 'cost_up'
                    ? 'bg-amber-600 text-white border-amber-600'
                    : financeKpis.costUpCount > 0
                    ? 'bg-amber-50/70 hover:bg-amber-100/70 border-amber-200'
                    : 'bg-stone-50 hover:bg-stone-100 border-stone-200/80'
                }`}
              >
                <span
                  className={`text-[11px] font-bold uppercase tracking-wide block ${
                    financeFilter === 'cost_up'
                      ? 'text-amber-100'
                      : financeKpis.costUpCount > 0
                      ? 'text-amber-800'
                      : 'text-stone-500'
                  }`}
                >
                  Rincari sul Record
                </span>
                <span
                  className={`text-xl font-extrabold font-mono tabular-nums mt-1 block ${
                    financeFilter === 'cost_up'
                      ? 'text-white'
                      : financeKpis.costUpCount > 0
                      ? 'text-amber-800'
                      : 'text-emerald-700'
                  }`}
                >
                  {financeKpis.costUpCount}
                </span>
              </button>
            </div>
          </div>

          {/* Barra Filtri */}
          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-stone-200 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="flex flex-col sm:flex-row flex-1 items-stretch sm:items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Cerca prodotto o fornitore..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm bg-stone-50 border border-stone-200 rounded-xl text-stone-900 placeholder:text-stone-400 focus:bg-white focus:outline-hidden"
                />
              </div>

              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="px-3 py-2 text-xs sm:text-sm bg-stone-50 border border-stone-200 rounded-xl text-stone-700 focus:bg-white focus:outline-hidden"
              >
                <option value="all">Tutte le Categorie ({activeProducts.length})</option>
                <option value="caffe_calde">Caffè &amp; Bevande Calde</option>
                <option value="bevande_fredde">Bevande Fredde</option>
                <option value="snack_dolci">Snack Dolci</option>
                <option value="snack_salati">Snack Salati</option>
                <option value="freschi_healthy">Freschi &amp; Healthy</option>
                <option value="utilities">Utilities &amp; Varie</option>
              </select>

              <select
                value={financeFilter}
                onChange={(e) => setFinanceFilter(e.target.value as FinanceFilter)}
                className="px-3 py-2 text-xs sm:text-sm bg-stone-50 border border-stone-200 rounded-xl text-stone-700 focus:bg-white focus:outline-hidden"
              >
                <option value="all">Tutti gli articoli</option>
                <option value="low_margin">⚠️ Solo margini bassi (&lt;35%)</option>
                <option value="cost_up">📈 Solo rincari rispetto al record</option>
                <option value="top_sellers">🔥 Più venduti ultimi 30gg</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setSubView('best_prices')}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold cursor-pointer whitespace-nowrap transition-colors"
            >
              <Award className="w-3.5 h-3.5" />
              <span>Apri Migliori Prezzi</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {catalogNotice && (
            <div
              className={`px-4 py-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
                catalogNotice.type === 'error'
                  ? 'bg-rose-50 border-rose-300 text-rose-900'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-900'
              }`}
            >
              <span>{catalogNotice.text}</span>
              <button
                type="button"
                onClick={() => setCatalogNotice(null)}
                className="text-stone-500 hover:text-stone-800 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          {/* VISTA MOBILE: Schede impilate senza overflow */}
          <div className="md:hidden space-y-3">
            {filteredMetrics.map((m) => {
              const { product } = m;
              const isEditing = editingProductId === product.id;
              const isSimulating = simulatingProductId === product.id;
              const unitSuffix = m.isGrams ? '/kg' : `/${product.unit || 'pz'}`;
              const displayProfit = isEditing
                ? editPrice - (m.isGrams && product.coffeeConfig ? editCost * product.coffeeConfig.gramsPerDose : editCost)
                : m.unitProfit;
              const displayMarginPct = isEditing
                ? editPrice > 0
                  ? (displayProfit / editPrice) * 100
                  : 0
                : m.marginPct;

              return (
                <div
                  key={product.id}
                  className={`bg-white rounded-2xl border p-3.5 shadow-2xs space-y-3 ${
                    m.isLowMargin
                      ? 'border-rose-300'
                      : m.isCostUp
                      ? 'border-amber-300'
                      : 'border-stone-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="px-2.5 py-1.5 text-sm font-bold border border-stone-300 rounded-lg w-full text-stone-900"
                        />
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-stone-100 text-stone-700 border border-stone-200">
                              {CATEGORY_META[product.category]?.label || product.category}
                            </span>
                            {m.isLowMargin && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200">
                                <AlertTriangle className="w-2.5 h-2.5" />
                                Margine basso
                              </span>
                            )}
                            {m.isCostUp && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200">
                                <TrendingUp className="w-2.5 h-2.5" />
                                +{m.costRisePct.toFixed(0)}% sul record
                              </span>
                            )}
                          </div>
                          <h3 className="font-bold text-stone-900 text-base leading-snug">
                            {product.name}
                          </h3>
                          {m.soldLast30Days > 0 && (
                            <span className="text-[11px] text-stone-500 font-mono tabular-nums">
                              Venduti 30gg: {m.soldLast30Days} pz
                            </span>
                          )}
                        </>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-[10px] text-stone-500 uppercase font-bold block">
                        Vendita
                      </span>
                      {isEditing ? (
                        <SmartNumberInput
                          allowDecimals={true}
                          min={0.1}
                          defaultValueIfEmpty={0.1}
                          value={editPrice}
                          onChange={(val) => setEditPrice(Number(val))}
                          className="w-20 px-2 py-1 text-right text-sm font-mono font-bold text-stone-900 border border-emerald-400 rounded-lg"
                        />
                      ) : (
                        <span className="text-lg font-black font-mono tabular-nums text-stone-900">
                          {formatEuro(product.defaultPrice)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Griglia 3 numeri chiave */}
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="p-2 rounded-xl bg-emerald-50/60 border border-emerald-200/70 min-w-0">
                      <span className="text-[10px] font-bold text-emerald-800 block">
                        Record Netto
                      </span>
                      <span className="font-mono font-extrabold tabular-nums text-emerald-900 block mt-0.5">
                        {m.bestNetCost !== null ? formatSmartUnitEuro(m.bestNetCost) : '—'}
                      </span>
                      <span className="text-[10px] text-stone-500 truncate block">
                        {m.bestSupplier || 'Nessun lotto'}
                      </span>
                    </div>

                    <div className="p-2 rounded-xl bg-stone-50 border border-stone-200/80 min-w-0">
                      <span className="text-[10px] font-bold text-stone-500 block">
                        Ultimo Costo
                      </span>
                      {isEditing ? (
                        <SmartNumberInput
                          allowDecimals={true}
                          min={0.001}
                          defaultValueIfEmpty={0.01}
                          value={editCost}
                          onChange={(val) => setEditCost(Number(val))}
                          className="w-full mt-0.5 px-1.5 py-1 text-right text-xs font-mono font-bold text-stone-900 border border-stone-300 rounded bg-white"
                        />
                      ) : (
                        <>
                          <span className="font-mono font-bold tabular-nums text-stone-900 block mt-0.5">
                            {formatSmartUnitEuro(m.latestCostNet)}
                          </span>
                          <span className="text-[10px] text-stone-500 font-mono tabular-nums block truncate">
                            netto {unitSuffix}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="p-2 rounded-xl bg-stone-50 border border-stone-200/80 min-w-0">
                      <span className="text-[10px] font-bold text-stone-500 block">
                        Margine Reale
                      </span>
                      <span
                        className={`font-mono font-extrabold tabular-nums block mt-0.5 ${
                          displayMarginPct < 20
                            ? 'text-rose-700'
                            : displayMarginPct < 35
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {displayProfit >= 0 ? '+' : ''}
                        {formatEuro(displayProfit)}
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-stone-600 block">
                        {formatPercent(displayMarginPct)}
                      </span>
                    </div>
                  </div>

                  {/* Azioni Mobile */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100">
                    {isEditing ? (
                      <div className="flex items-center gap-2 w-full">
                        <button
                          type="button"
                          onClick={cancelEdit}
                          className="flex-1 py-2 rounded-xl bg-stone-100 text-stone-700 text-xs font-bold cursor-pointer"
                        >
                          Annulla
                        </button>
                        <button
                          type="button"
                          onClick={() => saveEdit(product)}
                          className="flex-1 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Salva
                        </button>
                      </div>
                    ) : confirmingDeleteId === product.id ? (
                      <div className="flex items-center gap-2 w-full">
                        <button
                          type="button"
                          onClick={() => setConfirmingDeleteId(null)}
                          className="flex-1 py-2 rounded-xl bg-stone-100 text-stone-700 text-xs font-bold cursor-pointer"
                        >
                          Annulla
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const res = deleteProduct(product.id);
                            setConfirmingDeleteId(null);
                            setCatalogNotice({
                              type: res.success ? 'success' : 'error',
                              text:
                                res.message ||
                                (res.success ? 'Articolo archiviato.' : 'Impossibile eliminare.'),
                            });
                          }}
                          className="flex-1 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Conferma Archivia
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => toggleSimulator(m)}
                          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                            isSimulating
                              ? 'bg-stone-900 text-white'
                              : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300'
                          }`}
                        >
                          <Calculator className="w-3.5 h-3.5" />
                          <span>{isSimulating ? 'Chiudi simulatore' : 'Simula prezzo'}</span>
                        </button>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEdit(product)}
                            className="px-3 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Modifica</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmingDeleteId(product.id)}
                            className="p-2 rounded-xl text-stone-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            aria-label="Archivia articolo"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  {isSimulating && renderSimulatorPanel(m)}
                </div>
              );
            })}

            {filteredMetrics.length === 0 && (
              <div className="bg-white rounded-2xl border border-stone-200 p-8 text-center text-stone-500">
                <Package className="w-10 h-10 text-stone-300 mx-auto mb-2" />
                <p className="font-semibold text-sm text-stone-700">Nessun prodotto trovato</p>
                <p className="text-xs text-stone-400 mt-0.5">
                  Modifica i filtri o clicca su &ldquo;Nuovo Prodotto&rdquo;.
                </p>
              </div>
            )}
          </div>

          {/* VISTA DESKTOP & TABLET: Tabella completa Finanza Prezzi & Margini */}
          <div className="hidden md:block bg-white rounded-2xl border border-stone-200 shadow-2xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-stone-100 bg-stone-50/70 flex items-center justify-between gap-2">
              <h3 className="font-bold text-stone-900 text-sm">
                Listino Prezzi, Costi Storici &amp; Margini Reali ({filteredMetrics.length} articoli)
              </h3>
              <span className="text-xs text-stone-500">
                I prezzi di vendita aggiornati si propagano automaticamente alle spirali
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-stone-200 text-stone-500 font-semibold uppercase text-[11px] bg-stone-50/40">
                    <th className="py-3 px-4">Prodotto</th>
                    <th className="py-3 px-4 text-right">Miglior Costo (Netto)</th>
                    <th className="py-3 px-4 text-right">Ultimo Costo</th>
                    <th className="py-3 px-4 text-right">Prezzo Vendita</th>
                    <th className="py-3 px-4 text-right">Margine Reale</th>
                    <th className="py-3 px-4 text-center">Vendite 30gg</th>
                    <th className="py-3 px-4 text-center">Azioni</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filteredMetrics.map((m) => {
                    const { product } = m;
                    const isEditing = editingProductId === product.id;
                    const isSimulating = simulatingProductId === product.id;
                    const unitSuffix = m.isGrams ? '/kg' : `/${product.unit || 'pz'}`;
                    const displayProfit = isEditing
                      ? editPrice -
                        (m.isGrams && product.coffeeConfig
                          ? editCost * product.coffeeConfig.gramsPerDose
                          : editCost)
                      : m.unitProfit;
                    const displayMarginPct = isEditing
                      ? editPrice > 0
                        ? (displayProfit / editPrice) * 100
                        : 0
                      : m.marginPct;
                    const meta = CATEGORY_META[product.category];

                    return (
                      <React.Fragment key={product.id}>
                        <tr
                          className={`transition-colors ${
                            isSimulating
                              ? 'bg-amber-50/40'
                              : m.isLowMargin
                              ? 'bg-rose-50/25 hover:bg-rose-50/45'
                              : 'hover:bg-stone-50/60'
                          }`}
                        >
                          {/* Prodotto */}
                          <td className="py-3 px-4">
                            {isEditing ? (
                              <input
                                type="text"
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                className="px-2 py-1 text-sm font-semibold border border-stone-300 rounded-lg w-full max-w-xs"
                              />
                            ) : (
                              <div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-stone-900">{product.name}</span>
                                  <span
                                    className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold ${meta.bg} ${meta.color} border ${meta.border}`}
                                  >
                                    {meta.label}
                                  </span>
                                  {(product.category === 'caffe_calde' || product.coffeeConfig) && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-900 border border-amber-200">
                                      <Coffee className="w-2.5 h-2.5 text-amber-700" />
                                      {product.coffeeConfig?.gramsPerDose || 7}g/dose
                                    </span>
                                  )}
                                  {m.isLowMargin && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                                      <AlertTriangle className="w-2.5 h-2.5" />
                                      Margine basso
                                    </span>
                                  )}
                                  {m.isCostUp && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
                                      <TrendingUp className="w-2.5 h-2.5" />
                                      +{m.costRisePct.toFixed(0)}% sul record
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-stone-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                                  <span>
                                    Magazzino:{' '}
                                    <strong className="font-mono text-stone-700">
                                      {m.warehouseStock.toLocaleString()} {product.unit}
                                    </strong>
                                  </span>
                                  {m.activeBatch && (
                                    <span className="text-emerald-700 font-mono">
                                      · Lotto: {m.activeBatch.batchNumber}
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}
                          </td>

                          {/* Miglior Costo Netto */}
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {m.bestNetCost !== null ? (
                              <div>
                                <span className="font-mono font-bold tabular-nums text-emerald-700 block">
                                  {formatSmartUnitEuro(m.bestNetCost)}
                                  <span className="text-[10px] text-stone-400 font-normal">
                                    {unitSuffix}
                                  </span>
                                </span>
                                <span className="text-[11px] text-stone-500 inline-flex items-center gap-1 justify-end">
                                  <Store className="w-3 h-3 text-stone-400" />
                                  <span className="truncate max-w-[110px]">{m.bestSupplier}</span>
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs text-stone-400">—</span>
                            )}
                          </td>

                          {/* Ultimo Costo */}
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {isEditing ? (
                              <div className="inline-flex items-center">
                                <span className="text-xs text-stone-400 mr-1">€</span>
                                <SmartNumberInput
                                  allowDecimals={true}
                                  min={0.001}
                                  defaultValueIfEmpty={0.01}
                                  value={editCost}
                                  onChange={(val) => setEditCost(Number(val))}
                                  className="w-16 px-1.5 py-1 text-right text-xs font-semibold border border-stone-300 rounded"
                                />
                              </div>
                            ) : (
                              <div>
                                <span className="font-mono font-semibold tabular-nums text-stone-800 block">
                                  {formatSmartUnitEuro(m.latestCostNet)}
                                  <span className="text-[10px] text-stone-400 font-normal">
                                    {' '}
                                    netto
                                  </span>
                                </span>
                                <span className="text-[11px] font-mono tabular-nums text-stone-400 block">
                                  {formatSmartUnitEuro(m.latestCostIvato)} ivato
                                </span>
                              </div>
                            )}
                          </td>

                          {/* Prezzo Vendita */}
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {isEditing ? (
                              <div className="inline-flex items-center">
                                <span className="text-xs text-stone-400 mr-1">€</span>
                                <SmartNumberInput
                                  allowDecimals={true}
                                  min={0.1}
                                  defaultValueIfEmpty={0.1}
                                  value={editPrice}
                                  onChange={(val) => setEditPrice(Number(val))}
                                  className="w-16 px-1.5 py-1 text-right text-xs font-bold text-stone-900 border border-emerald-400 rounded focus:ring-1 focus:ring-emerald-500"
                                />
                              </div>
                            ) : (
                              <span className="font-mono font-extrabold tabular-nums text-stone-900 text-sm">
                                {formatEuro(product.defaultPrice)}
                              </span>
                            )}
                          </td>

                          {/* Margine Reale (€ e %) */}
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <span
                              className={`font-mono font-extrabold tabular-nums block ${
                                displayMarginPct < 20
                                  ? 'text-rose-700'
                                  : displayMarginPct < 35
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {displayProfit >= 0 ? '+' : ''}
                              {formatEuro(displayProfit)}
                            </span>
                            <span
                              className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[11px] font-mono font-bold tabular-nums ${
                                displayMarginPct < 20
                                  ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                  : displayMarginPct < 35
                                  ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                  : displayMarginPct >= 55
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : 'bg-stone-100 text-stone-700'
                              }`}
                            >
                              {formatPercent(displayMarginPct)}
                            </span>
                          </td>

                          {/* Vendite 30gg */}
                          <td className="py-3 px-4 text-center whitespace-nowrap">
                            <span className="font-mono font-bold tabular-nums text-stone-700">
                              {m.soldLast30Days > 0 ? `${m.soldLast30Days} pz` : '—'}
                            </span>
                          </td>

                          {/* Azioni */}
                          <td className="py-3 px-4 text-center whitespace-nowrap">
                            {isEditing ? (
                              <div className="flex items-center justify-center space-x-1.5">
                                <button
                                  type="button"
                                  onClick={() => saveEdit(product)}
                                  className="p-1.5 rounded-md bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                                  title="Salva modifiche"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={cancelEdit}
                                  className="p-1.5 rounded-md bg-stone-200 text-stone-600 hover:bg-stone-300 cursor-pointer"
                                  title="Annulla"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : confirmingDeleteId === product.id ? (
                              <div className="flex items-center justify-center space-x-1">
                                <button
                                  type="button"
                                  onClick={() => setConfirmingDeleteId(null)}
                                  className="px-2 py-1 rounded bg-stone-100 hover:bg-stone-200 text-stone-700 text-2xs font-semibold cursor-pointer"
                                >
                                  Annulla
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const res = deleteProduct(product.id);
                                    setConfirmingDeleteId(null);
                                    setCatalogNotice({
                                      type: res.success ? 'success' : 'error',
                                      text:
                                        res.message ||
                                        (res.success
                                          ? 'Articolo archiviato.'
                                          : 'Impossibile eliminare.'),
                                    });
                                  }}
                                  className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-2xs font-bold cursor-pointer"
                                >
                                  Archivia
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center justify-center space-x-1">
                                <button
                                  type="button"
                                  onClick={() => toggleSimulator(m)}
                                  className={`px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                    isSimulating
                                      ? 'bg-stone-900 text-white'
                                      : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300'
                                  }`}
                                  title="Simula un nuovo prezzo di vendita e calcola l'impatto sul guadagno mensile"
                                >
                                  <Calculator className="w-3 h-3" />
                                  <span>Simula</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => startEdit(product)}
                                  className="p-1.5 rounded-md text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
                                  title="Modifica prezzo e costi"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmingDeleteId(product.id)}
                                  className="p-1.5 rounded-md text-stone-300 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                  title="Archivia articolo"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>

                        {/* Riga espandibile Simulatore Prezzo */}
                        {isSimulating && (
                          <tr className="bg-amber-50/30">
                            <td colSpan={7} className="px-4 py-3">
                              {renderSimulatorPanel(m)}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}

                  {filteredMetrics.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-stone-500">
                        <Package className="w-10 h-10 text-stone-300 mx-auto mb-2" />
                        <p className="font-semibold text-sm text-stone-700">
                          Nessun prodotto trovato
                        </p>
                        <p className="text-xs text-stone-400 mt-0.5">
                          Modifica i filtri o clicca su &ldquo;+ Nuovo Prodotto&rdquo; per aggiungere un articolo.
                        </p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Modal: Add New Product */}
      {isAddOpen && (
        <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-stone-200 shadow-2xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 my-auto">
            <div className="px-6 py-4 bg-stone-50 border-b border-stone-200 flex items-center justify-between">
              <h3 className="font-bold text-base text-stone-900">Nuovo Articolo nel Catalogo</h3>
              <button
                type="button"
                onClick={() => setIsAddOpen(false)}
                className="text-stone-400 hover:text-stone-600 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-6 space-y-4 text-sm max-h-[80vh] overflow-y-auto">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">Nome Prodotto</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Es. Coca-Cola 330ml o Baiocchi"
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-stone-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">Categoria Merceologica</label>
                <select
                  value={newCategory}
                  onChange={(e) => {
                    const cat = e.target.value as ProductCategory;
                    setNewCategory(cat);
                    if (cat === 'caffe_calde') {
                      setNewUnit('g');
                      setNewAlertThreshold(500);
                      setNewPrice(1.00);
                      setNewCost(0.08);
                    } else if (newUnit === 'g') {
                      setNewUnit('pz');
                      setNewAlertThreshold(8);
                      setNewPrice(1.20);
                      setNewCost(0.40);
                    }
                  }}
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-stone-900"
                >
                  <option value="caffe_calde">☕ Caffè &amp; Bevande Calde</option>
                  <option value="bevande_fredde">🥤 Bevande Fredde</option>
                  <option value="snack_dolci">🍫 Snack Dolci</option>
                  <option value="snack_salati">🍿 Snack Salati</option>
                  <option value="freschi_healthy">🥪 Freschi &amp; Healthy</option>
                  <option value="utilities">⚡ Utilities &amp; Varie</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">Unità di Misura</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                    placeholder="g, pz, busta, lattine..."
                    className="flex-1 px-3 py-2 border border-stone-300 rounded-lg text-stone-900 text-xs font-semibold"
                    required
                  />
                  {(newUnit === 'g' || newUnit === 'grammi') && (
                    <span className="px-2.5 py-1.5 bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-xs font-bold flex items-center gap-1">
                      <Scale className="w-3.5 h-3.5 text-amber-700" />
                      In Grammi
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {newCategory === 'caffe_calde' ? (
                    [
                      { label: 'g (grammi)', val: 'g' },
                      { label: 'kg', val: 'kg' },
                      { label: 'busta 1kg (1.000g)', val: 'g' },
                      { label: 'busta 500g', val: 'g' },
                      { label: 'pz / cialda', val: 'pz' },
                    ].map((u) => (
                      <button
                        key={u.label}
                        type="button"
                        onClick={() => {
                          setNewUnit(u.val);
                          if (u.label.includes('500g')) setNewPackageGrams(500);
                          if (u.label.includes('1kg') || u.label.includes('1.000g')) setNewPackageGrams(1000);
                        }}
                        className={`px-2 py-0.5 rounded text-3xs font-medium border cursor-pointer ${
                          newUnit === u.val && !u.label.includes('500g')
                            ? 'bg-amber-100 text-amber-900 border-amber-400 font-bold'
                            : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                        }`}
                      >
                        {u.label}
                      </button>
                    ))
                  ) : (
                    ['pz', 'lattine', 'bottiglie', 'snack', 'g'].map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setNewUnit(u)}
                        className={`px-2 py-0.5 rounded text-3xs font-medium border cursor-pointer ${
                          newUnit === u
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300 font-bold'
                            : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                        }`}
                      >
                        {u}
                      </button>
                    ))
                  )}
                </div>
              </div>

              {(newCategory === 'caffe_calde' ||
                newUnit.toLowerCase().includes('g') ||
                newUnit.toLowerCase().includes('gramm')) && (
                <div className="p-3.5 bg-amber-50/80 border border-amber-200 rounded-xl space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                      <Scale className="w-4 h-4 text-amber-700" />
                      Dosaggio &amp; Calcolo Resa Erogazioni
                    </span>
                    <span className="text-3xs font-semibold px-2 py-0.5 bg-amber-200/80 text-amber-900 rounded-md">
                      Formula a Grammi
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-3xs font-bold text-amber-900 mb-1">
                        Grammi a Tazzina / Erogazione (g) *
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="0.5"
                        value={newGramsPerDose}
                        onChange={(e) => setNewGramsPerDose(parseFloat(e.target.value) || 7.0)}
                        className="w-full px-2.5 py-1.5 text-xs font-bold border border-amber-300 rounded-lg text-stone-900 bg-white"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-3xs font-bold text-amber-900 mb-1">
                        Peso Confezione (g)
                      </label>
                      <input
                        type="number"
                        step="50"
                        min="50"
                        value={newPackageGrams}
                        onChange={(e) => setNewPackageGrams(parseInt(e.target.value, 10) || 1000)}
                        className="w-full px-2.5 py-1.5 text-xs font-bold border border-amber-300 rounded-lg text-stone-900 bg-white"
                        required
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">
                    {newUnit === 'g' || newUnit === 'grammi'
                      ? 'Costo Acquisto / g (€ Ivato)'
                      : 'Costo Acquisto (€ Ivato)'}
                  </label>
                  <SmartNumberInput
                    allowDecimals={true}
                    min={0.001}
                    defaultValueIfEmpty={0.01}
                    required
                    value={newCost}
                    onChange={(val) => setNewCost(Number(val))}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg text-stone-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">
                    Prezzo Vendita (€ IVA compresa)
                  </label>
                  <SmartNumberInput
                    allowDecimals={true}
                    min={0.1}
                    defaultValueIfEmpty={0.1}
                    required
                    value={newPrice}
                    onChange={(val) => setNewPrice(Number(val))}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg text-stone-900 font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-amber-900 mb-1">
                  Soglia Allerta Scorta Magazzino ({newUnit || 'Pezzi'})
                </label>
                <input
                  type="number"
                  min="0"
                  value={newAlertThreshold}
                  onChange={(e) => setNewAlertThreshold(parseInt(e.target.value) || 0)}
                  placeholder="Es. 500 per grammi, 8 per pezzi"
                  className="w-full px-3 py-2 border border-amber-300 rounded-lg text-stone-900 font-bold bg-amber-50/50"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">Descrizione / Note</label>
                <input
                  type="text"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Descrizione opzionale ingrediente o formato"
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg text-stone-900"
                />
              </div>

              <div className="pt-4 border-t border-stone-200 flex justify-end space-x-3">
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="px-4 py-2 text-stone-600 hover:text-stone-800 text-sm font-medium cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-stone-900 hover:bg-stone-800 text-white rounded-lg text-sm font-semibold shadow-xs cursor-pointer"
                >
                  Salva nel Catalogo
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
