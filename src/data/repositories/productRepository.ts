import type { PriceHistoryEntry, Product, ProductWithInventory, PublicUser } from '@/types/models';
import type {
  BulkActionResult,
  CreateProductInput,
  ProductQueryFilters,
  ProductRepository,
  UpdateProductInput,
} from '@/types/repositories';
import { localStoreEngine } from '@/data/storage';
import type { DatabaseState } from '@/data/seed';
import {
  computeStockStatus,
  findDuplicateByName,
  generateId,
  generateMovementRef,
  roundCurrency,
} from '@/lib/utils';

export function hydrateProduct(db: DatabaseState, product: Product): ProductWithInventory {
  const category = db.categories.find((c) => c.id === product.categoryId);
  const inv = db.inventory.find((i) => i.productId === product.id);
  const qty = inv?.quantityOnHand ?? 0;
  const reorder = inv?.reorderLevel ?? db.settings.inventory.defaultReorderLevel;
  const packagingType = product.packagingType === 'pack' ? 'pack' : 'piece';
  const piecesPerPack =
    packagingType === 'pack' ? Math.max(2, product.piecesPerPack ?? 1) : 1;

  return {
    ...product,
    packagingType,
    piecesPerPack,
    wholesalePackPrice: packagingType === 'pack' ? (product.wholesalePackPrice ?? null) : null,
    retailPackPrice: packagingType === 'pack' ? (product.retailPackPrice ?? null) : null,
    categoryName: category?.name ?? 'Uncategorized',
    quantityOnHand: qty,
    reorderLevel: reorder,
    stockStatus: computeStockStatus(qty, reorder),
    inventoryUpdatedAt: inv?.updatedAt ?? product.updatedAt,
  };
}

export const productRepository: ProductRepository = {
  async getAll(filters?: ProductQueryFilters): Promise<ProductWithInventory[]> {
    const db = localStoreEngine.load();
    let list = db.products.filter((p) => !p.deletedAt).map((p) => hydrateProduct(db, p));

    if (filters?.activeOnly) {
      list = list.filter((p) => p.isActive);
    }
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

    return list.sort((a, b) => a.name.localeCompare(b.name));
  },

  async getDeleted(): Promise<ProductWithInventory[]> {
    const db = localStoreEngine.load();
    return db.products
      .filter((p) => Boolean(p.deletedAt))
      .map((p) => hydrateProduct(db, p))
      .sort((a, b) => new Date(b.deletedAt ?? 0).getTime() - new Date(a.deletedAt ?? 0).getTime());
  },

  async getById(id: string): Promise<ProductWithInventory | null> {
    const db = localStoreEngine.load();
    const product = db.products.find((p) => p.id === id && !p.deletedAt);
    return product ? hydrateProduct(db, product) : null;
  },

  async findByBarcode(barcode: string): Promise<ProductWithInventory | null> {
    const db = localStoreEngine.load();
    const normalized = barcode.trim();
    if (!normalized) return null;
    const product = db.products.find(
      (p) => !p.deletedAt && p.barcode && p.barcode.trim().toLowerCase() === normalized.toLowerCase()
    );
    return product ? hydrateProduct(db, product) : null;
  },

  async findBySku(sku: string): Promise<ProductWithInventory | null> {
    const db = localStoreEngine.load();
    const normalized = sku.trim().toLowerCase();
    if (!normalized) return null;
    const product = db.products.find(
      (p) => !p.deletedAt && p.sku.trim().toLowerCase() === normalized
    );
    return product ? hydrateProduct(db, product) : null;
  },

  async create(input: CreateProductInput, actor: PublicUser): Promise<ProductWithInventory> {
    if (actor.role !== 'admin') {
      throw new Error('Only admins can add products.');
    }
    return localStoreEngine.runTransaction((draft) => {
      const name = input.name.trim().replace(/\s+/g, ' ');
      const sku = input.sku.trim().toUpperCase();
      const barcode = input.barcode?.trim() || null;

      if (!name) throw new Error('Product name is required.');
      if (!sku) throw new Error('SKU is required.');
      if (!Number.isFinite(input.sellingPrice) || !Number.isFinite(input.costPrice)) {
        throw new Error('Prices must be valid numbers.');
      }
      if (input.sellingPrice < 0 || input.costPrice < 0) {
        throw new Error('Prices cannot be negative.');
      }
      if (!Number.isFinite(input.initialStock) || input.initialStock < 0) {
        throw new Error('Initial stock must be a valid non-negative number.');
      }
      if (!Number.isFinite(input.reorderLevel) || input.reorderLevel < 0) {
        throw new Error('Reorder level must be a valid non-negative number.');
      }

      const nameDup = findDuplicateByName(
        draft.products.filter((p) => !p.deletedAt),
        name
      );
      if (nameDup) throw new Error(`A product named "${nameDup.name}" already exists.`);

      const skuDup = draft.products.find((p) => p.sku.toLowerCase() === sku.toLowerCase());
      if (skuDup) {
        throw new Error(
          skuDup.deletedAt
            ? `SKU "${sku}" belongs to "${skuDup.name}" in Trash. Restore or permanently delete it first.`
            : `SKU "${sku}" is already assigned to "${skuDup.name}".`
        );
      }

      if (barcode) {
        const barcodeDup = draft.products.find(
          (p) => p.barcode && p.barcode.toLowerCase() === barcode.toLowerCase()
        );
        if (barcodeDup) {
          throw new Error(
            barcodeDup.deletedAt
              ? `Barcode "${barcode}" belongs to "${barcodeDup.name}" in Trash. Restore or permanently delete it first.`
              : `Barcode "${barcode}" is already registered to "${barcodeDup.name}".`
          );
        }
      }

      const category = draft.categories.find((c) => c.id === input.categoryId && !c.deletedAt);
      if (!category) throw new Error('Please select a valid category.');

      const now = new Date().toISOString();
      const packagingType = input.packagingType === 'pack' ? 'pack' : 'piece';
      const piecesPerPack =
        packagingType === 'pack' ? Math.floor(input.piecesPerPack ?? 1) : 1;
      if (packagingType === 'pack' && piecesPerPack < 2) {
        throw new Error('Pack products must have at least 2 pieces per pack.');
      }
      if (
        packagingType === 'pack' &&
        input.wholesalePackPrice != null &&
        !Number.isFinite(input.wholesalePackPrice)
      ) {
        throw new Error('Wholesale pack price must be a valid number.');
      }
      if (
        packagingType === 'pack' &&
        input.retailPackPrice != null &&
        !Number.isFinite(input.retailPackPrice)
      ) {
        throw new Error('Retail pack price must be a valid number.');
      }
      if (!Number.isFinite(input.reorderLevel) || input.reorderLevel < 0) {
        throw new Error('Reorder level must be a valid non-negative number.');
      }
      const wholesalePackPrice =
        packagingType === 'pack' && input.wholesalePackPrice != null
          ? roundCurrency(input.wholesalePackPrice)
          : null;
      const retailPackPrice =
        packagingType === 'pack' && input.retailPackPrice != null
          ? roundCurrency(input.retailPackPrice)
          : null;
      if (wholesalePackPrice !== null && wholesalePackPrice < 0) {
        throw new Error('Wholesale pack price cannot be negative.');
      }
      if (retailPackPrice !== null && retailPackPrice < 0) {
        throw new Error('Retail pack price cannot be negative.');
      }

      const enteredInitialQty = Math.floor(input.initialStock);
      const initialStockUnit =
        packagingType === 'pack' && input.initialStockUnit === 'pack' ? 'pack' : 'piece';
      const initialStockPieces =
        initialStockUnit === 'pack' ? enteredInitialQty * piecesPerPack : enteredInitialQty;

      const product: Product = {
        id: generateId('prd'),
        name,
        sku,
        barcode,
        categoryId: category.id,
        description: input.description?.trim() || null,
        costPrice: roundCurrency(input.costPrice),
        sellingPrice: roundCurrency(input.sellingPrice),
        packagingType,
        piecesPerPack,
        wholesalePackPrice,
        retailPackPrice,
        unitOfMeasurement: input.unitOfMeasurement.trim() || 'pcs',
        imageUrl: input.imageUrl?.trim() || null,
        isActive: input.isActive ?? true,
        createdAt: now,
        updatedAt: now,
      };

      const invRecord = {
        id: generateId('inv'),
        productId: product.id,
        quantityOnHand: initialStockPieces,
        reorderLevel: Math.max(0, Math.floor(input.reorderLevel)),
        updatedAt: now,
      };

      draft.products.push(product);
      draft.inventory.push(invRecord);

      if (invRecord.quantityOnHand > 0) {
        const ref = generateMovementRef('INIT', draft.movementSequence++);
        const initReason =
          initialStockUnit === 'pack'
            ? `Initial stock on registration (${enteredInitialQty} ${enteredInitialQty === 1 ? 'pack' : 'packs'} x ${piecesPerPack} pcs)`
            : 'Initial product stock on registration';
        draft.stockMovements.unshift({
          id: generateId('mov'),
          referenceNumber: ref,
          productId: product.id,
          productNameSnapshot: product.name,
          skuSnapshot: product.sku,
          movementType: 'initial_stock',
          quantityChanged: invRecord.quantityOnHand,
          previousQuantity: 0,
          newQuantity: invRecord.quantityOnHand,
          unitType: initialStockUnit,
          unitQuantity: enteredInitialQty,
          piecesPerPackSnapshot: initialStockUnit === 'pack' ? piecesPerPack : 1,
          reason: initReason,
          userId: actor.id,
          userName: actor.fullName,
          createdAt: now,
        });
      }

      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'product_registration',
        description: `Registered product "${product.name}" (SKU: ${product.sku}${barcode ? `, Barcode: ${barcode}` : ''}${packagingType === 'pack' ? `, Pack of ${piecesPerPack}` : ''}) with initial stock ${invRecord.quantityOnHand} pcs`,
        referenceId: product.sku,
        createdAt: now,
      });

      return hydrateProduct(draft, product);
    });
  },

  async update(id: string, input: UpdateProductInput, actor: PublicUser): Promise<ProductWithInventory> {
    return localStoreEngine.runTransaction((draft) => {
      const product = draft.products.find((p) => p.id === id && !p.deletedAt);
      if (!product) throw new Error('Product not found or currently in Trash.');

      const now = new Date().toISOString();
      const prevCost = product.costPrice;
      const prevSelling = product.sellingPrice;

      if (input.sku !== undefined) {
        const sku = input.sku.trim().toUpperCase();
        if (!sku) throw new Error('SKU cannot be empty.');
        const dup = draft.products.find(
          (p) => p.id !== id && p.sku.toLowerCase() === sku.toLowerCase()
        );
        if (dup) throw new Error(`SKU "${sku}" is already assigned to "${dup.name}".`);
        product.sku = sku;
      }

      if (input.barcode !== undefined) {
        const barcode = input.barcode?.trim() || null;
        if (barcode) {
          const dup = draft.products.find(
            (p) => p.id !== id && p.barcode && p.barcode.toLowerCase() === barcode.toLowerCase()
          );
          if (dup) {
            throw new Error(`Barcode "${barcode}" is already registered to "${dup.name}".`);
          }
        }
        product.barcode = barcode;
      }

      if (input.name !== undefined) {
        const name = input.name.trim().replace(/\s+/g, ' ');
        if (!name) throw new Error('Product name cannot be empty.');
        const nameDup = findDuplicateByName(
          draft.products.filter((p) => !p.deletedAt),
          name,
          id
        );
        if (nameDup) throw new Error(`A product named "${nameDup.name}" already exists.`);
        product.name = name;
      }
      if (input.categoryId !== undefined) {
        const cat = draft.categories.find((c) => c.id === input.categoryId && !c.deletedAt);
        if (!cat) throw new Error('Invalid category selected.');
        product.categoryId = cat.id;
      }
      if (input.description !== undefined) {
        product.description = input.description?.trim() || null;
      }
      if (input.costPrice !== undefined) {
        if (!Number.isFinite(input.costPrice) || input.costPrice < 0) {
          throw new Error('Cost price must be a valid non-negative number.');
        }
        product.costPrice = roundCurrency(input.costPrice);
      }
      if (input.sellingPrice !== undefined) {
        if (!Number.isFinite(input.sellingPrice) || input.sellingPrice < 0) {
          throw new Error('Selling price must be a valid non-negative number.');
        }
        product.sellingPrice = roundCurrency(input.sellingPrice);
      }
      if (input.packagingType !== undefined) {
        product.packagingType = input.packagingType === 'pack' ? 'pack' : 'piece';
      }
      if (product.packagingType === 'pack') {
        const nextPackSize = Math.floor(input.piecesPerPack ?? product.piecesPerPack ?? 1);
        if (nextPackSize < 2) {
          throw new Error('Pack products must have at least 2 pieces per pack.');
        }
        product.piecesPerPack = nextPackSize;
        if (input.wholesalePackPrice !== undefined) {
          if (
            input.wholesalePackPrice !== null &&
            (!Number.isFinite(input.wholesalePackPrice) || input.wholesalePackPrice < 0)
          ) {
            throw new Error('Wholesale pack price must be a valid non-negative number.');
          }
          product.wholesalePackPrice =
            input.wholesalePackPrice !== null ? roundCurrency(input.wholesalePackPrice) : null;
        }
        if (input.retailPackPrice !== undefined) {
          if (
            input.retailPackPrice !== null &&
            (!Number.isFinite(input.retailPackPrice) || input.retailPackPrice < 0)
          ) {
            throw new Error('Retail pack price must be a valid non-negative number.');
          }
          product.retailPackPrice =
            input.retailPackPrice !== null ? roundCurrency(input.retailPackPrice) : null;
        }
      } else {
        product.piecesPerPack = 1;
        product.wholesalePackPrice = null;
        product.retailPackPrice = null;
      }
      if (input.unitOfMeasurement !== undefined) {
        product.unitOfMeasurement = input.unitOfMeasurement.trim() || 'pcs';
      }
      if (input.imageUrl !== undefined) {
        product.imageUrl = input.imageUrl?.trim() || null;
      }
      if (input.isActive !== undefined) {
        product.isActive = input.isActive;
      }

      if (input.reorderLevel !== undefined) {
        if (!Number.isFinite(input.reorderLevel) || input.reorderLevel < 0) {
          throw new Error('Reorder level must be a valid non-negative number.');
        }
        const inv = draft.inventory.find((i) => i.productId === id);
        if (inv) {
          inv.reorderLevel = Math.max(0, Math.floor(input.reorderLevel));
          inv.updatedAt = now;
        }
      }

      product.updatedAt = now;

      const priceChanged = prevCost !== product.costPrice || prevSelling !== product.sellingPrice;
      if (priceChanged) {
        draft.priceHistory.unshift({
          id: generateId('ph'),
          productId: product.id,
          previousCostPrice: prevCost,
          newCostPrice: product.costPrice,
          previousSellingPrice: prevSelling,
          newSellingPrice: product.sellingPrice,
          changedByUserId: actor.id,
          changedByName: actor.fullName,
          reason: input.priceChangeReason?.trim() || 'Catalog price update',
          changedAt: now,
        });
        draft.activityLogs.unshift({
          id: generateId('log'),
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'price_change',
          description: `Updated price of "${product.name}" (Selling: ${prevSelling.toFixed(2)} -> ${product.sellingPrice.toFixed(2)}, Cost: ${prevCost.toFixed(2)} -> ${product.costPrice.toFixed(2)})`,
          referenceId: product.sku,
          createdAt: now,
        });
      } else {
        draft.activityLogs.unshift({
          id: generateId('log'),
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'product_modification',
          description: `Modified product "${product.name}" (${product.sku})`,
          referenceId: product.sku,
          createdAt: now,
        });
      }

      return hydrateProduct(draft, product);
    });
  },

  async toggleActive(id: string, isActive: boolean, actor: PublicUser): Promise<ProductWithInventory> {
    return localStoreEngine.runTransaction((draft) => {
      const product = draft.products.find((p) => p.id === id && !p.deletedAt);
      if (!product) throw new Error('Product not found.');
      const now = new Date().toISOString();
      product.isActive = isActive;
      product.updatedAt = now;
      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'product_modification',
        description: `${isActive ? 'Reactivated' : 'Deactivated'} product "${product.name}" (${product.sku})`,
        referenceId: product.sku,
        createdAt: now,
      });
      return hydrateProduct(draft, product);
    });
  },

  async softDelete(ids: string[], actor: PublicUser): Promise<BulkActionResult> {
    return localStoreEngine.runTransaction((draft) => {
      if (actor.role !== 'admin') {
        throw new Error('Admin privileges are required to delete products.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      for (const id of uniqueIds) {
        const prod = draft.products.find((p) => p.id === id);
        if (!prod) {
          skipped.push({ id, name: id, reason: 'Product not found.' });
          continue;
        }
        if (prod.deletedAt) {
          skipped.push({ id, name: prod.name, reason: 'Already in Trash.' });
          continue;
        }
        prod.deletedAt = now;
        prod.updatedAt = now;
        processedIds.push(id);
        names.push(prod.name);
      }

      if (processedIds.length > 0) {
        draft.activityLogs.unshift({
          id: generateId('log'),
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'product_modification',
          description:
            processedIds.length === 1
              ? `Moved product "${names[0]}" to Trash`
              : `Moved ${processedIds.length} product(s) to Trash`,
          referenceId: processedIds[0],
          createdAt: now,
        });
      }

      return { processedIds, skipped };
    });
  },

  async restore(ids: string[], actor: PublicUser): Promise<BulkActionResult> {
    return localStoreEngine.runTransaction((draft) => {
      if (actor.role !== 'admin') {
        throw new Error('Admin privileges are required to restore products.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      for (const id of uniqueIds) {
        const prod = draft.products.find((p) => p.id === id);
        if (!prod || !prod.deletedAt) {
          skipped.push({ id, name: prod ? prod.name : id, reason: 'Not in Trash.' });
          continue;
        }
        const cat = draft.categories.find((c) => c.id === prod.categoryId);
        if (!cat || cat.deletedAt) {
          skipped.push({
            id,
            name: prod.name,
            reason: `Restore category "${cat ? cat.name : 'Unknown'}" first.`,
          });
          continue;
        }
        const activeConflict = findDuplicateByName(
          draft.products.filter((p) => !p.deletedAt),
          prod.name
        );
        if (activeConflict) {
          skipped.push({
            id,
            name: prod.name,
            reason: `An active product named "${activeConflict.name}" already exists.`,
          });
          continue;
        }
        prod.deletedAt = null;
        prod.updatedAt = now;
        processedIds.push(id);
        names.push(prod.name);
      }

      if (processedIds.length > 0) {
        draft.activityLogs.unshift({
          id: generateId('log'),
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'product_modification',
          description:
            processedIds.length === 1
              ? `Restored product "${names[0]}" from Trash`
              : `Restored ${processedIds.length} product(s) from Trash`,
          referenceId: processedIds[0],
          createdAt: now,
        });
      }

      return { processedIds, skipped };
    });
  },

  async hardDelete(ids: string[], actor: PublicUser): Promise<BulkActionResult> {
    return localStoreEngine.runTransaction((draft) => {
      if (actor.role !== 'admin') {
        throw new Error('Admin privileges are required to permanently delete products.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      for (const id of uniqueIds) {
        const idx = draft.products.findIndex((p) => p.id === id);
        if (idx === -1) {
          skipped.push({ id, name: id, reason: 'Product not found.' });
          continue;
        }
        const prod = draft.products[idx];
        draft.products.splice(idx, 1);
        draft.inventory = draft.inventory.filter((i) => i.productId !== id);
        draft.priceHistory = draft.priceHistory.filter((h) => h.productId !== id);
        draft.stockMovements = draft.stockMovements.filter((m) => m.productId !== id);
        draft.saleItems.forEach((si) => {
          if (si.productId === id) si.productId = null;
        });
        processedIds.push(id);
        names.push(prod.name);
      }

      if (processedIds.length > 0) {
        draft.activityLogs.unshift({
          id: generateId('log'),
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'product_modification',
          description:
            processedIds.length === 1
              ? `Permanently deleted product "${names[0]}"`
              : `Permanently deleted ${processedIds.length} product(s)`,
          referenceId: processedIds[0],
          createdAt: now,
        });
      }

      return { processedIds, skipped };
    });
  },

  async getPriceHistory(productId: string): Promise<PriceHistoryEntry[]> {
    const db = localStoreEngine.load();
    return db.priceHistory
      .filter((h) => h.productId === productId)
      .sort((a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime());
  },
};
