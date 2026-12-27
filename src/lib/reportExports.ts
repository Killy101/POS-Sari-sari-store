import type { ProductWithInventory } from '@/types/models';
import type { DashboardSummary } from '@/types/repositories';
import { exportToCsv } from '@/services/exportService';
import { toDateInputValue } from '@/lib/utils';

// Exports the currently active analytics report tab to a downloadable CSV file.
export function exportAnalyticsTabCsv(params: {
  activeTab: string;
  summary: DashboardSummary;
  inventory: ProductWithInventory[];
  search: string;
}): void {
  const { activeTab, summary, inventory, search } = params;
  const dateTag = toDateInputValue(new Date().toISOString());

  if (activeTab === 'sales') {
    exportToCsv(
      `sales-report-${dateTag}.csv`,
      [
        { key: 'date', header: 'Date' },
        { key: 'transactions', header: 'Completed Transactions' },
        { key: 'grossSales', header: 'Gross Sales' },
        { key: 'netSales', header: 'Net Sales' },
      ],
      summary.dailySalesTrend.map((d) => ({
        date: d.date,
        transactions: d.transactions,
        grossSales: d.grossSales.toFixed(2),
        netSales: d.netSales.toFixed(2),
      }))
    );
    return;
  }

  if (activeTab === 'products') {
    const q = search.trim().toLowerCase();
    const rowsToExport = q
      ? summary.bestSellingProducts.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            p.categoryName.toLowerCase().includes(q)
        )
      : summary.bestSellingProducts;
    exportToCsv(
      `product-performance-${dateTag}.csv`,
      [
        { key: 'sku', header: 'SKU' },
        { key: 'name', header: 'Product' },
        { key: 'category', header: 'Category' },
        { key: 'quantitySold', header: 'Units Sold' },
        { key: 'revenue', header: 'Revenue' },
        { key: 'profit', header: 'Estimated Gross Margin' },
      ],
      rowsToExport.map((p) => ({
        sku: p.sku,
        name: p.name,
        category: p.categoryName,
        quantitySold: p.quantitySold,
        revenue: p.revenue.toFixed(2),
        profit: p.profit.toFixed(2),
      }))
    );
    return;
  }

  if (activeTab === 'categories') {
    exportToCsv(
      `category-performance-${dateTag}.csv`,
      [
        { key: 'category', header: 'Category' },
        { key: 'units', header: 'Units Sold' },
        { key: 'revenue', header: 'Revenue' },
        { key: 'share', header: 'Share %' },
      ],
      summary.salesByCategory.map((c) => ({
        category: c.categoryName,
        units: c.quantitySold,
        revenue: c.revenue.toFixed(2),
        share: `${c.sharePercent.toFixed(1)}%`,
      }))
    );
    return;
  }

  if (activeTab === 'inventory') {
    exportToCsv(
      `inventory-valuation-${dateTag}.csv`,
      [
        { key: 'sku', header: 'SKU' },
        { key: 'name', header: 'Product' },
        { key: 'stock', header: 'On Hand' },
        { key: 'reorder', header: 'Reorder Level' },
        { key: 'costValue', header: 'Inventory Cost Value' },
        { key: 'retailValue', header: 'Inventory Retail Value' },
        { key: 'status', header: 'Status' },
      ],
      inventory.map((i) => ({
        sku: i.sku,
        name: i.name,
        stock: i.quantityOnHand,
        reorder: i.reorderLevel,
        costValue: (i.quantityOnHand * i.costPrice).toFixed(2),
        retailValue: (i.quantityOnHand * i.sellingPrice).toFixed(2),
        status: i.stockStatus,
      }))
    );
    return;
  }

  if (activeTab === 'cashiers') {
    exportToCsv(
      `cashier-performance-${dateTag}.csv`,
      [
        { key: 'cashier', header: 'Cashier' },
        { key: 'transactions', header: 'Total Tx' },
        { key: 'completed', header: 'Completed' },
        { key: 'voided', header: 'Voided' },
        { key: 'refunded', header: 'Refunded' },
        { key: 'grossSales', header: 'Gross Sales' },
        { key: 'discounts', header: 'Discounts' },
        { key: 'netSales', header: 'Net Sales' },
        { key: 'avgTicket', header: 'Avg Ticket' },
      ],
      summary.cashierPerformance.map((c) => ({
        cashier: c.cashierName,
        transactions: c.transactions,
        completed: c.completedTransactions,
        voided: c.voidedCount,
        refunded: c.refundedCount,
        grossSales: c.grossSales.toFixed(2),
        discounts: c.discounts.toFixed(2),
        netSales: c.netSales.toFixed(2),
        avgTicket: c.avgTicket.toFixed(2),
      }))
    );
    return;
  }

  exportToCsv(
    `payment-summary-${dateTag}.csv`,
    [
      { key: 'method', header: 'Payment Method' },
      { key: 'count', header: 'Transactions' },
      { key: 'amount', header: 'Total Amount' },
      { key: 'share', header: 'Share %' },
    ],
    summary.paymentMethodDistribution.map((p) => ({
      method: p.label,
      count: p.count,
      amount: p.amount.toFixed(2),
      share: `${p.sharePercent.toFixed(1)}%`,
    }))
  );
}
