import React, { useState, useEffect } from 'react';
import {
  Undo2,
  Check,
  Save,
  Cloud,
  X,
} from 'lucide-react';
import { NavTab } from '../Navbar';
import { useVending } from '../../context/VendingContext';
import { SupabaseSyncModal } from '../common/SupabaseSyncModal';
import { MobileBottomNav } from './MobileBottomNav';
import { MobileMoreDrawer } from './MobileMoreDrawer';
import { MobileQuickRestock } from './MobileQuickRestock';
import { StockMonitor } from '../StockMonitor';
import { WarehouseStockView } from '../WarehouseStockView';
import { PurchasesManager } from '../PurchasesManager';
import { ProfitsDashboard } from '../ProfitsDashboard';
import { ProductCatalog } from '../ProductCatalog';
import { MaintenanceManager } from '../MaintenanceManager';
import { ExpirationsManager } from '../ExpirationsManager';
import { SpiralsFinancialMonitor } from '../SpiralsFinancialMonitor';
import { AnalyticsDashboard } from '../AnalyticsDashboard';
import { FixedCostsManager } from '../FixedCostsManager';
import { MonthlyClosureView } from '../MonthlyClosureView';
import { TimeClockManager } from '../TimeClockManager';
import { QuickTimeClockBar } from '../QuickTimeClockBar';

interface MobileAppLayoutProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onSwitchToDesktop: () => void;
  onSwitchToTablet?: () => void;
}

const TAB_TITLES: Record<NavTab, string> = {
  quick_restock: 'Carica Rapida',
  stock: 'Distributori',
  warehouse: 'Magazzino',
  monthly_closure: 'Chiusura Mese',
  time_clock: 'Timbrature & Ore',
  expirations: 'Scadenze Lotti',
  spirals_monitor: 'Spirali & Cassetti',
  maintenance: 'Manutenzioni',
  purchases: 'Acquisti & Fatture',
  dashboard: 'Incassi & Guadagni',
  analytics: 'Statistiche',
  fixed_costs: 'Costi Fissi',
  products: 'Listino Prodotti',
};

export const MobileAppLayout: React.FC<MobileAppLayoutProps> = ({
  currentTab,
  onSelectTab,
  onSwitchToDesktop,
  onSwitchToTablet,
}) => {
  const {
    canUndo,
    lastActionName,
    undoLastAction,
    saveAllDataNow,
    supabaseStatus,
    lastCloudSync,
    isCloudSyncing,
    cloudConflict,
  } = useVending();

  const formattedSyncTime = (() => {
    if (!lastCloudSync) return null;
    try {
      return new Date(lastCloudSync).toLocaleTimeString('it-IT', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return null;
    }
  })();

  const [isSupabaseModalOpen, setIsSupabaseModalOpen] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [currentTab]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(prev => (prev === msg ? null : prev));
    }, 2600);
  };

  const handleSaveNow = () => {
    saveAllDataNow();
    showToast('Dati salvati correttamente');
  };

  const handleUndo = () => {
    undoLastAction();
    showToast('Ultima operazione annullata');
  };

  return (
    <div className="min-h-screen bg-cosmic-nebula text-stone-100 flex flex-col font-sans antialiased selection:bg-amber-500 selection:text-stone-950">
      {/* 1. TOP BAR COMPATTA E PULITA PER SMARTPHONE (Midnight Glass) */}
      <header className="sticky top-0 z-40 h-14 bg-[#070f24]/92 backdrop-blur-xl border-b border-indigo-400/20 px-3 flex items-center">
        <div className="max-w-lg w-full mx-auto flex items-center justify-between gap-2">
          {/* Logo compatto + titolo pagina corrente */}
          <button
            type="button"
            onClick={() => onSelectTab('quick_restock')}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer active:opacity-80"
            title="Torna a Carica Rapida"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500/25 via-blue-500/20 to-sky-400/25 border border-sky-400/40 flex items-center justify-center shrink-0">
              <span className="font-graffiti text-sky-300 text-xs font-extrabold tracking-tight">M&amp;S</span>
            </div>
            <div className="min-w-0">
              <h1 className="text-[15px] font-bold text-white leading-tight truncate">
                {TAB_TITLES[currentTab] || 'Gestionale'}
              </h1>
              <span className="text-[11px] text-slate-400 block leading-tight truncate">
                M&amp;S TAKE A BREAK
              </span>
            </div>
          </button>

          {/* Max 3 azioni essenziali con hitbox 44x44px */}
          <div className="flex items-center gap-1.5 shrink-0">
            {canUndo && (
              <button
                type="button"
                onClick={handleUndo}
                className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-300 border border-amber-500/40 flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
                title={lastActionName ? `Annulla: ${lastActionName}` : 'Annulla ultima azione'}
                aria-label="Annulla ultima azione"
              >
                <Undo2 className="w-4.5 h-4.5" />
              </button>
            )}

            <button
              type="button"
              id="btn-mobile-supabase-sync"
              onClick={() => setIsSupabaseModalOpen(true)}
              className={`h-10 px-2.5 rounded-xl border flex items-center gap-1.5 relative cursor-pointer active:scale-95 transition-transform ${
                cloudConflict
                  ? 'bg-rose-950/80 text-rose-200 border-rose-500'
                  : supabaseStatus === 'connected'
                  ? 'bg-emerald-950/70 text-emerald-300 border-emerald-600/60'
                  : supabaseStatus === 'connecting' || isCloudSyncing
                  ? 'bg-amber-950/70 text-amber-300 border-amber-600/60'
                  : supabaseStatus === 'error'
                  ? 'bg-rose-950/70 text-rose-300 border-rose-600/60'
                  : 'bg-stone-900 text-stone-400 border-stone-700'
              }`}
              title={
                cloudConflict
                  ? 'Conflitto Cloud: tocca per scegliere quale versione tenere'
                  : formattedSyncTime
                  ? `Cloud sincronizzato alle ${formattedSyncTime}`
                  : 'Stato sincronizzazione Cloud Supabase'
              }
              aria-label="Sincronizzazione Cloud Supabase"
            >
              <Cloud className="w-4 h-4 shrink-0" />
              <span className="text-[11px] font-mono font-bold tabular-nums leading-none">
                {cloudConflict
                  ? '!'
                  : isCloudSyncing || supabaseStatus === 'connecting'
                  ? '...'
                  : formattedSyncTime || 'Cloud'}
              </span>
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  cloudConflict
                    ? 'bg-rose-400 animate-ping'
                    : supabaseStatus === 'connected'
                    ? 'bg-emerald-400'
                    : supabaseStatus === 'connecting' || isCloudSyncing
                    ? 'bg-amber-400 animate-pulse'
                    : supabaseStatus === 'error'
                    ? 'bg-rose-400'
                    : 'bg-stone-500'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={handleSaveNow}
              className="h-10 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer active:scale-95 transition-transform"
              title="Salva subito tutti i dati"
            >
              <Save className="w-4 h-4 shrink-0" />
              <span className="hidden xs:inline">Salva</span>
            </button>

            <QuickTimeClockBar compact onOpenLog={() => onSelectTab('time_clock')} />
          </div>
        </div>
      </header>

      {/* 2. TOAST CONFERMA DISCRETO */}
      {toastMessage && (
        <div className="fixed top-16 left-3 right-3 z-50 max-w-md mx-auto bg-stone-900 border border-emerald-500/60 text-white px-3.5 py-2.5 rounded-2xl shadow-2xl flex items-center justify-between gap-2 text-xs font-semibold">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-5 h-5 rounded-full bg-emerald-500 text-stone-950 flex items-center justify-center shrink-0">
              <Check className="w-3.5 h-3.5 stroke-[3]" />
            </span>
            <span className="truncate">{toastMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="p-1 text-stone-400 hover:text-white cursor-pointer"
            aria-label="Chiudi notifica"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 3. CONTENUTO PRINCIPALE ADATTATO A SCHERMI TELEFONO */}
      <main
        className={`flex-1 w-full max-w-lg mx-auto px-3.5 pt-3.5 overflow-x-hidden ${
          currentTab === 'quick_restock' ? 'pb-40' : 'pb-24'
        }`}
      >
        {currentTab === 'quick_restock' && (
          <MobileQuickRestock onRestockSuccess={() => {}} />
        )}
        {currentTab === 'stock' && (
          <div className="space-y-4">
            <StockMonitor onNavigateToWarehouse={() => onSelectTab('warehouse')} />
          </div>
        )}
        {currentTab === 'spirals_monitor' && (
          <div className="space-y-4">
            <SpiralsFinancialMonitor />
          </div>
        )}
        {currentTab === 'maintenance' && (
          <div className="space-y-4">
            <MaintenanceManager />
          </div>
        )}
        {currentTab === 'warehouse' && (
          <div className="space-y-4">
            <WarehouseStockView onNavigateToPurchases={() => onSelectTab('purchases')} />
          </div>
        )}
        {currentTab === 'purchases' && (
          <div className="space-y-4">
            <PurchasesManager />
          </div>
        )}
        {currentTab === 'dashboard' && (
          <div className="space-y-4">
            <ProfitsDashboard />
          </div>
        )}
        {currentTab === 'analytics' && (
          <div className="space-y-4">
            <AnalyticsDashboard />
          </div>
        )}
        {currentTab === 'fixed_costs' && (
          <div className="space-y-4">
            <FixedCostsManager />
          </div>
        )}
        {currentTab === 'monthly_closure' && (
          <div className="space-y-4">
            <MonthlyClosureView />
          </div>
        )}
        {currentTab === 'time_clock' && (
          <div className="space-y-4">
            <TimeClockManager />
          </div>
        )}
        {currentTab === 'products' && (
          <div className="space-y-4">
            <ProductCatalog />
          </div>
        )}
        {currentTab === 'expirations' && (
          <div className="space-y-4">
            <ExpirationsManager onNavigateToPurchases={() => onSelectTab('purchases')} />
          </div>
        )}
      </main>

      {/* 4. BARRA DI NAVIGAZIONE INFERIORE (5 TAB ERGONOMICI) */}
      <MobileBottomNav
        currentTab={currentTab}
        onSelectTab={onSelectTab}
        onOpenMoreMenu={() => setIsDrawerOpen(true)}
      />

      {/* 5. BOTTOM SHEET MENU MOBILE */}
      <MobileMoreDrawer
        isOpen={isDrawerOpen}
        currentTab={currentTab}
        onClose={() => setIsDrawerOpen(false)}
        onSelectTab={onSelectTab}
        onSwitchToDesktop={onSwitchToDesktop}
        onSwitchToTablet={onSwitchToTablet}
        onShowFeedback={showToast}
      />

      {/* Modal Sincronizzazione Supabase Cloud */}
      <SupabaseSyncModal
        isOpen={isSupabaseModalOpen}
        onClose={() => setIsSupabaseModalOpen(false)}
      />
    </div>
  );
};
