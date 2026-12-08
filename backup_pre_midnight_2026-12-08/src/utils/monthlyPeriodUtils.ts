import {
  AccountingPeriod,
  FixedCost,
  MonthlyClosureReport,
  MonthlyMachineSummary,
  MonthlyProductSummary,
  Product,
  PurchaseBatch,
  RestockSession,
  VendingMachine,
} from '../types';
import { costoUnitarioLotto, oggiLocale, getMachineDisplayName } from './vendingUtils';

export const ITALIAN_MONTHS = [
  'Gennaio',
  'Febbraio',
  'Marzo',
  'Aprile',
  'Maggio',
  'Giugno',
  'Luglio',
  'Agosto',
  'Settembre',
  'Ottobre',
  'Novembre',
  'Dicembre',
] as const;

export function buildPeriodId(year: number, month: number): string {
  const m = String(Math.max(1, Math.min(12, Math.round(month)))).padStart(2, '0');
  return `${year}-${m}`;
}

export function formatPeriodLabel(year: number, month: number): string {
  const idx = Math.max(0, Math.min(11, Math.round(month) - 1));
  return `${ITALIAN_MONTHS[idx]} ${year}`;
}

export function createAccountingPeriod(year: number, month: number, openedAt?: string): AccountingPeriod {
  return {
    id: buildPeriodId(year, month),
    year,
    month,
    label: formatPeriodLabel(year, month),
    openedAt: openedAt || new Date().toISOString(),
    status: 'open',
  };
}

export function getDefaultActivePeriod(): AccountingPeriod {
  const today = oggiLocale(); // YYYY-MM-DD
  const [yStr, mStr] = today.split('-');
  const year = parseInt(yStr, 10) || new Date().getFullYear();
  const month = parseInt(mStr, 10) || (new Date().getMonth() + 1);
  return createAccountingPeriod(year, month);
}

export function getNextMonth(year: number, month: number): { year: number; month: number } {
  if (month >= 12) return { year: year + 1, month: 1 };
  return { year, month: month + 1 };
}

export function getPreviousMonth(year: number, month: number): { year: number; month: number } {
  if (month <= 1) return { year: year - 1, month: 12 };
  return { year, month: month - 1 };
}

export function computeMonthlyFixedCostsEstimate(fixedCosts: FixedCost[]): number {
  let monthlyTotal = 0;
  for (const fc of fixedCosts) {
    if (fc.autoDeduction === false) continue;
    const amt = Number(fc.amount) || 0;
    if (amt <= 0) continue;
    switch (fc.recurrence) {
      case 'mensile':
        monthlyTotal += amt;
        break;
      case 'bimestrale':
        monthlyTotal += amt / 2;
        break;
      case 'trimestrale':
        monthlyTotal += amt / 3;
        break;
      case 'annuale':
        monthlyTotal += amt / 12;
        break;
      case 'una_tantum':
        break;
    }
  }
  return Number(monthlyTotal.toFixed(2));
}

/**
 * Restituisce tutte le sessioni di carico/vendita appartenenti a un determinato mese contabile.
 * - Include tutte le sessioni etichettate con `periodId === period.id`.
 * - Per retrocompatibilità con lo storico precedente all'introduzione dei periodi,
 *   include anche le sessioni senza `periodId` la cui data locale corrisponde a `period.id`
 *   e che non sono già state incluse in una chiusura precedente.
 */
export function getSessionsForPeriod(
  restockHistory: RestockSession[],
  period: Pick<AccountingPeriod, 'id' | 'year' | 'month'>,
  existingClosures: MonthlyClosureReport[] = []
): RestockSession[] {
  const alreadyClosedSessionIds = new Set<string>();
  for (const c of existingClosures) {
    if (c.periodId === period.id) continue;
    for (const sid of c.closingSessionIds || []) {
      alreadyClosedSessionIds.add(sid);
    }
  }

  return restockHistory.filter(session => {
    if (session.periodId) {
      return session.periodId === period.id;
    }
    if (alreadyClosedSessionIds.has(session.id)) {
      return false;
    }
    const d = new Date(session.timestamp);
    if (isNaN(d.getTime())) return false;
    const sessionPeriodId = buildPeriodId(d.getFullYear(), d.getMonth() + 1);
    return sessionPeriodId === period.id;
  });
}

export interface MonthlyAggregatedMetrics {
  totalUnitsSold: number;
  totalUnitsRemoved: number;
  totalRevenue: number;
  totalCost: number;
  totalRemovedLoss: number;
  grossProfit: number;
  fixedCostsMonthlyEstimate: number;
  netProfitAfterFixedCosts: number;
  warehouseClosingUnits: number;
  warehouseClosingValue: number;
  machinesClosingUnits: number;
  sessionsCount: number;
  machineSummaries: MonthlyMachineSummary[];
  productSummaries: MonthlyProductSummary[];
}

export function buildMonthlyAggregatedMetrics(
  sessions: RestockSession[],
  machines: VendingMachine[],
  products: Product[],
  purchases: PurchaseBatch[],
  fixedCosts: FixedCost[]
): MonthlyAggregatedMetrics {
  const productMap = new Map<string, Product>();
  products.forEach(p => productMap.set(p.id, p));

  // 1. Riepilogo per distributore
  const machineSummaryMap = new Map<string, MonthlyMachineSummary>();
  for (const m of machines) {
    const closingTotalStock = (m.slots || []).reduce((acc, s) => acc + Math.max(0, s.currentStock || 0), 0);
    machineSummaryMap.set(m.id, {
      machineId: m.id,
      machineCode: m.code,
      machineName: getMachineDisplayName(m),
      machineType: m.type,
      unitsSold: 0,
      revenue: 0,
      cost: 0,
      removedLoss: 0,
      profit: 0,
      closingTotalStock,
      sessionsCount: 0,
      coffeeDispenses: m.type === 'caffe_calde' ? 0 : undefined,
    });
  }

  // 2. Mappa prodotti: inizializza TUTTI i prodotti attualmente presenti nei distributori
  //    (così nel riepilogo mensile appaiono anche i prodotti con 1 sola vendita o 0 vendite!)
  interface ProdAcc {
    productId: string;
    productName: string;
    category: Product['category'];
    machineNamesSet: Set<string>;
    spiralLabelsSet: Set<string>;
    unitsSold: number;
    unitsRemoved: number;
    revenue: number;
    cost: number;
    removedLoss: number;
    profit: number;
    closingMachineStock: number;
    closingWarehouseStock: number;
  }

  const prodAccMap = new Map<string, ProdAcc>();

  const ensureProdAcc = (productId: string, fallbackName?: string): ProdAcc => {
    const existing = prodAccMap.get(productId);
    if (existing) return existing;
    const p = productMap.get(productId);
    const created: ProdAcc = {
      productId,
      productName: p?.name || fallbackName || 'Prodotto',
      category: p?.category || 'snack_dolci',
      machineNamesSet: new Set<string>(),
      spiralLabelsSet: new Set<string>(),
      unitsSold: 0,
      unitsRemoved: 0,
      revenue: 0,
      cost: 0,
      removedLoss: 0,
      profit: 0,
      closingMachineStock: 0,
      closingWarehouseStock: Math.max(0, p?.warehouseStock || 0),
    };
    prodAccMap.set(productId, created);
    return created;
  };

  for (const m of machines) {
    for (const slot of m.slots || []) {
      const acc = ensureProdAcc(slot.productId);
      acc.machineNamesSet.add(getMachineDisplayName(m));
      if (slot.label) acc.spiralLabelsSet.add(slot.label);
      acc.closingMachineStock += Math.max(0, slot.currentStock || 0);
    }
  }

  // 3. Aggrega tutte le sessioni del periodo
  let totalUnitsSold = 0;
  let totalUnitsRemoved = 0;
  let totalRevenue = 0;
  let totalCost = 0;
  let totalRemovedLoss = 0;

  for (const session of sessions) {
    const mSum = machineSummaryMap.get(session.machineId) || {
      machineId: session.machineId,
      machineCode: session.machineCode,
      machineName: getMachineDisplayName({ id: session.machineId, code: session.machineCode, name: session.machineName }),
      machineType: (session.coffeeDispenses !== undefined ? 'caffe_calde' : 'snack_bevande') as VendingMachine['type'],
      unitsSold: 0,
      revenue: 0,
      cost: 0,
      removedLoss: 0,
      profit: 0,
      closingTotalStock: 0,
      sessionsCount: 0,
      coffeeDispenses: session.coffeeDispenses !== undefined ? 0 : undefined,
    };

    mSum.sessionsCount += 1;
    mSum.unitsSold += session.totalSold || 0;
    mSum.revenue = Number((mSum.revenue + (session.totalRevenue || 0)).toFixed(2));
    mSum.cost = Number((mSum.cost + (session.totalCost || 0)).toFixed(2));
    mSum.removedLoss = Number((mSum.removedLoss + (session.totalRemovedLoss || 0)).toFixed(2));
    mSum.profit = Number((mSum.profit + (session.totalProfit || 0)).toFixed(2));
    if (session.coffeeDispenses !== undefined) {
      mSum.coffeeDispenses = (mSum.coffeeDispenses || 0) + session.coffeeDispenses;
    }
    machineSummaryMap.set(mSum.machineId, mSum);

    totalUnitsSold += session.totalSold || 0;
    totalRevenue = Number((totalRevenue + (session.totalRevenue || 0)).toFixed(2));
    totalCost = Number((totalCost + (session.totalCost || 0)).toFixed(2));
    totalRemovedLoss = Number((totalRemovedLoss + (session.totalRemovedLoss || 0)).toFixed(2));

    const isCoffeeOnlySession =
      session.coffeeDispenses !== undefined &&
      (!session.items || session.items.every(it => (it.unitsSold || 0) === 0));

    const sessionMachineDisplay = getMachineDisplayName({ id: session.machineId, code: session.machineCode, name: session.machineName });

    if (isCoffeeOnlySession && (session.coffeeDispenses || 0) > 0) {
      const coffeeKey = `coffee-dispenses-${session.machineId}`;
      const cAcc = ensureProdAcc(coffeeKey, `Erogazioni ${sessionMachineDisplay}`);
      cAcc.category = 'caffe_calde';
      cAcc.machineNamesSet.add(sessionMachineDisplay);
      cAcc.unitsSold += session.coffeeDispenses || 0;
      cAcc.revenue = Number((cAcc.revenue + (session.totalRevenue || 0)).toFixed(2));
      cAcc.cost = Number((cAcc.cost + (session.totalCost || 0)).toFixed(2));
      cAcc.profit = Number((cAcc.profit + (session.totalProfit || 0)).toFixed(2));
    }

    for (const item of session.items || []) {
      const acc = ensureProdAcc(item.productId, item.productName);
      acc.machineNamesSet.add(sessionMachineDisplay);
      if (item.slotLabel) acc.spiralLabelsSet.add(item.slotLabel);
      acc.unitsSold += item.unitsSold || 0;
      acc.unitsRemoved += item.unitsRemoved || 0;
      acc.revenue = Number((acc.revenue + (item.revenue || 0)).toFixed(2));
      acc.cost = Number((acc.cost + (item.cost || 0)).toFixed(2));
      acc.removedLoss = Number((acc.removedLoss + (item.removedLoss || 0)).toFixed(2));
      acc.profit = Number((acc.profit + (item.profit || 0)).toFixed(2));
      totalUnitsRemoved += item.unitsRemoved || 0;
    }
  }

  const grossProfit = Number((totalRevenue - totalCost - totalRemovedLoss).toFixed(2));
  const fixedCostsMonthlyEstimate = computeMonthlyFixedCostsEstimate(fixedCosts);
  const netProfitAfterFixedCosts = Number((grossProfit - fixedCostsMonthlyEstimate).toFixed(2));

  // 4. Valore magazzino e giacenze nei distributori
  const activeProducts = products.filter(p => !p.archived);
  const activeProductIds = new Set(activeProducts.map(p => p.id));
  const warehouseClosingUnits = activeProducts.reduce((sum, p) => sum + Math.max(0, p.warehouseStock || 0), 0);
  const warehouseClosingValue = Number(
    purchases
      .reduce((sum, b) => (activeProductIds.has(b.productId) ? sum + Math.max(0, b.remainingUnits) * costoUnitarioLotto(b) : sum), 0)
      .toFixed(2)
  );
  const machinesClosingUnits = machines.reduce(
    (sum, m) => sum + (m.slots || []).reduce((sAcc, sl) => sAcc + Math.max(0, sl.currentStock || 0), 0),
    0
  );

  const productSummaries: MonthlyProductSummary[] = Array.from(prodAccMap.values())
    .map(acc => ({
      productId: acc.productId,
      productName: acc.productName,
      category: acc.category,
      machineNames: Array.from(acc.machineNamesSet),
      spiralLabels: Array.from(acc.spiralLabelsSet),
      unitsSold: acc.unitsSold,
      unitsRemoved: acc.unitsRemoved,
      revenue: acc.revenue,
      cost: acc.cost,
      removedLoss: acc.removedLoss,
      profit: acc.profit,
      marginPct: acc.revenue > 0 ? Number(((acc.profit / acc.revenue) * 100).toFixed(1)) : 0,
      closingMachineStock: acc.closingMachineStock,
      closingWarehouseStock: acc.closingWarehouseStock,
    }))
    .sort((a, b) => {
      if (b.unitsSold !== a.unitsSold) return b.unitsSold - a.unitsSold;
      if (b.revenue !== a.revenue) return b.revenue - a.revenue;
      return a.productName.localeCompare(b.productName, 'it');
    });

  return {
    totalUnitsSold,
    totalUnitsRemoved,
    totalRevenue,
    totalCost,
    totalRemovedLoss,
    grossProfit,
    fixedCostsMonthlyEstimate,
    netProfitAfterFixedCosts,
    warehouseClosingUnits,
    warehouseClosingValue,
    machinesClosingUnits,
    sessionsCount: sessions.length,
    machineSummaries: Array.from(machineSummaryMap.values()),
    productSummaries,
  };
}

export function exportMonthlyClosureCSV(report: MonthlyClosureReport): void {
  const esc = (val: string | number | undefined | null) => {
    const str = String(val ?? '');
    if (str.includes(';') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const numIt = (n: number) => n.toFixed(2).replace('.', ',');

  const lines: string[] = [
    `CHIUSURA MENSILE;${esc(report.label)}`,
    `Periodo ID;${esc(report.periodId)}`,
    `Data Chiusura;${esc(new Date(report.closedAt).toLocaleString('it-IT'))}`,
    `Pezzi Venduti Totali;${report.totalUnitsSold}`,
    `Incasso Lordo (€);${numIt(report.totalRevenue)}`,
    `Costo Merci FIFO (€);${numIt(report.totalCost)}`,
    `Scarti/Scaduti (€);${numIt(report.totalRemovedLoss)}`,
    `Utile Lordo (€);${numIt(report.grossProfit)}`,
    `Costi Fissi Mensili (€);${numIt(report.fixedCostsMonthlyEstimate)}`,
    `Utile Netto Stimato (€);${numIt(report.netProfitAfterFixedCosts)}`,
    '',
    'RIEPILOGO PER DISTRIBUTORE',
    'Distributore;Codice;Pezzi Venduti;Incasso (€);Costo FIFO (€);Utile (€);Scorta Finale',
    ...report.machineSummaries.map(m =>
      [
        esc(getMachineDisplayName({ id: m.machineId, code: m.machineCode, name: m.machineName })),
        esc(m.machineCode),
        m.unitsSold,
        numIt(m.revenue),
        numIt(m.cost),
        numIt(m.profit),
        m.closingTotalStock,
      ].join(';')
    ),
    '',
    'DETTAGLIO PRODOTTI DEL MESE',
    'Prodotto;Distributori;Spirali;Pezzi Venduti;Tolti/Scaduti;Incasso (€);Costo FIFO (€);Utile (€);Margine %;Rimasti Distributore;Rimasti Magazzino',
    ...report.productSummaries.map(p =>
      [
        esc(p.productName),
        esc(Array.from(new Set(p.machineNames.map(mn => getMachineDisplayName({ name: mn })))).join(', ')),
        esc(p.spiralLabels.join(', ')),
        p.unitsSold,
        p.unitsRemoved,
        numIt(p.revenue),
        numIt(p.cost),
        numIt(p.profit),
        `${p.marginPct.toFixed(1).replace('.', ',')}%`,
        p.closingMachineStock,
        p.closingWarehouseStock,
      ].join(';')
    ),
  ];

  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `chiusura_mensile_${report.periodId}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
