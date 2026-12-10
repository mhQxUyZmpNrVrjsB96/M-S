import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  ShoppingCart,
  Tag,
  Download,
  Monitor,
  Tablet,
  X,
  FileSpreadsheet,
  Calendar,
  AlertTriangle,
  Sliders,
  PieChart,
  Wallet,
  Upload,
  CalendarCheck,
  Wrench,
  ChevronRight,
  RotateCcw,
  Clock,
} from 'lucide-react';
import { NavTab } from '../Navbar';
import { useVending } from '../../context/VendingContext';
import { getExpirySummary } from '../../utils/expiryUtils';
import { BackupRestoreModal } from '../BackupRestoreModal';

interface MobileMoreDrawerProps {
  isOpen: boolean;
  currentTab?: NavTab;
  onClose: () => void;
  onSelectTab: (tab: NavTab) => void;
  onSwitchToDesktop: () => void;
  onSwitchToTablet?: () => void;
  onShowFeedback?: (message: string) => void;
}

interface DrawerMenuItem {
  id: NavTab;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  iconBg: string;
  iconColor: string;
  alertText?: string;
  highlight?: 'danger' | 'emerald';
}

export const MobileMoreDrawer: React.FC<MobileMoreDrawerProps> = ({
  isOpen,
  currentTab,
  onClose,
  onSelectTab,
  onSwitchToDesktop,
  onSwitchToTablet,
  onShowFeedback,
}) => {
  const [isRestoreModalOpen, setIsRestoreModalOpen] = useState(false);
  const [confirmResetStep, setConfirmResetStep] = useState(false);

  const {
    purchases,
    machines,
    products,
    exportBackupJSON,
    exportSalesCSV,
    resetAllDataToZero,
    activePeriod,
    activeTimeClock,
  } = useVending();

  const expirySummary = useMemo(
    () => getExpirySummary(purchases, machines, products),
    [purchases, machines, products]
  );

  if (!isOpen) return null;

  const handleOpenTab = (tab: NavTab) => {
    setConfirmResetStep(false);
    onSelectTab(tab);
    onClose();
  };

  const operativitaItems: DrawerMenuItem[] = [
    {
      id: 'expirations',
      title: 'Scadenze Lotti',
      subtitle: expirySummary.hasAlerts
        ? `${expirySummary.activeAlertsCount} lotti in scadenza entro 14 giorni o scaduti`
        : 'Controllo date di scadenza magazzino e spirali',
      icon: Calendar,
      iconBg: expirySummary.hasAlerts ? 'bg-rose-500/20' : 'bg-amber-500/15',
      iconColor: expirySummary.hasAlerts ? 'text-rose-300' : 'text-amber-400',
      alertText: expirySummary.hasAlerts ? `${expirySummary.activeAlertsCount} avvisi` : undefined,
      highlight: expirySummary.hasAlerts ? 'danger' : undefined,
    },
    {
      id: 'maintenance',
      title: 'Manutenzioni',
      subtitle: 'Segnalazioni guasti e interventi tecnici',
      icon: Wrench,
      iconBg: 'bg-amber-500/15',
      iconColor: 'text-amber-400',
    },
    {
      id: 'spirals_monitor',
      title: 'Controllo Spirali & Cassetti',
      subtitle: 'Capienze, prezzi e storico singola spirale',
      icon: Sliders,
      iconBg: 'bg-purple-500/15',
      iconColor: 'text-purple-300',
    },
    {
      id: 'purchases',
      title: 'Acquisti & Fatture',
      subtitle: 'Fatture fornitori, lotti con IVA e multi-prodotto',
      icon: ShoppingCart,
      iconBg: 'bg-cyan-500/15',
      iconColor: 'text-cyan-300',
    },
  ];

  const finanzaItems: DrawerMenuItem[] = [
    {
      id: 'monthly_closure',
      title: 'Apertura & Chiusura Mese',
      subtitle: `Mese aperto: ${activePeriod.label} · Inventario e storico`,
      icon: CalendarCheck,
      iconBg: 'bg-emerald-500/20',
      iconColor: 'text-emerald-300',
      highlight: 'emerald',
    },
    {
      id: 'dashboard',
      title: 'Incassi & Guadagni',
      subtitle: 'Ricavi, costi FIFO e margini per distributore',
      icon: BarChart3,
      iconBg: 'bg-violet-500/15',
      iconColor: 'text-violet-300',
    },
    {
      id: 'products',
      title: 'Prezzi, Prodotti & Margini',
      subtitle: 'Listino vendita, margini bassi, simulatore e migliori prezzi',
      icon: Tag,
      iconBg: 'bg-rose-500/15',
      iconColor: 'text-rose-300',
    },
    {
      id: 'analytics',
      title: 'Statistiche & Grafici',
      subtitle: 'Scelta mese, confronto 12 mesi e bestseller',
      icon: PieChart,
      iconBg: 'bg-blue-500/15',
      iconColor: 'text-blue-300',
    },
    {
      id: 'fixed_costs',
      title: 'Costi Fissi & Utile Reale',
      subtitle: 'Affitti, bollette, spese e utile netto effettivo',
      icon: Wallet,
      iconBg: 'bg-emerald-500/15',
      iconColor: 'text-emerald-400',
    },
    {
      id: 'time_clock',
      title: 'Timbrature & Ore',
      subtitle: activeTimeClock
        ? 'Timbratura attiva in corso · Tocca per aprire il registro'
        : 'Registro presenze, medie giornaliere e ore (Sara, Mattia, Insieme)',
      icon: Clock,
      iconBg: activeTimeClock ? 'bg-emerald-500/20' : 'bg-sky-500/15',
      iconColor: activeTimeClock ? 'text-emerald-300' : 'text-sky-300',
      highlight: activeTimeClock ? 'emerald' : undefined,
    },
  ];

  const renderSection = (label: string, items: DrawerMenuItem[]) => (
    <div className="space-y-1.5">
      <h4 className="text-[11px] font-semibold text-stone-400 px-1">
        {label}
      </h4>
      <div className="bg-stone-950/75 border border-stone-800/90 rounded-2xl overflow-hidden divide-y divide-stone-800/80">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleOpenTab(item.id)}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 min-h-[56px] text-left transition-colors cursor-pointer active:bg-stone-800/80 ${
                isActive
                  ? 'bg-amber-500/10'
                  : item.highlight === 'danger'
                  ? 'bg-rose-950/30 hover:bg-rose-950/45'
                  : item.highlight === 'emerald'
                  ? 'bg-emerald-950/25 hover:bg-emerald-950/40'
                  : 'hover:bg-stone-900/70'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-9 h-9 rounded-xl ${item.iconBg} ${item.iconColor} flex items-center justify-center shrink-0`}>
                  <Icon className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={`text-[13px] font-bold truncate ${isActive ? 'text-amber-300' : 'text-white'}`}>
                      {item.title}
                    </span>
                    {item.alertText && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-300 shrink-0">
                        <AlertTriangle className="w-3 h-3" />
                        {item.alertText}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-stone-400 block truncate mt-0.5">
                    {item.subtitle}
                  </span>
                </div>
              </div>
              <ChevronRight className={`w-4 h-4 shrink-0 ${isActive ? 'text-amber-400' : 'text-stone-600'}`} />
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex flex-col justify-end"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setConfirmResetStep(false);
          onClose();
        }
      }}
    >
      <div className="bg-stone-900 border-t border-stone-700/90 rounded-t-3xl max-w-lg w-full mx-auto shadow-2xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Grab handle + Header fisso */}
        <div className="px-4 pt-2.5 pb-3 border-b border-stone-800 shrink-0">
          <div className="w-10 h-1 bg-stone-700 rounded-full mx-auto mb-3" />
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-white leading-tight">
                Menu Gestionale
              </h3>
              <p className="text-[11px] text-stone-400 mt-0.5">
                Mese contabile attivo: <strong className="text-stone-200">{activePeriod.label}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setConfirmResetStep(false);
                onClose();
              }}
              className="w-10 h-10 rounded-xl bg-stone-800 text-stone-300 hover:text-white flex items-center justify-center cursor-pointer active:scale-95"
              aria-label="Chiudi menu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Corpo scorrevole */}
        <div className="overflow-y-auto px-4 py-4 space-y-5 safe-area-bottom">
          {renderSection('Controllo & Operatività', operativitaItems)}
          {renderSection('Finanza & Report', finanzaItems)}

          {/* Backup & Dati */}
          <div className="space-y-2">
            <h4 className="text-[11px] font-semibold text-stone-400 px-1">
              Backup &amp; Esportazione
            </h4>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setIsRestoreModalOpen(true)}
                className="w-full min-h-[46px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 text-xs font-bold cursor-pointer active:scale-[0.99]"
              >
                <Upload className="w-4 h-4 shrink-0" />
                <span>Carica o Ripristina Backup</span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    exportBackupJSON();
                    onShowFeedback?.('Backup (.JSON) scaricato');
                    onClose();
                  }}
                  className="min-h-[46px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-stone-950 border border-stone-800 text-stone-200 hover:bg-stone-800 text-xs font-semibold cursor-pointer active:scale-[0.98]"
                >
                  <Download className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Backup JSON</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    exportSalesCSV();
                    onShowFeedback?.('Report vendite (.CSV) esportato');
                    onClose();
                  }}
                  className="min-h-[46px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-stone-950 border border-stone-800 text-emerald-300 hover:bg-stone-800 text-xs font-semibold cursor-pointer active:scale-[0.98]"
                >
                  <FileSpreadsheet className="w-4 h-4 shrink-0" />
                  <span>Esporta CSV</span>
                </button>
              </div>
            </div>
          </div>

          {/* Cambio modalità schermo */}
          <div className="space-y-2">
            <h4 className="text-[11px] font-semibold text-stone-400 px-1">
              Modalità Schermo
            </h4>
            <div className="grid grid-cols-2 gap-2">
              {onSwitchToTablet && (
                <button
                  type="button"
                  onClick={() => {
                    onSwitchToTablet();
                    onClose();
                  }}
                  className="min-h-[46px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-stone-800 hover:bg-stone-700 text-amber-300 font-bold text-xs border border-stone-700 cursor-pointer active:scale-[0.98]"
                >
                  <Tablet className="w-4 h-4 shrink-0" />
                  <span>Vista Tablet</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onSwitchToDesktop();
                  onClose();
                }}
                className={`min-h-[46px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-stone-800 hover:bg-stone-700 text-white font-bold text-xs border border-stone-700 cursor-pointer active:scale-[0.98] ${
                  !onSwitchToTablet ? 'col-span-2' : ''
                }`}
              >
                <Monitor className="w-4 h-4 text-cyan-400 shrink-0" />
                <span>Vista PC</span>
              </button>
            </div>
          </div>

          {/* Reset sicuro con conferma inline (niente alert/confirm nativi) */}
          <div className="pt-2 border-t border-stone-800">
            {!confirmResetStep ? (
              <button
                type="button"
                onClick={() => setConfirmResetStep(true)}
                className="w-full min-h-[44px] flex items-center justify-center gap-1.5 text-xs font-semibold text-rose-400 hover:text-rose-300 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Azzera tutti i dati (parti da zero)</span>
              </button>
            ) : (
              <div className="p-3 rounded-2xl bg-rose-950/50 border border-rose-500/50 space-y-2.5">
                <p className="text-xs text-rose-200 font-medium leading-snug">
                  Confermi di voler azzerare completamente scorte, lotti e storico?
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmResetStep(false)}
                    className="min-h-[42px] rounded-xl bg-stone-800 text-stone-200 text-xs font-bold cursor-pointer"
                  >
                    Annulla
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      resetAllDataToZero();
                      setConfirmResetStep(false);
                      onShowFeedback?.('Tutti i dati sono stati azzerati');
                      onClose();
                    }}
                    className="min-h-[42px] rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
                  >
                    Sì, azzera tutto
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <BackupRestoreModal
        isOpen={isRestoreModalOpen}
        onClose={() => setIsRestoreModalOpen(false)}
      />
    </div>
  );
};
