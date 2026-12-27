// Domain models designed to map directly to future SQLite and Prisma tables.

export type UserRole = 'admin' | 'user';

export interface User {
  id: string;
  fullName: string;
  username: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  // Placeholder credential digest for Stage 1 demo login only.
  passwordDemoHash: string;
  // Optional manager override PIN digest for authorizing voids and refunds.
  overridePinDemoHash?: string;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type PublicUser = Omit<User, 'passwordDemoHash' | 'overridePinDemoHash'>;

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerWithStats extends Customer {
  totalPurchases: number;
  totalSpending: number;
  lastPurchaseAt: string | null;
  utangBalance: number;
  totalUtangCharged: number;
  totalUtangPaid: number;
}

export type CustomerLedgerEntryType = 'utang_charge' | 'utang_payment' | 'utang_reversal';

export interface CustomerLedgerEntry {
  id: string;
  customerId: string;
  saleId: string | null;
  receiptNumber: string | null;
  entryType: CustomerLedgerEntryType;
  amount: number;
  balanceAfter: number;
  paymentMethod: PaymentMethod | null;
  referenceNumber: string | null;
  notes: string | null;
  cashPaidOnSale: number;
  saleTotalAmount: number;
  userId: string;
  userName: string;
  createdAt: string;
}

export interface Category {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryWithCount extends Category {
  productCount: number;
  activeProductCount: number;
}

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export type PackagingType = 'piece' | 'pack';

export type SalePriceTier = 'retail' | 'wholesale';

export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  categoryId: string;
  description: string | null;
  costPrice: number;
  sellingPrice: number;
  packagingType: PackagingType;
  piecesPerPack: number;
  wholesalePackPrice: number | null;
  retailPackPrice: number | null;
  unitOfMeasurement: string;
  imageUrl: string | null;
  isActive: boolean;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryRecord {
  id: string;
  productId: string;
  quantityOnHand: number;
  reorderLevel: number;
  updatedAt: string;
}

export interface ProductWithInventory extends Product {
  categoryName: string;
  quantityOnHand: number;
  reorderLevel: number;
  stockStatus: StockStatus;
  inventoryUpdatedAt: string;
}

export interface PriceHistoryEntry {
  id: string;
  productId: string;
  previousCostPrice: number;
  newCostPrice: number;
  previousSellingPrice: number;
  newSellingPrice: number;
  changedByUserId: string;
  changedByName: string;
  reason: string | null;
  changedAt: string;
}

export type TransactionStatus = 'completed' | 'voided' | 'refunded';

export type PaymentMethod = 'cash' | 'card' | 'ewallet' | 'credit' | 'split' | (string & {});

export interface Sale {
  id: string;
  receiptNumber: string;
  cashierId: string;
  cashierName: string;
  customerId: string | null;
  customerName: string | null;
  subtotal: number;
  discountAmount: number;
  discountReason: string | null;
  taxAmount: number;
  totalAmount: number;
  status: TransactionStatus;
  notes: string | null;
  createdAt: string;
  statusChangedAt: string | null;
  statusChangeReason: string | null;
  authorizedByUserId: string | null;
  authorizedByName: string | null;
}

export interface SaleItem {
  id: string;
  saleId: string;
  productId: string | null;
  // Historical item fields are preserved independently from catalog changes.
  productNameSnapshot: string;
  skuSnapshot: string | null;
  barcodeSnapshot: string | null;
  categoryNameSnapshot: string | null;
  unitPriceSnapshot: number;
  costPriceSnapshot: number;
  quantity: number;
  saleUnit: PackagingType;
  priceTier: SalePriceTier;
  piecesPerUnit: number;
  basePiecesQuantity: number;
  lineTotal: number;
  isQuickSale: boolean;
}

export interface Payment {
  id: string;
  saleId: string;
  method: PaymentMethod;
  amountDue: number;
  amountTendered: number;
  changeAmount: number;
  referenceNumber: string | null;
  paidAt: string;
}

export interface TransactionDetail extends Sale {
  items: SaleItem[];
  payment: Payment;
  payments: Payment[];
  cashPaidAmount: number;
  utangAmount: number;
  itemCount: number;
}

export type StockMovementType =
  | 'initial_stock'
  | 'stock_in'
  | 'sale'
  | 'adjustment'
  | 'refund'
  | 'void_reversal';

export interface StockMovement {
  id: string;
  referenceNumber: string;
  productId: string;
  productNameSnapshot: string;
  skuSnapshot: string;
  movementType: StockMovementType;
  quantityChanged: number;
  previousQuantity: number;
  newQuantity: number;
  unitType: PackagingType;
  unitQuantity: number;
  piecesPerPackSnapshot: number;
  reason: string;
  userId: string;
  userName: string;
  createdAt: string;
}

export type ActivityActionType =
  | 'login'
  | 'logout'
  | 'product_registration'
  | 'product_modification'
  | 'price_change'
  | 'stock_adjustment'
  | 'transaction_completion'
  | 'void'
  | 'refund'
  | 'user_creation'
  | 'user_modification'
  | 'user_deactivation'
  | 'category_change'
  | 'customer_change'
  | 'utang_repayment'
  | 'settings_change';

export interface ActivityLog {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  action: ActivityActionType;
  description: string;
  referenceId: string | null;
  createdAt: string;
}

export type DiscountType = 'percent' | 'fixed';

export interface DiscountPreset {
  id: string;
  label: string;
  type: DiscountType;
  value: number;
  isActive: boolean;
}

export interface StoreSettings {
  id: string;
  general: {
    storeName: string;
    storeAddress: string;
    storePhone: string;
    currencyCode: string;
    currencySymbol: string;
    timezone: string;
    taxRatePercent: number;
  };
  receipt: {
    headerMessage: string;
    footerMessage: string;
    receiptWidth: '58mm' | '80mm';
    showCashierName: boolean;
    showCustomerInfo: boolean;
    showTaxDetails: boolean;
    showDiscounts: boolean;
    silentPrint?: boolean;
    printerName?: string;
  };
  pos: {
    enableQuickSale: boolean;
    allowCashierProductRegistration: boolean;
    allowDiscounts: boolean;
    allowCashierDiscounts: boolean;
    maxCashierDiscountPercent: number;
    maxCashierDiscountAmount: number;
    defaultDiscountType: DiscountType;
    requireDiscountReason: boolean;
    discountPresets: DiscountPreset[];
    defaultPaymentMethod: PaymentMethod;
    customPaymentMethods: string[];
    preventNegativeInventory: boolean;
  };
  inventory: {
    defaultReorderLevel: number;
    enableLowStockNotifications: boolean;
    lowStockThresholdMultiplier: number;
  };
  user: {
    sessionTimeoutMinutes: number;
    requireAdminAuthForVoidRefund: boolean;
    cashierCanViewAllTransactions: boolean;
  };
  backup?: {
    autoBackupEnabled: boolean;
    backupDirectory: string;
    retentionCount: number;
    lastAutoBackupAt: string | null;
  };
  updatedAt: string;
}

export type DateRangePreset =
  | 'today'
  | 'yesterday'
  | 'last_7_days'
  | 'last_30_days'
  | 'this_month'
  | 'custom';

export interface DateRangeFilter {
  preset: DateRangePreset;
  startDate: string;
  endDate: string;
}
