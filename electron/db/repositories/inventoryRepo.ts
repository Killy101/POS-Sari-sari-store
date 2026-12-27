import type { ProductWithInventory, PublicUser, StockMovement, StockMovementType } from '../../../src/types/models';
import type {
  InventoryRepository,
  StockAdjustmentInput,
  StockMovementFilters,
} from '../../../src/types/repositories';
import { generateId, generateMovementRef } from '../../../src/lib/utils';
import { getDatabase, runInTransaction } from '../connection';
import { nextSequence } from '../schema';
import { appendLogSync, mapMovementRow, readSettingsSync } from './helpers';
import { getProductByIdSync, sqliteProductRepo } from './productRepo';

export const sqliteInventoryRepo: InventoryRepository = {
  async getAll(filters): Promise<ProductWithInventory[]> {
    const list = await sqliteProductRepo.getAll({
      search: filters?.search,
      categoryId: filters?.categoryId,
      stockStatus: filters?.stockStatus,
    });
    const rank = { out_of_stock: 0, low_stock: 1, in_stock: 2 };
    return list.sort((a, b) => {
      if (rank[a.stockStatus] !== rank[b.stockStatus]) {
        return rank[a.stockStatus] - rank[b.stockStatus];
      }
      if (a.quantityOnHand !== b.quantityOnHand) {
        return a.quantityOnHand - b.quantityOnHand;
      }
      return a.name.localeCompare(b.name);
    });
  },

  async adjustStock(
    input: StockAdjustmentInput,
    actor: PublicUser
  ): Promise<{ product: ProductWithInventory; movement: StockMovement }> {
    if (actor.role !== 'admin') {
      throw new Error('Admin authorization is required to adjust product stock.');
    }
    return runInTransaction((db) => {
      const product = getProductByIdSync(db, input.productId);
      if (!product) throw new Error('Product not found.');

      const reason = input.reason.trim();
      if (!reason) throw new Error('A reason is required for all stock adjustments.');

      const settings = readSettingsSync(db);
      const now = new Date().toISOString();
      const previousQuantity = product.quantityOnHand;
      let newQuantity = previousQuantity;
      let movementType: StockMovementType = 'adjustment';
      let prefix = 'ADJ';
      const unitType = input.unitType === 'pack' ? 'pack' : 'piece';
      const piecesPerPack =
        unitType === 'pack' ? Math.floor(input.piecesPerPack ?? product.piecesPerPack) : 1;
      if (unitType === 'pack' && piecesPerPack < 2) {
        throw new Error('Pieces per pack must be at least 2 when adjusting stock by pack.');
      }

      if (!Number.isFinite(input.quantity) || !Number.isInteger(input.quantity)) {
        throw new Error('Adjustment quantity must be a whole number.');
      }
      const enteredQty = input.quantity;
      const qty = unitType === 'pack' ? enteredQty * piecesPerPack : enteredQty;

      if (input.adjustmentType === 'stock_in') {
        if (enteredQty <= 0) throw new Error('Stock-in quantity must be greater than zero.');
        newQuantity = previousQuantity + qty;
        movementType = 'stock_in';
        prefix = 'IN';
      } else if (input.adjustmentType === 'adjustment_add') {
        if (enteredQty <= 0) throw new Error('Adjustment quantity must be greater than zero.');
        newQuantity = previousQuantity + qty;
        movementType = 'adjustment';
        prefix = 'ADJ';
      } else if (input.adjustmentType === 'adjustment_deduct') {
        if (enteredQty <= 0) throw new Error('Deduction quantity must be greater than zero.');
        newQuantity = previousQuantity - qty;
        if (settings.pos.preventNegativeInventory && newQuantity < 0) {
          throw new Error(
            `Insufficient stock. Current stock is ${previousQuantity} pcs, cannot deduct ${qty} pcs.`
          );
        }
        movementType = 'adjustment';
        prefix = 'ADJ';
      } else if (input.adjustmentType === 'correction') {
        if (enteredQty < 0 && settings.pos.preventNegativeInventory) {
          throw new Error('Corrected stock count cannot be negative.');
        }
        if (qty === previousQuantity) {
          throw new Error('New stock count matches the current stock count. No change recorded.');
        }
        newQuantity = qty;
        movementType = 'adjustment';
        prefix = 'COR';
      } else {
        throw new Error('Invalid adjustment type.');
      }

      const quantityChanged = newQuantity - previousQuantity;
      const existingInv = db
        .prepare('SELECT id FROM inventory WHERE product_id = ?;')
        .get(product.id);
      if (existingInv) {
        db.prepare('UPDATE inventory SET quantity_on_hand = ?, updated_at = ? WHERE product_id = ?;').run(
          newQuantity,
          now,
          product.id
        );
      } else {
        db.prepare(
          'INSERT INTO inventory (id, product_id, quantity_on_hand, reorder_level, updated_at) VALUES (?, ?, ?, ?, ?);'
        ).run(generateId('inv'), product.id, newQuantity, settings.inventory.defaultReorderLevel, now);
      }

      const ref =
        input.referenceNumber?.trim() || generateMovementRef(prefix, nextSequence('movement'));

      const unitSummary =
        unitType === 'pack'
          ? `${enteredQty} ${enteredQty === 1 ? 'pack' : 'packs'} (${qty} pcs)`
          : `${enteredQty} ${enteredQty === 1 ? 'pc' : 'pcs'}`;

      const movement: StockMovement = {
        id: generateId('mov'),
        referenceNumber: ref,
        productId: product.id,
        productNameSnapshot: product.name,
        skuSnapshot: product.sku,
        movementType,
        quantityChanged,
        previousQuantity,
        newQuantity,
        unitType,
        unitQuantity: enteredQty,
        piecesPerPackSnapshot: piecesPerPack,
        reason,
        userId: actor.id,
        userName: actor.fullName,
        createdAt: now,
      };

      db.prepare(
        `INSERT INTO stock_movements (
          id, reference_number, product_id, product_name_snapshot, sku_snapshot,
          movement_type, quantity_changed, previous_quantity, new_quantity,
          unit_type, unit_quantity, pieces_per_pack_snapshot,
          reason, user_id, user_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
      ).run(
        movement.id,
        movement.referenceNumber,
        movement.productId,
        movement.productNameSnapshot,
        movement.skuSnapshot,
        movement.movementType,
        movement.quantityChanged,
        movement.previousQuantity,
        movement.newQuantity,
        movement.unitType,
        movement.unitQuantity,
        movement.piecesPerPackSnapshot,
        movement.reason,
        movement.userId,
        movement.userName,
        movement.createdAt
      );

      appendLogSync(
        db,
        actor,
        'stock_adjustment',
        `${movementType === 'stock_in' ? 'Stock-in' : 'Stock adjustment'} (${quantityChanged >= 0 ? '+' : ''}${quantityChanged} pcs via ${unitSummary}) for "${product.name}" (${previousQuantity} -> ${newQuantity} pcs): ${reason}`,
        ref,
        now
      );

      return {
        product: getProductByIdSync(db, product.id)!,
        movement,
      };
    });
  },

  async getMovements(filters?: StockMovementFilters): Promise<StockMovement[]> {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (filters?.productId) {
      clauses.push('product_id = ?');
      params.push(filters.productId);
    }
    if (filters?.movementType && filters.movementType !== 'all') {
      clauses.push('movement_type = ?');
      params.push(filters.movementType);
    }
    if (filters?.startDate) {
      const parsedStart = new Date(filters.startDate);
      if (!Number.isNaN(parsedStart.getTime())) {
        clauses.push('created_at >= ?');
        params.push(parsedStart.toISOString());
      }
    }
    if (filters?.endDate) {
      const parsedEnd = new Date(filters.endDate);
      if (!Number.isNaN(parsedEnd.getTime())) {
        clauses.push('created_at <= ?');
        params.push(parsedEnd.toISOString());
      }
    }
    if (filters?.search?.trim()) {
      const pattern = `%${filters.search.trim().toLowerCase()}%`;
      clauses.push(
        '(lower(reference_number) LIKE ? OR lower(product_name_snapshot) LIKE ? OR lower(sku_snapshot) LIKE ? OR lower(reason) LIKE ? OR lower(user_name) LIKE ?)'
      );
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = getDatabase()
      .prepare(`SELECT * FROM stock_movements ${whereSql} ORDER BY created_at DESC;`)
      .all(...params);
    return rows.map(mapMovementRow);
  },

  async getProductHistory(productId: string): Promise<StockMovement[]> {
    return this.getMovements({ productId });
  },
};
