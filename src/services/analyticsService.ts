import type {
  DateRangeFilter,
  ProductWithInventory,
  StockMovement,
  TransactionDetail,
} from '@/types/models';
import type { DashboardSummary } from '@/types/repositories';
import { getPaymentMethodLabel, roundCurrency } from '@/lib/utils';

interface AnalyticsInput {
  transactions: TransactionDetail[];
  products: ProductWithInventory[];
  customersCount: number;
  movements: StockMovement[];
  range: DateRangeFilter;
}

function toDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toWeekLabel(date: Date): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(d.setDate(diff));
  return `Wk of ${monday.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}

function toMonthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

// Derives all dashboard KPIs, charts, and report tables exclusively from transaction and catalog data.
export function computeDashboardSummary(input: AnalyticsInput): DashboardSummary {
  const startTs = new Date(input.range.startDate).getTime();
  const endTs = new Date(input.range.endDate).getTime();

  const inRange = input.transactions.filter((t) => {
    const ts = new Date(t.createdAt).getTime();
    return ts >= startTs && ts <= endTs;
  });

  const completed = inRange.filter((t) => t.status === 'completed');
  const voided = inRange.filter((t) => t.status === 'voided');
  const refunded = inRange.filter((t) => t.status === 'refunded');

  // Gross sales include completed and refunded subtotals before discounts and refunds.
  const grossSales = roundCurrency(
    [...completed, ...refunded].reduce((sum, t) => sum + t.subtotal, 0)
  );
  const discounts = roundCurrency(
    [...completed, ...refunded].reduce((sum, t) => sum + t.discountAmount, 0)
  );
  const refunds = roundCurrency(refunded.reduce((sum, t) => sum + t.totalAmount, 0));
  const netSales = roundCurrency(completed.reduce((sum, t) => sum + t.totalAmount, 0));
  const completedTax = roundCurrency(completed.reduce((sum, t) => sum + t.taxAmount, 0));
  const totalCost = roundCurrency(
    completed.reduce(
      (sum, t) =>
        sum +
        t.items.reduce(
          (itemSum, item) => itemSum + roundCurrency(item.costPriceSnapshot * item.quantity),
          0
        ),
      0
    )
  );
  const totalNetGross = roundCurrency(totalCost + netSales);
  const revenueExTax = roundCurrency(netSales - completedTax);
  const totalIncome = roundCurrency(revenueExTax - totalCost);
  const profitMarginPercent =
    revenueExTax > 0 ? roundCurrency((totalIncome / revenueExTax) * 100) : 0;
  const averageTransactionValue =
    completed.length > 0 ? roundCurrency(netSales / completed.length) : 0;

  const activeProducts = input.products.filter((p) => p.isActive);
  const lowStockAlerts = activeProducts
    .filter((p) => p.stockStatus === 'low_stock' || p.stockStatus === 'out_of_stock')
    .sort((a, b) => a.quantityOnHand - b.quantityOnHand);
  const lowStockProducts = activeProducts.filter((p) => p.stockStatus === 'low_stock').length;
  const outOfStockProducts = activeProducts.filter((p) => p.stockStatus === 'out_of_stock').length;

  // Build daily sales trend covering the selected range or at least 7 days for single-day presets.
  const dailyMap = new Map<string, { label: string; grossSales: number; netSales: number; transactions: number }>();
  const trendStart = new Date(startTs);
  const trendEnd = new Date(endTs);
  const spanDays = Math.max(1, Math.round((endTs - startTs) / 86400000));
  const effectiveTrendStart =
    spanDays <= 1 ? new Date(trendEnd.getTime() - 6 * 86400000) : trendStart;

  const cursor = new Date(
    effectiveTrendStart.getFullYear(),
    effectiveTrendStart.getMonth(),
    effectiveTrendStart.getDate()
  );
  const endCursor = new Date(trendEnd.getFullYear(), trendEnd.getMonth(), trendEnd.getDate());
  while (cursor <= endCursor) {
    const key = toDayKey(cursor);
    dailyMap.set(key, {
      label: cursor.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      grossSales: 0,
      netSales: 0,
      transactions: 0,
    });
    cursor.setDate(cursor.getDate() + 1);
  }

  for (const tx of input.transactions) {
    if (tx.status === 'voided') continue;
    const key = toDayKey(new Date(tx.createdAt));
    const bucket = dailyMap.get(key);
    if (!bucket) continue;
    bucket.grossSales = roundCurrency(bucket.grossSales + tx.subtotal);
    if (tx.status === 'completed') {
      bucket.netSales = roundCurrency(bucket.netSales + tx.totalAmount);
      bucket.transactions += 1;
    }
  }

  const dailySalesTrend = Array.from(dailyMap.entries()).map(([date, v]) => ({
    date,
    ...v,
  }));

  // Build weekly sales performance across the most recent 6 weeks.
  const weeklyMap = new Map<string, { order: number; grossSales: number; netSales: number; transactions: number }>();
  const sixWeeksAgo = Date.now() - 42 * 86400000;
  for (const tx of input.transactions) {
    const ts = new Date(tx.createdAt).getTime();
    if (ts < sixWeeksAgo || tx.status === 'voided') continue;
    const d = new Date(ts);
    const label = toWeekLabel(d);
    const entry = weeklyMap.get(label) ?? { order: ts, grossSales: 0, netSales: 0, transactions: 0 };
    entry.grossSales = roundCurrency(entry.grossSales + tx.subtotal);
    if (tx.status === 'completed') {
      entry.netSales = roundCurrency(entry.netSales + tx.totalAmount);
      entry.transactions += 1;
    }
    weeklyMap.set(label, entry);
  }
  const weeklySalesPerformance = Array.from(weeklyMap.entries())
    .sort((a, b) => a[1].order - b[1].order)
    .map(([week, v]) => ({
      week,
      grossSales: v.grossSales,
      netSales: v.netSales,
      transactions: v.transactions,
    }));

  // Build monthly revenue across all available transaction months.
  const monthlyMap = new Map<string, { label: string; grossSales: number; netSales: number; refunds: number }>();
  for (const tx of input.transactions) {
    if (tx.status === 'voided') continue;
    const d = new Date(tx.createdAt);
    const key = toMonthKey(d);
    const label = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
    const entry = monthlyMap.get(key) ?? { label, grossSales: 0, netSales: 0, refunds: 0 };
    entry.grossSales = roundCurrency(entry.grossSales + tx.subtotal);
    if (tx.status === 'completed') {
      entry.netSales = roundCurrency(entry.netSales + tx.totalAmount);
    } else if (tx.status === 'refunded') {
      entry.refunds = roundCurrency(entry.refunds + tx.totalAmount);
    }
    monthlyMap.set(key, entry);
  }
  const monthlyRevenue = Array.from(monthlyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([, v]) => ({
      month: v.label,
      grossSales: v.grossSales,
      netSales: v.netSales,
      refunds: v.refunds,
    }));

  // Aggregate product, category, payment method, and cashier stats for the selected range.
  const productAgg = new Map<
    string,
    {
      productId: string | null;
      name: string;
      sku: string;
      categoryName: string;
      quantitySold: number;
      cost: number;
      revenue: number;
      profit: number;
      isQuickSale: boolean;
    }
  >();
  const categoryAgg = new Map<string, { revenue: number; quantitySold: number }>();
  const paymentAgg = new Map<string, { amount: number; count: number }>();
  const cashierAgg = new Map<
    string,
    {
      cashierId: string;
      cashierName: string;
      transactions: number;
      completedTransactions: number;
      voidedCount: number;
      refundedCount: number;
      grossSales: number;
      discounts: number;
      netSales: number;
    }
  >();

  let totalCategoryRevenue = 0;
  let totalPaymentAmount = 0;

  for (const tx of inRange) {
    const cEntry = cashierAgg.get(tx.cashierId) ?? {
      cashierId: tx.cashierId,
      cashierName: tx.cashierName,
      transactions: 0,
      completedTransactions: 0,
      voidedCount: 0,
      refundedCount: 0,
      grossSales: 0,
      discounts: 0,
      netSales: 0,
    };
    cEntry.transactions += 1;
    if (tx.status === 'voided') cEntry.voidedCount += 1;
    if (tx.status === 'refunded') {
      cEntry.refundedCount += 1;
      cEntry.grossSales = roundCurrency(cEntry.grossSales + tx.subtotal);
      cEntry.discounts = roundCurrency(cEntry.discounts + tx.discountAmount);
    }
    if (tx.status === 'completed') {
      cEntry.completedTransactions += 1;
      cEntry.grossSales = roundCurrency(cEntry.grossSales + tx.subtotal);
      cEntry.discounts = roundCurrency(cEntry.discounts + tx.discountAmount);
      cEntry.netSales = roundCurrency(cEntry.netSales + tx.totalAmount);

      const legs = tx.payments && tx.payments.length > 0 ? tx.payments : [tx.payment];
      for (const leg of legs) {
        const pKey = String(leg.method || 'cash').trim().toLowerCase();
        const pEntry = paymentAgg.get(pKey) ?? { amount: 0, count: 0 };
        pEntry.amount = roundCurrency(pEntry.amount + leg.amountDue);
        pEntry.count += 1;
        paymentAgg.set(pKey, pEntry);
        totalPaymentAmount = roundCurrency(totalPaymentAmount + leg.amountDue);
      }

      const discountRatio =
        tx.subtotal > 0 && tx.discountAmount > 0
          ? Math.min(1, tx.discountAmount / tx.subtotal)
          : 0;

      for (const item of tx.items) {
        const key = item.productId ?? `quick:${item.productNameSnapshot}`;
        const existing = productAgg.get(key) ?? {
          productId: item.productId,
          name: item.productNameSnapshot,
          sku: item.skuSnapshot ?? 'QUICK-SALE',
          categoryName: item.categoryNameSnapshot ?? 'Quick Sale',
          quantitySold: 0,
          cost: 0,
          revenue: 0,
          profit: 0,
          isQuickSale: item.isQuickSale,
        };
        const soldPieces = item.basePiecesQuantity ?? item.quantity;
        existing.quantitySold += soldPieces;
        const itemCost = roundCurrency(item.costPriceSnapshot * item.quantity);
        const itemDiscount = roundCurrency(item.lineTotal * discountRatio);
        const netLineRevenue = roundCurrency(Math.max(0, item.lineTotal - itemDiscount));
        existing.cost = roundCurrency(existing.cost + itemCost);
        existing.revenue = roundCurrency(existing.revenue + item.lineTotal);
        existing.profit = roundCurrency(existing.profit + (netLineRevenue - itemCost));
        productAgg.set(key, existing);

        const catName = item.categoryNameSnapshot ?? 'Uncategorized';
        const catEntry = categoryAgg.get(catName) ?? { revenue: 0, quantitySold: 0 };
        catEntry.revenue = roundCurrency(catEntry.revenue + item.lineTotal);
        catEntry.quantitySold += soldPieces;
        categoryAgg.set(catName, catEntry);
        totalCategoryRevenue = roundCurrency(totalCategoryRevenue + item.lineTotal);
      }
    }
    cashierAgg.set(tx.cashierId, cEntry);
  }

  const bestSellingProducts = Array.from(productAgg.values()).sort((a, b) => b.revenue - a.revenue);

  const salesByCategory = Array.from(categoryAgg.entries())
    .map(([categoryName, v]) => ({
      categoryName,
      revenue: v.revenue,
      quantitySold: v.quantitySold,
      sharePercent:
        totalCategoryRevenue > 0 ? roundCurrency((v.revenue / totalCategoryRevenue) * 100) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const paymentMethodDistribution = Array.from(paymentAgg.entries())
    .map(([method, v]) => ({
      method,
      label: getPaymentMethodLabel(method),
      amount: v.amount,
      count: v.count,
      sharePercent:
        totalPaymentAmount > 0 ? roundCurrency((v.amount / totalPaymentAmount) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const cashierPerformance = Array.from(cashierAgg.values())
    .map((c) => ({
      ...c,
      avgTicket:
        c.completedTransactions > 0 ? roundCurrency(c.netSales / c.completedTransactions) : 0,
    }))
    .sort((a, b) => b.netSales - a.netSales);

  const recentTransactions = [...inRange]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 8);

  const recentMovements = [...input.movements]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 8);

  return {
    kpis: {
      grossSales,
      discounts,
      refunds,
      netSales,
      totalCost,
      totalNetGross,
      totalIncome,
      profitMarginPercent,
      totalTransactions: inRange.length,
      completedTransactions: completed.length,
      voidedTransactions: voided.length,
      refundedTransactions: refunded.length,
      averageTransactionValue,
      totalProducts: activeProducts.length,
      lowStockProducts,
      outOfStockProducts,
      totalCustomers: input.customersCount,
    },
    dailySalesTrend,
    weeklySalesPerformance,
    monthlyRevenue,
    bestSellingProducts,
    salesByCategory,
    paymentMethodDistribution,
    cashierPerformance,
    recentTransactions,
    lowStockAlerts,
    recentMovements,
  };
}
