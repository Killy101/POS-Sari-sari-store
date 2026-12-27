import type { ProductWithInventory, PublicUser, StockMovement, StockMovementType } from '@/types/models';
import type {
  InventoryRepository,
  StockAdjustmentInput,
  StockMovementFilters,
} from '@/types/repositories';
import { localStoreEngine } from '@/data/storage';
import { hydrateProduct } from './productRepository';
import { generateId, generateMovementRef } from '@/lib/utils';

export const inventoryRepository: InventoryRepository = {
  async getAll(filters): Promise<ProductWithInventory[]> {
    const db = localStoreEngine.load();
    let list = db.products.filter((p) => !p.deletedAt).map((p) => hydrateProduct(db, p));

    if (filters?.categoryId && filters.categoryId !== 'all') {
      list = list.filter((p) => p.categoryId === filters.categoryId);
    }
    if (filters?.stockStatus && filters.stockStatus !== 'all') {
      list = list.filter((p) => p.stockStatus === filters.stockStatus);
    }
    if (filters?.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode && p.barcode.toLowerCase().includes(q)) ||
          p.categoryName.toLowerCase().includes(q)
      );
    }

    return list.sort((a, b) => {
      // Sort out_of_stock first, then low_stock (lowest quantity first), then in_stock.
      const rank = { out_of_stock: 0, low_stock: 1, in_stock: 2 };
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
    return localStoreEngine.runTransaction((draft) => {
      const product = draft.products.find((p) => p.id === input.productId && !p.deletedAt);
      if (!product) throw new Error('Product not found or currently in Trash.');

      const reason = input.reason.trim();
      if (!reason) throw new Error('A reason is required for all stock adjustments.');

      let inv = draft.inventory.find((i) => i.productId === product.id);
      const now = new Date().toISOString();
      if (!inv) {
        inv = {
          id: generateId('inv'),
          productId: product.id,
          quantityOnHand: 0,
          reorderLevel: draft.settings.inventory.defaultReorderLevel,
          updatedAt: now,
        };
        draft.inventory.push(inv);
      }

      const previousQuantity = inv.quantityOnHand;
      let newQuantity = previousQuantity;
      let movementType: StockMovementType = 'adjustment';
      let prefix = 'ADJ';

      const unitType = input.unitType === 'pack' ? 'pack' : 'piece';
      const piecesPerPack =
        unitType === 'pack'
          ? Math.floor(input.piecesPerPack ?? product.piecesPerPack ?? 1)
          : 1;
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
        if (draft.settings.pos.preventNegativeInventory && newQuantity < 0) {
          throw new Error(
            `Insufficient stock. Current stock is ${previousQuantity} pcs, cannot deduct ${qty} pcs.`
          );
        }
        movementType = 'adjustment';
        prefix = 'ADJ';
      } else if (input.adjustmentType === 'correction') {
        if (enteredQty < 0 && draft.settings.pos.preventNegativeInventory) {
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
      inv.quantityOnHand = newQuantity;
      inv.updatedAt = now;

      const ref =
        input.referenceNumber?.trim() || generateMovementRef(prefix, draft.movementSequence++);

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

      draft.stockMovements.unshift(movement);
      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'stock_adjustment',
        description: `${movementType === 'stock_in' ? 'Stock-in' : 'Stock adjustment'} (${quantityChanged >= 0 ? '+' : ''}${quantityChanged} pcs via ${unitSummary}) for "${product.name}" (${previousQuantity} -> ${newQuantity} pcs): ${reason}`,
        referenceId: ref,
        createdAt: now,
      });

      return {
        product: hydrateProduct(draft, product),
        movement,
      };
    });
  },

  async getMovements(filters?: StockMovementFilters): Promise<StockMovement[]> {
    const db = localStoreEngine.load();
    let list = db.stockMovements.map((m) => ({
      ...m,
      unitType: m.unitType === 'pack' ? ('pack' as const) : ('piece' as const),
      unitQuantity: m.unitQuantity && m.unitQuantity > 0 ? m.unitQuantity : Math.abs(m.quantityChanged),
      piecesPerPackSnapshot: Math.max(1, m.piecesPerPackSnapshot ?? 1),
    }));

    if (filters?.productId) {
      list = list.filter((m) => m.productId === filters.productId);
    }
    if (filters?.movementType && filters.movementType !== 'all') {
      list = list.filter((m) => m.movementType === filters.movementType);
    }
    if (filters?.startDate) {
      const startTs = new Date(filters.startDate).getTime();
      list = list.filter((m) => new Date(m.createdAt).getTime() >= startTs);
    }
    if (filters?.endDate) {
      const endTs = new Date(filters.endDate).getTime();
      list = list.filter((m) => new Date(m.createdAt).getTime() <= endTs);
    }
    if (filters?.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter(
        (m) =>
          m.referenceNumber.toLowerCase().includes(q) ||
          m.productNameSnapshot.toLowerCase().includes(q) ||
          m.skuSnapshot.toLowerCase().includes(q) ||
          m.reason.toLowerCase().includes(q) ||
          m.userName.toLowerCase().includes(q)
      );
    }

    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  async getProductHistory(productId: string): Promise<StockMovement[]> {
    return this.getMovements({ productId });
  },
};
