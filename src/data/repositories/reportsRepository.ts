import type { DateRangeFilter } from '@/types/models';
import type { DashboardSummary, ReportsRepository } from '@/types/repositories';
import { localStoreEngine } from '@/data/storage';
import { hydrateProduct } from './productRepository';
import { hydrateTransaction } from './transactionRepository';
import { computeDashboardSummary } from '@/services/analyticsService';

export const reportsRepository: ReportsRepository = {
  async getDashboardSummary(range: DateRangeFilter): Promise<DashboardSummary> {
    const db = localStoreEngine.load();
    const transactions = db.sales.map((s) => hydrateTransaction(db, s));
    const products = db.products.filter((p) => !p.deletedAt).map((p) => hydrateProduct(db, p));
    return computeDashboardSummary({
      transactions,
      products,
      customersCount: db.customers.filter((c) => !c.deletedAt).length,
      movements: db.stockMovements,
      range,
    });
  },
};
