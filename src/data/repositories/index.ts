import { activityLogRepository } from './activityLogRepository';
import { categoryRepository } from './categoryRepository';
import { customerRepository } from './customerRepository';
import { inventoryRepository } from './inventoryRepository';
import { productRepository } from './productRepository';
import { reportsRepository } from './reportsRepository';
import { settingsRepository } from './settingsRepository';
import { transactionRepository } from './transactionRepository';
import { userRepository } from './userRepository';

const browserRepositories = {
  products: productRepository,
  categories: categoryRepository,
  inventory: inventoryRepository,
  transactions: transactionRepository,
  customers: customerRepository,
  users: userRepository,
  reports: reportsRepository,
  activityLogs: activityLogRepository,
  settings: settingsRepository,
};

const isDesktopSqlite = typeof window !== 'undefined' && Boolean(window.posApi);

// Automatically uses Electron SQLite IPC in desktop mode and localStorage in browser mode.
export const repositories = isDesktopSqlite
  ? {
      products: window.posApi!.products,
      categories: window.posApi!.categories,
      inventory: window.posApi!.inventory,
      transactions: window.posApi!.transactions,
      customers: window.posApi!.customers,
      users: window.posApi!.users,
      reports: window.posApi!.reports,
      activityLogs: window.posApi!.activityLogs,
      settings: window.posApi!.settings,
    }
  : browserRepositories;
