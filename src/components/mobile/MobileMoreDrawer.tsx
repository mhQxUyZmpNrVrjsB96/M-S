import React, { useMemo } from 'react';
import { 
  BarChart3, 
  ShoppingCart, 
  Tag, 
  Download, 
  RotateCcw, 
  Trash2, 
  Monitor, 
  Tablet,
  Smartphone, 
  X, 
  Check, 
  Sparkles,
  Undo2,
  FileSpreadsheet,
  Calendar,
  AlertTriangle,
  Sliders,
  PieChart,
  Wallet,
  Upload,
  CalendarCheck
} from 'lucide-react';
import { NavTab } from '../Navbar';
import { useVending } from '../../context/VendingContext';
import { SAVED_SNAPSHOT } from '../../data/savedSnapshotCopy';
import { getExpirySummary } from '../../utils/expiryUtils';
import { BackupRestoreModal } from '../BackupRestoreModal';

interface MobileMoreDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTab: (tab: NavTab) => void;
  onSwitchToDesktop: () => void;
  onSwitchToTablet?: () => void;
}

export const MobileMoreDrawer: React.FC<MobileMoreDrawerProps> = ({
  isOpen,
  onClose,
  onSelectTab,
  onSwitchToDesktop,
  onSwitchToTablet,
}) => {
  const [isRestoreModalOpen, setIsRestoreModalOpen] = React.useState(false);
  const { 
    purchases,
    machines,
    products,
    exportBackupJSON, 
    exportSalesCSV, 
    resetAllDataToZero, 
    resetToSampleData,
    canUndo,
    undoLastAction,
    activePeriod
  } = useVending();

  const expirySummary = useMemo(() => getExpirySummary(purchases, machines, products), [purchases, machines, products]);

  if (!isOpen) return null;

  const handleRestoreSavedCopy = () => {
    if (window.confirm('Vuoi ripristinare la copia salvata azzerata originale?')) {
      resetAllDataToZero();
      onClose();
      alert('Copia originale ripristinata con successo!');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex flex-col justify-end p-0">
      <div 
        className="bg-stone-900 border-t border-stone-700 rounded-t-3xl max-w-lg w-full mx-auto p-5 shadow-2xl max-h-[85vh] overflow-y-auto animate-in slide-in-from-bottom-6 duration-200"
      >
        {/* Intestazione Drawer */}
        <div className="flex items-center justify-between pb-3 border-b border-stone-800">
          <div>
            <span className="text-2xs font-mono font-bold text-amber-400">M&amp;S TAKE A MANAGMENT</span>
            <h3 className="text-base font-black text-white">Menu &amp; Funzioni Gestionale</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-stone-800 text-stone-300 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* SEZIONI SECONDARIE */}
        <div className="py-3 space-y-2">
          <span className="text-2xs font-bold text-stone-400 uppercase tracking-wider block">
            Pagine &amp; Strumenti
          </span>

          {/* APERTURA & CHIUSURA MESE */}
          <button
            type="button"
            onClick={() => {
              onSelectTab('monthly_closure');
              onClose();
            }}
            className="w-full flex items-center justify-between p-3 rounded-2xl bg-emerald-950/50 border border-emerald-500/50 hover:border-emerald-400 text-left cursor-pointer"
          >
            <div className="flex items-center space-x-3">
              <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                <CalendarCheck className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-white block">Apertura &amp; Chiusura Mese</span>
                  <span className="text-3xs font-mono font-bold px-1.5 py-0.5 rounded bg-stone-900 text-amber-300 border border-stone-700">
                    {activePeriod.label}
                  </span>
                </div>
                <span className="text-2xs text-stone-300">Inventario fine mese e storico vendite mensili</span>
              </div>
            </div>
            <span className="text-stone-400 text-xs">›</span>
          </button>

          {/* SOTTO-MENU SCADENZE CON ALLERT 2 SETTIMANE */}
          <button
            id="drawer-item-expirations"
            type="button"
            onClick={() => {
              onSelectTab('expirations');
              onClose();
            }}
            className={`w-full flex items-center justify-between p-3 rounded-2xl border text-left cursor-pointer transition-all ${
              expirySummary.hasAlerts
                ? 'bg-rose-950/40 border-rose-500/70 shadow-lg shadow-rose-950/40'
                : 'bg-stone-950/70 border-stone-800 hover:border-stone-700'
            }`}
          >
            <div className="flex items-center space-x-3">
              <div className={`p-2 rounded-xl border ${
                expirySummary.hasAlerts
                  ? 'bg-rose-500/20 text-rose-300 border-rose-500/50'
                  : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
              }`}>
                <Calendar className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <span className="text-xs font-bold text-white block">Scadenze Prodotti &amp; Lotti</span>
                  {expirySummary.hasAlerts && (
                    <span className="inline-flex items-center space-x-1 px-1.5 py-0.2 rounded-full text-3xs font-black bg-rose-500 text-white animate-pulse">
                      <AlertTriangle className="w-2.5 h-2.5" />
                      <span>{expirySummary.activeAlertsCount} ALLERT</span>
                    </span>
                  )}
                </div>
                <span className="text-2xs text-stone-400 block mt-0.5">
                  {expirySummary.hasAlerts
                    ? `⚠️ ${expirySummary.activeAlertsCount} lotti in scadenza entro 14 giorni o scaduti!`
                    : 'Controllo date automatiche lotti d\'acquisto'}
                </span>
              </div>
            </div>
            <span className="text-stone-500 text-xs">›</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectTab('spirals_monitor');
              onClose();
            }}
            className="w-full flex items-center justify-between p-3 rounded-2xl bg-stone-950/70 border border-purple-800/40 hover:border-purple-700 text-left cursor-pointer"
          >
            <div className="flex items-center space-x-3">
              <div className="p-2 rounded-xl bg-purple-500/10 text-purple-400 border border-purple-500/30">
                <Sliders className="w-5 h-5" />
              </div>
              <div>
                <span className="text-xs font-bold text-white block">Controllo Spirali per Distributore</span>
                <span className="text-2xs text-stone-400">Storico finanziario, spirali attive e chiuse</span>
              </div>
            </div>
            <span className="text-stone-500 text-xs">›</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectTab('dashboard');
              onClose();
            }}
            className="w-full flex items-center justify-between p-3 rounded-2xl bg-stone-950/70 border border-stone-800 hover:border-stone-700 text-left cursor-pointer"
          >
            <div className="flex items-center space-x-3">
              <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                <BarChart3 className="w-5 h-5" />
              </div>
              <div>
                <span className="text-xs font-bold text-white block">Incassi &amp; Guadagni</span>
                <span className="text-2xs text-stone-400">Ricavi, COGS, periodo annuale e calendario</span>
              </div>
            </div>
            <span className="text-stone-500 text-xs">›</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectTab('analytics');
              onClose();
            }}
            className="w-full flex items-center justify-between p-3 rounded-2xl bg-stone-950/70 border border-blue-800/40 hover:border-blue-700 text-left cursor-pointer"
          >
            <div className="flex items-center space-x-3">
              <div className="p-2 rounded-xl bg-blue-500/10 text-blue-400 border border-blue-500/30">
                <PieChart className="w-5 h-5" />
              </div>
              <div>
                <span className="text-xs font-bold text-white block">Statistiche &amp; Grafici Vendite</span>
                <span className="text-2xs text-stone-400">Performance distributori, best seller e fasce orarie</span>
              </div>
            </div>
            <span className="text-stone-500 text-xs">›</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectTab('fixed_costs');
              onClose();
            }}
            className="w-full flex items-center justify-between p-3 rounded-2xl bg-stone-950/70 border border-emerald-800/40 hover:border-emerald-700 text-left cursor-pointer"
          >
            <div className="flex items-center space-x-3">
              <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                <Wallet className="w-5 h-5" />
              </div>
              <div>
                <span className="text-xs font-bold text-white block">Costi Fissi &amp; Guadagno Reale</span>
                <span className="text-2xs text-stone-400">Canoni, bollette, assicurazioni e utile effettivo</span>
              </div>
            </div>
            <span className="text-stone-500 text-xs">›</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectTab('purchases');
              onClose();
            }}
            className="w-full flex items-center justify-between p-3 rounded-2xl bg-stone-950/70 border border-stone-800 hover:border-stone-700 text-left cursor-pointer"
          >
            <div className="flex items-center space-x-3">
              <div className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
                <ShoppingCart className="w-5 h-5" />
              </div>
              <div>
                <span className="text-xs font-bold text-white block">Acquisti Fornitore &amp; Fatture</span>
                <span className="text-2xs text-stone-400">Registrazione carichi lotti con IVA</span>
              </div>
            </div>
            <span className="text-stone-500 text-xs">›</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectTab('products');
              onClose();
            }}
            className="w-full flex items-center justify-between p-3 rounded-2xl bg-stone-950/70 border border-stone-800 hover:border-stone-700 text-left cursor-pointer"
          >
            <div className="flex items-center space-x-3">
              <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/30">
                <Tag className="w-5 h-5" />
              </div>
              <div>
                <span className="text-xs font-bold text-white block">Catalogo Articoli &amp; Prezzi</span>
                <span className="text-2xs text-stone-400">Personalizzazione prodotti snack/bevande/caffè</span>
              </div>
            </div>
            <span className="text-stone-500 text-xs">›</span>
          </button>
        </div>

        {/* COPIA & BACKUP SICUREZZA */}
        <div className="py-3 border-t border-stone-800 space-y-2">
          <span className="text-2xs font-bold text-amber-300 uppercase tracking-wider block">
            Salvataggio &amp; Copia di Sicurezza
          </span>

          <button
            type="button"
            onClick={() => setIsRestoreModalOpen(true)}
            className="w-full flex items-center justify-center space-x-2 p-3 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 text-xs font-bold cursor-pointer shadow-xs"
          >
            <Upload className="w-4 h-4 text-amber-400" />
            <span>Carica / Ripristina Backup (JSON)</span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                exportBackupJSON();
                onClose();
              }}
              className="flex items-center justify-center space-x-2 p-3 rounded-2xl bg-stone-950 border border-stone-800 text-stone-200 hover:bg-stone-800 text-xs font-bold cursor-pointer"
            >
              <Download className="w-4 h-4 text-amber-400" />
              <span>Scarica Backup (JSON)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                exportSalesCSV();
                onClose();
              }}
              className="flex items-center justify-center space-x-2 p-3 rounded-2xl bg-stone-950 border border-stone-800 text-emerald-300 hover:bg-stone-800 text-xs font-bold cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Esporta CSV</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleRestoreSavedCopy}
            className="w-full flex items-center justify-center space-x-2 p-2.5 rounded-xl bg-stone-950 border border-stone-800 text-stone-300 hover:text-white text-2xs font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Ripristina Copia Salvata Iniziale</span>
          </button>
        </div>

        {/* CAMBIO MODALITÀ DESKTOP / TABLET / TELEFONO */}
        <div className="py-3 border-t border-stone-800 space-y-2">
          <span className="text-2xs font-bold text-stone-400 uppercase tracking-wider block">
            Visualizzazione Schermo
          </span>

          <div className="grid grid-cols-2 gap-2">
            {onSwitchToTablet && (
              <button
                type="button"
                onClick={() => {
                  onSwitchToTablet();
                  onClose();
                }}
                className="flex items-center justify-center space-x-1.5 p-3 rounded-2xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-bold text-xs border border-amber-500/40 cursor-pointer active:scale-95"
              >
                <Tablet className="w-4 h-4 text-amber-400" />
                <span>Vista Tablet</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onSwitchToDesktop();
                onClose();
              }}
              className="flex items-center justify-center space-x-1.5 p-3 rounded-2xl bg-stone-800 hover:bg-stone-700 text-white font-bold text-xs border border-stone-700 cursor-pointer active:scale-95"
            >
              <Monitor className="w-4 h-4 text-cyan-400" />
              <span>Vista Desktop</span>
            </button>
          </div>
        </div>

        {/* AZZERAMENTO TOTALE */}
        <div className="pt-2 border-t border-stone-800">
          <button
            type="button"
            onClick={() => {
              if (window.confirm('Attenzione: confermi di voler azzerare tutti i dati a zero?')) {
                resetAllDataToZero();
                onClose();
              }
            }}
            className="w-full text-center py-2 text-rose-400 text-2xs hover:underline cursor-pointer"
          >
            Azzera completamente tutti i contatori e lo storico a 0
          </button>
        </div>
      </div>

      <BackupRestoreModal
        isOpen={isRestoreModalOpen}
        onClose={() => setIsRestoreModalOpen(false)}
      />
    </div>
  );
};
