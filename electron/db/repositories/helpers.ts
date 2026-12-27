import type {
  ActivityActionType,
  ActivityLog,
  CustomerLedgerEntry,
  CustomerLedgerEntryType,
  PackagingType,
  Payment,
  ProductWithInventory,
  PublicUser,
  Sale,
  SaleItem,
  SalePriceTier,
  StockMovement,
  StoreSettings,
  TransactionDetail,
  TransactionStatus,
  UserRole,
} from '../../../src/types/models';
import { computeStockStatus, generateId, roundCurrency } from '../../../src/lib/utils';
import type { SqlDatabase } from '../connection';
import { createDefaultStoreSettings } from '../schema';

// Appends an immutable audit entry inside the active SQLite transaction or connection.
export function appendLogSync(
  db: SqlDatabase,
  actor: PublicUser,
  action: ActivityActionType,
  description: string,
  referenceId: string | null = null,
  createdAt = new Date().toISOString()
): ActivityLog {
  const log: ActivityLog = {
    id: generateId('log'),
    userId: actor.id,
    userName: actor.fullName,
    userRole: actor.role,
    action,
    description,
    referenceId,
    createdAt,
  };
  db.prepare(
    `INSERT INTO activity_logs (id, user_id, user_name, user_role, action, description, reference_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?);`
  ).run(
    log.id,
    log.userId,
    log.userName,
    log.userRole,
    log.action,
    log.description,
    log.referenceId,
    log.createdAt
  );
  return log;
}

// Reads parsed store settings from SQLite with fallback defaults for newer fields.
export function readSettingsSync(db: SqlDatabase): StoreSettings {
  const defaults = createDefaultStoreSettings(new Date().toISOString());
  const row = db.prepare('SELECT config_json FROM settings WHERE id = ?;').get('settings_default');
  if (!row || typeof row.config_json !== 'string') {
    return defaults;
  }
  const parsed = JSON.parse(row.config_json) as StoreSettings;
  return {
    ...defaults,
    ...parsed,
    general: { ...defaults.general, ...parsed.general },
    receipt: { ...defaults.receipt, ...parsed.receipt },
    pos: {
      ...defaults.pos,
      ...parsed.pos,
      discountPresets: Array.isArray(parsed.pos?.discountPresets)
        ? parsed.pos.discountPresets
        : defaults.pos.discountPresets,
    },
    inventory: { ...defaults.inventory, ...parsed.inventory },
    user: { ...defaults.user, ...parsed.user },
    backup: { ...defaults.backup!, ...(parsed.backup ?? {}) },
  };
}

// Maps a joined SQLite product, category, and inventory row to ProductWithInventory.
export function mapProductRow(row: Record<string, unknown>, defaultReorder: number): ProductWithInventory {
  const qty = Number(row.quantity_on_hand ?? 0);
  const reorder = Number(row.reorder_level ?? defaultReorder);
  const packagingType: PackagingType =
    row.packaging_type === 'pack' ? 'pack' : 'piece';
  const piecesPerPack =
    packagingType === 'pack' ? Math.max(2, Number(row.pieces_per_pack ?? 1)) : 1;
  return {
    id: String(row.id),
    name: String(row.name),
    sku: String(row.sku),
    barcode: row.barcode !== null && row.barcode !== undefined ? String(row.barcode) : null,
    categoryId: String(row.category_id),
    categoryName: String(row.category_name ?? 'Uncategorized'),
    description: row.description !== null && row.description !== undefined ? String(row.description) : null,
    costPrice: Number(row.cost_price),
    sellingPrice: Number(row.selling_price),
    packagingType,
    piecesPerPack,
    wholesalePackPrice:
      row.wholesale_pack_price !== null && row.wholesale_pack_price !== undefined
        ? Number(row.wholesale_pack_price)
        : null,
    retailPackPrice:
      row.retail_pack_price !== null && row.retail_pack_price !== undefined
        ? Number(row.retail_pack_price)
        : null,
    unitOfMeasurement: String(row.unit_of_measurement),
    imageUrl: row.image_url !== null && row.image_url !== undefined ? String(row.image_url) : null,
    isActive: Number(row.is_active) === 1,
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    quantityOnHand: qty,
    reorderLevel: reorder,
    stockStatus: computeStockStatus(qty, reorder),
    inventoryUpdatedAt: String(row.inventory_updated_at ?? row.updated_at),
  };
}

// Maps a SQLite stock movement row to StockMovement.
export function mapMovementRow(row: Record<string, unknown>): StockMovement {
  const qtyChanged = Number(row.quantity_changed);
  const unitType: PackagingType = row.unit_type === 'pack' ? 'pack' : 'piece';
  const rawUnitQty = Number(row.unit_quantity ?? 0);
  const unitQuantity = rawUnitQty > 0 ? rawUnitQty : Math.abs(qtyChanged);
  const piecesPerPackSnapshot = Math.max(1, Number(row.pieces_per_pack_snapshot ?? 1));
  return {
    id: String(row.id),
    referenceNumber: String(row.reference_number),
    productId: String(row.product_id),
    productNameSnapshot: String(row.product_name_snapshot),
    skuSnapshot: String(row.sku_snapshot),
    movementType: String(row.movement_type) as StockMovement['movementType'],
    quantityChanged: qtyChanged,
    previousQuantity: Number(row.previous_quantity),
    newQuantity: Number(row.new_quantity),
    unitType,
    unitQuantity,
    piecesPerPackSnapshot,
    reason: String(row.reason),
    userId: String(row.user_id),
    userName: String(row.user_name),
    createdAt: String(row.created_at),
  };
}

// Maps a SQLite user row to PublicUser without password or PIN hashes.
export function mapPublicUserRow(row: Record<string, unknown>): PublicUser {
  return {
    id: String(row.id),
    fullName: String(row.full_name),
    username: String(row.username),
    email: String(row.email),
    role: String(row.role) as UserRole,
    isActive: Number(row.is_active) === 1,
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

// Maps a SQLite customer_ledger row to CustomerLedgerEntry.
export function mapLedgerRow(row: Record<string, unknown>): CustomerLedgerEntry {
  return {
    id: String(row.id),
    customerId: String(row.customer_id),
    saleId: row.sale_id ? String(row.sale_id) : null,
    receiptNumber: row.receipt_number ? String(row.receipt_number) : null,
    entryType: String(row.entry_type) as CustomerLedgerEntryType,
    amount: roundCurrency(Number(row.amount ?? 0)),
    balanceAfter: roundCurrency(Number(row.balance_after ?? 0)),
    paymentMethod: row.payment_method ? String(row.payment_method) : null,
    referenceNumber: row.reference_number ? String(row.reference_number) : null,
    notes: row.notes ? String(row.notes) : null,
    cashPaidOnSale: roundCurrency(Number(row.cash_paid_on_sale ?? 0)),
    saleTotalAmount: roundCurrency(Number(row.sale_total_amount ?? 0)),
    userId: String(row.user_id),
    userName: String(row.user_name),
    createdAt: String(row.created_at),
  };
}

function mapSaleItemRow(r: Record<string, unknown>): SaleItem {
  const qty = Number(r.quantity);
  const saleUnit: PackagingType = r.sale_unit === 'pack' ? 'pack' : 'piece';
  const priceTier: SalePriceTier = r.price_tier === 'wholesale' ? 'wholesale' : 'retail';
  const piecesPerUnit = Math.max(1, Number(r.pieces_per_unit ?? 1));
  const basePiecesQuantity = Number(r.base_pieces_quantity ?? qty * piecesPerUnit);
  return {
    id: String(r.id),
    saleId: String(r.sale_id),
    productId: r.product_id ? String(r.product_id) : null,
    productNameSnapshot: String(r.product_name_snapshot),
    skuSnapshot: r.sku_snapshot ? String(r.sku_snapshot) : null,
    barcodeSnapshot: r.barcode_snapshot ? String(r.barcode_snapshot) : null,
    categoryNameSnapshot: r.category_name_snapshot ? String(r.category_name_snapshot) : null,
    unitPriceSnapshot: Number(r.unit_price_snapshot),
    costPriceSnapshot: Number(r.cost_price_snapshot),
    quantity: qty,
    saleUnit,
    priceTier,
    piecesPerUnit,
    basePiecesQuantity,
    lineTotal: Number(r.line_total),
    isQuickSale: Number(r.is_quick_sale) === 1,
  };
}

function mapPaymentRow(r: Record<string, unknown>): Payment {
  return {
    id: String(r.id),
    saleId: String(r.sale_id),
    method: String(r.method),
    amountDue: Number(r.amount_due),
    amountTendered: Number(r.amount_tendered),
    changeAmount: Number(r.change_amount),
    referenceNumber: r.reference_number ? String(r.reference_number) : null,
    paidAt: String(r.paid_at),
  };
}

function buildTransactionDetail(
  row: Record<string, unknown>,
  items: SaleItem[],
  payments: Payment[]
): TransactionDetail {
  const sale: Sale = {
    id: String(row.id),
    receiptNumber: String(row.receipt_number),
    cashierId: String(row.cashier_id),
    cashierName: String(row.cashier_name),
    customerId: row.customer_id ? String(row.customer_id) : null,
    customerName: row.customer_name ? String(row.customer_name) : null,
    subtotal: Number(row.subtotal),
    discountAmount: Number(row.discount_amount),
    discountReason: row.discount_reason ? String(row.discount_reason) : null,
    taxAmount: Number(row.tax_amount),
    totalAmount: Number(row.total_amount),
    status: String(row.status) as TransactionStatus,
    notes: row.notes ? String(row.notes) : null,
    createdAt: String(row.created_at),
    statusChangedAt: row.status_changed_at ? String(row.status_changed_at) : null,
    statusChangeReason: row.status_change_reason ? String(row.status_change_reason) : null,
    authorizedByUserId: row.authorized_by_user_id ? String(row.authorized_by_user_id) : null,
    authorizedByName: row.authorized_by_name ? String(row.authorized_by_name) : null,
  };

  const normalizedPayments: Payment[] =
    payments.length > 0
      ? payments
      : [
          {
            id: `pay_missing_${sale.id}`,
            saleId: sale.id,
            method: 'cash',
            amountDue: sale.totalAmount,
            amountTendered: sale.totalAmount,
            changeAmount: 0,
            referenceNumber: null,
            paidAt: sale.createdAt,
          },
        ];

  const utangAmount = roundCurrency(
    normalizedPayments
      .filter((p) => p.method === 'credit')
      .reduce((sum, p) => sum + p.amountDue, 0)
  );
  const cashPaidAmount = roundCurrency(Math.max(0, sale.totalAmount - utangAmount));

  const primaryPayment: Payment =
    normalizedPayments.length === 1
      ? normalizedPayments[0]
      : {
          id: normalizedPayments[0].id,
          saleId: sale.id,
          method: 'split',
          amountDue: sale.totalAmount,
          amountTendered: roundCurrency(
            normalizedPayments.reduce((sum, p) => sum + p.amountTendered, 0)
          ),
          changeAmount: roundCurrency(
            normalizedPayments.reduce((sum, p) => sum + p.changeAmount, 0)
          ),
          referenceNumber:
            normalizedPayments.map((p) => p.referenceNumber).filter(Boolean).join(', ') || null,
          paidAt: normalizedPayments[0].paidAt,
        };

  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  return {
    ...sale,
    items,
    payment: primaryPayment,
    payments: normalizedPayments,
    cashPaidAmount,
    utangAmount,
    itemCount,
  };
}

// Hydrates a single SQLite sale row with its line items and payment legs.
export function hydrateSaleSync(db: SqlDatabase, row: Record<string, unknown>): TransactionDetail {
  const saleId = String(row.id);
  const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?;').all(saleId).map(mapSaleItemRow);
  const payments = db.prepare('SELECT * FROM payments WHERE sale_id = ?;').all(saleId).map(mapPaymentRow);
  return buildTransactionDetail(row, items, payments);
}

// Hydrates a batch of SQLite sale rows in 2 batched queries instead of 2N per-row queries.
export function hydrateSalesBatchSync(
  db: SqlDatabase,
  rows: Array<Record<string, unknown>>
): TransactionDetail[] {
  if (rows.length === 0) return [];
  const saleIds = rows.map((r) => String(r.id));
  const itemsBySale = new Map<string, SaleItem[]>();
  const paymentsBySale = new Map<string, Payment[]>();

  // Chunk IN clauses to remain safely below SQLite max variable limits.
  const chunkSize = 400;
  for (let i = 0; i < saleIds.length; i += chunkSize) {
    const chunk = saleIds.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => '?').join(',');
    const itemRows = db
      .prepare(`SELECT * FROM sale_items WHERE sale_id IN (${placeholders});`)
      .all(...chunk);
    for (const r of itemRows) {
      const item = mapSaleItemRow(r);
      const bucket = itemsBySale.get(item.saleId) ?? [];
      bucket.push(item);
      itemsBySale.set(item.saleId, bucket);
    }

    const payRows = db
      .prepare(`SELECT * FROM payments WHERE sale_id IN (${placeholders});`)
      .all(...chunk);
    for (const r of payRows) {
      const pay = mapPaymentRow(r);
      const bucket = paymentsBySale.get(pay.saleId) ?? [];
      bucket.push(pay);
      paymentsBySale.set(pay.saleId, bucket);
    }
  }

  return rows.map((row) => {
    const id = String(row.id);
    return buildTransactionDetail(row, itemsBySale.get(id) ?? [], paymentsBySale.get(id) ?? []);
  });
}
