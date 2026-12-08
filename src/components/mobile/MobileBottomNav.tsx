import React, { useMemo } from 'react';
import {
  Zap,
  Layers,
  Warehouse,
  CalendarCheck,
  Menu,
} from 'lucide-react';
import { NavTab } from '../Navbar';
import { useVending } from '../../context/VendingContext';
import { getExpirySummary } from '../../utils/expiryUtils';

interface MobileBottomNavProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenMoreMenu: () => void;
}

const PRIMARY_TABS: NavTab[] = ['quick_restock', 'stock', 'warehouse', 'monthly_closure'];

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentTab,
  onSelectTab,
  onOpenMoreMenu,
}) => {
  const { purchases, products, machines } = useVending();
  const expirySummary = useMemo(
    () => getExpirySummary(purchases, machines, products),
    [purchases, machines, products]
  );

  const warehouseAlertCount = useMemo(() => {
    return products.filter(p => {
      if (p.archived) return false;
      const threshold = p.warehouseAlertThreshold ?? 8;
      return (p.warehouseStock || 0) <= threshold;
    }).length;
  }, [products]);

  const isMenuTabActive = !PRIMARY_TABS.includes(currentTab);

  return (
    <nav
      aria-label="Navigazione principale smartphone"
      className="fixed bottom-0 left-0 right-0 z-40 bg-[#070f24]/95 backdrop-blur-xl border-t border-sky-400/25 safe-area-bottom"
    >
      <div className="max-w-lg mx-auto grid grid-cols-5 h-16 px-1">
        {/* 1. Carica Rapida */}
        <button
          type="button"
          onClick={() => onSelectTab('quick_restock')}
          className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors cursor-pointer active:scale-95 ${
            currentTab === 'quick_restock'
              ? 'text-sky-300'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          {currentTab === 'quick_restock' && (
            <span className="absolute top-0.5 w-7 h-0.5 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]" />
          )}
          <Zap className={`w-5 h-5 ${currentTab === 'quick_restock' ? 'stroke-[2.4]' : ''}`} />
          <span className={`text-[11px] mt-1 leading-none whitespace-nowrap ${currentTab === 'quick_restock' ? 'font-bold' : 'font-medium'}`}>
            Carica
          </span>
        </button>

        {/* 2. Distributori / Spirali */}
        <button
          type="button"
          onClick={() => onSelectTab('stock')}
          className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors cursor-pointer active:scale-95 ${
            currentTab === 'stock'
              ? 'text-sky-300'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          {currentTab === 'stock' && (
            <span className="absolute top-0.5 w-7 h-0.5 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]" />
          )}
          <Layers className={`w-5 h-5 ${currentTab === 'stock' ? 'stroke-[2.4]' : ''}`} />
          <span className={`text-[11px] mt-1 leading-none whitespace-nowrap ${currentTab === 'stock' ? 'font-bold' : 'font-medium'}`}>
            Spirali
          </span>
        </button>

        {/* 3. Magazzino */}
        <button
          type="button"
          onClick={() => onSelectTab('warehouse')}
          className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors cursor-pointer active:scale-95 ${
            currentTab === 'warehouse'
              ? 'text-sky-300'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          {currentTab === 'warehouse' && (
            <span className="absolute top-0.5 w-7 h-0.5 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]" />
          )}
          <div className="relative">
            <Warehouse className={`w-5 h-5 ${currentTab === 'warehouse' ? 'stroke-[2.4]' : ''}`} />
            {warehouseAlertCount > 0 && (
              <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-amber-400 text-slate-950 font-mono tabular-nums font-extrabold text-[9px] flex items-center justify-center ring-2 ring-[#070f24]">
                {warehouseAlertCount > 99 ? '99' : warehouseAlertCount}
              </span>
            )}
          </div>
          <span className={`text-[11px] mt-1 leading-none whitespace-nowrap ${currentTab === 'warehouse' ? 'font-bold' : 'font-medium'}`}>
            Magazzino
          </span>
        </button>

        {/* 4. Chiusura Mese */}
        <button
          type="button"
          onClick={() => onSelectTab('monthly_closure')}
          className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors cursor-pointer active:scale-95 ${
            currentTab === 'monthly_closure'
              ? 'text-emerald-300'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          {currentTab === 'monthly_closure' && (
            <span className="absolute top-0.5 w-7 h-0.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]" />
          )}
          <CalendarCheck className={`w-5 h-5 ${currentTab === 'monthly_closure' ? 'stroke-[2.4]' : ''}`} />
          <span className={`text-[11px] mt-1 leading-none whitespace-nowrap ${currentTab === 'monthly_closure' ? 'font-bold' : 'font-medium'}`}>
            Fine Mese
          </span>
        </button>

        {/* 5. Menu completo (Scadenze, Finanza, Acquisti, Impostazioni) */}
        <button
          id="btn-mobile-nav-menu"
          type="button"
          onClick={onOpenMoreMenu}
          className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors cursor-pointer active:scale-95 ${
            isMenuTabActive
              ? 'text-sky-300'
              : expirySummary.hasAlerts
              ? 'text-rose-300'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          {isMenuTabActive && (
            <span className="absolute top-0.5 w-7 h-0.5 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]" />
          )}
          <div className="relative">
            <Menu className={`w-5 h-5 ${isMenuTabActive ? 'stroke-[2.4]' : ''}`} />
            {expirySummary.hasAlerts && (
              <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white font-mono tabular-nums font-extrabold text-[9px] flex items-center justify-center ring-2 ring-[#070f24]">
                {expirySummary.activeAlertsCount > 99 ? '99' : expirySummary.activeAlertsCount}
              </span>
            )}
          </div>
          <span className={`text-[11px] mt-1 leading-none whitespace-nowrap ${isMenuTabActive ? 'font-bold' : 'font-medium'}`}>
            Menu
          </span>
        </button>
      </div>
    </nav>
  );
};
