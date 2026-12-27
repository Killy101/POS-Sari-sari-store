import type { DateRangeFilter } from '../../../src/types/models';
import type { DashboardSummary, ReportsRepository } from '../../../src/types/repositories';
import { getPaymentMethodLabel, roundCurrency } from '../../../src/lib/utils';
import { getDatabase } from '../connection';
import {
  hydrateSalesBatchSync,
  mapMovementRow,
  mapProductRow,
  readSettingsSync,
} from './helpers';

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

// Computes dashboard KPIs, charts, and rankings using SQL aggregations and bounded queries.
export const sqliteReportsRepo: ReportsRepository = {
  async getDashboardSummary(range: DateRangeFilter): Promise<DashboardSummary> {
    const db = getDatabase();
    const settings = readSettingsSync(db);
    const { startDate, endDate } = range;

    // 1. SQL KPI aggregation for the selected date range.
    const kpiRow = db
      .prepare(
        `SELECT
           COUNT(*) AS total_tx,
           COUNT(CASE WHEN status = 'completed' THEN 1 END) AS completed_tx,
           COUNT(CASE WHEN status = 'voided' THEN 1 END) AS voided_tx,
           COUNT(CASE WHEN status = 'refunded' THEN 1 END) AS refunded_tx,
           COALESCE(SUM(CASE WHEN status IN ('completed', 'refunded') THEN subtotal ELSE 0 END), 0) AS gross_sales,
           COALESCE(SUM(CASE WHEN status IN ('completed', 'refunded') THEN discount_amount ELSE 0 END), 0) AS discounts,
           COALESCE(SUM(CASE WHEN status = 'refunded' THEN total_amount ELSE 0 END), 0) AS refunds,
           COALESCE(SUM(CASE WHEN status = 'completed' THEN total_amount ELSE 0 END), 0) AS net_sales,
           COALESCE(SUM(CASE WHEN status = 'completed' THEN tax_amount ELSE 0 END), 0) AS completed_tax
         FROM sales
         WHERE created_at >= ? AND created_at <= ?;`
      )
      .get(startDate, endDate);

    const costRow = db
      .prepare(
        `SELECT COALESCE(SUM(si.cost_price_snapshot * si.quantity), 0) AS total_cost
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         WHERE s.status = 'completed' AND s.created_at >= ? AND s.created_at <= ?;`
      )
      .get(startDate, endDate);

    const completedTransactions = Number(kpiRow?.completed_tx ?? 0);
    const netSales = roundCurrency(Number(kpiRow?.net_sales ?? 0));
    const completedTax = roundCurrency(Number(kpiRow?.completed_tax ?? 0));
    const totalCost = roundCurrency(Number(costRow?.total_cost ?? 0));
    const totalNetGross = roundCurrency(totalCost + netSales);
    const revenueExTax = roundCurrency(netSales - completedTax);
    const totalIncome = roundCurrency(revenueExTax - totalCost);
    const profitMarginPercent =
      revenueExTax > 0 ? roundCurrency((totalIncome / revenueExTax) * 100) : 0;
    const averageTransactionValue =
      completedTransactions > 0 ? roundCurrency(netSales / completedTransactions) : 0;

    // 2. Inventory counts and low-stock alerts via SQL.
    const productCountRow = db
      .prepare(
        `SELECT
           COUNT(*) AS total_products,
           COUNT(CASE WHEN COALESCE(i.quantity_on_hand, 0) > 0 AND COALESCE(i.quantity_on_hand, 0) <= COALESCE(i.reorder_level, ?) THEN 1 END) AS low_stock,
           COUNT(CASE WHEN COALESCE(i.quantity_on_hand, 0) <= 0 THEN 1 END) AS out_of_stock
         FROM products p
         LEFT JOIN inventory i ON i.product_id = p.id
         WHERE p.is_active = 1 AND p.deleted_at IS NULL;`
      )
      .get(settings.inventory.defaultReorderLevel);

    const lowStockRows = db
      .prepare(
        `SELECT p.*, c.name AS category_name,
                COALESCE(i.quantity_on_hand, 0) AS quantity_on_hand,
                COALESCE(i.reorder_level, ?) AS reorder_level,
                i.updated_at AS inventory_updated_at
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         LEFT JOIN inventory i ON i.product_id = p.id
         WHERE p.is_active = 1 AND p.deleted_at IS NULL AND COALESCE(i.quantity_on_hand, 0) <= COALESCE(i.reorder_level, ?)
         ORDER BY COALESCE(i.quantity_on_hand, 0) ASC;`
      )
      .all(settings.inventory.defaultReorderLevel, settings.inventory.defaultReorderLevel);
    const lowStockAlerts = lowStockRows.map((r) =>
      mapProductRow(r, settings.inventory.defaultReorderLevel)
    );

    const custRow = db.prepare('SELECT COUNT(*) AS cnt FROM customers WHERE deleted_at IS NULL;').get();
    const totalCustomers = Number(custRow?.cnt ?? 0);

    // 3. Best selling products and category breakdown via SQL GROUP BY.
    const bestProductRows = db
      .prepare(
        `SELECT
           si.product_id,
           si.product_name_snapshot AS name,
           COALESCE(si.sku_snapshot, 'QUICK-SALE') AS sku,
           COALESCE(si.category_name_snapshot, 'Quick Sale') AS category_name,
           MAX(si.is_quick_sale) AS is_quick_sale,
           SUM(COALESCE(si.base_pieces_quantity, si.quantity)) AS qty_sold,
           SUM(si.cost_price_snapshot * si.quantity) AS total_cost,
           SUM(si.line_total) AS revenue,
           SUM(
             CASE
               WHEN s.subtotal > 0
                 THEN si.line_total * MAX(0.0, 1.0 - MIN(1.0, s.discount_amount / s.subtotal))
               ELSE si.line_total
             END - (si.cost_price_snapshot * si.quantity)
           ) AS profit
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         WHERE s.status = 'completed' AND s.created_at >= ? AND s.created_at <= ?
         GROUP BY COALESCE(si.product_id, 'quick:' || si.product_name_snapshot)
         ORDER BY revenue DESC;`
      )
      .all(startDate, endDate);

    const bestSellingProducts = bestProductRows.map((r) => ({
      productId: r.product_id ? String(r.product_id) : null,
      name: String(r.name),
      sku: String(r.sku),
      categoryName: String(r.category_name),
      quantitySold: Number(r.qty_sold ?? 0),
      cost: roundCurrency(Number(r.total_cost ?? 0)),
      revenue: roundCurrency(Number(r.revenue ?? 0)),
      profit: roundCurrency(Number(r.profit ?? 0)),
      isQuickSale: Number(r.is_quick_sale) === 1,
    }));

    const catRows = db
      .prepare(
        `SELECT
           COALESCE(si.category_name_snapshot, 'Uncategorized') AS category_name,
           SUM(si.line_total) AS revenue,
           SUM(COALESCE(si.base_pieces_quantity, si.quantity)) AS qty_sold
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         WHERE s.status = 'completed' AND s.created_at >= ? AND s.created_at <= ?
         GROUP BY COALESCE(si.category_name_snapshot, 'Uncategorized')
         ORDER BY revenue DESC;`
      )
      .all(startDate, endDate);
    const totalCatRev = roundCurrency(catRows.reduce((s, r) => s + Number(r.revenue ?? 0), 0));
    const salesByCategory = catRows.map((r) => {
      const revenue = roundCurrency(Number(r.revenue ?? 0));
      return {
        categoryName: String(r.category_name),
        revenue,
        quantitySold: Number(r.qty_sold ?? 0),
        sharePercent: totalCatRev > 0 ? roundCurrency((revenue / totalCatRev) * 100) : 0,
      };
    });

    // 4. Payment method distribution across all single and split payment legs.
    const payRows = db
      .prepare(
        `SELECT
           lower(p.method) AS method,
           SUM(p.amount_due) AS amount,
           COUNT(*) AS cnt
         FROM payments p
         JOIN sales s ON s.id = p.sale_id
         WHERE s.status = 'completed' AND s.created_at >= ? AND s.created_at <= ?
         GROUP BY lower(p.method)
         ORDER BY amount DESC;`
      )
      .all(startDate, endDate);
    const totalPayAmt = roundCurrency(payRows.reduce((s, r) => s + Number(r.amount ?? 0), 0));
    const paymentMethodDistribution = payRows.map((r) => {
      const method = String(r.method);
      const amount = roundCurrency(Number(r.amount ?? 0));
      return {
        method,
        label: getPaymentMethodLabel(method),
        amount,
        count: Number(r.cnt ?? 0),
        sharePercent: totalPayAmt > 0 ? roundCurrency((amount / totalPayAmt) * 100) : 0,
      };
    });

    // 5. Cashier performance aggregation via SQL.
    const cashierRows = db
      .prepare(
        `SELECT
           cashier_id,
           MAX(cashier_name) AS cashier_name,
           COUNT(*) AS transactions,
           COUNT(CASE WHEN status = 'completed' THEN 1 END) AS completed_tx,
           COUNT(CASE WHEN status = 'voided' THEN 1 END) AS voided_cnt,
           COUNT(CASE WHEN status = 'refunded' THEN 1 END) AS refunded_cnt,
           COALESCE(SUM(CASE WHEN status IN ('completed', 'refunded') THEN subtotal ELSE 0 END), 0) AS gross_sales,
           COALESCE(SUM(CASE WHEN status IN ('completed', 'refunded') THEN discount_amount ELSE 0 END), 0) AS discounts,
           COALESCE(SUM(CASE WHEN status = 'completed' THEN total_amount ELSE 0 END), 0) AS net_sales
         FROM sales
         WHERE created_at >= ? AND created_at <= ?
         GROUP BY cashier_id
         ORDER BY net_sales DESC;`
      )
      .all(startDate, endDate);

    const cashierPerformance = cashierRows.map((r) => {
      const completedCnt = Number(r.completed_tx ?? 0);
      const cNet = roundCurrency(Number(r.net_sales ?? 0));
      return {
        cashierId: String(r.cashier_id),
        cashierName: String(r.cashier_name),
        transactions: Number(r.transactions ?? 0),
        completedTransactions: completedCnt,
        voidedCount: Number(r.voided_cnt ?? 0),
        refundedCount: Number(r.refunded_cnt ?? 0),
        grossSales: roundCurrency(Number(r.gross_sales ?? 0)),
        discounts: roundCurrency(Number(r.discounts ?? 0)),
        netSales: cNet,
        avgTicket: completedCnt > 0 ? roundCurrency(cNet / completedCnt) : 0,
      };
    });

    // 6. Lightweight trend query fetching only timestamp + numeric totals (no line-item hydration).
    const startTs = new Date(startDate).getTime();
    const endTs = new Date(endDate).getTime();
    const spanDays = Math.max(1, Math.round((endTs - startTs) / 86400000));
    const effectiveTrendStart =
      spanDays <= 1 ? new Date(endTs - 6 * 86400000) : new Date(startTs);

    const dailyMap = new Map<
      string,
      { label: string; grossSales: number; netSales: number; transactions: number }
    >();
    const cursor = new Date(
      effectiveTrendStart.getFullYear(),
      effectiveTrendStart.getMonth(),
      effectiveTrendStart.getDate()
    );
    const endCursor = new Date(
      new Date(endTs).getFullYear(),
      new Date(endTs).getMonth(),
      new Date(endTs).getDate()
    );
    while (cursor <= endCursor) {
      dailyMap.set(toDayKey(cursor), {
        label: cursor.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        grossSales: 0,
        netSales: 0,
        transactions: 0,
      });
      cursor.setDate(cursor.getDate() + 1);
    }

    const trendRows = db
      .prepare(
        "SELECT created_at, status, subtotal, total_amount FROM sales WHERE status != 'voided' ORDER BY created_at ASC;"
      )
      .all();

    const weeklyMap = new Map<
      string,
      { order: number; grossSales: number; netSales: number; transactions: number }
    >();
    const monthlyMap = new Map<
      string,
      { label: string; grossSales: number; netSales: number; refunds: number }
    >();
    const sixWeeksAgo = Date.now() - 42 * 86400000;

    for (const r of trendRows) {
      const createdAt = String(r.created_at);
      const status = String(r.status);
      const subtotal = Number(r.subtotal ?? 0);
      const totalAmount = Number(r.total_amount ?? 0);
      const d = new Date(createdAt);
      const ts = d.getTime();

      const dayBucket = dailyMap.get(toDayKey(d));
      if (dayBucket) {
        dayBucket.grossSales = roundCurrency(dayBucket.grossSales + subtotal);
        if (status === 'completed') {
          dayBucket.netSales = roundCurrency(dayBucket.netSales + totalAmount);
          dayBucket.transactions += 1;
        }
      }

      if (ts >= sixWeeksAgo) {
        const wLabel = toWeekLabel(d);
        const wEntry = weeklyMap.get(wLabel) ?? {
          order: ts,
          grossSales: 0,
          netSales: 0,
          transactions: 0,
        };
        wEntry.grossSales = roundCurrency(wEntry.grossSales + subtotal);
        if (status === 'completed') {
          wEntry.netSales = roundCurrency(wEntry.netSales + totalAmount);
          wEntry.transactions += 1;
        }
        weeklyMap.set(wLabel, wEntry);
      }

      const mKey = toMonthKey(d);
      const mLabel = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
      const mEntry = monthlyMap.get(mKey) ?? {
        label: mLabel,
        grossSales: 0,
        netSales: 0,
        refunds: 0,
      };
      mEntry.grossSales = roundCurrency(mEntry.grossSales + subtotal);
      if (status === 'completed') {
        mEntry.netSales = roundCurrency(mEntry.netSales + totalAmount);
      } else if (status === 'refunded') {
        mEntry.refunds = roundCurrency(mEntry.refunds + totalAmount);
      }
      monthlyMap.set(mKey, mEntry);
    }

    const dailySalesTrend = Array.from(dailyMap.entries()).map(([date, v]) => ({ date, ...v }));
    const weeklySalesPerformance = Array.from(weeklyMap.entries())
      .sort((a, b) => a[1].order - b[1].order)
      .map(([week, v]) => ({
        week,
        grossSales: v.grossSales,
        netSales: v.netSales,
        transactions: v.transactions,
      }));
    const monthlyRevenue = Array.from(monthlyMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([, v]) => ({
        month: v.label,
        grossSales: v.grossSales,
        netSales: v.netSales,
        refunds: v.refunds,
      }));

    // 7. Bounded recent transactions and stock movements (LIMIT 8).
    const recentSaleRows = db
      .prepare(
        'SELECT * FROM sales WHERE created_at >= ? AND created_at <= ? ORDER BY created_at DESC LIMIT 8;'
      )
      .all(startDate, endDate);
    const recentTransactions = hydrateSalesBatchSync(db, recentSaleRows);

    const recentMoveRows = db
      .prepare('SELECT * FROM stock_movements ORDER BY created_at DESC LIMIT 8;')
      .all();
    const recentMovements = recentMoveRows.map(mapMovementRow);

    return {
      kpis: {
        grossSales: roundCurrency(Number(kpiRow?.gross_sales ?? 0)),
        discounts: roundCurrency(Number(kpiRow?.discounts ?? 0)),
        refunds: roundCurrency(Number(kpiRow?.refunds ?? 0)),
        netSales,
        totalCost,
        totalNetGross,
        totalIncome,
        profitMarginPercent,
        totalTransactions: Number(kpiRow?.total_tx ?? 0),
        completedTransactions,
        voidedTransactions: Number(kpiRow?.voided_tx ?? 0),
        refundedTransactions: Number(kpiRow?.refunded_tx ?? 0),
        averageTransactionValue,
        totalProducts: Number(productCountRow?.total_products ?? 0),
        lowStockProducts: Number(productCountRow?.low_stock ?? 0),
        outOfStockProducts: Number(productCountRow?.out_of_stock ?? 0),
        totalCustomers,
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
  },
};
