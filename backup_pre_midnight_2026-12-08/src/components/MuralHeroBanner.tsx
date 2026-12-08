import React, { useMemo } from 'react';
import { Sparkles, Sliders, RotateCcw, ArrowRight, CheckCircle2 } from 'lucide-react';
import { useVending } from '../context/VendingContext';
import { formatEuro } from '../utils/vendingUtils';

export const MuralHeroBanner: React.FC = () => {
  const { machines, restockHistory, restoreSavedBackup, openRestockModal } = useVending();

  // Calcola l'incasso globale
  const totalRevenue = useMemo(() => {
    return restockHistory.reduce((acc, s) => acc + (s.totalRevenue || 0), 0);
  }, [restockHistory]);

  const totalSlots = machines.reduce((acc, m) => acc + (m.slots?.length || 0), 0);
  const totalStock = machines.reduce((acc, m) => acc + (m.slots || []).reduce((sAcc, s) => sAcc + s.currentStock, 0), 0);
  const totalCapacity = machines.reduce((acc, m) => acc + (m.slots || []).reduce((sAcc, s) => sAcc + s.capacity, 0), 0);
  const stockPercent = totalCapacity > 0 ? Math.round((totalStock / totalCapacity) * 100) : 0;

  return (
    <div className="relative mb-6 rounded-2xl border border-stone-800/80 bg-stone-900/50 backdrop-blur-md p-5 text-white shadow-sm">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        {/* Brand & Store Overview */}
        <div className="space-y-2">
          <div className="flex items-center space-x-2.5">
            <h1 className="font-outfit text-lg sm:text-xl font-bold text-white tracking-tight">
              M&amp;S TAKE A BREAK
            </h1>
          </div>

          {/* Machine summary badges */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <div className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-stone-800/60 border border-stone-700/60 text-2xs text-stone-300">
              <span>🥤 Drink:</span>
              <span className="font-semibold text-white">{machines.find(m => m.id === 'mach-01')?.slots?.length || 0} spirali</span>
            </div>
            <div className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-stone-800/60 border border-stone-700/60 text-2xs text-stone-300">
              <span>🍪 Snack:</span>
              <span className="font-semibold text-white">{machines.find(m => m.id === 'mach-02')?.slots?.length || 0} spirali</span>
            </div>
            <div className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-stone-800/60 border border-stone-700/60 text-2xs text-stone-300">
              <span>☕ Caffè:</span>
              <span className="font-semibold text-white">{machines.find(m => m.id === 'mach-03')?.slots?.length || 0} cassetti</span>
            </div>
          </div>
        </div>

        {/* Quick KPI stats */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-3">
          <div className="px-4 py-3 rounded-xl bg-stone-800/50 border border-stone-700/50 min-w-[120px]">
            <span className="text-3xs text-stone-400 block uppercase font-medium tracking-wider">Fatturato Totale</span>
            <span className="text-base font-bold font-mono text-emerald-400 mt-0.5 block">
              {formatEuro(totalRevenue)}
            </span>
          </div>

          <div className="px-4 py-3 rounded-xl bg-stone-800/50 border border-stone-700/50 min-w-[120px]">
            <span className="text-3xs text-stone-400 block uppercase font-medium tracking-wider">Spirali Totali</span>
            <span className="text-base font-bold text-white mt-0.5 block">
              {totalSlots} <span className="text-xs font-normal text-stone-400">attive</span>
            </span>
          </div>

          <div className="px-4 py-3 rounded-xl bg-stone-800/50 border border-stone-700/50 min-w-[120px]">
            <span className="text-3xs text-stone-400 block uppercase font-medium tracking-wider">Scorte Totali</span>
            <span className="text-base font-bold text-amber-400 mt-0.5 block">
              {totalStock} <span className="text-xs font-normal text-stone-400">pezzi</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
