import React, { useMemo, useState } from 'react';
import {
  Search,
  Award,
  TrendingDown,
  TrendingUp,
  Minus,
  ChevronDown,
  ChevronUp,
  Calculator,
  Store,
  Calendar,
  Package,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  X,
  Receipt,
  Filter,
} from 'lucide-react';
import { useVending } from '../context/VendingContext';
import { Product, PurchaseBatch } from '../types';
import { CATEGORY_META, formatEuro, formatPercent } from '../utils/vendingUtils';

type PriceBasis = 'ivato' | 'netto';
type SortOption = 'name' | 'lowest_price' | 'gap_desc' | 'recent';

interface BatchPriceEntry {
  batch: PurchaseBatch;
  unitCostIvato: number;
  unitCostNetto: number;
  displayCostIvato: number; // per unit or per kg (for grams)
  displayCostNetto: number;
  timestamp: number;
}

interface ProductBestPriceSummary {
  product: Product;
  isGrams: boolean;
  unitMultiplier: number; // 1000 for grams (-> €/kg), 1 otherwise
  displayUnitLabel: string; // 'kg' or product.unit
  entries: BatchPriceEntry[]; // sorted cheapest first for active priceBasis
  bestEntry: BatchPriceEntry | null;
  latestEntry: BatchPriceEntry | null;
  worstEntry: BatchPriceEntry | null;
  weightedAvgIvato: number;
  weightedAvgNetto: number;
  totalPurchasedUnits: number;
  suppliers: string[];
  latestVsBestPct: number; // 0 if latest === best, >0 if latest is more expensive
  marginAtBestEur: number | null;
  marginAtBestPct: number | null;
}

function formatUnitPrice(val: number): string {
  if (!Number.isFinite(val)) return '€0,00';
  const rounded2 = Math.round(val * 100) / 100;
  const hasThirdDecimal = Math.abs(val - rounded2) >= 0.0005;
  return new Intl.NumberFormat('it-IT', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: hasThirdDecimal ? 3 : 2,
    maximumFractionDigits: hasThirdDecimal ? 3 : 2,
  }).format(val);
}

function formatShortDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function getBatchCosts(batch: PurchaseBatch): { ivato: number; netto: number } {
  const vatRate = Number(batch.vatRate) || 0;
  const rawNet = Number(batch.unitCostNet) || 0;
  const rawIvato = Number(batch.unitCostWithVat) || 0;

  let ivato = rawIvato;
  let netto = rawNet;

  if (ivato <= 0 && netto > 0) {
    ivato = netto * (1 + vatRate / 100);
  } else if (netto <= 0 && ivato > 0) {
    netto = ivato / (1 + vatRate / 100);
  }

  // Fallback dal totale fattura se unitCost non era popolato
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

export const BestPricesView: React.FC = () => {
  const { products, purchases } = useVending();

  const [priceBasis, setPriceBasis] = useState<PriceBasis>('netto');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedSupplier, setSelectedSupplier] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortOption>('name');
  const [onlyWithPurchases, setOnlyWithPurchases] = useState<boolean>(true);
  const [expandedProducts, setExpandedProducts] = useState<Record<string, boolean>>({});

  // Calcolatore inline "Verifica Offerta"
  const [checkingProductId, setCheckingProductId] = useState<string | null>(null);
  const [offerPriceInput, setOfferPriceInput] = useState<string>('');
  const [offerMode, setOfferMode] = useState<'per_pezzo' | 'per_confezione'>('per_pezzo');
  const [offerUnitsPerPkg, setOfferUnitsPerPkg] = useState<string>('24');
  const [offerInputIsNet, setOfferInputIsNet] = useState<boolean>(true);
  const [offerVatRate, setOfferVatRate] = useState<string>('22');

  // Aggrega storico prezzi per ogni prodotto attivo
  const summaries = useMemo<ProductBestPriceSummary[]>(() => {
    const batchesByProduct = new Map<string, PurchaseBatch[]>();
    purchases.forEach((b) => {
      if (!b.productId) return;
      const list = batchesByProduct.get(b.productId) || [];
      list.push(b);
      batchesByProduct.set(b.productId, list);
    });

    return products
      .filter((p) => !p.archived)
      .map((product) => {
        const rawUnit = (product.unit || 'pz').trim().toLowerCase();
        const isGrams = rawUnit === 'g' || rawUnit === 'grammi';
        const unitMultiplier = isGrams ? 1000 : 1;
        const displayUnitLabel = isGrams ? 'kg' : product.unit || 'pz';

        const productBatches = batchesByProduct.get(product.id) || [];
        const validEntries: BatchPriceEntry[] = [];

        productBatches.forEach((batch) => {
          const { ivato, netto } = getBatchCosts(batch);
          const primary = priceBasis === 'ivato' ? ivato : netto;
          if (!Number.isFinite(primary) || primary <= 0) return;

          const ts = Date.parse(batch.date) || 0;
          validEntries.push({
            batch,
            unitCostIvato: ivato,
            unitCostNetto: netto,
            displayCostIvato: ivato * unitMultiplier,
            displayCostNetto: netto * unitMultiplier,
            timestamp: ts,
          });
        });

        // Ordina dal più economico al più caro (a parità di prezzo, il più recente prima)
        const sortedByPrice = [...validEntries].sort((a, b) => {
          const costA = priceBasis === 'ivato' ? a.displayCostIvato : a.displayCostNetto;
          const costB = priceBasis === 'ivato' ? b.displayCostIvato : b.displayCostNetto;
          if (Math.abs(costA - costB) > 0.00001) return costA - costB;
          return b.timestamp - a.timestamp;
        });

        const sortedByDate = [...validEntries].sort((a, b) => b.timestamp - a.timestamp);

        const bestEntry = sortedByPrice[0] || null;
        const worstEntry = sortedByPrice.length > 0 ? sortedByPrice[sortedByPrice.length - 1] : null;
        const latestEntry = sortedByDate[0] || null;

        let totalUnits = 0;
        let sumIvato = 0;
        let sumNetto = 0;
        const supplierSet = new Set<string>();

        validEntries.forEach((entry) => {
          const units = Math.max(1, Number(entry.batch.totalUnits) || 1);
          totalUnits += units;
          sumIvato += entry.displayCostIvato * units;
          sumNetto += entry.displayCostNetto * units;
          const sup = (entry.batch.supplier || '').trim();
          if (sup) supplierSet.add(sup);
        });

        const weightedAvgIvato = totalUnits > 0 ? sumIvato / totalUnits : 0;
        const weightedAvgNetto = totalUnits > 0 ? sumNetto / totalUnits : 0;

        let latestVsBestPct = 0;
        if (bestEntry && latestEntry) {
          const bestVal = priceBasis === 'ivato' ? bestEntry.displayCostIvato : bestEntry.displayCostNetto;
          const latestVal = priceBasis === 'ivato' ? latestEntry.displayCostIvato : latestEntry.displayCostNetto;
          if (bestVal > 0) {
            latestVsBestPct = ((latestVal - bestVal) / bestVal) * 100;
          }
        }

        // Margine stimato al miglior prezzo rispetto al prezzo di vendita (solo per unità standard o caffè con dosaggio)
        let marginAtBestEur: number | null = null;
        let marginAtBestPct: number | null = null;
        if (bestEntry && product.defaultPrice > 0) {
          if (isGrams && product.coffeeConfig && product.coffeeConfig.gramsPerDose > 0) {
            const costPerCup = bestEntry.unitCostIvato * product.coffeeConfig.gramsPerDose;
            marginAtBestEur = product.defaultPrice - costPerCup;
            marginAtBestPct = (marginAtBestEur / product.defaultPrice) * 100;
          } else if (!isGrams) {
            marginAtBestEur = product.defaultPrice - bestEntry.unitCostIvato;
            marginAtBestPct = (marginAtBestEur / product.defaultPrice) * 100;
          }
        }

        return {
          product,
          isGrams,
          unitMultiplier,
          displayUnitLabel,
          entries: sortedByPrice,
          bestEntry,
          latestEntry,
          worstEntry,
          weightedAvgIvato,
          weightedAvgNetto,
          totalPurchasedUnits: totalUnits,
          suppliers: Array.from(supplierSet).sort((a, b) => a.localeCompare(b, 'it')),
          latestVsBestPct,
          marginAtBestEur,
          marginAtBestPct,
        };
      });
  }, [products, purchases, priceBasis]);

  // Elenco fornitori unici per filtro
  const allSuppliers = useMemo(() => {
    const set = new Set<string>();
    summaries.forEach((s) => s.suppliers.forEach((sup) => set.add(sup)));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'it'));
  }, [summaries]);

  // Statistiche di riepilogo
  const stats = useMemo(() => {
    const withHistory = summaries.filter((s) => s.bestEntry !== null);
    const totalBatchesAnalyzed = withHistory.reduce((acc, s) => acc + s.entries.length, 0);
    const paidMoreRecently = withHistory.filter((s) => s.latestVsBestPct > 1).length;
    return {
      monitoredCount: withHistory.length,
      totalProducts: summaries.length,
      totalBatchesAnalyzed,
      suppliersCount: allSuppliers.length,
      paidMoreRecently,
    };
  }, [summaries, allSuppliers]);

  // Filtra e ordina schede
  const filteredSummaries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = summaries.filter((item) => {
      if (onlyWithPurchases && !item.bestEntry) return false;
      if (selectedCategory !== 'all' && item.product.category !== selectedCategory) return false;
      if (selectedSupplier !== 'all' && !item.suppliers.includes(selectedSupplier)) return false;
      if (q) {
        const catLabel = (CATEGORY_META[item.product.category]?.label || '').toLowerCase();
        const supMatch = item.suppliers.some((s) => s.toLowerCase().includes(q));
        return (
          item.product.name.toLowerCase().includes(q) ||
          catLabel.includes(q) ||
          supMatch
        );
      }
      return true;
    });

    return list.sort((a, b) => {
      if (sortBy === 'lowest_price') {
        const costA = a.bestEntry
          ? priceBasis === 'ivato'
            ? a.bestEntry.displayCostIvato
            : a.bestEntry.displayCostNetto
          : Number.POSITIVE_INFINITY;
        const costB = b.bestEntry
          ? priceBasis === 'ivato'
            ? b.bestEntry.displayCostIvato
            : b.bestEntry.displayCostNetto
          : Number.POSITIVE_INFINITY;
        if (costA !== costB) return costA - costB;
        return a.product.name.localeCompare(b.product.name, 'it');
      }
      if (sortBy === 'gap_desc') {
        if (Math.abs(b.latestVsBestPct - a.latestVsBestPct) > 0.01) {
          return b.latestVsBestPct - a.latestVsBestPct;
        }
        return a.product.name.localeCompare(b.product.name, 'it');
      }
      if (sortBy === 'recent') {
        const tsA = a.latestEntry?.timestamp || 0;
        const tsB = b.latestEntry?.timestamp || 0;
        if (tsA !== tsB) return tsB - tsA;
        return a.product.name.localeCompare(b.product.name, 'it');
      }
      return a.product.name.localeCompare(b.product.name, 'it');
    });
  }, [
    summaries,
    onlyWithPurchases,
    selectedCategory,
    selectedSupplier,
    searchQuery,
    sortBy,
    priceBasis,
  ]);

  const openOfferChecker = (summary: ProductBestPriceSummary) => {
    if (checkingProductId === summary.product.id) {
      setCheckingProductId(null);
      return;
    }
    const refBatch = summary.latestEntry?.batch || summary.bestEntry?.batch;
    setCheckingProductId(summary.product.id);
    setOfferPriceInput('');
    setOfferMode('per_pezzo');
    setOfferUnitsPerPkg(
      String(
        summary.isGrams
          ? summary.product.coffeeConfig?.packageGrams || refBatch?.unitsPerPackage || 1000
          : refBatch?.unitsPerPackage || 24
      )
    );
    setOfferInputIsNet(priceBasis === 'netto');
    setOfferVatRate(String(refBatch?.vatRate ?? 22));
  };

  const toggleExpanded = (productId: string) => {
    setExpandedProducts((prev) => ({ ...prev, [productId]: !prev[productId] }));
  };

  const computeOfferEvaluation = (summary: ProductBestPriceSummary) => {
    const parsedPrice = parseFloat(offerPriceInput.replace(',', '.'));
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) return null;

    const vat = Math.max(0, parseFloat(offerVatRate.replace(',', '.')) || 0);
    const unitsPerPkg = Math.max(1, parseFloat(offerUnitsPerPkg.replace(',', '.')) || 1);

    let unitEntered = parsedPrice;
    if (offerMode === 'per_confezione') {
      if (summary.isGrams) {
        // Prezzo di una busta da `unitsPerPkg` grammi -> convertito in €/kg
        unitEntered = (parsedPrice / unitsPerPkg) * 1000;
      } else {
        unitEntered = parsedPrice / unitsPerPkg;
      }
    }

    const offeredIvato = offerInputIsNet ? unitEntered * (1 + vat / 100) : unitEntered;
    const offeredNetto = offerInputIsNet ? unitEntered : unitEntered / (1 + vat / 100);
    const offeredCompared = priceBasis === 'ivato' ? offeredIvato : offeredNetto;

    const bestVal = summary.bestEntry
      ? priceBasis === 'ivato'
        ? summary.bestEntry.displayCostIvato
        : summary.bestEntry.displayCostNetto
      : 0;
    const avgVal = priceBasis === 'ivato' ? summary.weightedAvgIvato : summary.weightedAvgNetto;

    if (bestVal <= 0) {
      return {
        offeredIvato,
        offeredNetto,
        offeredCompared,
        status: 'no_history' as const,
        diffVsBestEur: 0,
        diffVsBestPct: 0,
        diffVsAvgEur: 0,
        diffVsAvgPct: 0,
        caseSavingsEur: 0,
        refUnitsPerPkg: unitsPerPkg,
        estimatedMarginEur:
          !summary.isGrams && summary.product.defaultPrice > 0
            ? summary.product.defaultPrice - offeredIvato
            : null,
      };
    }

    const diffVsBestEur = offeredCompared - bestVal;
    const diffVsBestPct = (diffVsBestEur / bestVal) * 100;
    const diffVsAvgEur = avgVal > 0 ? offeredCompared - avgVal : diffVsBestEur;
    const diffVsAvgPct = avgVal > 0 ? (diffVsAvgEur / avgVal) * 100 : diffVsBestPct;

    let status: 'record' | 'good' | 'expensive';
    if (diffVsBestEur <= 0.0005) {
      status = 'record';
    } else if (avgVal > bestVal && offeredCompared <= avgVal + 0.0005) {
      status = 'good';
    } else {
      status = 'expensive';
    }

    const refUnitsPerPkg = summary.isGrams
      ? 1
      : Math.max(1, summary.bestEntry?.batch.unitsPerPackage || unitsPerPkg || 1);
    const caseSavingsEur = -diffVsBestEur * refUnitsPerPkg;

    let estimatedMarginEur: number | null = null;
    if (summary.product.defaultPrice > 0) {
      if (summary.isGrams && summary.product.coffeeConfig && summary.product.coffeeConfig.gramsPerDose > 0) {
        const cupCost = (offeredIvato / 1000) * summary.product.coffeeConfig.gramsPerDose;
        estimatedMarginEur = summary.product.defaultPrice - cupCost;
      } else if (!summary.isGrams) {
        estimatedMarginEur = summary.product.defaultPrice - offeredIvato;
      }
    }

    return {
      offeredIvato,
      offeredNetto,
      offeredCompared,
      status,
      diffVsBestEur,
      diffVsBestPct,
      diffVsAvgEur,
      diffVsAvgPct,
      caseSavingsEur,
      refUnitsPerPkg,
      estimatedMarginEur,
    };
  };

  return (
    <div className="space-y-5">
      {/* Intestazione & Riepilogo */}
      <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-6 shadow-2xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5 border border-emerald-200/70">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-stone-900 tracking-tight">
                Migliori Prezzi d&apos;Acquisto (Record Storici)
              </h2>
              <p className="text-xs text-stone-500 mt-0.5 max-w-2xl">
                Mostra automaticamente il prezzo più basso a cui hai mai acquistato ogni singolo prodotto (anche su lotti già esauriti), così capisci subito se un&apos;offerta conviene davvero.
              </p>
            </div>
          </div>

          {/* Switch rapido Senza IVA / IVA Inclusa */}
          <div className="flex items-center gap-2 self-start lg:self-center">
            <span className="text-[11px] font-semibold text-stone-500 whitespace-nowrap">
              Base prezzi:
            </span>
            <div className="inline-flex p-1 rounded-xl bg-stone-100 border border-stone-200">
              <button
                type="button"
                onClick={() => setPriceBasis('netto')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  priceBasis === 'netto'
                    ? 'bg-stone-900 text-white shadow-2xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Senza IVA (Netto)
              </button>
              <button
                type="button"
                onClick={() => setPriceBasis('ivato')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  priceBasis === 'ivato'
                    ? 'bg-stone-900 text-white shadow-2xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                IVA Inclusa
              </button>
            </div>
          </div>
        </div>

        {/* KPI Compatti */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-4 pt-4 border-t border-stone-100">
          <div className="p-2.5 sm:p-3 bg-stone-50 rounded-xl border border-stone-200/70">
            <span className="text-[11px] font-bold text-stone-500 uppercase tracking-wide block">
              Prodotti con Storico
            </span>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className="text-xl font-extrabold font-mono tabular-nums text-stone-900">
                {stats.monitoredCount}
              </span>
              <span className="text-xs text-stone-500">su {stats.totalProducts}</span>
            </div>
          </div>

          <div className="p-2.5 sm:p-3 bg-stone-50 rounded-xl border border-stone-200/70">
            <span className="text-[11px] font-bold text-stone-500 uppercase tracking-wide block">
              Acquisti Analizzati
            </span>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className="text-xl font-extrabold font-mono tabular-nums text-emerald-700">
                {stats.totalBatchesAnalyzed}
              </span>
              <span className="text-xs text-stone-500">lotti</span>
            </div>
          </div>

          <div className="p-2.5 sm:p-3 bg-stone-50 rounded-xl border border-stone-200/70">
            <span className="text-[11px] font-bold text-stone-500 uppercase tracking-wide block">
              Fornitori Confrontati
            </span>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className="text-xl font-extrabold font-mono tabular-nums text-stone-900">
                {stats.suppliersCount}
              </span>
              <span className="text-xs text-stone-500">fornitori</span>
            </div>
          </div>

          <div className="p-2.5 sm:p-3 bg-stone-50 rounded-xl border border-stone-200/70">
            <span className="text-[11px] font-bold text-stone-500 uppercase tracking-wide block">
              Ultimo &gt; Record
            </span>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span
                className={`text-xl font-extrabold font-mono tabular-nums ${
                  stats.paidMoreRecently > 0 ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {stats.paidMoreRecently}
              </span>
              <span className="text-xs text-stone-500">rincari</span>
            </div>
          </div>
        </div>
      </div>

      {/* Barra Ricerca & Filtri */}
      <div className="bg-white rounded-2xl border border-stone-200 p-3.5 sm:p-4 shadow-2xs space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5">
          {/* Ricerca fulminea */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cerca prodotto o fornitore (es. Coca, Estathe, Metro)..."
              className="w-full pl-9 pr-8 py-2.5 text-sm bg-stone-50 border border-stone-200 rounded-xl text-stone-900 focus:bg-white focus:outline-none focus:border-stone-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 p-1 cursor-pointer"
                aria-label="Cancella ricerca"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Filtri a tendina */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="px-3 py-2 text-xs sm:text-sm bg-stone-50 border border-stone-200 rounded-xl text-stone-700 focus:bg-white focus:outline-none"
            >
              <option value="all">Tutte le categorie</option>
              <option value="bevande_fredde">🥤 Bevande Fredde</option>
              <option value="snack_dolci">🍫 Snack Dolci</option>
              <option value="snack_salati">🍿 Snack Salati</option>
              <option value="caffe_calde">☕ Caffè &amp; Calde</option>
              <option value="freschi_healthy">🥪 Freschi &amp; Alimenti</option>
              <option value="utilities">⚡ Utilities &amp; Varie</option>
            </select>

            <select
              value={selectedSupplier}
              onChange={(e) => setSelectedSupplier(e.target.value)}
              className="px-3 py-2 text-xs sm:text-sm bg-stone-50 border border-stone-200 rounded-xl text-stone-700 focus:bg-white focus:outline-none"
            >
              <option value="all">Tutti i fornitori ({allSuppliers.length})</option>
              {allSuppliers.map((sup) => (
                <option key={sup} value={sup}>
                  {sup}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="px-3 py-2 text-xs sm:text-sm bg-stone-50 border border-stone-200 rounded-xl text-stone-700 focus:bg-white focus:outline-none"
            >
              <option value="name">Ordina: Nome A-Z</option>
              <option value="lowest_price">Ordina: Prezzo più basso</option>
              <option value="gap_desc">Ordina: Maggior rincaro recente</option>
              <option value="recent">Ordina: Acquisto più recente</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyWithPurchases}
              onChange={(e) => setOnlyWithPurchases(e.target.checked)}
              className="rounded border-stone-300 text-stone-900 focus:ring-stone-900"
            />
            <span>Mostra solo prodotti con almeno un acquisto registrato</span>
          </label>

          <span className="text-xs text-stone-500 font-medium tabular-nums">
            Mostrati <strong className="text-stone-800">{filteredSummaries.length}</strong> articoli
          </span>
        </div>
      </div>

      {/* Lista Prodotti con Miglior Prezzo */}
      {filteredSummaries.length === 0 ? (
        <div className="bg-white rounded-2xl border border-stone-200 p-10 text-center shadow-2xs">
          <Filter className="w-10 h-10 text-stone-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-stone-900">
            Nessun prodotto trovato
          </h3>
          <p className="text-xs text-stone-500 mt-1 max-w-md mx-auto">
            {stats.monitoredCount === 0
              ? 'Non ci sono ancora acquisti o fatture registrate con un prezzo unitario valido. Appena inserisci un lotto o una fattura, qui apparirà automaticamente il prezzo minimo per ogni articolo.'
              : 'Prova a modificare la ricerca o i filtri selezionati.'}
          </p>
          {onlyWithPurchases && stats.totalProducts > stats.monitoredCount && (
            <button
              type="button"
              onClick={() => setOnlyWithPurchases(false)}
              className="mt-4 px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer transition-colors"
            >
              Mostra anche prodotti senza acquisti
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredSummaries.map((summary) => {
            const { product, bestEntry, latestEntry, entries } = summary;
            const isExpanded = !!expandedProducts[product.id];
            const isChecking = checkingProductId === product.id;
            const evaluation = isChecking ? computeOfferEvaluation(summary) : null;

            const bestPrimary = bestEntry
              ? priceBasis === 'ivato'
                ? bestEntry.displayCostIvato
                : bestEntry.displayCostNetto
              : 0;
            const bestSecondary = bestEntry
              ? priceBasis === 'ivato'
                ? bestEntry.displayCostNetto
                : bestEntry.displayCostIvato
              : 0;

            const latestPrimary = latestEntry
              ? priceBasis === 'ivato'
                ? latestEntry.displayCostIvato
                : latestEntry.displayCostNetto
              : 0;
            const avgPrimary =
              priceBasis === 'ivato' ? summary.weightedAvgIvato : summary.weightedAvgNetto;

            const latestIsBest =
              bestEntry && latestEntry && Math.abs(summary.latestVsBestPct) < 0.2;

            return (
              <div
                key={product.id}
                className="bg-white rounded-2xl border border-stone-200 shadow-2xs overflow-hidden flex flex-col justify-between"
              >
                <div className="p-4 sm:p-5 space-y-3.5">
                  {/* Intestazione prodotto */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-stone-100 text-stone-700 border border-stone-200 uppercase tracking-wide">
                          {CATEGORY_META[product.category]?.label || product.category}
                        </span>
                        <span className="text-[11px] text-stone-500 font-medium">
                          {summary.isGrams
                            ? 'Confronto al kg'
                            : `Unità: ${product.unit || 'pz'}`}
                        </span>
                        {product.defaultPrice > 0 && (
                          <span className="text-[11px] text-stone-500 font-mono tabular-nums">
                            · Vendita: {formatEuro(product.defaultPrice)}
                          </span>
                        )}
                      </div>
                      <h3 className="font-bold text-stone-900 text-base sm:text-lg leading-snug break-words">
                        {product.name}
                      </h3>
                    </div>

                    {bestEntry && (
                      <button
                        type="button"
                        onClick={() => openOfferChecker(summary)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold shrink-0 transition-colors cursor-pointer ${
                          isChecking
                            ? 'bg-stone-900 text-white'
                            : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300'
                        }`}
                      >
                        <Calculator className="w-3.5 h-3.5 shrink-0" />
                        <span>{isChecking ? 'Chiudi' : 'Confronta'}</span>
                      </button>
                    )}
                  </div>

                  {/* Blocco Principale: PREZZO PIÙ BASSO STORICO */}
                  {bestEntry ? (
                    <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/90">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                            <Award className="w-3.5 h-3.5 text-emerald-600" />
                            Miglior Prezzo Pagato ({priceBasis === 'ivato' ? 'Ivato' : 'Netto'})
                          </span>
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
                            <span className="text-2xl sm:text-3xl font-black font-mono tabular-nums text-emerald-800 tracking-tight">
                              {formatUnitPrice(bestPrimary)}
                            </span>
                            <span className="text-xs font-semibold text-emerald-700">
                              / {summary.displayUnitLabel}
                            </span>
                            <span className="text-xs font-mono tabular-nums text-stone-600">
                              ({priceBasis === 'ivato' ? 'netto' : 'ivato'}{' '}
                              {formatUnitPrice(bestSecondary)})
                            </span>
                          </div>
                        </div>

                        {bestEntry.batch.unitsPerPackage > 1 && !summary.isGrams && (
                          <div className="text-left sm:text-right bg-white/80 px-2.5 py-1.5 rounded-lg border border-emerald-200/70">
                            <span className="text-[10px] font-bold text-stone-500 uppercase block">
                              Conf. da {bestEntry.batch.unitsPerPackage} {product.unit}
                            </span>
                            <span className="text-xs font-extrabold font-mono tabular-nums text-stone-900">
                              {formatEuro(bestPrimary * bestEntry.batch.unitsPerPackage)}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Dettagli fornitore, data e fattura del record */}
                      <div className="mt-2.5 pt-2.5 border-t border-emerald-200/60 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-700">
                        <span className="inline-flex items-center gap-1 font-bold text-stone-900">
                          <Store className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          <span>{bestEntry.batch.supplier?.trim() || 'Fornitore non indicato'}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-stone-600 font-mono tabular-nums">
                          <Calendar className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                          <span>{formatShortDate(bestEntry.batch.date)}</span>
                        </span>
                        {bestEntry.batch.invoiceRef && (
                          <span className="inline-flex items-center gap-1 text-stone-500">
                            <Receipt className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                            <span>{bestEntry.batch.invoiceRef}</span>
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-stone-500 font-mono tabular-nums">
                          <Package className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                          <span>
                            {bestEntry.batch.totalUnits} {product.unit} · IVA {bestEntry.batch.vatRate}%
                          </span>
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-stone-50 border border-dashed border-stone-300 text-xs text-stone-500">
                      Nessun acquisto fornitore registrato per questo prodotto. Costo attuale in anagrafica:{' '}
                      <strong className="font-mono text-stone-800">
                        {formatUnitPrice(product.unitCost * summary.unitMultiplier)} /{' '}
                        {summary.displayUnitLabel}
                      </strong>
                    </div>
                  )}

                  {/* Striscia Confronto: Ultimo Acquisto · Media Ponderata · Margine al Record */}
                  {bestEntry && latestEntry && (
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-200/80 min-w-0">
                        <span className="text-[10px] font-bold text-stone-500 uppercase block">
                          Ultimo Acquisto
                        </span>
                        <span className="font-mono font-bold tabular-nums text-stone-900 text-sm block mt-0.5">
                          {formatUnitPrice(latestPrimary)}
                        </span>
                        <span
                          className={`inline-flex items-center gap-0.5 text-[11px] font-bold mt-0.5 ${
                            latestIsBest ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {latestIsBest ? (
                            <>
                              <Minus className="w-3 h-3" />
                              <span>Al record</span>
                            </>
                          ) : (
                            <>
                              <TrendingUp className="w-3 h-3" />
                              <span>+{summary.latestVsBestPct.toFixed(1)}%</span>
                            </>
                          )}
                        </span>
                      </div>

                      <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-200/80 min-w-0">
                        <span className="text-[10px] font-bold text-stone-500 uppercase block">
                          Media Ponderata
                        </span>
                        <span className="font-mono font-bold tabular-nums text-stone-900 text-sm block mt-0.5">
                          {formatUnitPrice(avgPrimary)}
                        </span>
                        <span className="text-[11px] text-stone-500 block mt-0.5 truncate">
                          su {entries.length} {entries.length === 1 ? 'acquisto' : 'acquisti'}
                        </span>
                      </div>

                      <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-200/80 min-w-0">
                        <span className="text-[10px] font-bold text-stone-500 uppercase block">
                          Margine al Record
                        </span>
                        {summary.marginAtBestEur !== null && summary.marginAtBestPct !== null ? (
                          <>
                            <span className="font-mono font-bold tabular-nums text-emerald-700 text-sm block mt-0.5">
                              {formatEuro(summary.marginAtBestEur)}
                            </span>
                            <span className="text-[11px] text-stone-500 font-mono tabular-nums block mt-0.5">
                              {formatPercent(summary.marginAtBestPct)}
                            </span>
                          </>
                        ) : (
                          <span className="text-xs text-stone-400 block mt-1">—</span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Calcolatore Inline "Verifica Offerta" */}
                  {isChecking && bestEntry && (
                    <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-300 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-stone-900 flex items-center gap-1.5">
                          <Calculator className="w-4 h-4 text-amber-700" />
                          Verifica se il prezzo che vedi conviene
                        </span>
                        <button
                          type="button"
                          onClick={() => setCheckingProductId(null)}
                          className="text-stone-400 hover:text-stone-700 p-1 cursor-pointer"
                          aria-label="Chiudi verifica offerta"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Toggle modalità prezzo: pezzo vs confezione + IVA */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="flex rounded-lg bg-white border border-stone-200 p-0.5">
                          <button
                            type="button"
                            onClick={() => setOfferMode('per_pezzo')}
                            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                              offerMode === 'per_pezzo'
                                ? 'bg-stone-900 text-white'
                                : 'text-stone-600 hover:text-stone-900'
                            }`}
                          >
                            {summary.isGrams ? 'Prezzo al kg' : 'Prezzo singolo'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setOfferMode('per_confezione')}
                            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                              offerMode === 'per_confezione'
                                ? 'bg-stone-900 text-white'
                                : 'text-stone-600 hover:text-stone-900'
                            }`}
                          >
                            {summary.isGrams ? 'A busta (g)' : 'A confezione'}
                          </button>
                        </div>

                        <div className="flex rounded-lg bg-white border border-stone-200 p-0.5">
                          <button
                            type="button"
                            onClick={() => setOfferInputIsNet(true)}
                            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                              offerInputIsNet
                                ? 'bg-stone-900 text-white'
                                : 'text-stone-600 hover:text-stone-900'
                            }`}
                          >
                            Senza IVA
                          </button>
                          <button
                            type="button"
                            onClick={() => setOfferInputIsNet(false)}
                            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                              !offerInputIsNet
                                ? 'bg-stone-900 text-white'
                                : 'text-stone-600 hover:text-stone-900'
                            }`}
                          >
                            IVA inclusa
                          </button>
                        </div>
                      </div>

                      {/* Campi numerici */}
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        <div className={offerMode === 'per_pezzo' ? 'col-span-1 sm:col-span-2' : ''}>
                          <label className="block text-[11px] font-bold text-stone-700 mb-1">
                            {offerMode === 'per_confezione'
                              ? summary.isGrams
                                ? 'Prezzo busta (€)'
                                : 'Prezzo confezione (€)'
                              : summary.isGrams
                              ? 'Prezzo visto (€/kg)'
                              : 'Prezzo visto (€/pz)'}
                          </label>
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            value={offerPriceInput}
                            onChange={(e) => setOfferPriceInput(e.target.value)}
                            placeholder={offerMode === 'per_confezione' ? 'Es. 10.50' : 'Es. 0.45'}
                            autoFocus
                            className="w-full px-3 py-2 text-sm font-mono font-bold bg-white border border-stone-300 rounded-lg text-stone-900 focus:outline-none focus:border-stone-900"
                          />
                        </div>

                        {offerMode === 'per_confezione' && (
                          <div>
                            <label className="block text-[11px] font-bold text-stone-700 mb-1">
                              {summary.isGrams ? 'Grammi busta' : 'Pezzi conf.'}
                            </label>
                            <input
                              type="number"
                              inputMode="numeric"
                              min="1"
                              value={offerUnitsPerPkg}
                              onChange={(e) => setOfferUnitsPerPkg(e.target.value)}
                              className="w-full px-3 py-2 text-sm font-mono font-bold bg-white border border-stone-300 rounded-lg text-stone-900 focus:outline-none focus:border-stone-900"
                            />
                          </div>
                        )}

                        <div>
                          <label className="block text-[11px] font-bold text-stone-700 mb-1">
                            IVA %
                          </label>
                          <select
                            value={offerVatRate}
                            onChange={(e) => setOfferVatRate(e.target.value)}
                            className="w-full px-2.5 py-2 text-sm font-mono font-bold bg-white border border-stone-300 rounded-lg text-stone-900 focus:outline-none"
                          >
                            <option value="22">22%</option>
                            <option value="10">10%</option>
                            <option value="4">4%</option>
                            <option value="0">0%</option>
                          </select>
                        </div>
                      </div>

                      {/* Risultato Semaforo */}
                      {evaluation && (
                        <div
                          className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                            evaluation.status === 'record'
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                              : evaluation.status === 'good'
                              ? 'bg-amber-50 border-amber-300 text-amber-950'
                              : 'bg-rose-50 border-rose-300 text-rose-950'
                          }`}
                        >
                          <div className="flex items-start gap-2">
                            {evaluation.status === 'record' ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                            ) : evaluation.status === 'good' ? (
                              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            ) : (
                              <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="font-extrabold text-sm leading-snug">
                                {evaluation.status === 'record'
                                  ? evaluation.diffVsBestEur < -0.0005
                                    ? `Conviene! Nuovo record: risparmi ${formatUnitPrice(Math.abs(evaluation.diffVsBestEur))}/${summary.displayUnitLabel} (${Math.abs(evaluation.diffVsBestPct).toFixed(1)}%)`
                                    : 'Ottimo! È uguale al tuo miglior prezzo storico'
                                  : evaluation.status === 'good'
                                  ? `Buon prezzo: sotto la tua media, ma +${formatUnitPrice(evaluation.diffVsBestEur)}/${summary.displayUnitLabel} (+${evaluation.diffVsBestPct.toFixed(1)}%) sul record`
                                  : `Non conviene: +${formatUnitPrice(evaluation.diffVsBestEur)}/${summary.displayUnitLabel} (+${evaluation.diffVsBestPct.toFixed(1)}%) rispetto al tuo record`}
                              </p>
                              <p className="text-[11px] opacity-85 mt-1 font-mono tabular-nums">
                                Prezzo calcolato:{' '}
                                {priceBasis === 'netto' ? (
                                  <>
                                    <strong>{formatUnitPrice(evaluation.offeredNetto)}</strong> netto ·{' '}
                                    {formatUnitPrice(evaluation.offeredIvato)} ivato / {summary.displayUnitLabel}
                                  </>
                                ) : (
                                  <>
                                    <strong>{formatUnitPrice(evaluation.offeredIvato)}</strong> ivato ·{' '}
                                    {formatUnitPrice(evaluation.offeredNetto)} netto / {summary.displayUnitLabel}
                                  </>
                                )}
                              </p>
                              {evaluation.status === 'record' &&
                                evaluation.caseSavingsEur > 0.01 &&
                                evaluation.refUnitsPerPkg > 1 && (
                                  <p className="text-[11px] font-semibold text-emerald-800 mt-0.5">
                                    Risparmio stimato su 1 confezione da {evaluation.refUnitsPerPkg}:{' '}
                                    <span className="font-mono">{formatEuro(evaluation.caseSavingsEur)}</span>
                                  </p>
                                )}
                              {evaluation.status === 'expensive' && (
                                <p className="text-[11px] font-semibold text-rose-800 mt-0.5">
                                  Il tuo record è {formatUnitPrice(bestPrimary)} da{' '}
                                  {bestEntry.batch.supplier?.trim() || 'fornitore precedente'} (
                                  {formatShortDate(bestEntry.batch.date)}).
                                </p>
                              )}
                              {evaluation.estimatedMarginEur !== null && (
                                <p className="text-[11px] opacity-85 mt-0.5 font-mono tabular-nums">
                                  Margine stimato a questo prezzo: {formatEuro(evaluation.estimatedMarginEur)} (vendita{' '}
                                  {formatEuro(product.defaultPrice)})
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Footer espandibile: Classifica completa acquisti dal più basso al più alto */}
                {entries.length > 0 && (
                  <div className="border-t border-stone-100 bg-stone-50/80">
                    <button
                      type="button"
                      onClick={() => toggleExpanded(product.id)}
                      className="w-full px-4 sm:px-5 py-2.5 flex items-center justify-between text-xs font-semibold text-stone-600 hover:text-stone-900 hover:bg-stone-100/70 transition-colors cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <TrendingDown className="w-3.5 h-3.5 text-emerald-600" />
                        <span>
                          {isExpanded ? 'Nascondi' : 'Vedi'} classifica acquisti ({entries.length}{' '}
                          {entries.length === 1 ? 'fornitura' : 'forniture'})
                        </span>
                      </span>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-stone-400" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-stone-400" />
                      )}
                    </button>

                    {isExpanded && (
                      <div className="px-4 sm:px-5 pb-3.5 pt-1 space-y-1.5">
                        {entries.map((entry, idx) => {
                          const rowPrimary =
                            priceBasis === 'ivato'
                              ? entry.displayCostIvato
                              : entry.displayCostNetto;
                          const rowSecondary =
                            priceBasis === 'ivato'
                              ? entry.displayCostNetto
                              : entry.displayCostIvato;
                          const isRecord = idx === 0;
                          const isLatest = latestEntry?.batch.id === entry.batch.id;
                          const deltaPct =
                            bestPrimary > 0 ? ((rowPrimary - bestPrimary) / bestPrimary) * 100 : 0;

                          return (
                            <div
                              key={entry.batch.id}
                              className={`p-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                                isRecord
                                  ? 'bg-emerald-50/70 border-emerald-200'
                                  : 'bg-white border-stone-200/80'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                                      isRecord
                                        ? 'bg-emerald-700 text-white'
                                        : 'bg-stone-100 text-stone-600'
                                    }`}
                                  >
                                    #{idx + 1}
                                  </span>
                                  <span className="font-bold text-stone-900 truncate">
                                    {entry.batch.supplier?.trim() || 'Fornitore N/D'}
                                  </span>
                                  {isRecord && (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                                      Record
                                    </span>
                                  )}
                                  {isLatest && (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-stone-800 text-white">
                                      Ultimo
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-stone-500 mt-0.5 flex flex-wrap items-center gap-x-2 font-mono tabular-nums">
                                  <span>{formatShortDate(entry.batch.date)}</span>
                                  <span>·</span>
                                  <span>
                                    {entry.batch.packageCount}x{entry.batch.unitsPerPackage} ({entry.batch.totalUnits}{' '}
                                    {product.unit})
                                  </span>
                                  {entry.batch.invoiceRef && (
                                    <>
                                      <span>·</span>
                                      <span className="font-sans">{entry.batch.invoiceRef}</span>
                                    </>
                                  )}
                                </div>
                              </div>

                              <div className="text-right shrink-0">
                                <span
                                  className={`font-mono font-extrabold tabular-nums text-sm block ${
                                    isRecord ? 'text-emerald-800' : 'text-stone-900'
                                  }`}
                                >
                                  {formatUnitPrice(rowPrimary)}
                                  <span className="text-[11px] font-normal text-stone-500">
                                    /{summary.displayUnitLabel}
                                  </span>
                                </span>
                                <span className="text-[10px] font-mono tabular-nums text-stone-500 block">
                                  {priceBasis === 'ivato' ? 'netto' : 'ivato'} {formatUnitPrice(rowSecondary)}
                                  {!isRecord && deltaPct > 0.1 && (
                                    <span className="text-rose-600 font-bold ml-1">
                                      (+{deltaPct.toFixed(1)}%)
                                    </span>
                                  )}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
