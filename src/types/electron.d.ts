import type {
  ActivityLogRepository,
  CategoryRepository,
  CustomerRepository,
  InventoryRepository,
  ProductRepository,
  ReportsRepository,
  SettingsRepository,
  TransactionRepository,
  UserRepository,
} from './repositories';

export interface PrinterDeviceInfo {
  name: string;
  displayName: string;
  isDefault: boolean;
}

export interface DesktopSystemApi {
  info: () => Promise<{ runtime: 'electron-sqlite'; databasePath: string; defaultBackupDir: string }>;
  backupDatabase: () => Promise<{ canceled: boolean; filePath?: string }>;
  restoreDatabase: () => Promise<{
    canceled: boolean;
    filePath?: string;
    safetyBackupPath?: string | null;
    requiresRelogin?: boolean;
  }>;
  selectBackupDirectory: () => Promise<{ canceled: boolean; directoryPath?: string }>;
  runAutoBackup: () => Promise<{ ok: boolean; filePath?: string; message?: string }>;
  listPrinters: () => Promise<PrinterDeviceInfo[]>;
  printReceiptHtml: (options: {
    html: string;
    width: '58mm' | '80mm';
    silent?: boolean;
    deviceName?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  printCurrentWindow: (options?: { silent?: boolean; deviceName?: string }) => Promise<{ ok: boolean; error?: string }>;
}

export interface PosDesktopApi {
  products: ProductRepository;
  categories: CategoryRepository;
  inventory: InventoryRepository;
  transactions: TransactionRepository;
  customers: CustomerRepository;
  users: UserRepository;
  reports: ReportsRepository;
  activityLogs: ActivityLogRepository;
  settings: SettingsRepository;
  system: DesktopSystemApi;
}

declare global {
  interface Window {
    posApi?: PosDesktopApi;
  }
}
