import type { PublicUser, TransactionDetail } from '../../../src/types/models';
import type {
  CreateTransactionInput,
  TransactionFilters,
  TransactionRepository,
} from '../../../src/types/repositories';
import {
  resolveCatalogUnitPrice,
  resolveSalePayments,
  validateAndClampDiscount,
} from '../../../src/lib/checkoutRules';
import { generateId, generateReceiptNumber, roundCurrency } from '../../../src/lib/utils';
import { getDatabase, runInTransaction } from '../connection';
import { nextSequence } from '../schema';
import {
  appendLogSync,
  hydrateSaleSync,
  hydrateSalesBatchSync,
  readSettingsSync,
} from './helpers';
import { getProductByIdSync } from './productRepo';

export const sqliteTransactionRepo: TransactionRepository = {
  async getAll(filters?: TransactionFilters): Promise<TransactionDetail[]> {
    const db = getDatabase();
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters?.cashierId && filters.cashierId !== 'all') {
      conditions.push('s.cashier_id = ?');
      params.push(filters.cashierId);
    }
    if (filters?.customerId && filters.customerId !== 'all') {
      conditions.push('s.customer_id = ?');
      params.push(filters.customerId);
    }
    if (filters?.status && filters.status !== 'all') {
      conditions.push('s.status = ?');
      params.push(filters.status);
    }
    if (filters?.startDate) {
      conditions.push('s.created_at >= ?');
      params.push(filters.startDate);
    }
    if (filters?.endDate) {
      conditions.push('s.created_at <= ?');
      params.push(filters.endDate);
    }
    if (filters?.paymentMethod && filters.paymentMethod !== 'all') {
      if (filters.paymentMethod === 'split') {
        conditions.push('(SELECT COUNT(*) FROM payments p WHERE p.sale_id = s.id) > 1');
      } else {
        conditions.push(
          'EXISTS (SELECT 1 FROM payments p WHERE p.sale_id = s.id AND lower(p.method) = lower(?))'
        );
        params.push(filters.paymentMethod);
      }
    }
    if (filters?.search?.trim()) {
      const pattern = `%${filters.search.trim().toLowerCase()}%`;
      conditions.push(
        `(lower(s.receipt_number) LIKE ? OR lower(s.cashier_name) LIKE ? OR lower(COALESCE(s.customer_name, '')) LIKE ? OR EXISTS (SELECT 1 FROM sale_items si WHERE si.sale_id = s.id AND lower(si.product_name_snapshot) LIKE ?))`
      );
      params.push(pattern, pattern, pattern, pattern);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    let limitClause = '';
    if (typeof filters?.limit === 'number' && filters.limit > 0) {
      limitClause = ' LIMIT ?';
      params.push(Math.floor(filters.limit));
      if (typeof filters?.offset === 'number' && filters.offset >= 0) {
        limitClause += ' OFFSET ?';
        params.push(Math.floor(filters.offset));
      }
    }

    const rows = db
      .prepare(`SELECT s.* FROM sales s ${whereClause} ORDER BY s.created_at DESC${limitClause};`)
      .all(...params);
    return hydrateSalesBatchSync(db, rows);
  },

  async getById(id: string): Promise<TransactionDetail | null> {
    const db = getDatabase();
    const row = db.prepare('SELECT * FROM sales WHERE id = ?;').get(id);
    return row ? hydrateSaleSync(db, row) : null;
  },

  async createSale(input: CreateTransactionInput, cashier: PublicUser): Promise<TransactionDetail> {
    return runInTransaction((db) => {
      if (!input.items.length) {
        throw new Error('Cannot complete checkout with an empty cart.');
      }

      const settings = readSettingsSync(db);
      const now = new Date().toISOString();
      const saleId = generateId('sal');
      const receiptNumber = generateReceiptNumber(nextSequence('receipt'));

      const customerRow = input.customerId
        ? db
            .prepare('SELECT id, name FROM customers WHERE id = ? AND deleted_at IS NULL;')
            .get(input.customerId)
        : undefined;
      if (input.customerId && !customerRow) {
        throw new Error('Selected customer no longer exists.');
      }

      // Validate catalog stock in base pieces across all cart lines before writing any sale rows.
      const resolvedProducts = new Map<string, NonNullable<ReturnType<typeof getProductByIdSync>>>();
      const requestedPiecesByProduct = new Map<string, number>();
      for (const item of input.items) {
        if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
          throw new Error(`Invalid quantity for "${item.name}".`);
        }
        const isQuickSale = Boolean(item.isQuickSale) || !item.productId;
        if (isQuickSale && !settings.pos.enableQuickSale) {
          throw new Error('Quick Sale items are disabled in Store Settings.');
        }
        if (!isQuickSale && item.productId) {
          const prod = resolvedProducts.get(item.productId) ?? getProductByIdSync(db, item.productId);
          if (!prod) throw new Error(`Product "${item.name}" no longer exists.`);
          if (!prod.isActive) throw new Error(`Product "${prod.name}" is inactive.`);
          resolvedProducts.set(item.productId, prod);

          const saleUnit = item.saleUnit === 'pack' ? 'pack' : 'piece';
          if (saleUnit === 'pack' && (prod.packagingType !== 'pack' || prod.piecesPerPack < 2)) {
            throw new Error(`Product "${prod.name}" is not configured for pack sales.`);
          }
          const piecesPerUnit = saleUnit === 'pack' ? prod.piecesPerPack : 1;
          const neededPieces = Math.floor(item.quantity) * piecesPerUnit;
          const totalNeeded = (requestedPiecesByProduct.get(prod.id) ?? 0) + neededPieces;
          requestedPiecesByProduct.set(prod.id, totalNeeded);

          if (settings.pos.preventNegativeInventory && totalNeeded > prod.quantityOnHand) {
            throw new Error(
              `Insufficient stock for "${prod.name}". Available: ${prod.quantityOnHand} pcs, requested: ${totalNeeded} pcs.`
            );
          }
        }
      }

      let subtotal = 0;
      const preparedItems = input.items.map((item) => {
        const qty = Math.floor(item.quantity);
        if (item.isQuickSale || !item.productId) {
          const unitPrice = roundCurrency(item.unitPrice);
          if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
            throw new Error(`Invalid price for Quick Sale item "${item.name}".`);
          }
          const lineTotal = roundCurrency(unitPrice * qty);
          subtotal = roundCurrency(subtotal + lineTotal);
          return {
            id: generateId('sli'),
            productId: null as string | null,
            name: item.name.trim(),
            sku: null as string | null,
            barcode: item.barcode ?? null,
            categoryName: 'Quick Sale',
            unitPrice,
            costPrice: 0,
            quantity: qty,
            saleUnit: 'piece' as const,
            priceTier: 'retail' as const,
            piecesPerUnit: 1,
            basePiecesQuantity: qty,
            lineTotal,
            isQuickSale: true,
          };
        }

        const prod = resolvedProducts.get(item.productId)!;
        const saleUnit = item.saleUnit === 'pack' ? ('pack' as const) : ('piece' as const);
        const priceTier =
          saleUnit === 'pack' && item.priceTier === 'wholesale'
            ? ('wholesale' as const)
            : ('retail' as const);
        const piecesPerUnit = saleUnit === 'pack' ? prod.piecesPerPack : 1;
        const basePiecesQuantity = qty * piecesPerUnit;
        const authoritativePrice = resolveCatalogUnitPrice(prod, saleUnit, priceTier);
        const lineTotal = roundCurrency(authoritativePrice * qty);
        subtotal = roundCurrency(subtotal + lineTotal);

        return {
          id: generateId('sli'),
          productId: prod.id,
          name: prod.name,
          sku: prod.sku,
          barcode: prod.barcode,
          categoryName: prod.categoryName,
          unitPrice: authoritativePrice,
          costPrice: roundCurrency(prod.costPrice * piecesPerUnit),
          quantity: qty,
          saleUnit,
          priceTier,
          piecesPerUnit,
          basePiecesQuantity,
          lineTotal,
          isQuickSale: false,
        };
      });

      const discountAmount = validateAndClampDiscount(
        subtotal,
        input.discountAmount,
        cashier,
        settings,
        input.discountReason
      );
      const afterDiscount = roundCurrency(Math.max(0, subtotal - discountAmount));
      const taxRate = Math.max(0, settings.general.taxRatePercent);
      const taxAmount = roundCurrency(afterDiscount * (taxRate / 100));
      const totalAmount = roundCurrency(afterDiscount + taxAmount);

      const resolvedPayments = resolveSalePayments(input, totalAmount, Boolean(customerRow));

      db.prepare(
        `INSERT INTO sales (
          id, receipt_number, cashier_id, cashier_name, customer_id, customer_name,
          subtotal, discount_amount, discount_reason, tax_amount, total_amount,
          status, notes, created_at, status_changed_at, status_change_reason,
          authorized_by_user_id, authorized_by_name
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
      ).run(
        saleId,
        receiptNumber,
        cashier.id,
        cashier.fullName,
        customerRow ? String(customerRow.id) : null,
        customerRow ? String(customerRow.name) : null,
        subtotal,
        discountAmount,
        discountAmount > 0 ? input.discountReason?.trim() || 'POS Discount' : null,
        taxAmount,
        totalAmount,
        'completed',
        input.notes?.trim() || null,
        now,
        null,
        null,
        null,
        null
      );

      const insertItemStmt = db.prepare(
        `INSERT INTO sale_items (
          id, sale_id, product_id, product_name_snapshot, sku_snapshot,
          barcode_snapshot, category_name_snapshot, unit_price_snapshot,
          cost_price_snapshot, quantity, sale_unit, price_tier,
          pieces_per_unit, base_pieces_quantity, line_total, is_quick_sale
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
      );
      const insertMoveStmt = db.prepare(
        `INSERT INTO stock_movements (
          id, reference_number, product_id, product_name_snapshot, sku_snapshot,
          movement_type, quantity_changed, previous_quantity, new_quantity,
          unit_type, unit_quantity, pieces_per_pack_snapshot,
          reason, user_id, user_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
      );

      for (const line of preparedItems) {
        insertItemStmt.run(
          line.id,
          saleId,
          line.productId,
          line.name,
          line.sku,
          line.barcode,
          line.categoryName,
          line.unitPrice,
          line.costPrice,
          line.quantity,
          line.saleUnit,
          line.priceTier,
          line.piecesPerUnit,
          line.basePiecesQuantity,
          line.lineTotal,
          line.isQuickSale ? 1 : 0
        );

        if (!line.isQuickSale && line.productId) {
          const invRow = db
            .prepare('SELECT quantity_on_hand FROM inventory WHERE product_id = ?;')
            .get(line.productId);
          const prevQty = invRow ? Number(invRow.quantity_on_hand) : 0;
          const nextQty = prevQty - line.basePiecesQuantity;
          if (invRow) {
            db.prepare('UPDATE inventory SET quantity_on_hand = ?, updated_at = ? WHERE product_id = ?;').run(
              nextQty,
              now,
              line.productId
            );
          } else {
            db.prepare(
              'INSERT INTO inventory (id, product_id, quantity_on_hand, reorder_level, updated_at) VALUES (?, ?, ?, ?, ?);'
            ).run(
              generateId('inv'),
              line.productId,
              nextQty,
              settings.inventory.defaultReorderLevel,
              now
            );
          }
          const saleDetail =
            line.saleUnit === 'pack'
              ? `POS Sale ${receiptNumber} (${line.quantity} ${line.quantity === 1 ? 'pack' : 'packs'} / ${line.basePiecesQuantity} pcs)`
              : `POS Sale ${receiptNumber}`;
          insertMoveStmt.run(
            generateId('mov'),
            receiptNumber,
            line.productId,
            line.name,
            line.sku ?? '',
            'sale',
            -line.basePiecesQuantity,
            prevQty,
            nextQty,
            line.saleUnit,
            line.quantity,
            line.piecesPerUnit,
            saleDetail,
            cashier.id,
            cashier.fullName,
            now
          );
        }
      }

      const insertPayStmt = db.prepare(
        `INSERT INTO payments (
          id, sale_id, method, amount_due, amount_tendered, change_amount, reference_number, paid_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?);`
      );
      for (const leg of resolvedPayments.legs) {
        insertPayStmt.run(
          generateId('pay'),
          saleId,
          leg.method,
          leg.amountDue,
          leg.amountTendered,
          leg.changeAmount,
          leg.referenceNumber,
          now
        );
      }

      // Record customer ledger utang entry when any portion of the sale is charged to credit.
      if (resolvedPayments.utangAmount > 0 && customerRow) {
        const customerId = String(customerRow.id);
        const balRow = db
          .prepare('SELECT COALESCE(SUM(amount), 0) AS balance FROM customer_ledger WHERE customer_id = ?;')
          .get(customerId);
        const prevBalance = roundCurrency(Math.max(0, Number(balRow?.balance ?? 0)));
        const nextBalance = roundCurrency(prevBalance + resolvedPayments.utangAmount);
        const splitSummary =
          resolvedPayments.cashPaidAmount > 0
            ? `Split sale ${receiptNumber}: paid ${settings.general.currencySymbol}${resolvedPayments.cashPaidAmount.toFixed(2)}, utang ${settings.general.currencySymbol}${resolvedPayments.utangAmount.toFixed(2)}`
            : `Full utang sale ${receiptNumber}`;

        db.prepare(
          `INSERT INTO customer_ledger (
            id, customer_id, sale_id, receipt_number, entry_type, amount, balance_after,
            payment_method, reference_number, notes, cash_paid_on_sale, sale_total_amount,
            user_id, user_name, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
        ).run(
          generateId('ldg'),
          customerId,
          saleId,
          receiptNumber,
          'utang_charge',
          resolvedPayments.utangAmount,
          nextBalance,
          resolvedPayments.primaryMethod,
          null,
          splitSummary,
          resolvedPayments.cashPaidAmount,
          totalAmount,
          cashier.id,
          cashier.fullName,
          now
        );
      }

      const paymentDesc =
        resolvedPayments.utangAmount > 0
          ? `${resolvedPayments.primaryMethod} (paid ${settings.general.currencySymbol}${resolvedPayments.cashPaidAmount.toFixed(2)}, utang ${settings.general.currencySymbol}${resolvedPayments.utangAmount.toFixed(2)})`
          : resolvedPayments.primaryMethod;

      appendLogSync(
        db,
        cashier,
        'transaction_completion',
        `Completed sale ${receiptNumber} with ${preparedItems.length} item line(s), total ${settings.general.currencySymbol}${totalAmount.toFixed(2)} via ${paymentDesc}`,
        receiptNumber,
        now
      );

      const savedRow = db.prepare('SELECT * FROM sales WHERE id = ?;').get(saleId)!;
      return hydrateSaleSync(db, savedRow);
    });
  },

  async voidTransaction(
    id: string,
    reason: string,
    authorizedBy: PublicUser
  ): Promise<TransactionDetail> {
    return reverseSale(id, 'voided', reason, authorizedBy);
  },

  async refundTransaction(
    id: string,
    reason: string,
    authorizedBy: PublicUser
  ): Promise<TransactionDetail> {
    return reverseSale(id, 'refunded', reason, authorizedBy);
  },
};

function reverseSale(
  id: string,
  targetStatus: 'voided' | 'refunded',
  reason: string,
  authorizedBy: PublicUser
): TransactionDetail {
  return runInTransaction((db) => {
    const saleRow = db.prepare('SELECT * FROM sales WHERE id = ?;').get(id);
    if (!saleRow) throw new Error('Transaction not found.');
    if (String(saleRow.status) !== 'completed') {
      throw new Error(`Transaction ${String(saleRow.receipt_number)} is already ${String(saleRow.status)}.`);
    }
    const trimmedReason = reason.trim();
    if (!trimmedReason) throw new Error('A reason is required for this action.');
    if (authorizedBy.role !== 'admin') {
      throw new Error('Admin authorization is required for voids and refunds.');
    }

    const now = new Date().toISOString();
    const receiptNumber = String(saleRow.receipt_number);

    db.prepare(
      `UPDATE sales
       SET status = ?, status_changed_at = ?, status_change_reason = ?,
           authorized_by_user_id = ?, authorized_by_name = ?
       WHERE id = ?;`
    ).run(targetStatus, now, trimmedReason, authorizedBy.id, authorizedBy.fullName, id);

    const lines = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?;').all(id);
    for (const line of lines) {
      if (Number(line.is_quick_sale) === 0 && line.product_id) {
        const productId = String(line.product_id);
        const unitQty = Number(line.quantity);
        const saleUnit = line.sale_unit === 'pack' ? 'pack' : 'piece';
        const piecesPerUnit = Math.max(1, Number(line.pieces_per_unit ?? 1));
        const baseQty = Number(line.base_pieces_quantity ?? unitQty * piecesPerUnit);
        const invRow = db
          .prepare('SELECT quantity_on_hand FROM inventory WHERE product_id = ?;')
          .get(productId);
        if (invRow) {
          const prevQty = Number(invRow.quantity_on_hand);
          const nextQty = prevQty + baseQty;
          db.prepare('UPDATE inventory SET quantity_on_hand = ?, updated_at = ? WHERE product_id = ?;').run(
            nextQty,
            now,
            productId
          );
          db.prepare(
            `INSERT INTO stock_movements (
              id, reference_number, product_id, product_name_snapshot, sku_snapshot,
              movement_type, quantity_changed, previous_quantity, new_quantity,
              unit_type, unit_quantity, pieces_per_pack_snapshot,
              reason, user_id, user_name, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
          ).run(
            generateId('mov'),
            receiptNumber,
            productId,
            String(line.product_name_snapshot),
            line.sku_snapshot ? String(line.sku_snapshot) : '',
            targetStatus === 'voided' ? 'void_reversal' : 'refund',
            baseQty,
            prevQty,
            nextQty,
            saleUnit,
            unitQty,
            piecesPerUnit,
            `${targetStatus === 'voided' ? 'Void' : 'Refund'} ${receiptNumber}: ${trimmedReason}`,
            authorizedBy.id,
            authorizedBy.fullName,
            now
          );
        }
      }
    }

    // Reverse any utang credit portion charged on this sale back on the customer ledger.
    if (saleRow.customer_id) {
      const creditRow = db
        .prepare("SELECT COALESCE(SUM(amount_due), 0) AS utang FROM payments WHERE sale_id = ? AND method = 'credit';")
        .get(id);
      const utangCharged = roundCurrency(Number(creditRow?.utang ?? 0));
      if (utangCharged > 0) {
        const customerId = String(saleRow.customer_id);
        const balRow = db
          .prepare('SELECT COALESCE(SUM(amount), 0) AS balance FROM customer_ledger WHERE customer_id = ?;')
          .get(customerId);
        const prevBalance = roundCurrency(Math.max(0, Number(balRow?.balance ?? 0)));
        const reversalAmount = roundCurrency(Math.min(utangCharged, prevBalance));
        const overpaidAmount = roundCurrency(Math.max(0, utangCharged - reversalAmount));
        const nextBalance = roundCurrency(Math.max(0, prevBalance - reversalAmount));
        const settings = readSettingsSync(db);
        const refundSuffix =
          overpaidAmount > 0
            ? ` (Prior repayments exceeded remaining balance; cash refund due: ${settings.general.currencySymbol}${overpaidAmount.toFixed(2)})`
            : '';
        db.prepare(
          `INSERT INTO customer_ledger (
            id, customer_id, sale_id, receipt_number, entry_type, amount, balance_after,
            payment_method, reference_number, notes, cash_paid_on_sale, sale_total_amount,
            user_id, user_name, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
        ).run(
          generateId('ldg'),
          customerId,
          id,
          receiptNumber,
          'utang_reversal',
          reversalAmount > 0 ? -reversalAmount : 0,
          nextBalance,
          'credit',
          receiptNumber,
          `${targetStatus === 'voided' ? 'Void' : 'Refund'} reversal for ${receiptNumber}: ${trimmedReason}${refundSuffix}`,
          0,
          Number(saleRow.total_amount ?? 0),
          authorizedBy.id,
          authorizedBy.fullName,
          now
        );
      }
    }

    appendLogSync(
      db,
      authorizedBy,
      targetStatus === 'voided' ? 'void' : 'refund',
      `Authorized ${targetStatus} for ${receiptNumber}: ${trimmedReason}`,
      receiptNumber,
      now
    );

    const updatedRow = db.prepare('SELECT * FROM sales WHERE id = ?;').get(id)!;
    return hydrateSaleSync(db, updatedRow);
  });
}
