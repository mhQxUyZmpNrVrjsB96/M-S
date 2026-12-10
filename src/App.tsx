import React, { useState, useEffect } from 'react';
import { VendingProvider } from './context/VendingContext';
import type { NavTab } from './components/Navbar';
import { MidnightDesktopShell } from './components/MidnightDesktopShell';
import { QuickStoreRestock } from './components/QuickStoreRestock';
import { ProfitsDashboard } from './components/ProfitsDashboard';
import { StockMonitor } from './components/StockMonitor';
import { WarehouseStockView } from './components/WarehouseStockView';
import { ProductCatalog } from './components/ProductCatalog';
import { PurchasesManager } from './components/PurchasesManager';
import { RestockModal } from './components/RestockModal';
import { UndoNotificationBanner } from './components/UndoNotificationBanner';
import { MaintenanceManager } from './components/MaintenanceManager';
import { ExpirationsManager } from './components/ExpirationsManager';
import { SpiralsFinancialMonitor } from './components/SpiralsFinancialMonitor';
import { AnalyticsDashboard } from './components/AnalyticsDashboard';
import { FixedCostsManager } from './components/FixedCostsManager';
import { MonthlyClosureView } from './components/MonthlyClosureView';
import { TimeClockManager } from './components/TimeClockManager';
import { MobileAppLayout } from './components/mobile/MobileAppLayout';
import { TabletAppLayout } from './components/tablet/TabletAppLayout';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StorageErrorBanner } from './components/StorageErrorBanner';

function MainLayout() {
  const [currentTab, setCurrentTab] = useState<NavTab>('quick_restock');
  
  // Modalità di visualizzazione: 'desktop', 'tablet' o 'mobile'
  const [viewMode, setViewMode] = useState<'desktop' | 'tablet' | 'mobile'>(() => {
    try {
      const saved = localStorage.getItem('vending_view_mode');
      if (saved === 'desktop' || saved === 'tablet' || saved === 'mobile') return saved;
      if (typeof window !== 'undefined') {
        if (window.innerWidth < 640) return 'mobile';
        if (window.innerWidth < 1024) return 'tablet';
      }
      return 'desktop';
    } catch {
      return 'desktop';
    }
  });

  const handleSetViewMode = (mode: 'desktop' | 'tablet' | 'mobile') => {
    setViewMode(mode);
    try {
      localStorage.setItem('vending_view_mode', mode);
    } catch (e) {
      console.error(e);
    }
  };

  // 1. Modalità Telefono (Smartphone Mobile-First)
  if (viewMode === 'mobile') {
    return (
      <ErrorBoundary
        fallbackTitle="Visualizzazione Mobile"
        onSwitchToDesktop={() => handleSetViewMode('desktop')}
      >
        <MobileAppLayout
          currentTab={currentTab}
          onSelectTab={setCurrentTab}
          onSwitchToDesktop={() => handleSetViewMode('desktop')}
          onSwitchToTablet={() => handleSetViewMode('tablet')}
        />
        {/* Modali globali */}
        <RestockModal />
        <UndoNotificationBanner />
      </ErrorBoundary>
    );
  }

  // 2. Modalità Tablet (Touchscreen intermedio 768px-1024px con barra touch)
  if (viewMode === 'tablet') {
    return (
      <ErrorBoundary
        fallbackTitle="Visualizzazione Tablet"
        onSwitchToDesktop={() => handleSetViewMode('desktop')}
      >
        <TabletAppLayout
          currentTab={currentTab}
          onSelectTab={setCurrentTab}
          onSwitchToDesktop={() => handleSetViewMode('desktop')}
          onSwitchToMobile={() => handleSetViewMode('mobile')}
        />
        {/* Modali globali */}
        <RestockModal />
        <UndoNotificationBanner />
      </ErrorBoundary>
    );
  }

  // 3. Modalità Desktop Midnight Glass con barra laterale sinistra
  return (
    <>
      <MidnightDesktopShell
        currentTab={currentTab}
        onSelectTab={setCurrentTab}
        onSwitchToMobile={() => handleSetViewMode('mobile')}
        onSwitchToTablet={() => handleSetViewMode('tablet')}
      >
        {currentTab === 'quick_restock' && <QuickStoreRestock />}
        {currentTab === 'stock' && <StockMonitor onNavigateToWarehouse={() => setCurrentTab('warehouse')} />}
        {currentTab === 'spirals_monitor' && <SpiralsFinancialMonitor />}
        {currentTab === 'maintenance' && <MaintenanceManager />}
        {currentTab === 'warehouse' && <WarehouseStockView onNavigateToPurchases={() => setCurrentTab('purchases')} />}
        {currentTab === 'purchases' && <PurchasesManager />}
        {currentTab === 'dashboard' && <ProfitsDashboard />}
        {currentTab === 'analytics' && <AnalyticsDashboard />}
        {currentTab === 'fixed_costs' && <FixedCostsManager />}
        {currentTab === 'monthly_closure' && <MonthlyClosureView />}
        {currentTab === 'time_clock' && <TimeClockManager />}
        {currentTab === 'products' && <ProductCatalog />}
        {currentTab === 'expirations' && <ExpirationsManager onNavigateToPurchases={() => setCurrentTab('purchases')} />}
      </MidnightDesktopShell>

      {/* Global Restock & Reconciliation Modal */}
      <RestockModal />

      {/* Floating Undo Notification Toast */}
      <UndoNotificationBanner />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <VendingProvider>
        <div className="midnight-theme min-h-screen">
          <StorageErrorBanner />
          <MainLayout />
        </div>
      </VendingProvider>
    </ErrorBoundary>
  );
}

