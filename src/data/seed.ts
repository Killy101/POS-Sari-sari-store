import type {
  ActivityLog,
  Category,
  Customer,
  CustomerLedgerEntry,
  InventoryRecord,
  Payment,
  PriceHistoryEntry,
  Product,
  Sale,
  SaleItem,
  StockMovement,
  StoreSettings,
  User,
} from '@/types/models';

export interface DatabaseState {
  version: number;
  receiptSequence: number;
  movementSequence: number;
  users: User[];
  customers: Customer[];
  customerLedger: CustomerLedgerEntry[];
  categories: Category[];
  products: Product[];
  inventory: InventoryRecord[];
  priceHistory: PriceHistoryEntry[];
  sales: Sale[];
  saleItems: SaleItem[];
  payments: Payment[];
  stockMovements: StockMovement[];
  activityLogs: ActivityLog[];
  settings: StoreSettings;
}

// Computes a deterministic noncryptographic digest for Stage 1 local authentication.
export function demoHashSecret(plain: string): string {
  let hash = 2166136261;
  for (let i = 0; i < plain.length; i++) {
    hash ^= plain.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `stage1_demo_fnv1a_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

// Creates a clean empty store state with only a single bootstrap admin account.
export function createSeedDatabase(): DatabaseState {
  const nowIso = new Date().toISOString();

  const users: User[] = [
    {
      id: 'usr_admin_1',
      fullName: 'Store Admin',
      username: 'admin',
      email: 'admin@store.local',
      role: 'admin',
      isActive: true,
      passwordDemoHash: demoHashSecret('admin123'),
      overridePinDemoHash: demoHashSecret('1234'),
      lastLoginAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const settings: StoreSettings = {
    id: 'settings_default',
    general: {
      storeName: 'Annie & Nitoy Store',
      storeAddress: '',
      storePhone: '',
      currencyCode: 'PHP',
      currencySymbol: '₱',
      timezone: 'Asia/Manila',
      taxRatePercent: 0,
    },
    receipt: {
      headerMessage: '',
      footerMessage: 'Thank you for shopping at Annie & Nitoy Store!',
      receiptWidth: '58mm',
      showCashierName: true,
      showCustomerInfo: true,
      showTaxDetails: true,
      showDiscounts: true,
      silentPrint: true,
      printerName: '',
    },
    pos: {
      enableQuickSale: true,
      allowCashierProductRegistration: false,
      allowDiscounts: true,
      allowCashierDiscounts: false,
      maxCashierDiscountPercent: 10,
      maxCashierDiscountAmount: 0,
      defaultDiscountType: 'percent',
      requireDiscountReason: false,
      discountPresets: [
        { id: 'disc_suki_5', label: 'Suki 5%', type: 'percent', value: 5, isActive: true },
        { id: 'disc_senior_20', label: 'Senior / PWD 20%', type: 'percent', value: 20, isActive: true },
        { id: 'disc_peso_10', label: '₱10 Off', type: 'fixed', value: 10, isActive: true },
        { id: 'disc_peso_20', label: '₱20 Off', type: 'fixed', value: 20, isActive: true },
      ],
      defaultPaymentMethod: 'cash',
      customPaymentMethods: [],
      preventNegativeInventory: true,
    },
    inventory: {
      defaultReorderLevel: 10,
      enableLowStockNotifications: true,
      lowStockThresholdMultiplier: 1,
    },
    user: {
      sessionTimeoutMinutes: 60,
      requireAdminAuthForVoidRefund: true,
      cashierCanViewAllTransactions: true,
    },
    backup: {
      autoBackupEnabled: true,
      backupDirectory: '',
      retentionCount: 7,
      lastAutoBackupAt: null,
    },
    updatedAt: nowIso,
  };

  return {
    version: 3,
    receiptSequence: 1,
    movementSequence: 1,
    users,
    customers: [],
    customerLedger: [],
    categories: [],
    products: [],
    inventory: [],
    priceHistory: [],
    sales: [],
    saleItems: [],
    payments: [],
    stockMovements: [],
    activityLogs: [],
    settings,
  };
}
