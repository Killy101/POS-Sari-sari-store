import type {
  ActivityActionType,
  ActivityLog,
  Category,
  CategoryWithCount,
  Customer,
  CustomerLedgerEntry,
  CustomerWithStats,
  DateRangeFilter,
  PackagingType,
  PaymentMethod,
  PriceHistoryEntry,
  ProductWithInventory,
  PublicUser,
  SalePriceTier,
  StockMovement,
  StockMovementType,
  StockStatus,
  StoreSettings,
  TransactionDetail,
  TransactionStatus,
  UserRole,
} from './models';

export interface CreateProductInput {
  name: string;
  sku: string;
  barcode?: string | null;
  categoryId: string;
  description?: string | null;
  costPrice: number;
  sellingPrice: number;
  packagingType?: PackagingType;
  piecesPerPack?: number;
  wholesalePackPrice?: number | null;
  retailPackPrice?: number | null;
  initialStock: number;
  initialStockUnit?: PackagingType;
  reorderLevel: number;
  unitOfMeasurement: string;
  imageUrl?: string | null;
  isActive?: boolean;
}

export interface UpdateProductInput {
  name?: string;
  sku?: string;
  barcode?: string | null;
  categoryId?: string;
  description?: string | null;
  costPrice?: number;
  sellingPrice?: number;
  packagingType?: PackagingType;
  piecesPerPack?: number;
  wholesalePackPrice?: number | null;
  retailPackPrice?: number | null;
  reorderLevel?: number;
  unitOfMeasurement?: string;
  imageUrl?: string | null;
  isActive?: boolean;
  priceChangeReason?: string | null;
}

export interface ProductQueryFilters {
  search?: string;
  categoryId?: string;
  stockStatus?: StockStatus | 'all';
  activeOnly?: boolean;
}

export interface BulkActionResult {
  processedIds: string[];
  skipped: Array<{ id: string; name: string; reason: string }>;
}

export interface ProductRepository {
  getAll(filters?: ProductQueryFilters): Promise<ProductWithInventory[]>;
  getDeleted(): Promise<ProductWithInventory[]>;
  getById(id: string): Promise<ProductWithInventory | null>;
  findByBarcode(barcode: string): Promise<ProductWithInventory | null>;
  findBySku(sku: string): Promise<ProductWithInventory | null>;
  create(input: CreateProductInput, actor: PublicUser): Promise<ProductWithInventory>;
  update(id: string, input: UpdateProductInput, actor: PublicUser): Promise<ProductWithInventory>;
  toggleActive(id: string, isActive: boolean, actor: PublicUser): Promise<ProductWithInventory>;
  softDelete(ids: string[], actor: PublicUser): Promise<BulkActionResult>;
  restore(ids: string[], actor: PublicUser): Promise<BulkActionResult>;
  hardDelete(ids: string[], actor: PublicUser): Promise<BulkActionResult>;
  getPriceHistory(productId: string): Promise<PriceHistoryEntry[]>;
}

export interface CreateCategoryInput {
  name: string;
  description?: string | null;
  isActive?: boolean;
}

export interface UpdateCategoryInput {
  name?: string;
  description?: string | null;
  isActive?: boolean;
}

export interface CategoryRepository {
  getAll(search?: string): Promise<CategoryWithCount[]>;
  getDeleted(): Promise<CategoryWithCount[]>;
  getById(id: string): Promise<Category | null>;
  create(input: CreateCategoryInput, actor: PublicUser): Promise<Category>;
  update(id: string, input: UpdateCategoryInput, actor: PublicUser): Promise<Category>;
  toggleActive(id: string, isActive: boolean, actor: PublicUser): Promise<Category>;
  delete(id: string, reassignToCategoryId: string | null, actor: PublicUser): Promise<void>;
  softDelete(
    ids: string[],
    reassignToCategoryId: string | null,
    actor: PublicUser
  ): Promise<BulkActionResult>;
  restore(ids: string[], actor: PublicUser): Promise<BulkActionResult>;
  hardDelete(ids: string[], actor: PublicUser): Promise<BulkActionResult>;
}

export interface StockAdjustmentInput {
  productId: string;
  adjustmentType: 'stock_in' | 'adjustment_add' | 'adjustment_deduct' | 'correction';
  quantity: number; // In chosen unitType (packs or pieces); for correction, target stock in chosen unitType
  unitType?: PackagingType;
  piecesPerPack?: number;
  reason: string;
  referenceNumber?: string;
}

export interface StockMovementFilters {
  search?: string;
  productId?: string;
  movementType?: StockMovementType | 'all';
  startDate?: string;
  endDate?: string;
}

export interface InventoryRepository {
  getAll(filters?: { search?: string; stockStatus?: StockStatus | 'all'; categoryId?: string }): Promise<ProductWithInventory[]>;
  adjustStock(input: StockAdjustmentInput, actor: PublicUser): Promise<{ product: ProductWithInventory; movement: StockMovement }>;
  getMovements(filters?: StockMovementFilters): Promise<StockMovement[]>;
  getProductHistory(productId: string): Promise<StockMovement[]>;
}

export interface CheckoutItemInput {
  productId: string | null;
  name: string;
  sku?: string | null;
  barcode?: string | null;
  categoryName?: string | null;
  unitPrice: number;
  costPrice?: number;
  quantity: number;
  saleUnit?: PackagingType;
  priceTier?: SalePriceTier;
  piecesPerUnit?: number;
  isQuickSale: boolean;
}

export interface PaymentSplitInput {
  method: PaymentMethod;
  amount: number;
  amountTendered?: number;
  referenceNumber?: string | null;
}

export interface CreateTransactionInput {
  items: CheckoutItemInput[];
  customerId: string | null;
  discountAmount: number;
  discountReason?: string | null;
  paymentMethod: PaymentMethod;
  amountTendered: number;
  paymentReference?: string | null;
  payments?: PaymentSplitInput[];
  notes?: string | null;
}

export interface TransactionFilters {
  search?: string;
  cashierId?: string;
  customerId?: string;
  paymentMethod?: PaymentMethod | 'all';
  status?: TransactionStatus | 'all';
  startDate?: string;
  endDate?: string;
  limit?: number;
  offset?: number;
}

export interface TransactionRepository {
  getAll(filters?: TransactionFilters): Promise<TransactionDetail[]>;
  getById(id: string): Promise<TransactionDetail | null>;
  createSale(input: CreateTransactionInput, cashier: PublicUser): Promise<TransactionDetail>;
  voidTransaction(id: string, reason: string, authorizedBy: PublicUser): Promise<TransactionDetail>;
  refundTransaction(id: string, reason: string, authorizedBy: PublicUser): Promise<TransactionDetail>;
}

export interface CreateCustomerInput {
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  notes?: string | null;
  initialUtangAmount?: number;
  initialUtangNotes?: string | null;
}

export interface UpdateCustomerInput {
  name?: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  notes?: string | null;
}

export interface RecordManualUtangInput {
  customerId: string;
  amount: number;
  notes: string;
  referenceNumber?: string | null;
}

export interface RecordUtangRepaymentInput {
  customerId: string;
  amount: number;
  paymentMethod: PaymentMethod;
  referenceNumber?: string | null;
  notes?: string | null;
}

export interface CustomerRepository {
  getAll(search?: string): Promise<CustomerWithStats[]>;
  getDeleted(): Promise<CustomerWithStats[]>;
  getById(id: string): Promise<CustomerWithStats | null>;
  create(input: CreateCustomerInput, actor: PublicUser): Promise<Customer>;
  update(id: string, input: UpdateCustomerInput, actor: PublicUser): Promise<Customer>;
  softDelete(ids: string[], actor: PublicUser): Promise<BulkActionResult>;
  restore(ids: string[], actor: PublicUser): Promise<BulkActionResult>;
  hardDelete(ids: string[], actor: PublicUser): Promise<BulkActionResult>;
  getPurchaseHistory(customerId: string): Promise<TransactionDetail[]>;
  getLedger(customerId: string): Promise<CustomerLedgerEntry[]>;
  recordManualUtang(input: RecordManualUtangInput, actor: PublicUser): Promise<CustomerLedgerEntry>;
  recordRepayment(input: RecordUtangRepaymentInput, actor: PublicUser): Promise<CustomerLedgerEntry>;
}

export interface CreateUserInput {
  fullName: string;
  username: string;
  email: string;
  role: UserRole;
  password: string;
  overridePin?: string;
}

export interface UpdateUserInput {
  fullName?: string;
  username?: string;
  email?: string;
  role?: UserRole;
  isActive?: boolean;
  overridePin?: string;
}

export interface UserRepository {
  getAll(search?: string): Promise<PublicUser[]>;
  getById(id: string): Promise<PublicUser | null>;
  authenticate(usernameOrEmail: string, password: string): Promise<PublicUser | null>;
  getCurrentSession?(): Promise<PublicUser | null>;
  logoutSession?(): Promise<void>;
  isUsingDefaultAdminPassword(): Promise<boolean>;
  verifyAdminAuthorization(usernameOrEmail: string, passwordOrPin: string): Promise<PublicUser | null>;
  create(input: CreateUserInput, actor: PublicUser): Promise<PublicUser>;
  update(id: string, input: UpdateUserInput, actor: PublicUser): Promise<PublicUser>;
  toggleActive(id: string, isActive: boolean, actor: PublicUser): Promise<PublicUser>;
  resetPassword(id: string, newPassword: string, actor: PublicUser): Promise<void>;
}

export interface ActivityLogFilters {
  search?: string;
  action?: ActivityActionType | 'all';
  userId?: string;
  startDate?: string;
  endDate?: string;
}

export interface ActivityLogRepository {
  getAll(filters?: ActivityLogFilters): Promise<ActivityLog[]>;
  append?(entry: {
    user: PublicUser;
    action: ActivityActionType;
    description: string;
    referenceId?: string | null;
  }): Promise<ActivityLog>;
}

export interface SettingsRepository {
  get(): Promise<StoreSettings>;
  update(settings: Omit<StoreSettings, 'id' | 'updatedAt'>, actor: PublicUser): Promise<StoreSettings>;
}

export interface DashboardSummary {
  kpis: {
    grossSales: number;
    discounts: number;
    refunds: number;
    netSales: number;
    totalCost: number;
    totalNetGross: number;
    totalIncome: number;
    profitMarginPercent: number;
    totalTransactions: number;
    completedTransactions: number;
    voidedTransactions: number;
    refundedTransactions: number;
    averageTransactionValue: number;
    totalProducts: number;
    lowStockProducts: number;
    outOfStockProducts: number;
    totalCustomers: number;
  };
  dailySalesTrend: Array<{ date: string; label: string; grossSales: number; netSales: number; transactions: number }>;
  weeklySalesPerformance: Array<{ week: string; grossSales: number; netSales: number; transactions: number }>;
  monthlyRevenue: Array<{ month: string; grossSales: number; netSales: number; refunds: number }>;
  bestSellingProducts: Array<{
    productId: string | null;
    name: string;
    sku: string;
    categoryName: string;
    quantitySold: number;
    cost: number;
    revenue: number;
    profit: number;
    isQuickSale: boolean;
  }>;
  salesByCategory: Array<{ categoryName: string; revenue: number; quantitySold: number; sharePercent: number }>;
  paymentMethodDistribution: Array<{ method: string; label: string; amount: number; count: number; sharePercent: number }>;
  cashierPerformance: Array<{
    cashierId: string;
    cashierName: string;
    transactions: number;
    completedTransactions: number;
    voidedCount: number;
    refundedCount: number;
    grossSales: number;
    discounts: number;
    netSales: number;
    avgTicket: number;
  }>;
  recentTransactions: TransactionDetail[];
  lowStockAlerts: ProductWithInventory[];
  recentMovements: StockMovement[];
}

export interface ReportsRepository {
  getDashboardSummary(range: DateRangeFilter): Promise<DashboardSummary>;
}
