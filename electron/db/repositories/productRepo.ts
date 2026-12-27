import type { PriceHistoryEntry, ProductWithInventory, PublicUser } from '../../../src/types/models';
import type {
  BulkActionResult,
  CreateProductInput,
  ProductQueryFilters,
  ProductRepository,
  UpdateProductInput,
} from '../../../src/types/repositories';
import {
  generateId,
  generateMovementRef,
  normalizeCatalogName,
  roundCurrency,
} from '../../../src/lib/utils';
import { getDatabase, runInTransaction, type SqlDatabase } from '../connection';
import { nextSequence } from '../schema';
import { appendLogSync, mapProductRow, readSettingsSync } from './helpers';

const PRODUCT_SELECT = `
  SELECT p.*,
         c.name AS category_name,
         i.quantity_on_hand,
         i.reorder_level,
         i.updated_at AS inventory_updated_at
  FROM products p
  LEFT JOIN categories c ON c.id = p.category_id
  LEFT JOIN inventory i ON i.product_id = p.id
`;

export function getProductByIdSync(
  db: SqlDatabase,
  id: string,
  includeDeleted = false
): ProductWithInventory | null {
  const settings = readSettingsSync(db);
  const clause = includeDeleted ? 'WHERE p.id = ?' : 'WHERE p.id = ? AND p.deleted_at IS NULL';
  const row = db.prepare(`${PRODUCT_SELECT} ${clause};`).get(id);
  return row ? mapProductRow(row, settings.inventory.defaultReorderLevel) : null;
}

export const sqliteProductRepo: ProductRepository = {
  async getAll(filters?: ProductQueryFilters): Promise<ProductWithInventory[]> {
    const db = getDatabase();
    const settings = readSettingsSync(db);
    const rows = db
      .prepare(`${PRODUCT_SELECT} WHERE p.deleted_at IS NULL ORDER BY p.name COLLATE NOCASE ASC;`)
      .all();
    let list = rows.map((r) => mapProductRow(r, settings.inventory.defaultReorderLevel));

    if (filters?.activeOnly) list = list.filter((p) => p.isActive);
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
    return list;
  },

  async getDeleted(): Promise<ProductWithInventory[]> {
    const db = getDatabase();
    const settings = readSettingsSync(db);
    const rows = db
      .prepare(`${PRODUCT_SELECT} WHERE p.deleted_at IS NOT NULL ORDER BY p.deleted_at DESC;`)
      .all();
    return rows.map((r) => mapProductRow(r, settings.inventory.defaultReorderLevel));
  },

  async getById(id: string): Promise<ProductWithInventory | null> {
    return getProductByIdSync(getDatabase(), id);
  },

  async findByBarcode(barcode: string): Promise<ProductWithInventory | null> {
    const normalized = barcode.trim();
    if (!normalized) return null;
    const db = getDatabase();
    const settings = readSettingsSync(db);
    const row = db
      .prepare(`${PRODUCT_SELECT} WHERE p.deleted_at IS NULL AND p.barcode = ? COLLATE NOCASE;`)
      .get(normalized);
    return row ? mapProductRow(row, settings.inventory.defaultReorderLevel) : null;
  },

  async findBySku(sku: string): Promise<ProductWithInventory | null> {
    const normalized = sku.trim();
    if (!normalized) return null;
    const db = getDatabase();
    const settings = readSettingsSync(db);
    const row = db
      .prepare(`${PRODUCT_SELECT} WHERE p.deleted_at IS NULL AND p.sku = ? COLLATE NOCASE;`)
      .get(normalized);
    return row ? mapProductRow(row, settings.inventory.defaultReorderLevel) : null;
  },

  async create(input: CreateProductInput, actor: PublicUser): Promise<ProductWithInventory> {
    if (actor.role !== 'admin') {
      throw new Error('Only admins can add products.');
    }
    return runInTransaction((db) => {
      const name = input.name.trim().replace(/\s+/g, ' ');
      const sku = input.sku.trim().toUpperCase();
      const barcode = input.barcode?.trim() || null;

      if (!name) throw new Error('Product name is required.');
      if (!sku) throw new Error('SKU is required.');
      if (!Number.isFinite(input.sellingPrice) || !Number.isFinite(input.costPrice)) {
        throw new Error('Prices must be valid numbers.');
      }
      if (input.sellingPrice < 0 || input.costPrice < 0) throw new Error('Prices cannot be negative.');
      if (!Number.isFinite(input.initialStock) || input.initialStock < 0) {
        throw new Error('Initial stock must be a valid non-negative number.');
      }
      if (!Number.isFinite(input.reorderLevel) || input.reorderLevel < 0) {
        throw new Error('Reorder level must be a valid non-negative number.');
      }

      const normalizedName = normalizeCatalogName(name);
      const existingProducts = db.prepare('SELECT id, name FROM products WHERE deleted_at IS NULL;').all();
      const nameDup = existingProducts.find(
        (row) => normalizeCatalogName(String(row.name)) === normalizedName
      );
      if (nameDup) {
        throw new Error(`A product named "${String(nameDup.name)}" already exists.`);
      }

      const skuDup = db.prepare('SELECT name, deleted_at FROM products WHERE sku = ? COLLATE NOCASE;').get(sku);
      if (skuDup) {
        throw new Error(
          skuDup.deleted_at
            ? `SKU "${sku}" belongs to "${String(skuDup.name)}" in Trash. Restore or permanently delete it first.`
            : `SKU "${sku}" is already assigned to "${String(skuDup.name)}".`
        );
      }

      if (barcode) {
        const bcDup = db
          .prepare('SELECT name, deleted_at FROM products WHERE barcode = ? COLLATE NOCASE;')
          .get(barcode);
        if (bcDup) {
          throw new Error(
            bcDup.deleted_at
              ? `Barcode "${barcode}" belongs to "${String(bcDup.name)}" in Trash. Restore or permanently delete it first.`
              : `Barcode "${barcode}" is already registered to "${String(bcDup.name)}".`
          );
        }
      }

      const cat = db.prepare('SELECT id FROM categories WHERE id = ? AND deleted_at IS NULL;').get(input.categoryId);
      if (!cat) throw new Error('Please select a valid category.');

      const now = new Date().toISOString();
      const productId = generateId('prd');
      const costPrice = roundCurrency(input.costPrice);
      const sellingPrice = roundCurrency(input.sellingPrice);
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
      const reorderLevel = Math.max(0, Math.floor(input.reorderLevel));

      db.prepare(
        `INSERT INTO products (
          id, name, sku, barcode, category_id, description, cost_price, selling_price,
          packaging_type, pieces_per_pack, wholesale_pack_price, retail_pack_price,
          unit_of_measurement, image_url, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
      ).run(
        productId,
        name,
        sku,
        barcode,
        input.categoryId,
        input.description?.trim() || null,
        costPrice,
        sellingPrice,
        packagingType,
        piecesPerPack,
        wholesalePackPrice,
        retailPackPrice,
        input.unitOfMeasurement.trim() || 'pcs',
        input.imageUrl?.trim() || null,
        (input.isActive ?? true) ? 1 : 0,
        now,
        now
      );

      db.prepare(
        `INSERT INTO inventory (id, product_id, quantity_on_hand, reorder_level, updated_at)
         VALUES (?, ?, ?, ?, ?);`
      ).run(generateId('inv'), productId, initialStockPieces, reorderLevel, now);

      if (initialStockPieces > 0) {
        const ref = generateMovementRef('INIT', nextSequence('movement'));
        const initReason =
          initialStockUnit === 'pack'
            ? `Initial stock on registration (${enteredInitialQty} ${enteredInitialQty === 1 ? 'pack' : 'packs'} x ${piecesPerPack} pcs)`
            : 'Initial product stock on registration';
        db.prepare(
          `INSERT INTO stock_movements (
            id, reference_number, product_id, product_name_snapshot, sku_snapshot,
            movement_type, quantity_changed, previous_quantity, new_quantity,
            unit_type, unit_quantity, pieces_per_pack_snapshot,
            reason, user_id, user_name, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
        ).run(
          generateId('mov'),
          ref,
          productId,
          name,
          sku,
          'initial_stock',
          initialStockPieces,
          0,
          initialStockPieces,
          initialStockUnit,
          enteredInitialQty,
          initialStockUnit === 'pack' ? piecesPerPack : 1,
          initReason,
          actor.id,
          actor.fullName,
          now
        );
      }

      appendLogSync(
        db,
        actor,
        'product_registration',
        `Registered product "${name}" (SKU: ${sku}${barcode ? `, Barcode: ${barcode}` : ''}${packagingType === 'pack' ? `, Pack of ${piecesPerPack}` : ''}) with initial stock ${initialStockPieces} pcs`,
        sku,
        now
      );

      return getProductByIdSync(db, productId)!;
    });
  },

  async update(id: string, input: UpdateProductInput, actor: PublicUser): Promise<ProductWithInventory> {
    return runInTransaction((db) => {
      const current = getProductByIdSync(db, id);
      if (!current) throw new Error('Product not found.');

      const now = new Date().toISOString();
      const nextName =
        input.name !== undefined ? input.name.trim().replace(/\s+/g, ' ') : current.name;
      const nextSku = input.sku !== undefined ? input.sku.trim().toUpperCase() : current.sku;
      const nextBarcode =
        input.barcode !== undefined ? input.barcode?.trim() || null : current.barcode;
      const nextCategoryId = input.categoryId ?? current.categoryId;
      const nextDesc =
        input.description !== undefined ? input.description?.trim() || null : current.description;
      const nextCost =
        input.costPrice !== undefined ? roundCurrency(input.costPrice) : current.costPrice;
      const nextSell =
        input.sellingPrice !== undefined ? roundCurrency(input.sellingPrice) : current.sellingPrice;
      const nextPackagingType =
        input.packagingType !== undefined
          ? input.packagingType === 'pack'
            ? 'pack'
            : 'piece'
          : current.packagingType;
      const nextPiecesPerPack =
        nextPackagingType === 'pack'
          ? Math.floor(input.piecesPerPack ?? current.piecesPerPack)
          : 1;
      const nextWholesalePackPrice =
        nextPackagingType === 'pack'
          ? input.wholesalePackPrice !== undefined
            ? input.wholesalePackPrice !== null
              ? roundCurrency(input.wholesalePackPrice)
              : null
            : current.wholesalePackPrice
          : null;
      const nextRetailPackPrice =
        nextPackagingType === 'pack'
          ? input.retailPackPrice !== undefined
            ? input.retailPackPrice !== null
              ? roundCurrency(input.retailPackPrice)
              : null
            : current.retailPackPrice
          : null;
      const nextUnit =
        input.unitOfMeasurement !== undefined
          ? input.unitOfMeasurement.trim() || 'pcs'
          : current.unitOfMeasurement;
      const nextImage =
        input.imageUrl !== undefined ? input.imageUrl?.trim() || null : current.imageUrl;
      const nextActive = input.isActive !== undefined ? input.isActive : current.isActive;

      if (!nextName) throw new Error('Product name cannot be empty.');
      if (!nextSku) throw new Error('SKU cannot be empty.');

      const normalizedNextName = normalizeCatalogName(nextName);
      const existingProducts = db
        .prepare('SELECT id, name FROM products WHERE id != ? AND deleted_at IS NULL;')
        .all(id);
      const nameDup = existingProducts.find(
        (row) => normalizeCatalogName(String(row.name)) === normalizedNextName
      );
      if (nameDup) {
        throw new Error(`A product named "${String(nameDup.name)}" already exists.`);
      }
      if (
        (input.costPrice !== undefined && !Number.isFinite(input.costPrice)) ||
        (input.sellingPrice !== undefined && !Number.isFinite(input.sellingPrice)) ||
        (input.wholesalePackPrice !== undefined &&
          input.wholesalePackPrice !== null &&
          !Number.isFinite(input.wholesalePackPrice)) ||
        (input.retailPackPrice !== undefined &&
          input.retailPackPrice !== null &&
          !Number.isFinite(input.retailPackPrice))
      ) {
        throw new Error('Prices must be valid numbers.');
      }
      if (
        input.reorderLevel !== undefined &&
        (!Number.isFinite(input.reorderLevel) || input.reorderLevel < 0)
      ) {
        throw new Error('Reorder level must be a valid non-negative number.');
      }
      if (nextCost < 0 || nextSell < 0) throw new Error('Prices cannot be negative.');
      if (nextPackagingType === 'pack' && nextPiecesPerPack < 2) {
        throw new Error('Pack products must have at least 2 pieces per pack.');
      }
      if (nextWholesalePackPrice !== null && nextWholesalePackPrice < 0) {
        throw new Error('Wholesale pack price cannot be negative.');
      }
      if (nextRetailPackPrice !== null && nextRetailPackPrice < 0) {
        throw new Error('Retail pack price cannot be negative.');
      }

      const skuDup = db
        .prepare('SELECT name FROM products WHERE id != ? AND sku = ? COLLATE NOCASE;')
        .get(id, nextSku);
      if (skuDup) throw new Error(`SKU "${nextSku}" is already assigned to "${String(skuDup.name)}".`);

      if (nextBarcode) {
        const bcDup = db
          .prepare('SELECT name FROM products WHERE id != ? AND barcode = ? COLLATE NOCASE;')
          .get(id, nextBarcode);
        if (bcDup) {
          throw new Error(
            `Barcode "${nextBarcode}" is already registered to "${String(bcDup.name)}".`
          );
        }
      }

      const cat = db.prepare('SELECT id FROM categories WHERE id = ? AND deleted_at IS NULL;').get(nextCategoryId);
      if (!cat) throw new Error('Invalid category selected.');

      db.prepare(
        `UPDATE products
         SET name = ?, sku = ?, barcode = ?, category_id = ?, description = ?,
             cost_price = ?, selling_price = ?, packaging_type = ?, pieces_per_pack = ?,
             wholesale_pack_price = ?, retail_pack_price = ?, unit_of_measurement = ?,
             image_url = ?, is_active = ?, updated_at = ?
         WHERE id = ?;`
      ).run(
        nextName,
        nextSku,
        nextBarcode,
        nextCategoryId,
        nextDesc,
        nextCost,
        nextSell,
        nextPackagingType,
        nextPiecesPerPack,
        nextWholesalePackPrice,
        nextRetailPackPrice,
        nextUnit,
        nextImage,
        nextActive ? 1 : 0,
        now,
        id
      );

      if (input.reorderLevel !== undefined) {
        db.prepare('UPDATE inventory SET reorder_level = ?, updated_at = ? WHERE product_id = ?;').run(
          Math.max(0, Math.floor(input.reorderLevel)),
          now,
          id
        );
      }

      const priceChanged = nextCost !== current.costPrice || nextSell !== current.sellingPrice;
      if (priceChanged) {
        db.prepare(
          `INSERT INTO price_history (
            id, product_id, previous_cost_price, new_cost_price,
            previous_selling_price, new_selling_price, changed_by_user_id,
            changed_by_name, reason, changed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
        ).run(
          generateId('ph'),
          id,
          current.costPrice,
          nextCost,
          current.sellingPrice,
          nextSell,
          actor.id,
          actor.fullName,
          input.priceChangeReason?.trim() || 'Catalog price update',
          now
        );
        appendLogSync(
          db,
          actor,
          'price_change',
          `Updated price of "${nextName}" (Selling: ${current.sellingPrice.toFixed(2)} -> ${nextSell.toFixed(2)}, Cost: ${current.costPrice.toFixed(2)} -> ${nextCost.toFixed(2)})`,
          nextSku,
          now
        );
      } else {
        appendLogSync(
          db,
          actor,
          'product_modification',
          `Modified product "${nextName}" (${nextSku})`,
          nextSku,
          now
        );
      }

      return getProductByIdSync(db, id)!;
    });
  },

  async toggleActive(id: string, isActive: boolean, actor: PublicUser): Promise<ProductWithInventory> {
    return runInTransaction((db) => {
      const current = getProductByIdSync(db, id);
      if (!current) throw new Error('Product not found.');
      const now = new Date().toISOString();
      db.prepare('UPDATE products SET is_active = ?, updated_at = ? WHERE id = ?;').run(
        isActive ? 1 : 0,
        now,
        id
      );
      appendLogSync(
        db,
        actor,
        'product_modification',
        `${isActive ? 'Reactivated' : 'Deactivated'} product "${current.name}" (${current.sku})`,
        current.sku,
        now
      );
      return getProductByIdSync(db, id)!;
    });
  },

  async softDelete(ids: string[], actor: PublicUser): Promise<BulkActionResult> {
    return runInTransaction((db) => {
      if (actor.role !== 'admin') {
        throw new Error('Admin privileges are required to delete products.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      for (const id of uniqueIds) {
        const row = db
          .prepare('SELECT id, name, sku, deleted_at FROM products WHERE id = ?;')
          .get(id);
        if (!row) {
          skipped.push({ id, name: id, reason: 'Product not found.' });
          continue;
        }
        if (row.deleted_at) {
          skipped.push({ id, name: String(row.name), reason: 'Already in Trash.' });
          continue;
        }
        db.prepare('UPDATE products SET deleted_at = ?, updated_at = ? WHERE id = ?;').run(
          now,
          now,
          id
        );
        processedIds.push(id);
        names.push(String(row.name));
      }

      if (processedIds.length > 0) {
        appendLogSync(
          db,
          actor,
          'product_modification',
          processedIds.length === 1
            ? `Moved product "${names[0]}" to Trash`
            : `Moved ${processedIds.length} product(s) to Trash`,
          processedIds[0],
          now
        );
      }

      return { processedIds, skipped };
    });
  },

  async restore(ids: string[], actor: PublicUser): Promise<BulkActionResult> {
    return runInTransaction((db) => {
      if (actor.role !== 'admin') {
        throw new Error('Admin privileges are required to restore products.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      const activeNames = new Map<string, string>(
        db
          .prepare('SELECT name FROM products WHERE deleted_at IS NULL;')
          .all()
          .map((r) => [normalizeCatalogName(String(r.name)), String(r.name)])
      );

      for (const id of uniqueIds) {
        const row = db
          .prepare('SELECT id, name, category_id, deleted_at FROM products WHERE id = ?;')
          .get(id);
        if (!row || !row.deleted_at) {
          skipped.push({ id, name: row ? String(row.name) : id, reason: 'Not in Trash.' });
          continue;
        }
        const catRow = db
          .prepare('SELECT name, deleted_at FROM categories WHERE id = ?;')
          .get(String(row.category_id));
        if (!catRow || catRow.deleted_at) {
          skipped.push({
            id,
            name: String(row.name),
            reason: `Restore category "${catRow ? String(catRow.name) : 'Unknown'}" first.`,
          });
          continue;
        }
        const normalized = normalizeCatalogName(String(row.name));
        const activeConflictName = activeNames.get(normalized);
        if (activeConflictName) {
          skipped.push({
            id,
            name: String(row.name),
            reason: `An active product named "${activeConflictName}" already exists.`,
          });
          continue;
        }

        db.prepare('UPDATE products SET deleted_at = NULL, updated_at = ? WHERE id = ?;').run(
          now,
          id
        );
        activeNames.set(normalized, String(row.name));
        processedIds.push(id);
        names.push(String(row.name));
      }

      if (processedIds.length > 0) {
        appendLogSync(
          db,
          actor,
          'product_modification',
          processedIds.length === 1
            ? `Restored product "${names[0]}" from Trash`
            : `Restored ${processedIds.length} product(s) from Trash`,
          processedIds[0],
          now
        );
      }

      return { processedIds, skipped };
    });
  },

  async hardDelete(ids: string[], actor: PublicUser): Promise<BulkActionResult> {
    return runInTransaction((db) => {
      if (actor.role !== 'admin') {
        throw new Error('Admin privileges are required to permanently delete products.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      for (const id of uniqueIds) {
        const row = db.prepare('SELECT id, name FROM products WHERE id = ?;').get(id);
        if (!row) {
          skipped.push({ id, name: id, reason: 'Product not found.' });
          continue;
        }
        // Detach historical sale items (which preserve snapshots) and remove product movements before deleting.
        db.prepare('UPDATE sale_items SET product_id = NULL WHERE product_id = ?;').run(id);
        db.prepare('DELETE FROM stock_movements WHERE product_id = ?;').run(id);
        db.prepare('DELETE FROM products WHERE id = ?;').run(id);
        processedIds.push(id);
        names.push(String(row.name));
      }

      if (processedIds.length > 0) {
        appendLogSync(
          db,
          actor,
          'product_modification',
          processedIds.length === 1
            ? `Permanently deleted product "${names[0]}"`
            : `Permanently deleted ${processedIds.length} product(s)`,
          processedIds[0],
          now
        );
      }

      return { processedIds, skipped };
    });
  },

  async getPriceHistory(productId: string): Promise<PriceHistoryEntry[]> {
    const rows = getDatabase()
      .prepare('SELECT * FROM price_history WHERE product_id = ? ORDER BY changed_at DESC;')
      .all(productId);
    return rows.map((r) => ({
      id: String(r.id),
      productId: String(r.product_id),
      previousCostPrice: Number(r.previous_cost_price),
      newCostPrice: Number(r.new_cost_price),
      previousSellingPrice: Number(r.previous_selling_price),
      newSellingPrice: Number(r.new_selling_price),
      changedByUserId: String(r.changed_by_user_id),
      changedByName: String(r.changed_by_name),
      reason: r.reason ? String(r.reason) : null,
      changedAt: String(r.changed_at),
    }));
  },
};
