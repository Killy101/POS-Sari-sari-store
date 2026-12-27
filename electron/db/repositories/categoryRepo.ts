import type { Category, CategoryWithCount, PublicUser } from '../../../src/types/models';
import type {
  BulkActionResult,
  CategoryRepository,
  CreateCategoryInput,
  UpdateCategoryInput,
} from '../../../src/types/repositories';
import { generateId, normalizeCatalogName } from '../../../src/lib/utils';
import { getDatabase, runInTransaction } from '../connection';
import { appendLogSync } from './helpers';

function mapCategoryRow(row: Record<string, unknown>): Category {
  return {
    id: String(row.id),
    name: String(row.name),
    description: row.description !== null && row.description !== undefined ? String(row.description) : null,
    isActive: Number(row.is_active) === 1,
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export const sqliteCategoryRepo: CategoryRepository = {
  async getAll(search?: string): Promise<CategoryWithCount[]> {
    const db = getDatabase();
    const rows = db
      .prepare(
        `SELECT c.*,
                COUNT(CASE WHEN p.deleted_at IS NULL THEN p.id END) AS product_count,
                SUM(CASE WHEN p.deleted_at IS NULL AND p.is_active = 1 THEN 1 ELSE 0 END) AS active_product_count
         FROM categories c
         LEFT JOIN products p ON p.category_id = c.id
         WHERE c.deleted_at IS NULL
         GROUP BY c.id
         ORDER BY c.name COLLATE NOCASE ASC;`
      )
      .all();

    let list: CategoryWithCount[] = rows.map((r) => ({
      ...mapCategoryRow(r),
      productCount: Number(r.product_count ?? 0),
      activeProductCount: Number(r.active_product_count ?? 0),
    }));

    if (search?.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.description && c.description.toLowerCase().includes(q))
      );
    }
    return list;
  },

  async getDeleted(): Promise<CategoryWithCount[]> {
    const db = getDatabase();
    const rows = db
      .prepare(
        `SELECT c.*,
                COUNT(p.id) AS product_count,
                SUM(CASE WHEN p.deleted_at IS NULL AND p.is_active = 1 THEN 1 ELSE 0 END) AS active_product_count
         FROM categories c
         LEFT JOIN products p ON p.category_id = c.id
         WHERE c.deleted_at IS NOT NULL
         GROUP BY c.id
         ORDER BY c.deleted_at DESC;`
      )
      .all();
    return rows.map((r) => ({
      ...mapCategoryRow(r),
      productCount: Number(r.product_count ?? 0),
      activeProductCount: Number(r.active_product_count ?? 0),
    }));
  },

  async getById(id: string): Promise<Category | null> {
    const row = getDatabase()
      .prepare('SELECT * FROM categories WHERE id = ? AND deleted_at IS NULL;')
      .get(id);
    return row ? mapCategoryRow(row) : null;
  },

  async create(input: CreateCategoryInput, actor: PublicUser): Promise<Category> {
    return runInTransaction((db) => {
      const trimmed = input.name.trim().replace(/\s+/g, ' ');
      if (!trimmed) throw new Error('Category name is required.');
      const normalized = normalizeCatalogName(trimmed);
      const existingRows = db.prepare('SELECT id, name, deleted_at FROM categories;').all();
      const dup = existingRows.find((r) => normalizeCatalogName(String(r.name)) === normalized);
      if (dup) {
        throw new Error(
          dup.deleted_at
            ? `Category "${String(dup.name)}" is in Trash. Restore or permanently delete it first.`
            : `A category named "${String(dup.name)}" already exists.`
        );
      }

      const now = new Date().toISOString();
      const cat: Category = {
        id: generateId('cat'),
        name: trimmed,
        description: input.description?.trim() || null,
        isActive: input.isActive ?? true,
        createdAt: now,
        updatedAt: now,
      };
      db.prepare(
        `INSERT INTO categories (id, name, description, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?);`
      ).run(cat.id, cat.name, cat.description, cat.isActive ? 1 : 0, cat.createdAt, cat.updatedAt);

      appendLogSync(db, actor, 'category_change', `Created category "${cat.name}"`, cat.id, now);
      return cat;
    });
  },

  async update(id: string, input: UpdateCategoryInput, actor: PublicUser): Promise<Category> {
    return runInTransaction((db) => {
      const existing = db
        .prepare('SELECT * FROM categories WHERE id = ? AND deleted_at IS NULL;')
        .get(id);
      if (!existing) throw new Error('Category not found or currently in Trash.');
      const cat = mapCategoryRow(existing);

      if (input.name !== undefined) {
        const trimmed = input.name.trim().replace(/\s+/g, ' ');
        if (!trimmed) throw new Error('Category name is required.');
        const normalized = normalizeCatalogName(trimmed);
        const existingRows = db.prepare('SELECT id, name FROM categories WHERE id != ?;').all(id);
        const dup = existingRows.find((r) => normalizeCatalogName(String(r.name)) === normalized);
        if (dup) throw new Error(`A category named "${String(dup.name)}" already exists.`);
        cat.name = trimmed;
      }
      if (input.description !== undefined) {
        cat.description = input.description?.trim() || null;
      }
      if (input.isActive !== undefined) {
        cat.isActive = input.isActive;
      }
      cat.updatedAt = new Date().toISOString();

      db.prepare(
        'UPDATE categories SET name = ?, description = ?, is_active = ?, updated_at = ? WHERE id = ?;'
      ).run(cat.name, cat.description, cat.isActive ? 1 : 0, cat.updatedAt, id);

      appendLogSync(db, actor, 'category_change', `Updated category "${cat.name}"`, cat.id, cat.updatedAt);
      return cat;
    });
  },

  async toggleActive(id: string, isActive: boolean, actor: PublicUser): Promise<Category> {
    return runInTransaction((db) => {
      const existing = db
        .prepare('SELECT * FROM categories WHERE id = ? AND deleted_at IS NULL;')
        .get(id);
      if (!existing) throw new Error('Category not found or currently in Trash.');
      const cat = mapCategoryRow(existing);
      cat.isActive = isActive;
      cat.updatedAt = new Date().toISOString();

      db.prepare('UPDATE categories SET is_active = ?, updated_at = ? WHERE id = ?;').run(
        isActive ? 1 : 0,
        cat.updatedAt,
        id
      );
      appendLogSync(
        db,
        actor,
        'category_change',
        `${isActive ? 'Activated' : 'Deactivated'} category "${cat.name}"`,
        cat.id,
        cat.updatedAt
      );
      return cat;
    });
  },

  async delete(id: string, reassignToCategoryId: string | null, actor: PublicUser): Promise<void> {
    const res = await this.softDelete([id], reassignToCategoryId, actor);
    if (res.skipped.length > 0) {
      throw new Error(res.skipped[0].reason);
    }
  },

  async softDelete(
    ids: string[],
    reassignToCategoryId: string | null,
    actor: PublicUser
  ): Promise<BulkActionResult> {
    return runInTransaction((db) => {
      if (actor.role !== 'admin') {
        throw new Error('Admin privileges are required to delete categories.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      if (reassignToCategoryId) {
        if (uniqueIds.includes(reassignToCategoryId)) {
          throw new Error('Please choose a different category for reassignment.');
        }
        const target = db
          .prepare('SELECT id FROM categories WHERE id = ? AND deleted_at IS NULL;')
          .get(reassignToCategoryId);
        if (!target) throw new Error('Target reassignment category does not exist.');
      }

      for (const id of uniqueIds) {
        const existing = db.prepare('SELECT * FROM categories WHERE id = ?;').get(id);
        if (!existing) {
          skipped.push({ id, name: id, reason: 'Category not found.' });
          continue;
        }
        const catName = String(existing.name);
        if (existing.deleted_at) {
          skipped.push({ id, name: catName, reason: 'Already in Trash.' });
          continue;
        }

        const cntRow = db
          .prepare('SELECT COUNT(*) AS cnt FROM products WHERE category_id = ? AND deleted_at IS NULL;')
          .get(id);
        const linkedCount = Number(cntRow?.cnt ?? 0);

        if (linkedCount > 0) {
          if (!reassignToCategoryId) {
            skipped.push({
              id,
              name: catName,
              reason: `Cannot move "${catName}" to Trash because ${linkedCount} active product(s) are assigned to it.`,
            });
            continue;
          }
          db.prepare(
            'UPDATE products SET category_id = ?, updated_at = ? WHERE category_id = ? AND deleted_at IS NULL;'
          ).run(reassignToCategoryId, now, id);
        }

        db.prepare('UPDATE categories SET deleted_at = ?, updated_at = ? WHERE id = ?;').run(
          now,
          now,
          id
        );
        processedIds.push(id);
        names.push(catName);
      }

      if (processedIds.length > 0) {
        appendLogSync(
          db,
          actor,
          'category_change',
          processedIds.length === 1
            ? `Moved category "${names[0]}" to Trash`
            : `Moved ${processedIds.length} category(ies) to Trash`,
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
        throw new Error('Admin privileges are required to restore categories.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      for (const id of uniqueIds) {
        const existing = db.prepare('SELECT id, name, deleted_at FROM categories WHERE id = ?;').get(id);
        if (!existing || !existing.deleted_at) {
          skipped.push({ id, name: existing ? String(existing.name) : id, reason: 'Not in Trash.' });
          continue;
        }
        const normalized = normalizeCatalogName(String(existing.name));
        const activeConflict = db
          .prepare('SELECT name FROM categories WHERE deleted_at IS NULL;')
          .all()
          .find((r) => normalizeCatalogName(String(r.name)) === normalized);
        if (activeConflict) {
          skipped.push({
            id,
            name: String(existing.name),
            reason: `An active category named "${String(activeConflict.name)}" already exists.`,
          });
          continue;
        }
        db.prepare('UPDATE categories SET deleted_at = NULL, updated_at = ? WHERE id = ?;').run(
          now,
          id
        );
        processedIds.push(id);
        names.push(String(existing.name));
      }

      if (processedIds.length > 0) {
        appendLogSync(
          db,
          actor,
          'category_change',
          processedIds.length === 1
            ? `Restored category "${names[0]}" from Trash`
            : `Restored ${processedIds.length} category(ies) from Trash`,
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
        throw new Error('Admin privileges are required to permanently delete categories.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      for (const id of uniqueIds) {
        const existing = db.prepare('SELECT id, name FROM categories WHERE id = ?;').get(id);
        if (!existing) {
          skipped.push({ id, name: id, reason: 'Category not found.' });
          continue;
        }
        const catName = String(existing.name);
        const cntRow = db
          .prepare('SELECT COUNT(*) AS cnt FROM products WHERE category_id = ?;')
          .get(id);
        const anyLinked = Number(cntRow?.cnt ?? 0);
        if (anyLinked > 0) {
          skipped.push({
            id,
            name: catName,
            reason: `Still referenced by ${anyLinked} product(s) in Catalog or Trash. Permanently delete or reassign them first.`,
          });
          continue;
        }
        db.prepare('DELETE FROM categories WHERE id = ?;').run(id);
        processedIds.push(id);
        names.push(catName);
      }

      if (processedIds.length > 0) {
        appendLogSync(
          db,
          actor,
          'category_change',
          processedIds.length === 1
            ? `Permanently deleted category "${names[0]}"`
            : `Permanently deleted ${processedIds.length} category(ies)`,
          processedIds[0],
          now
        );
      }

      return { processedIds, skipped };
    });
  },
};
