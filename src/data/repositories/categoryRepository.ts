import type { Category, CategoryWithCount, PublicUser } from '@/types/models';
import type {
  BulkActionResult,
  CategoryRepository,
  CreateCategoryInput,
  UpdateCategoryInput,
} from '@/types/repositories';
import { localStoreEngine } from '@/data/storage';
import { findDuplicateByName, generateId } from '@/lib/utils';

export const categoryRepository: CategoryRepository = {
  async getAll(search?: string): Promise<CategoryWithCount[]> {
    const db = localStoreEngine.load();
    let list: CategoryWithCount[] = db.categories
      .filter((c) => !c.deletedAt)
      .map((cat) => {
        const related = db.products.filter((p) => !p.deletedAt && p.categoryId === cat.id);
        return {
          ...cat,
          productCount: related.length,
          activeProductCount: related.filter((p) => p.isActive).length,
        };
      });

    if (search?.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.description && c.description.toLowerCase().includes(q))
      );
    }

    return list.sort((a, b) => a.name.localeCompare(b.name));
  },

  async getDeleted(): Promise<CategoryWithCount[]> {
    const db = localStoreEngine.load();
    return db.categories
      .filter((c) => Boolean(c.deletedAt))
      .map((cat) => {
        const related = db.products.filter((p) => p.categoryId === cat.id);
        return {
          ...cat,
          productCount: related.length,
          activeProductCount: related.filter((p) => !p.deletedAt && p.isActive).length,
        };
      })
      .sort((a, b) => new Date(b.deletedAt ?? 0).getTime() - new Date(a.deletedAt ?? 0).getTime());
  },

  async getById(id: string): Promise<Category | null> {
    const db = localStoreEngine.load();
    return db.categories.find((c) => c.id === id && !c.deletedAt) ?? null;
  },

  async create(input: CreateCategoryInput, actor: PublicUser): Promise<Category> {
    return localStoreEngine.runTransaction((draft) => {
      const trimmed = input.name.trim().replace(/\s+/g, ' ');
      if (!trimmed) throw new Error('Category name is required.');
      const duplicate = findDuplicateByName(draft.categories, trimmed);
      if (duplicate) throw new Error(`A category named "${duplicate.name}" already exists.`);

      const now = new Date().toISOString();
      const cat: Category = {
        id: generateId('cat'),
        name: trimmed,
        description: input.description?.trim() || null,
        isActive: input.isActive ?? true,
        createdAt: now,
        updatedAt: now,
      };
      draft.categories.push(cat);
      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'category_change',
        description: `Created category "${cat.name}"`,
        referenceId: cat.id,
        createdAt: now,
      });
      return cat;
    });
  },

  async update(id: string, input: UpdateCategoryInput, actor: PublicUser): Promise<Category> {
    return localStoreEngine.runTransaction((draft) => {
      const cat = draft.categories.find((c) => c.id === id && !c.deletedAt);
      if (!cat) throw new Error('Category not found or currently in Trash.');

      if (input.name !== undefined) {
        const trimmed = input.name.trim().replace(/\s+/g, ' ');
        if (!trimmed) throw new Error('Category name is required.');
        const dup = findDuplicateByName(draft.categories, trimmed, id);
        if (dup) throw new Error(`A category named "${dup.name}" already exists.`);
        cat.name = trimmed;
      }
      if (input.description !== undefined) {
        cat.description = input.description?.trim() || null;
      }
      if (input.isActive !== undefined) {
        cat.isActive = input.isActive;
      }
      cat.updatedAt = new Date().toISOString();

      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'category_change',
        description: `Updated category "${cat.name}"`,
        referenceId: cat.id,
        createdAt: cat.updatedAt,
      });
      return cat;
    });
  },

  async toggleActive(id: string, isActive: boolean, actor: PublicUser): Promise<Category> {
    return localStoreEngine.runTransaction((draft) => {
      const cat = draft.categories.find((c) => c.id === id && !c.deletedAt);
      if (!cat) throw new Error('Category not found or currently in Trash.');
      cat.isActive = isActive;
      cat.updatedAt = new Date().toISOString();
      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'category_change',
        description: `${isActive ? 'Activated' : 'Deactivated'} category "${cat.name}"`,
        referenceId: cat.id,
        createdAt: cat.updatedAt,
      });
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
    return localStoreEngine.runTransaction((draft) => {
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
        const target = draft.categories.find(
          (c) => c.id === reassignToCategoryId && !c.deletedAt
        );
        if (!target) throw new Error('Target reassignment category does not exist.');
      }

      for (const id of uniqueIds) {
        const cat = draft.categories.find((c) => c.id === id);
        if (!cat) {
          skipped.push({ id, name: id, reason: 'Category not found.' });
          continue;
        }
        if (cat.deletedAt) {
          skipped.push({ id, name: cat.name, reason: 'Already in Trash.' });
          continue;
        }
        const linked = draft.products.filter((p) => !p.deletedAt && p.categoryId === id);
        if (linked.length > 0) {
          if (!reassignToCategoryId) {
            skipped.push({
              id,
              name: cat.name,
              reason: `Cannot move "${cat.name}" to Trash because ${linked.length} active product(s) are assigned to it.`,
            });
            continue;
          }
          linked.forEach((p) => {
            p.categoryId = reassignToCategoryId;
            p.updatedAt = now;
          });
        }
        cat.deletedAt = now;
        cat.updatedAt = now;
        processedIds.push(id);
        names.push(cat.name);
      }

      if (processedIds.length > 0) {
        draft.activityLogs.unshift({
          id: generateId('log'),
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'category_change',
          description:
            processedIds.length === 1
              ? `Moved category "${names[0]}" to Trash`
              : `Moved ${processedIds.length} category(ies) to Trash`,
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
        throw new Error('Admin privileges are required to restore categories.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      for (const id of uniqueIds) {
        const cat = draft.categories.find((c) => c.id === id);
        if (!cat || !cat.deletedAt) {
          skipped.push({ id, name: cat ? cat.name : id, reason: 'Not in Trash.' });
          continue;
        }
        const conflict = findDuplicateByName(
          draft.categories.filter((c) => !c.deletedAt),
          cat.name
        );
        if (conflict) {
          skipped.push({
            id,
            name: cat.name,
            reason: `An active category named "${conflict.name}" already exists.`,
          });
          continue;
        }
        cat.deletedAt = null;
        cat.updatedAt = now;
        processedIds.push(id);
        names.push(cat.name);
      }

      if (processedIds.length > 0) {
        draft.activityLogs.unshift({
          id: generateId('log'),
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'category_change',
          description:
            processedIds.length === 1
              ? `Restored category "${names[0]}" from Trash`
              : `Restored ${processedIds.length} category(ies) from Trash`,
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
        throw new Error('Admin privileges are required to permanently delete categories.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      for (const id of uniqueIds) {
        const idx = draft.categories.findIndex((c) => c.id === id);
        if (idx === -1) {
          skipped.push({ id, name: id, reason: 'Category not found.' });
          continue;
        }
        const cat = draft.categories[idx];
        const linkedAny = draft.products.filter((p) => p.categoryId === id);
        if (linkedAny.length > 0) {
          skipped.push({
            id,
            name: cat.name,
            reason: `Still referenced by ${linkedAny.length} product(s) in Catalog or Trash. Permanently delete or reassign them first.`,
          });
          continue;
        }
        draft.categories.splice(idx, 1);
        processedIds.push(id);
        names.push(cat.name);
      }

      if (processedIds.length > 0) {
        draft.activityLogs.unshift({
          id: generateId('log'),
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'category_change',
          description:
            processedIds.length === 1
              ? `Permanently deleted category "${names[0]}"`
              : `Permanently deleted ${processedIds.length} category(ies)`,
          referenceId: processedIds[0],
          createdAt: now,
        });
      }

      return { processedIds, skipped };
    });
  },
};
