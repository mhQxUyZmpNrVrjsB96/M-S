import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  LayoutGrid,
  Layers,
  Calendar,
  Warehouse,
  ShoppingCart,
  BarChart3,
  Store,
  PieChart,
  Wallet,
  CalendarCheck,
  Sliders,
  Wrench,
  Cloud,
  Save,
  Check,
  ChevronDown,
  Undo2,
  PackagePlus,
  Monitor,
  Tablet,
  Smartphone,
  Sparkles,
  FileText,
  Database,
  Upload,
  Clock,
  RotateCcw,
  Download,
  Menu,
  X,
} from 'lucide-react';
import { useVending } from '../context/VendingContext';
import { NavTab } from './Navbar';
import { getExpirySummary } from '../utils/expiryUtils';
import { BackupRestoreModal } from './BackupRestoreModal';
import { SupabaseSyncModal } from './common/SupabaseSyncModal';
import { QuickTimeClockBar } from './QuickTimeClockBar';

interface MidnightDesktopShellProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onSwitchToMobile: () => void;
  onSwitchToTablet: () => void;
  children: React.ReactNode;
}

const TAB_LABELS: Record<NavTab, string> = {
  quick_restock: 'Carica Rapida',
  stock: 'Distributori',
  expirations: 'Scadenze',
  warehouse: 'Magazzino & Lista Spesa',
  purchases: 'Acquisti & Lotti',
  dashboard: 'Incassi & Guadagni',
  products: 'Prezzi, Prodotti & Margini',
  analytics: 'Statistiche & Grafici',
  fixed_costs: 'Costi Fissi & Utile Reale',
  monthly_closure: 'Apertura & Chiusura Mese',
  time_clock: 'Timbrature & Ore',
  spirals_monitor: 'Spirali & Cassetti',
  maintenance: 'Manutenzioni',
};

interface SidebarSection {
  title: string;
  items: {
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    badgeTone?: 'rose' | 'amber';
    isLive?: boolean;
  }[];
}

export const MidnightDesktopShell: React.FC<MidnightDesktopShellProps> = ({
  currentTab,
  onSelectTab,
  onSwitchToMobile,
  onSwitchToTablet,
  children,
}) => {
  const {
    purchases,
    products,
    machines,
    openRestockModal,
    resetAllDataToZero,
    exportBackupJSON,
    exportSalesCSV,
    canUndo,
    lastActionName,
    undoLastAction,
    appVersionMode,
    setAppVersionMode,
    saveAllDataNow,
    checkpoints,
    restoreCheckpoint,
    supabaseStatus,
    lastCloudSync,
    isCloudSyncing,
    cloudConflict,
    activePeriod,
    activeTimeClock,
  } = useVending();

  const formattedSyncTime = useMemo(() => {
    if (!lastCloudSync) return null;
    try {
      return new Date(lastCloudSync).toLocaleTimeString('it-IT', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return null;
    }
  }, [lastCloudSync]);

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

  const topbarRef = useRef<HTMLDivElement | null>(null);
  const [openMenu, setOpenMenu] = useState<'save' | 'system' | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isSupabaseModalOpen, setIsSupabaseModalOpen] = useState(false);
  const [isRestoreModalOpen, setIsRestoreModalOpen] = useState(false);
  const [restoreModalTab, setRestoreModalTab] = useState<'save' | 'restore'>('save');
  const [isSavedFeedback, setIsSavedFeedback] = useState(false);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent | TouchEvent) => {
      if (topbarRef.current && !topbarRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null);
        setIsMobileSidebarOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const expiryAlerts = (expirySummary.expiredCount || 0) + (expirySummary.warningCount || 0);

  const sidebarSections: SidebarSection[] = [
    {
      title: 'Operativo',
      items: [
        { id: 'stock', label: 'Distributori', icon: Layers },
        {
          id: 'expirations',
          label: 'Scadenze',
          icon: Calendar,
          badge: expiryAlerts > 0 ? expiryAlerts : undefined,
          badgeTone: (expirySummary.expiredCount || 0) > 0 ? 'rose' : 'amber',
        },
      ],
    },
    {
      title: 'Magazzino',
      items: [
        {
          id: 'warehouse',
          label: 'Scorte & Spesa',
          icon: Warehouse,
          badge: warehouseAlertCount > 0 ? warehouseAlertCount : undefined,
          badgeTone: 'amber',
        },
        { id: 'purchases', label: 'Acquisti & Lotti', icon: ShoppingCart },
      ],
    },
    {
      title: 'Finanza',
      items: [
        { id: 'dashboard', label: 'Incassi & Guadagni', icon: BarChart3 },
        { id: 'products', label: 'Prezzi & Margini', icon: Store },
        { id: 'analytics', label: 'Statistiche', icon: PieChart },
        { id: 'fixed_costs', label: 'Costi Fissi', icon: Wallet },
        { id: 'monthly_closure', label: 'Chiusura Mese', icon: CalendarCheck },
        {
          id: 'time_clock',
          label: 'Timbrature & Ore',
          icon: Clock,
          isLive: Boolean(activeTimeClock),
        },
      ],
    },
    {
      title: 'Gestione',
      items: [
        { id: 'spirals_monitor', label: 'Spirali & Cassetti', icon: Sliders },
        { id: 'maintenance', label: 'Manutenzioni', icon: Wrench },
      ],
    },
  ];

  const handleSelectNav = (tab: NavTab) => {
    onSelectTab(tab);
    setOpenMenu(null);
    setIsMobileSidebarOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Brand Header */}
      <button
        type="button"
        onClick={() => handleSelectNav('quick_restock')}
        className="flex items-center gap-2.5 px-2 py-1.5 mb-4 text-left cursor-pointer group"
      >
        <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 via-blue-500 to-cyan-400 flex items-center justify-center shadow-lg shadow-indigo-500/25 shrink-0">
          <svg className="w-4.5 h-4.5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 17V7l4.5 5L14 7v10" />
            <path d="M18.5 8.5c-1.1 0-2 .6-2 1.6 0 2.1 4 1.3 4 3.8 0 1.2-.9 2.1-2.3 2.1-1 0-1.9-.4-2.4-1" />
          </svg>
        </div>
        <div className="min-w-0">
          <span className="font-outfit text-[15px] font-extrabold tracking-tight text-white block leading-none whitespace-nowrap">
            M&amp;S <span className="text-sky-400 font-semibold">Take a Break</span>
          </span>
        </div>
      </button>

      {/* Primary Item: Carica Rapida */}
      <button
        id="tab-quick-restock"
        type="button"
        onClick={() => handleSelectNav('quick_restock')}
        className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-[13px] font-bold transition-all cursor-pointer whitespace-nowrap ${
          currentTab === 'quick_restock'
            ? 'midnight-nav-active'
            : 'bg-indigo-500/12 border border-indigo-400/30 text-white hover:bg-indigo-500/22 hover:border-sky-400/50'
        }`}
      >
        <span className="flex items-center gap-2.5">
          <LayoutGrid className={`w-4 h-4 shrink-0 ${currentTab === 'quick_restock' ? 'text-sky-300' : 'text-sky-400'}`} />
          <span>Carica Rapida</span>
        </span>
        <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 border border-sky-400/30">
          Home
        </span>
      </button>

      {/* Grouped Navigation Sections */}
      <nav className="flex-1 overflow-y-auto no-scrollbar mt-4 space-y-4 pr-0.5" aria-label="Navigazione principale">
        {sidebarSections.map((section, idx) => (
          <div
            key={section.title}
            className={idx > 0 ? 'pt-3.5 border-t border-sky-300/15' : ''}
          >
            <div className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-sky-300/85">
              {section.title}
            </div>
            <div className="space-y-1">
              {section.items.map(item => {
                const Icon = item.icon;
                const isActive = currentTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNav(item.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[13px] font-medium transition-all cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'midnight-nav-active font-bold'
                        : 'text-slate-200 hover:text-white hover:bg-slate-800/70 border border-transparent hover:border-slate-700/60'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-sky-300' : 'text-slate-300'}`} />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span
                        className={`text-[11px] font-mono tabular-nums font-extrabold px-1.5 py-0.5 rounded-md border shrink-0 leading-none ${
                          item.badgeTone === 'rose'
                            ? 'bg-rose-500/25 border-rose-400/60 text-rose-200'
                            : 'bg-amber-500/25 border-amber-400/60 text-amber-200'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                    {item.isLive && (
                      <span className="relative flex h-2.5 w-2.5 shrink-0" title="Timbratura attiva in corso">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom Device Switcher */}
      <div className="pt-3 mt-3 border-t border-slate-700/35">
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onSwitchToTablet}
            className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-slate-900/60 hover:bg-indigo-500/15 border border-slate-700/40 hover:border-indigo-400/40 text-slate-300 hover:text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <Tablet className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Tablet</span>
          </button>
          <button
            type="button"
            onClick={onSwitchToMobile}
            className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-slate-900/60 hover:bg-indigo-500/15 border border-slate-700/40 hover:border-indigo-400/40 text-slate-300 hover:text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <Smartphone className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Telefono</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-cosmic-nebula text-slate-100 font-sans antialiased selection:bg-indigo-500 selection:text-white">
      <div className="max-w-[1520px] mx-auto px-3 sm:px-5 py-3 sm:py-4 flex gap-4 min-h-screen">
        {/* Desktop Fixed Glass Sidebar */}
        <aside className="hidden lg:flex flex-col w-[238px] shrink-0 midnight-sidebar rounded-2xl p-3.5 sticky top-4 h-[calc(100vh-2rem)]">
          {renderSidebarContent()}
        </aside>

        {/* Drawer Sidebar for Medium/Narrow Desktop */}
        {isMobileSidebarOpen && (
          <div
            className="fixed inset-0 z-50 lg:hidden bg-slate-950/75 backdrop-blur-sm flex"
            onClick={() => setIsMobileSidebarOpen(false)}
          >
            <aside
              className="w-[260px] max-w-[82vw] h-full midnight-sidebar p-4 flex flex-col"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex justify-end mb-2">
                <button
                  type="button"
                  onClick={() => setIsMobileSidebarOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/60 cursor-pointer"
                  aria-label="Chiudi menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 min-h-0">{renderSidebarContent()}</div>
            </aside>
          </div>
        )}

        {/* Right Main Midnight Glass Workspace Frame */}
        <div className="flex-1 min-w-0 midnight-shell rounded-2xl flex flex-col overflow-x-clip">
          {/* Compact Top Action Bar */}
          <header
            ref={topbarRef}
            className="sticky top-0 z-30 px-4 sm:px-6 py-3 border-b border-sky-300/20 bg-[#081026]/92 backdrop-blur-xl rounded-t-2xl flex flex-wrap items-center justify-between gap-3"
          >
            {/* Left: Menu trigger (<lg) + Current Page Title */}
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setIsMobileSidebarOpen(true)}
                className="lg:hidden p-2 rounded-xl bg-slate-900/90 border border-sky-300/30 text-white hover:bg-slate-800 cursor-pointer"
                aria-label="Apri menu navigazione"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-2.5 min-w-0">
                <h2 className="font-outfit text-base sm:text-lg font-extrabold text-white tracking-tight truncate">
                  {TAB_LABELS[currentTab]}
                </h2>
                <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-semibold bg-indigo-500/20 border border-indigo-400/35 text-sky-200 whitespace-nowrap">
                  {activePeriod.label}
                </span>
              </div>
            </div>

            {/* Right: Essential Functional Controls */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {/* Vista / Versione Dropdown */}
              <div className="relative shrink-0">
                <button
                  id="btn-version-switcher"
                  type="button"
                  onClick={() => setOpenMenu(prev => (prev === 'system' ? null : 'system'))}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    openMenu === 'system'
                      ? 'bg-indigo-500/20 text-white border-indigo-400/50'
                      : 'bg-slate-900/70 hover:bg-slate-800/80 text-slate-200 border-slate-700/50'
                  }`}
                  title="Modalità schermo e versione programma"
                >
                  <Monitor className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="hidden sm:inline">Vista</span>
                  <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${openMenu === 'system' ? 'rotate-180 text-sky-300' : ''}`} />
                </button>

                {openMenu === 'system' && (
                  <div className="absolute right-0 top-full mt-2 w-72 max-w-[calc(100vw-2rem)] bg-[#0c142a]/98 backdrop-blur-xl rounded-2xl shadow-2xl border border-slate-700/60 p-2.5 z-50 text-white">
                    <div className="mb-2 pb-2 border-b border-slate-800">
                      <p className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Modalità Schermo
                      </p>
                      <div className="grid grid-cols-3 gap-1.5">
                        <div className="flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-xl bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 text-[11px] font-bold">
                          <Monitor className="w-4 h-4" />
                          <span>PC</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            onSwitchToTablet();
                          }}
                          className="flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-xl bg-slate-950/70 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white text-[11px] font-semibold transition-colors cursor-pointer"
                        >
                          <Tablet className="w-4 h-4 text-sky-400" />
                          <span>Tablet</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            onSwitchToMobile();
                          }}
                          className="flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-xl bg-slate-950/70 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white text-[11px] font-semibold transition-colors cursor-pointer"
                        >
                          <Smartphone className="w-4 h-4 text-sky-400" />
                          <span>Telefono</span>
                        </button>
                      </div>
                    </div>

                    <p className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Versione Gestionale
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setAppVersionMode('with_ai');
                        setOpenMenu(null);
                      }}
                      className={`w-full text-left p-2.5 rounded-xl transition-colors cursor-pointer mb-1 ${
                        appVersionMode === 'with_ai'
                          ? 'bg-emerald-500/15 border border-emerald-500/40 text-white'
                          : 'hover:bg-slate-800/70 text-slate-300 border border-transparent'
                      }`}
                    >
                      <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                        Versione 2.0 (Con AI PDF)
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAppVersionMode('without_ai');
                        setOpenMenu(null);
                      }}
                      className={`w-full text-left p-2.5 rounded-xl transition-colors cursor-pointer ${
                        appVersionMode === 'without_ai'
                          ? 'bg-slate-800 border border-slate-600 text-white'
                          : 'hover:bg-slate-800/70 text-slate-300 border border-transparent'
                      }`}
                    >
                      <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-slate-400" />
                        Versione 1.5 Classica
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* Cloud Supabase Status + Sync HH:MM */}
              <button
                id="btn-supabase-sync-modal"
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  setIsSupabaseModalOpen(true);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  cloudConflict
                    ? 'bg-rose-950/80 border-rose-500/70 text-rose-200'
                    : supabaseStatus === 'connected'
                    ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300 hover:bg-emerald-900/50'
                    : supabaseStatus === 'connecting' || isCloudSyncing
                    ? 'bg-amber-950/60 border-amber-500/50 text-amber-300'
                    : supabaseStatus === 'error'
                    ? 'bg-rose-950/60 border-rose-500/50 text-rose-300'
                    : 'bg-slate-900/70 border-slate-700/50 text-slate-300 hover:text-white'
                }`}
                title={
                  cloudConflict
                    ? 'Conflitto Cloud: clicca per scegliere quale versione mantenere'
                    : formattedSyncTime
                    ? `Cloud Supabase sincronizzato alle ${formattedSyncTime}`
                    : 'Cloud Supabase: Sincronizzazione in tempo reale'
                }
              >
                <Cloud className="w-3.5 h-3.5 shrink-0" />
                <span className="font-mono tabular-nums">
                  {cloudConflict
                    ? 'Conflitto'
                    : isCloudSyncing || supabaseStatus === 'connecting'
                    ? 'Sync...'
                    : supabaseStatus === 'connected' && formattedSyncTime
                    ? `Sync ${formattedSyncTime}`
                    : 'Cloud'}
                </span>
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    cloudConflict
                      ? 'bg-rose-400 animate-ping'
                      : supabaseStatus === 'connected'
                      ? 'bg-emerald-400'
                      : supabaseStatus === 'connecting' || isCloudSyncing
                      ? 'bg-amber-400 animate-pulse'
                      : supabaseStatus === 'error'
                      ? 'bg-rose-400'
                      : 'bg-slate-500'
                  }`}
                />
              </button>

              {/* Salva Dati + Backup/Restore Split Dropdown */}
              <div className="relative inline-flex items-stretch shrink-0">
                <button
                  id="btn-quick-save-all-data"
                  type="button"
                  onClick={() => {
                    saveAllDataNow();
                    setIsSavedFeedback(true);
                    setTimeout(() => setIsSavedFeedback(false), 2500);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-l-xl text-xs font-bold border transition-all cursor-pointer active:scale-95 whitespace-nowrap ${
                    isSavedFeedback
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                      : 'bg-emerald-500/18 hover:bg-emerald-500/28 text-emerald-200 border-emerald-400/45'
                  }`}
                  title="Salva subito tutti i dati del gestionale"
                >
                  {isSavedFeedback ? (
                    <>
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>Salvato!</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                      <span>Salva</span>
                    </>
                  )}
                </button>
                <button
                  id="btn-open-restore-data-dropdown"
                  type="button"
                  onClick={() => setOpenMenu(prev => (prev === 'save' ? null : 'save'))}
                  className={`px-2 py-1.5 rounded-r-xl border-y border-r transition-all cursor-pointer flex items-center text-xs ${
                    openMenu === 'save'
                      ? 'bg-indigo-500/30 text-white border-sky-400/60'
                      : 'bg-emerald-500/12 hover:bg-emerald-500/25 text-emerald-200 border-emerald-400/45'
                  }`}
                  title="Backup (.JSON/.CSV), Ripristino e Reset"
                  aria-label="Opzioni salvataggio e backup"
                >
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${openMenu === 'save' ? 'rotate-180 text-sky-300' : ''}`} />
                </button>

                {openMenu === 'save' && (
                  <div className="absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-2rem)] bg-[#0c142a]/98 backdrop-blur-xl rounded-2xl shadow-2xl border border-slate-700/60 p-3 z-50 text-white">
                    <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800">
                      <span className="text-xs font-bold text-sky-300 flex items-center gap-1.5">
                        <Database className="w-3.5 h-3.5 text-sky-400" />
                        Salvataggio, Backup &amp; Export
                      </span>
                      {checkpoints.length > 0 && (
                        <span className="text-[11px] font-mono tabular-nums text-emerald-400">
                          {checkpoints.length} salvati
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setRestoreModalTab('restore');
                        setIsRestoreModalOpen(true);
                        setOpenMenu(null);
                      }}
                      className="w-full text-left p-2.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/35 text-indigo-100 transition-all cursor-pointer mb-2 flex items-center gap-3"
                    >
                      <Upload className="w-4 h-4 text-sky-300 shrink-0" />
                      <div>
                        <span className="text-xs font-bold block">Carica / Ripristina Backup</span>
                        <span className="text-[11px] text-slate-300 block">File .JSON o checkpoint salvato</span>
                      </div>
                    </button>

                    {checkpoints.length > 0 && (
                      <div className="mb-2 p-2.5 rounded-xl bg-slate-950/80 border border-slate-800">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            Ultimo Checkpoint
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="truncate">
                            <p className="text-[11px] font-semibold text-slate-200 truncate">{checkpoints[0].label}</p>
                            <p className="text-[10px] text-slate-400 font-mono tabular-nums">
                              {new Date(checkpoints[0].timestamp).toLocaleDateString('it-IT')} · {new Date(checkpoints[0].timestamp).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const res = restoreCheckpoint(checkpoints[0].id);
                              setOpenMenu(null);
                              if (res.success) {
                                setIsSavedFeedback(true);
                                setTimeout(() => setIsSavedFeedback(false), 2000);
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Carica</span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="pt-2 border-t border-slate-800 space-y-1">
                      <button
                        type="button"
                        onClick={() => {
                          exportBackupJSON();
                          setOpenMenu(null);
                        }}
                        className="w-full text-left px-2.5 py-2 text-xs text-slate-200 hover:bg-slate-800/80 rounded-lg flex items-center gap-2.5 cursor-pointer"
                      >
                        <Download className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>Scarica Backup Completo (.JSON)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          exportSalesCSV();
                          setOpenMenu(null);
                        }}
                        className="w-full text-left px-2.5 py-2 text-xs text-slate-200 hover:bg-slate-800/80 rounded-lg flex items-center gap-2.5 cursor-pointer"
                      >
                        <FileText className="w-4 h-4 text-sky-400 shrink-0" />
                        <span>Esporta Report Vendite (.CSV)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRestoreModalTab('save');
                          setIsRestoreModalOpen(true);
                          setOpenMenu(null);
                        }}
                        className="w-full text-left px-2.5 py-2 text-xs text-emerald-300 hover:bg-slate-800/80 rounded-lg flex items-center gap-2.5 cursor-pointer"
                      >
                        <Save className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>Salva checkpoint personalizzato</span>
                      </button>
                    </div>

                    <div className="mt-2 pt-2 border-t border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          if (window.confirm('Vuoi azzerare completamente tutti i dati (scorte a 0, lotti fornitore vuoti e storico a zero)?')) {
                            resetAllDataToZero();
                          }
                        }}
                        className="w-full text-left px-2.5 py-1.5 text-xs text-rose-400 hover:bg-rose-950/40 rounded-lg flex items-center gap-2 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                        <span>Azzera tutti i dati</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Annulla */}
              {canUndo && (
                <button
                  id="btn-undo-action"
                  type="button"
                  onClick={undoLastAction}
                  title={lastActionName ? `Annulla: "${lastActionName}"` : 'Annulla ultima operazione'}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-400/35 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Undo2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Annulla</span>
                </button>
              )}

              {/* Primary CTA: Ricarica Veloce */}
              <button
                id="btn-open-restock-header"
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  openRestockModal();
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-sky-500 hover:from-indigo-400 hover:to-sky-400 text-white text-xs font-bold shadow-lg shadow-indigo-900/40 transition-all cursor-pointer whitespace-nowrap"
              >
                <PackagePlus className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Ricarica Veloce</span>
              </button>

              {/* Tasto Timbrature in alto a destra con menu a tendina */}
              <QuickTimeClockBar onOpenLog={() => handleSelectNav('time_clock')} />
            </div>
          </header>

          {/* Main Content Viewport */}
          <main className="flex-1 px-4 sm:px-6 py-5">
            {children}
          </main>
        </div>
      </div>

      {/* Modali di sistema */}
      <BackupRestoreModal
        isOpen={isRestoreModalOpen}
        onClose={() => setIsRestoreModalOpen(false)}
        initialTab={restoreModalTab}
      />
      <SupabaseSyncModal
        isOpen={isSupabaseModalOpen}
        onClose={() => setIsSupabaseModalOpen(false)}
      />
    </div>
  );
};
