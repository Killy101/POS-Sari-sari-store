import { sqliteActivityLogRepo } from './activityLogRepo';
import { sqliteCategoryRepo } from './categoryRepo';
import { sqliteCustomerRepo } from './customerRepo';
import { sqliteInventoryRepo } from './inventoryRepo';
import { sqliteProductRepo } from './productRepo';
import { sqliteReportsRepo } from './reportsRepo';
import { sqliteSettingsRepo } from './settingsRepo';
import { sqliteTransactionRepo } from './transactionRepo';
import { sqliteUserRepo } from './userRepo';

export const sqliteRepositories = {
  products: sqliteProductRepo,
  categories: sqliteCategoryRepo,
  inventory: sqliteInventoryRepo,
  transactions: sqliteTransactionRepo,
  customers: sqliteCustomerRepo,
  users: sqliteUserRepo,
  reports: sqliteReportsRepo,
  activityLogs: sqliteActivityLogRepo,
  settings: sqliteSettingsRepo,
};
