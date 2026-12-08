import React, { useMemo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useVending } from '../context/VendingContext';
import { formatEuro, getMachineDisplayName } from '../utils/vendingUtils';
import type { NavTab } from './Navbar';

interface MuralHeroBannerProps {
  onNavigate?: (tab: NavTab) => void;
}

export const MuralHeroBanner: React.FC<MuralHeroBannerProps> = ({ onNavigate }) => {
  const { machines, products, restockHistory } = useVending();

  const { totalRevenue, totalProfit, recentRevenues } = useMemo(() => {
    const rev = restockHistory.reduce((acc, s) => acc + (s.totalRevenue || 0), 0);
    const prof = restockHistory.reduce((acc, s) => acc + (s.totalProfit || 0), 0);
    const lastSessions = [...restockHistory]
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
      .slice(-10)
      .map(s => Math.max(0, s.totalRevenue || 0));
    return { totalRevenue: rev, totalProfit: prof, recentRevenues: lastSessions };
  }, [restockHistory]);

  const totalSlots = machines.reduce((acc, m) => acc + (m.slots?.length || 0), 0);
  const totalStock = machines.reduce(
    (acc, m) => acc + (m.slots || []).reduce((sAcc, s) => sAcc + s.currentStock, 0),
    0
  );
  const totalCapacity = machines.reduce(
    (acc, m) => acc + (m.slots || []).reduce((sAcc, s) => sAcc + s.capacity, 0),
    0
  );
  const stockPercent = totalCapacity > 0 ? Math.round((totalStock / totalCapacity) * 100) : 0;

  const drinkMachine = machines.find(m => getMachineDisplayName(m) === 'Drink');
  const snackMachine = machines.find(m => getMachineDisplayName(m) === 'Snack');
  const coffeeMachine = machines.find(m => getMachineDisplayName(m) === 'Caffè');

  const activeProducts = useMemo(() => products.filter(p => !p.archived), [products]);
  const warehouseTotalUnits = useMemo(
    () => activeProducts.reduce((sum, p) => sum + Math.max(0, p.warehouseStock || 0), 0),
    [activeProducts]
  );
  const lowWarehouseCount = useMemo(
    () =>
      activeProducts.filter(p => (p.warehouseStock || 0) <= (p.warehouseAlertThreshold ?? 8)).length,
    [activeProducts]
  );

  // Curva SVG morbida basata sui ricavi recenti
  const sparkPath = useMemo(() => {
    const pts = recentRevenues.length >= 2 ? recentRevenues : [18, 28, 22, 35, 30, 44, 38, 48];
    const max = Math.max(...pts, 1);
    const min = Math.min(...pts, 0);
    const span = Math.max(max - min, 1);
    const w = 220;
    const h = 44;
    const coords = pts.map((v, i) => {
      const x = (i / Math.max(pts.length - 1, 1)) * w;
      const y = h - 6 - ((v - min) / span) * (h - 12);
      return { x, y };
    });
    let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
    for (let i = 1; i < coords.length; i++) {
      const prev = coords[i - 1];
      const curr = coords[i];
      const cx = ((prev.x + curr.x) / 2).toFixed(1);
      d += ` C ${cx} ${prev.y.toFixed(1)}, ${cx} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
    }
    const area = `${d} L ${w} ${h} L 0 ${h} Z`;
    return { line: d, area };
  }, [recentRevenues]);

  const totalDots = 36;
  const filledDots = Math.round((stockPercent / 100) * totalDots);

  const cardBase =
    'midnight-card rounded-2xl p-4 flex flex-col justify-between overflow-hidden relative min-h-[146px] text-left transition-all group hover:border-sky-400/70 hover:-translate-y-0.5 cursor-pointer';

  return (
    <section className="mb-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* Card 1: Fatturato & Utile -> apre Incassi & Guadagni */}
        <button
          type="button"
          onClick={() => onNavigate?.('dashboard')}
          className={cardBase}
          title="Apri Incassi & Guadagni"
        >
          <div className="relative z-10 w-full">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200 tracking-wide">
                M&amp;S TAKE A BREAK · Fatturato
              </span>
              <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-sky-300 transition-colors shrink-0" />
            </div>
            <div className="text-[26px] leading-tight font-black font-mono tabular-nums text-white tracking-tight mt-1.5">
              {formatEuro(totalRevenue)}
            </div>
            <div className="inline-flex items-center text-xs font-mono tabular-nums font-bold text-emerald-300 mt-1.5 px-2 py-0.5 rounded-md bg-emerald-500/18 border border-emerald-400/35">
              Utile +{formatEuro(totalProfit)}
            </div>
          </div>

          <svg
            viewBox="0 0 220 44"
            preserveAspectRatio="none"
            className="w-full h-11 mt-2 -mb-1"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="msRevArea" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#6366f1" stopOpacity="0.52" />
                <stop offset="60%" stopColor="#38bdf8" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.03" />
              </linearGradient>
              <linearGradient id="msRevLine" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#a5b4fc" />
                <stop offset="100%" stopColor="#38bdf8" />
              </linearGradient>
            </defs>
            <path d={sparkPath.area} fill="url(#msRevArea)" />
            <path d={sparkPath.line} fill="none" stroke="url(#msRevLine)" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>

        {/* Card 2: Scorte Totali nei Distributori -> apre Distributori */}
        <button
          type="button"
          onClick={() => onNavigate?.('stock')}
          className={cardBase}
          title="Apri panoramica Distributori"
        >
          <div className="w-full">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200 tracking-wide">
                Scorte Distributori
              </span>
              <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-sky-300 transition-colors shrink-0" />
            </div>
            <div className="flex items-baseline gap-2 mt-1.5">
              <span className="text-[26px] leading-tight font-black font-mono tabular-nums text-white tracking-tight">
                {totalStock}
              </span>
              <span className="text-xs font-semibold text-slate-300">/ {totalCapacity} pz</span>
            </div>
            <div
              className={`inline-flex items-center text-xs font-mono tabular-nums font-bold mt-1.5 px-2 py-0.5 rounded-md border ${
                stockPercent < 40
                  ? 'bg-amber-500/20 border-amber-400/45 text-amber-200'
                  : 'bg-sky-500/18 border-sky-400/35 text-sky-200'
              }`}
            >
              {stockPercent}% riempimento
            </div>
          </div>

          <div className="grid grid-cols-12 gap-1.5 mt-3 pt-1 w-full" aria-hidden="true">
            {Array.from({ length: totalDots }).map((_, i) => (
              <span
                key={i}
                className={`w-1.5 h-1.5 rounded-full transition-colors ${
                  i < filledDots
                    ? i % 3 === 0
                      ? 'bg-sky-300 shadow-[0_0_6px_rgba(56,189,248,0.65)]'
                      : 'bg-indigo-300'
                    : 'bg-slate-700/75'
                }`}
              />
            ))}
          </div>
        </button>

        {/* Card 3: Spirali & Cassetti -> apre Spirali & Cassetti */}
        <button
          type="button"
          onClick={() => onNavigate?.('spirals_monitor')}
          className={cardBase}
          title="Apri gestione Spirali & Cassetti"
        >
          <div className="w-full">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200 tracking-wide">
                Spirali &amp; Cassetti
              </span>
              <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-300 transition-colors shrink-0" />
            </div>
            <div className="flex items-baseline gap-2 mt-1.5">
              <span className="text-[26px] leading-tight font-black font-mono tabular-nums text-white tracking-tight">
                {totalSlots}
              </span>
              <span className="text-xs font-semibold text-slate-300">attive</span>
            </div>
            <div className="text-xs text-slate-200 mt-1.5 font-mono tabular-nums font-semibold flex items-center gap-1.5 flex-wrap">
              <span>Drink {drinkMachine?.slots?.length || 0}</span>
              <span className="text-slate-500">·</span>
              <span>Snack {snackMachine?.slots?.length || 0}</span>
              <span className="text-slate-500">·</span>
              <span>Caffè {coffeeMachine?.slots?.length || 0}</span>
            </div>
          </div>

          <svg
            viewBox="0 0 220 42"
            preserveAspectRatio="none"
            className="w-full h-10 mt-2 -mb-1"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="msMintArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#34d399" stopOpacity="0.50" />
                <stop offset="100%" stopColor="#34d399" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <path
              d="M 0 36 C 35 12, 65 8, 105 22 C 145 36, 175 10, 220 18 L 220 42 L 0 42 Z"
              fill="url(#msMintArea)"
            />
            <path
              d="M 0 36 C 35 12, 65 8, 105 22 C 145 36, 175 10, 220 18"
              fill="none"
              stroke="#6ee7b7"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </svg>
        </button>

        {/* Card 4: Magazzino Centrale -> apre Magazzino & Lista Spesa */}
        <button
          type="button"
          onClick={() => onNavigate?.('warehouse')}
          className={`${cardBase} ${
            lowWarehouseCount > 0 ? 'border-amber-400/45 hover:border-amber-300/80' : ''
          }`}
          title="Apri Magazzino & Lista Spesa"
        >
          <div className="w-full">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200 tracking-wide">
                Magazzino Centrale
              </span>
              <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-amber-300 transition-colors shrink-0" />
            </div>
            <div className="flex items-baseline gap-2 mt-1.5">
              <span className="text-[26px] leading-tight font-black font-mono tabular-nums text-white tracking-tight">
                {warehouseTotalUnits}
              </span>
              <span className="text-xs font-semibold text-slate-300">pezzi ({activeProducts.length} art.)</span>
            </div>
            <div className="mt-1.5">
              {lowWarehouseCount > 0 ? (
                <span className="inline-flex items-center text-xs font-mono tabular-nums font-bold px-2 py-0.5 rounded-md bg-amber-500/22 border border-amber-400/50 text-amber-200">
                  {lowWarehouseCount} in esaurimento
                </span>
              ) : (
                <span className="inline-flex items-center text-xs font-mono tabular-nums font-bold px-2 py-0.5 rounded-md bg-emerald-500/18 border border-emerald-400/35 text-emerald-300">
                  Scorte regolari
                </span>
              )}
            </div>
          </div>

          <svg
            viewBox="0 0 220 40"
            preserveAspectRatio="none"
            className="w-full h-10 mt-2 -mb-1"
            aria-hidden="true"
          >
            <polyline
              points="4,14 38,24 72,30 108,28 144,22 180,18 216,12"
              fill="none"
              stroke="#a5b4fc"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {[
              [4, 14],
              [38, 24],
              [72, 30],
              [108, 28],
              [144, 22],
              [180, 18],
              [216, 12],
            ].map(([cx, cy], idx) => (
              <circle
                key={idx}
                cx={cx}
                cy={cy}
                r="3"
                fill={idx >= 5 ? '#38bdf8' : '#f8fafc'}
              />
            ))}
          </svg>
        </button>
      </div>
    </section>
  );
};
