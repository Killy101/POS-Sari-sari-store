import bcrypt from 'bcryptjs';
import type { StoreSettings } from '../../src/types/models';
import { getDatabase } from './connection';

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role TEXT NOT NULL CHECK(role IN ('admin', 'user')),
  is_active INTEGER NOT NULL DEFAULT 1,
  password_hash TEXT NOT NULL,
  override_pin_hash TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sku TEXT NOT NULL UNIQUE COLLATE NOCASE,
  barcode TEXT UNIQUE COLLATE NOCASE,
  category_id TEXT NOT NULL REFERENCES categories(id),
  description TEXT,
  cost_price REAL NOT NULL,
  selling_price REAL NOT NULL,
  packaging_type TEXT NOT NULL DEFAULT 'piece',
  pieces_per_pack INTEGER NOT NULL DEFAULT 1,
  wholesale_pack_price REAL,
  retail_pack_price REAL,
  unit_of_measurement TEXT NOT NULL,
  image_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inventory (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL UNIQUE REFERENCES products(id) ON DELETE CASCADE,
  quantity_on_hand INTEGER NOT NULL DEFAULT 0,
  reorder_level INTEGER NOT NULL DEFAULT 10,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS price_history (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  previous_cost_price REAL NOT NULL,
  new_cost_price REAL NOT NULL,
  previous_selling_price REAL NOT NULL,
  new_selling_price REAL NOT NULL,
  changed_by_user_id TEXT NOT NULL,
  changed_by_name TEXT NOT NULL,
  reason TEXT,
  changed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY,
  receipt_number TEXT NOT NULL UNIQUE,
  cashier_id TEXT NOT NULL,
  cashier_name TEXT NOT NULL,
  customer_id TEXT,
  customer_name TEXT,
  subtotal REAL NOT NULL,
  discount_amount REAL NOT NULL DEFAULT 0,
  discount_reason TEXT,
  tax_amount REAL NOT NULL DEFAULT 0,
  total_amount REAL NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('completed', 'voided', 'refunded')),
  notes TEXT,
  created_at TEXT NOT NULL,
  status_changed_at TEXT,
  status_change_reason TEXT,
  authorized_by_user_id TEXT,
  authorized_by_name TEXT
);

CREATE TABLE IF NOT EXISTS sale_items (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id TEXT,
  product_name_snapshot TEXT NOT NULL,
  sku_snapshot TEXT,
  barcode_snapshot TEXT,
  category_name_snapshot TEXT,
  unit_price_snapshot REAL NOT NULL,
  cost_price_snapshot REAL NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL,
  sale_unit TEXT NOT NULL DEFAULT 'piece',
  price_tier TEXT NOT NULL DEFAULT 'retail',
  pieces_per_unit INTEGER NOT NULL DEFAULT 1,
  base_pieces_quantity INTEGER NOT NULL DEFAULT 1,
  line_total REAL NOT NULL,
  is_quick_sale INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  method TEXT NOT NULL,
  amount_due REAL NOT NULL,
  amount_tendered REAL NOT NULL,
  change_amount REAL NOT NULL DEFAULT 0,
  reference_number TEXT,
  paid_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customer_ledger (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  sale_id TEXT REFERENCES sales(id) ON DELETE SET NULL,
  receipt_number TEXT,
  entry_type TEXT NOT NULL CHECK(entry_type IN ('utang_charge', 'utang_payment', 'utang_reversal')),
  amount REAL NOT NULL,
  balance_after REAL NOT NULL,
  payment_method TEXT,
  reference_number TEXT,
  notes TEXT,
  cash_paid_on_sale REAL NOT NULL DEFAULT 0,
  sale_total_amount REAL NOT NULL DEFAULT 0,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  reference_number TEXT NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id),
  product_name_snapshot TEXT NOT NULL,
  sku_snapshot TEXT NOT NULL,
  movement_type TEXT NOT NULL CHECK(movement_type IN ('initial_stock','stock_in','sale','adjustment','refund','void_reversal')),
  quantity_changed INTEGER NOT NULL,
  previous_quantity INTEGER NOT NULL,
  new_quantity INTEGER NOT NULL,
  unit_type TEXT NOT NULL DEFAULT 'piece',
  unit_quantity INTEGER NOT NULL DEFAULT 0,
  pieces_per_pack_snapshot INTEGER NOT NULL DEFAULT 1,
  reason TEXT NOT NULL,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL CHECK(user_role IN ('admin', 'user')),
  action TEXT NOT NULL,
  description TEXT NOT NULL,
  reference_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  id TEXT PRIMARY KEY,
  config_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sequences (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_status_created ON sales(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_cashier_created ON sales(cashier_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_customer_id ON sales(customer_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale_id ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items(product_id);
CREATE INDEX IF NOT EXISTS idx_payments_sale_id ON payments(sale_id);
CREATE INDEX IF NOT EXISTS idx_customer_ledger_customer ON customer_ledger(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_created ON stock_movements(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_price_history_product_changed ON price_history(product_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON activity_logs(created_at DESC);
`;

export function createDefaultStoreSettings(nowIso: string): StoreSettings {
  return {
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
}

// Applies additive column migrations for existing databases created before packaging support.
function applyPackagingMigrations(): void {
  const db = getDatabase();
  const ensureColumn = (table: string, column: string, definition: string): boolean => {
    const cols = db.prepare(`PRAGMA table_info(${table});`).all();
    const exists = cols.some((c) => String(c.name) === column);
    if (!exists) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
      return true;
    }
    return false;
  };

  ensureColumn('products', 'packaging_type', "TEXT NOT NULL DEFAULT 'piece'");
  ensureColumn('products', 'pieces_per_pack', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('products', 'wholesale_pack_price', 'REAL');
  ensureColumn('products', 'retail_pack_price', 'REAL');

  ensureColumn('sale_items', 'sale_unit', "TEXT NOT NULL DEFAULT 'piece'");
  ensureColumn('sale_items', 'price_tier', "TEXT NOT NULL DEFAULT 'retail'");
  ensureColumn('sale_items', 'pieces_per_unit', 'INTEGER NOT NULL DEFAULT 1');
  if (ensureColumn('sale_items', 'base_pieces_quantity', 'INTEGER NOT NULL DEFAULT 1')) {
    db.exec('UPDATE sale_items SET base_pieces_quantity = quantity;');
  }

  ensureColumn('stock_movements', 'unit_type', "TEXT NOT NULL DEFAULT 'piece'");
  if (ensureColumn('stock_movements', 'unit_quantity', 'INTEGER NOT NULL DEFAULT 0')) {
    db.exec('UPDATE stock_movements SET unit_quantity = ABS(quantity_changed);');
  }
  ensureColumn('stock_movements', 'pieces_per_pack_snapshot', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('products', 'deleted_at', 'TEXT');
  ensureColumn('categories', 'deleted_at', 'TEXT');
  ensureColumn('customers', 'deleted_at', 'TEXT');
}

// Migrates legacy payments table to remove the single-payment UNIQUE constraint on sale_id.
function applySplitPaymentsMigration(): void {
  const db = getDatabase();
  const tableDef = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'payments';")
    .get();
  const ddl = tableDef && typeof tableDef.sql === 'string' ? tableDef.sql : '';
  if (!/sale_id\s+TEXT\s+NOT\s+NULL\s+UNIQUE/i.test(ddl)) {
    return;
  }

  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN IMMEDIATE;');
  try {
    db.exec(`
      CREATE TABLE payments_migrated (
        id TEXT PRIMARY KEY,
        sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
        method TEXT NOT NULL,
        amount_due REAL NOT NULL,
        amount_tendered REAL NOT NULL,
        change_amount REAL NOT NULL DEFAULT 0,
        reference_number TEXT,
        paid_at TEXT NOT NULL
      );
      INSERT INTO payments_migrated (id, sale_id, method, amount_due, amount_tendered, change_amount, reference_number, paid_at)
      SELECT id, sale_id, method, amount_due, amount_tendered, change_amount, reference_number, paid_at FROM payments;
      DROP TABLE payments;
      ALTER TABLE payments_migrated RENAME TO payments;
      CREATE INDEX IF NOT EXISTS idx_payments_sale_id ON payments(sale_id);
    `);
    db.exec('COMMIT;');
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback errors if connection already reset.
    }
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

// Creates indexes that depend on additive columns after migrations complete.
function ensurePostMigrationIndexes(): void {
  const db = getDatabase();
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_products_deleted ON products(deleted_at);
    CREATE INDEX IF NOT EXISTS idx_categories_deleted ON categories(deleted_at);
    CREATE INDEX IF NOT EXISTS idx_customers_deleted ON customers(deleted_at);
  `);
}

// Applies the SQLite schema, runs additive migrations, and seeds bootstrap admin and settings.
export function initializeSchemaAndBootstrap(): void {
  const db = getDatabase();
  db.exec(SCHEMA_SQL);
  applyPackagingMigrations();
  applySplitPaymentsMigration();
  ensurePostMigrationIndexes();

  const nowIso = new Date().toISOString();

  // Initialize monotonic counters for receipt and movement references.
  db.prepare('INSERT OR IGNORE INTO sequences (name, value) VALUES (?, ?);').run('receipt', 1);
  db.prepare('INSERT OR IGNORE INTO sequences (name, value) VALUES (?, ?);').run('movement', 1);

  // Seed default store settings if missing.
  const settingsRow = db.prepare('SELECT id FROM settings WHERE id = ?;').get('settings_default');
  if (!settingsRow) {
    const defaults = createDefaultStoreSettings(nowIso);
    db.prepare('INSERT INTO settings (id, config_json, updated_at) VALUES (?, ?, ?);').run(
      defaults.id,
      JSON.stringify(defaults),
      nowIso
    );
  }

  // Seed a single bootstrap admin account only when the users table is empty.
  const userCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM users;').get();
  const userCount = Number(userCountRow?.cnt ?? 0);
  if (userCount === 0) {
    const initialPassword = process.env.POS_DEFAULT_ADMIN_PASSWORD || 'admin123';
    const initialPin = process.env.POS_DEFAULT_ADMIN_PIN || '1234';
    const passwordHash = bcrypt.hashSync(initialPassword, 10);
    const pinHash = bcrypt.hashSync(initialPin, 10);

    db.prepare(
      `INSERT INTO users (
        id, full_name, username, email, role, is_active,
        password_hash, override_pin_hash, last_login_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
    ).run(
      'usr_admin_1',
      'Store Admin',
      'admin',
      'admin@store.local',
      'admin',
      1,
      passwordHash,
      pinHash,
      null,
      nowIso,
      nowIso
    );
  }
}

// Atomically increments and returns the next sequence integer for receipts or movements.
export function nextSequence(name: 'receipt' | 'movement'): number {
  const db = getDatabase();
  db.prepare('INSERT OR IGNORE INTO sequences (name, value) VALUES (?, 1);').run(name);
  const row = db
    .prepare('UPDATE sequences SET value = value + 1 WHERE name = ? RETURNING value - 1 AS current_val;')
    .get(name);
  return Number(row?.current_val ?? 1);
}
