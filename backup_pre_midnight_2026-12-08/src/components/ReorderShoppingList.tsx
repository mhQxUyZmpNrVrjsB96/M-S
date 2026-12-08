import React, { useMemo, useState } from 'react';
import {
  ShoppingBag,
  Copy,
  Check,
  Plus,
  Minus,
  AlertTriangle,
  Package,
  Store,
  Search,
  RefreshCw,
} from 'lucide-react';
import { useVending } from '../context/VendingContext';
import { formatEuro, CATEGORY_META } from '../utils/vendingUtils';

interface ReorderSuggestion {
  productId: string;
  productName: string;
  category: string;
  unit: string;
  supplier: string;
  warehouseStock: number;
  machineStock: number;
  alertThreshold: number;
  soldLast30Days: number;
  unitsPerPackage: number;
  unitCostWithVat: number;
  suggestedPackages: number;
  suggestedUnits: number;
  urgency: 'critical' | 'low' | 'velocity';
}

export const ReorderShoppingList: React.FC = () => {
  const { products, machines, purchases, restockHistory } = useVending();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSupplier, setSelectedSupplier] = useState<string>('all');
  const [showAllProducts, setShowAllProducts] = useState(false);
  const [customPackages, setCustomPackages] = useState<Record<string, number>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Scorte attualmente nei distributori per prodotto
  const machineStockByProduct = useMemo(() => {
    const map: Record<string, number> = {};
    machines.forEach(m => {
      (m.slots || []).forEach(slot => {
        map[slot.productId] = (map[slot.productId] || 0) + (slot.currentStock || 0);
      });
    });
    return map;
  }, [machines]);

  // Vendite negli ultimi 30 giorni per prodotto
  const salesLast30DaysByProduct = useMemo(() => {
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const map: Record<string, number> = {};
    restockHistory.forEach(session => {
      const ts = Date.parse(session.timestamp);
      if (!Number.isFinite(ts) || ts < cutoff) return;
      (session.items || []).forEach(item => {
        map[item.productId] = (map[item.productId] || 0) + (item.unitsSold || 0);
      });
    });
    return map;
  }, [restockHistory]);

  // Ultimo lotto per prodotto (per fornitore, pezzi per confezione e costo)
  const latestBatchByProduct = useMemo(() => {
    const map: Record<string, (typeof purchases)[number]> = {};
    const sorted = [...purchases].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
    sorted.forEach(batch => {
      if (!map[batch.productId]) {
        map[batch.productId] = batch;
      }
    });
    return map;
  }, [purchases]);

  // Calcola suggerimenti di riordino
  const suggestions = useMemo<ReorderSuggestion[]>(() => {
    const list: ReorderSuggestion[] = [];

    products
      .filter(p => !p.archived)
      .forEach(product => {
        const warehouseStock = product.warehouseStock || 0;
        const machineStock = machineStockByProduct[product.id] || 0;
        const alertThreshold = product.warehouseAlertThreshold ?? 8;
        const soldLast30Days = salesLast30DaysByProduct[product.id] || 0;
        const lastBatch = latestBatchByProduct[product.id];
        const isGrams = product.unit === 'g' || product.unit === 'grammi';

        const unitsPerPackage = Math.max(
          1,
          lastBatch?.unitsPerPackage ||
            (isGrams ? product.coffeeConfig?.packageGrams || 1000 : 12)
        );
        const supplier = (lastBatch?.supplier || '').trim() || 'Fornitore da assegnare';
        const unitCostWithVat = lastBatch?.unitCostWithVat ?? product.unitCost ?? 0;

        // Copertura target: almeno 2x soglia allerta oppure 2 settimane di vendite stimate
        const twoWeeksDemand = Math.ceil((soldLast30Days / 30) * 14);
        const targetStock = Math.max(alertThreshold * 2, twoWeeksDemand, unitsPerPackage);
        const deficit = Math.max(0, targetStock - warehouseStock);

        const isCritical = warehouseStock === 0;
        const isLow = warehouseStock > 0 && warehouseStock <= alertThreshold;
        const isHighVelocityLowCover = soldLast30Days > 0 && warehouseStock < twoWeeksDemand;

        if (!showAllProducts && !isCritical && !isLow && !isHighVelocityLowCover) {
          return;
        }

        const defaultPackages = deficit > 0 ? Math.max(1, Math.ceil(deficit / unitsPerPackage)) : 0;
        const packages =
          customPackages[product.id] !== undefined ? customPackages[product.id] : defaultPackages;

        list.push({
          productId: product.id,
          productName: product.name,
          category: CATEGORY_META[product.category]?.label || product.category,
          unit: product.unit || 'pz',
          supplier,
          warehouseStock,
          machineStock,
          alertThreshold,
          soldLast30Days,
          unitsPerPackage,
          unitCostWithVat,
          suggestedPackages: packages,
          suggestedUnits: packages * unitsPerPackage,
          urgency: isCritical ? 'critical' : isLow ? 'low' : 'velocity',
        });
      });

    // Ordina: prima esauriti, poi sotto scorta, poi fabbisogno vendite
    const priority = { critical: 0, low: 1, velocity: 2 };
    return list.sort((a, b) => {
      if (priority[a.urgency] !== priority[b.urgency]) {
        return priority[a.urgency] - priority[b.urgency];
      }
      return a.productName.localeCompare(b.productName, 'it');
    });
  }, [
    products,
    machineStockByProduct,
    salesLast30DaysByProduct,
    latestBatchByProduct,
    showAllProducts,
    customPackages,
  ]);

  const suppliers = useMemo(() => {
    const set = new Set(suggestions.map(s => s.supplier));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'it'));
  }, [suggestions]);

  const filteredSuggestions = useMemo(() => {
    return suggestions.filter(item => {
      if (selectedSupplier !== 'all' && item.supplier !== selectedSupplier) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          item.productName.toLowerCase().includes(q) ||
          item.supplier.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [suggestions, selectedSupplier, searchQuery]);

  // Raggruppa per fornitore
  const groupedBySupplier = useMemo(() => {
    const map = new Map<string, ReorderSuggestion[]>();
    filteredSuggestions.forEach(item => {
      const group = map.get(item.supplier) || [];
      group.push(item);
      map.set(item.supplier, group);
    });
    return Array.from(map.entries());
  }, [filteredSuggestions]);

  const activeOrderItems = useMemo(
    () => filteredSuggestions.filter(i => i.suggestedPackages > 0),
    [filteredSuggestions]
  );

  const estimatedTotalCost = useMemo(
    () =>
      activeOrderItems.reduce(
        (sum, item) => sum + item.suggestedUnits * item.unitCostWithVat,
        0
      ),
    [activeOrderItems]
  );

  const adjustPackages = (productId: string, currentVal: number, delta: number) => {
    setCustomPackages(prev => ({
      ...prev,
      [productId]: Math.max(0, currentVal + delta),
    }));
  };

  const buildOrderText = (supplierName: string | null, items: ReorderSuggestion[]) => {
    const active = items.filter(i => i.suggestedPackages > 0);
    if (active.length === 0) return '';

    const today = new Date().toLocaleDateString('it-IT', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });

    const lines: string[] = [];
    if (supplierName) {
      lines.push(`Ordine M&S H24 - ${supplierName} (${today})`);
      lines.push('');
      active.forEach(item => {
        const pkgLabel = item.unitsPerPackage > 1
          ? `${item.suggestedPackages} conf. da ${item.unitsPerPackage} ${item.unit} (${item.suggestedUnits} ${item.unit})`
          : `${item.suggestedUnits} ${item.unit}`;
        lines.push(`- ${item.productName}: ${pkgLabel}`);
      });
    } else {
      lines.push(`Lista Riordino M&S H24 (${today})`);
      const bySup = new Map<string, ReorderSuggestion[]>();
      active.forEach(item => {
        const list = bySup.get(item.supplier) || [];
        list.push(item);
        bySup.set(item.supplier, list);
      });
      bySup.forEach((group, sup) => {
        lines.push('');
        lines.push(`[${sup}]`);
        group.forEach(item => {
          const pkgLabel = item.unitsPerPackage > 1
            ? `${item.suggestedPackages} conf. (${item.suggestedUnits} ${item.unit})`
            : `${item.suggestedUnits} ${item.unit}`;
          lines.push(`- ${item.productName}: ${pkgLabel}`);
        });
      });
    }

    return lines.join('\n');
  };

  const handleCopyText = async (key: string, supplierName: string | null, items: ReorderSuggestion[]) => {
    const text = buildOrderText(supplierName, items);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(prev => (prev === key ? null : prev)), 2400);
    } catch {
      // Fallback textarea copy
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(prev => (prev === key ? null : prev)), 2400);
    }
  };

  return (
    <div className="space-y-4">
      {/* Intestazione & Riepilogo Compatto */}
      <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-stone-900 tracking-tight">
              Lista Spesa &amp; Riordino Fornitori
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Calcolata su scorte in magazzino, soglie di allerta e vendite reali degli ultimi 30 giorni.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {Object.keys(customPackages).length > 0 && (
              <button
                type="button"
                onClick={() => setCustomPackages({})}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-700 text-xs font-semibold cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Ripristina stima</span>
              </button>
            )}

            <button
              type="button"
              disabled={activeOrderItems.length === 0}
              onClick={() => handleCopyText('all', null, activeOrderItems)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-stone-200 disabled:text-stone-400 text-white text-xs font-bold cursor-pointer transition-colors"
            >
              {copiedKey === 'all' ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>Lista copiata per WhatsApp</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>Copia tutta la lista ({activeOrderItems.length})</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Statistiche essenziali (1 sola riga, senza card annidate) */}
        <div className="mt-4 pt-4 border-t border-stone-100 grid grid-cols-3 gap-3">
          <div>
            <span className="text-xs text-stone-500 block">Articoli da ordinare</span>
            <span className="text-xl font-bold font-mono tabular-nums text-stone-900">
              {activeOrderItems.length}
            </span>
          </div>
          <div>
            <span className="text-xs text-stone-500 block">Confezioni totali</span>
            <span className="text-xl font-bold font-mono tabular-nums text-stone-900">
              {activeOrderItems.reduce((s, i) => s + i.suggestedPackages, 0)}
            </span>
          </div>
          <div>
            <span className="text-xs text-stone-500 block">Spesa stimata (ivata)</span>
            <span className="text-xl font-bold font-mono tabular-nums text-emerald-700">
              {formatEuro(estimatedTotalCost)}
            </span>
          </div>
        </div>
      </div>

      {/* Filtri */}
      <div className="bg-white rounded-2xl border border-stone-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cerca prodotto o fornitore..."
              className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-stone-50 border border-stone-200 rounded-xl text-stone-900 focus:bg-white focus:outline-none focus:border-stone-400"
            />
          </div>

          <select
            value={selectedSupplier}
            onChange={(e) => setSelectedSupplier(e.target.value)}
            className="px-3 py-2 text-xs sm:text-sm bg-stone-50 border border-stone-200 rounded-xl text-stone-700 focus:bg-white focus:outline-none"
          >
            <option value="all">Tutti i fornitori ({suppliers.length})</option>
            {suppliers.map(sup => (
              <option key={sup} value={sup}>
                {sup}
              </option>
            ))}
          </select>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-600 cursor-pointer select-none px-1">
          <input
            type="checkbox"
            checked={showAllProducts}
            onChange={(e) => setShowAllProducts(e.target.checked)}
            className="rounded border-stone-300 text-stone-900 focus:ring-stone-900"
          />
          <span>Includi anche articoli con scorta regolare</span>
        </label>
      </div>

      {/* Gruppi per Fornitore */}
      {groupedBySupplier.length === 0 ? (
        <div className="bg-white rounded-2xl border border-stone-200 p-10 text-center">
          <ShoppingBag className="w-10 h-10 text-stone-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-stone-900">
            Nessun articolo urgente da ordinare
          </h3>
          <p className="text-xs text-stone-500 mt-1 max-w-md mx-auto">
            Tutte le scorte a magazzino sono sopra la soglia di allerta. Puoi spuntare “Includi anche articoli con scorta regolare” per preparare un ordine preventivo.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {groupedBySupplier.map(([supplier, items]) => {
            const supplierTotal = items.reduce(
              (sum, i) => sum + i.suggestedUnits * i.unitCostWithVat,
              0
            );
            const supplierActiveCount = items.filter(i => i.suggestedPackages > 0).length;

            return (
              <section
                key={supplier}
                className="bg-white rounded-2xl border border-stone-200 overflow-hidden"
              >
                {/* Intestazione Fornitore */}
                <div className="px-4 py-3 bg-stone-50 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Store className="w-4 h-4 text-stone-500 shrink-0" />
                      <h3 className="text-sm font-bold text-stone-900 truncate">{supplier}</h3>
                    </div>
                    <p className="text-xs text-stone-500 mt-0.5 tabular-nums">
                      {supplierActiveCount} articoli in ordine · stima {formatEuro(supplierTotal)}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={supplierActiveCount === 0}
                    onClick={() => handleCopyText(`sup-${supplier}`, supplier, items)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-40 text-stone-800 text-xs font-semibold cursor-pointer transition-colors"
                  >
                    {copiedKey === `sup-${supplier}` ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                        <span className="text-emerald-700">Copiato</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-stone-500" />
                        <span>Copia per WhatsApp</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Righe Articoli */}
                <div className="divide-y divide-stone-100">
                  {items.map(item => (
                    <div
                      key={item.productId}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm text-stone-900 truncate">
                            {item.productName}
                          </span>
                          {item.urgency === 'critical' && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 shrink-0">
                              <AlertTriangle className="w-3 h-3" />
                              Esaurito
                            </span>
                          )}
                          {item.urgency === 'low' && (
                            <span className="text-[11px] font-bold text-amber-700 shrink-0">
                              Sotto scorta
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-stone-500 mt-0.5 tabular-nums">
                          Magazzino: <strong className="text-stone-800">{item.warehouseStock} {item.unit}</strong>
                          {' · '}Distributori: {item.machineStock} {item.unit}
                          {item.soldLast30Days > 0 && (
                            <> · Venduti 30gg: {item.soldLast30Days}</>
                          )}
                        </p>
                      </div>

                      {/* Controllo confezioni da ordinare */}
                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <div className="text-left sm:text-right">
                          <span className="text-xs font-mono font-bold tabular-nums text-stone-900 block">
                            {item.suggestedUnits} {item.unit}
                          </span>
                          <span className="text-[11px] text-stone-500 tabular-nums">
                            {item.unitsPerPackage > 1
                              ? `conf. da ${item.unitsPerPackage} · ${formatEuro(item.suggestedUnits * item.unitCostWithVat)}`
                              : formatEuro(item.suggestedUnits * item.unitCostWithVat)}
                          </span>
                        </div>

                        <div className="grid grid-cols-[36px_48px_36px] items-center bg-stone-50 border border-stone-200 rounded-xl p-1">
                          <button
                            type="button"
                            onClick={() => adjustPackages(item.productId, item.suggestedPackages, -1)}
                            className="h-8 w-full rounded-lg bg-white hover:bg-stone-100 border border-stone-200 flex items-center justify-center text-stone-700 cursor-pointer active:scale-95"
                            aria-label={`Riduci confezioni ${item.productName}`}
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <div className="text-center">
                            <span className="font-mono font-bold text-sm tabular-nums text-stone-900 block leading-none">
                              {item.suggestedPackages}
                            </span>
                            <span className="text-[10px] text-stone-400 block leading-tight">
                              conf
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => adjustPackages(item.productId, item.suggestedPackages, 1)}
                            className="h-8 w-full rounded-lg bg-white hover:bg-stone-100 border border-stone-200 flex items-center justify-center text-stone-700 cursor-pointer active:scale-95"
                            aria-label={`Aumenta confezioni ${item.productName}`}
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
