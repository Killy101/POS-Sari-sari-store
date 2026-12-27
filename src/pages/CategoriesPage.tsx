import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { FolderKanban, Pencil, Plus, Power, Search, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import type { CategoryWithCount } from '@/types/models';
import { repositories } from '@/data/repositories';
import { categoryFormSchema } from '@/lib/validation';
import { useAuthStore } from '@/store/useAuthStore';
import { useAppStore } from '@/store/useAppStore';
import { usePagination } from '@/hooks/usePagination';
import { findDuplicateByName, formatDate } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TablePagination } from '@/components/ui/table-pagination';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ActiveStatusBadge } from '@/components/ui/status-badge';
import { EmptyState } from '@/components/ui/empty-state';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { BulkActionBar } from '@/components/ui/bulk-action-bar';
import { TrashBinModal } from '@/components/ui/trash-bin-modal';

export function CategoriesPage() {
  const user = useAuthStore((s) => s.user)!;
  const { dataVersion, bumpDataVersion } = useAppStore();

  const [categories, setCategories] = useState<CategoryWithCount[]>([]);
  const [deletedCategories, setDeletedCategories] = useState<CategoryWithCount[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [assignmentFilter, setAssignmentFilter] = useState<'all' | 'has_products' | 'empty'>('all');
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryWithCount | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CategoryWithCount | null>(null);
  const [reassignCategoryId, setReassignCategoryId] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);

  const form = useForm({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: { name: '', description: '', isActive: true },
  });

  const watchedCatName = form.watch('name');
  const duplicateCategoryName = findDuplicateByName(categories, watchedCatName, editing?.id);

  const requestIdRef = useRef(0);

  const loadCategories = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    try {
      const [list, trashed] = await Promise.all([
        repositories.categories.getAll(),
        repositories.categories.getDeleted(),
      ]);
      if (reqId !== requestIdRef.current) return;
      setCategories(list);
      setDeletedCategories(trashed);
      const validIds = new Set(list.map((c) => c.id));
      setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      toast.error(err instanceof Error ? err.message : 'Unable to load categories.');
    } finally {
      if (reqId === requestIdRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories, dataVersion]);

  const openCreate = () => {
    setEditing(null);
    setFormError(null);
    form.reset({ name: '', description: '', isActive: true });
    setFormOpen(true);
  };

  const openEdit = (cat: CategoryWithCount) => {
    setEditing(cat);
    setFormError(null);
    form.reset({
      name: cat.name,
      description: cat.description ?? '',
      isActive: cat.isActive,
    });
    setFormOpen(true);
  };

  const handleSave = form.handleSubmit(async (values) => {
    setFormError(null);
    const nameDup = findDuplicateByName(categories, values.name, editing?.id);
    if (nameDup) {
      const msg = `A category named "${nameDup.name}" already exists.`;
      setFormError(msg);
      toast.error(msg);
      return;
    }
    try {
      if (editing) {
        await repositories.categories.update(
          editing.id,
          { name: values.name, description: values.description || null, isActive: values.isActive },
          user
        );
        toast.success(`Updated category "${values.name}".`);
      } else {
        await repositories.categories.create(
          { name: values.name, description: values.description || null, isActive: values.isActive },
          user
        );
        toast.success(`Created category "${values.name}".`);
      }
      setFormOpen(false);
      bumpDataVersion();
      await loadCategories();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save category.';
      setFormError(msg);
      toast.error(msg);
    }
  });

  const handleToggleActive = async (cat: CategoryWithCount) => {
    try {
      await repositories.categories.toggleActive(cat.id, !cat.isActive, user);
      toast.success(`${cat.isActive ? 'Deactivated' : 'Activated'} "${cat.name}".`);
      bumpDataVersion();
      await loadCategories();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update category.');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await repositories.categories.delete(
        deleteTarget.id,
        deleteTarget.productCount > 0 ? reassignCategoryId || null : null,
        user
      );
      toast.success(`Moved category "${deleteTarget.name}" to Trash.`);
      setDeleteTarget(null);
      setReassignCategoryId('');
      bumpDataVersion();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Cannot move category to Trash.');
    } finally {
      setDeleting(false);
    }
  };

  const handleBulkSoftDelete = async () => {
    if (!selectedIds.length) return;
    setDeleting(true);
    try {
      const res = await repositories.categories.softDelete(selectedIds, null, user);
      if (res.processedIds.length > 0) {
        toast.success(`Moved ${res.processedIds.length} category(ies) to Trash.`);
      }
      if (res.skipped.length > 0) {
        toast.warning(
          `Skipped ${res.skipped.length} category(ies): ${res.skipped[0].reason}`
        );
      }
      setBulkDeleteOpen(false);
      setSelectedIds((prev) => prev.filter((id) => !res.processedIds.includes(id)));
      bumpDataVersion();
      await loadCategories();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to move categories to Trash.');
    } finally {
      setDeleting(false);
    }
  };

  const handleRestoreCategories = async (ids: string[]) => {
    const res = await repositories.categories.restore(ids, user);
    if (res.processedIds.length > 0) {
      toast.success(`Restored ${res.processedIds.length} category(ies) from Trash.`);
    }
    if (res.skipped.length > 0) {
      toast.warning(res.skipped.map((s) => `${s.name}: ${s.reason}`).join(' '));
    }
    bumpDataVersion();
    await loadCategories();
  };

  const handleHardDeleteCategories = async (ids: string[]) => {
    const res = await repositories.categories.hardDelete(ids, user);
    if (res.processedIds.length > 0) {
      toast.success(`Permanently deleted ${res.processedIds.length} category(ies).`);
    }
    if (res.skipped.length > 0) {
      toast.warning(res.skipped.map((s) => `${s.name}: ${s.reason}`).join(' '));
    }
    bumpDataVersion();
    await loadCategories();
  };

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categories.filter((c) => {
      if (q) {
        const matchesSearch =
          c.name.toLowerCase().includes(q) ||
          (c.description && c.description.toLowerCase().includes(q));
        if (!matchesSearch) return false;
      }
      if (statusFilter === 'active' && !c.isActive) return false;
      if (statusFilter === 'inactive' && c.isActive) return false;
      if (assignmentFilter === 'has_products' && c.productCount <= 0) return false;
      if (assignmentFilter === 'empty' && c.productCount > 0) return false;
      return true;
    });
  }, [categories, search, statusFilter, assignmentFilter]);

  const pagination = usePagination(filteredCategories, 20, [
    search,
    statusFilter,
    assignmentFilter,
  ]);

  const hasActiveFilters =
    Boolean(search.trim()) || statusFilter !== 'all' || assignmentFilter !== 'all';

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setAssignmentFilter('all');
  };

  const otherCategories = categories.filter((c) => c.isActive && c.id !== deleteTarget?.id);

  const allPageSelected =
    pagination.items.length > 0 && pagination.items.every((c) => selectedIds.includes(c.id));

  const toggleSelectPage = () => {
    if (allPageSelected) {
      const pageSet = new Set(pagination.items.map((c) => c.id));
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pagination.items.map((c) => c.id)])));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-3rem)] lg:overflow-hidden">
      <PageHeader
        className="mb-0"
        title="Product Categories"
        description="Organize your catalog into clear retail departments. Soft-deleted categories can be restored or permanently removed from Trash."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setTrashOpen(true)}
              title="View soft-deleted categories"
            >
              <Trash2 className="h-4 w-4 text-red-600" />
              Trash
              {deletedCategories.length > 0 && (
                <Badge variant="secondary" className="ml-1 px-1.5 py-0 font-mono text-[10px]">
                  {deletedCategories.length}
                </Badge>
              )}
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Add Category
            </Button>
          </div>
        }
      />

      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <CardContent className="flex min-h-0 flex-1 flex-col p-3.5">
          <div className="mb-3 grid shrink-0 gap-2.5 md:grid-cols-12">
            <div className="relative md:col-span-6">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search categories"
                placeholder="Search categories..."
                className="pl-9"
              />
            </div>

            <div className="md:col-span-3">
              <Select
                value={statusFilter}
                onValueChange={(v) => setStatusFilter(v as 'all' | 'active' | 'inactive')}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-1.5 md:col-span-3">
              <Select
                value={assignmentFilter}
                onValueChange={(v) => setAssignmentFilter(v as 'all' | 'has_products' | 'empty')}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Products" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  <SelectItem value="has_products">With Products</SelectItem>
                  <SelectItem value="empty">Empty (0 Products)</SelectItem>
                </SelectContent>
              </Select>
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  title="Clear filters"
                  aria-label="Clear category filters"
                  className="shrink-0"
                  onClick={clearFilters}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>

          <BulkActionBar
            selectedCount={selectedIds.length}
            itemLabel="category"
            onClear={() => setSelectedIds([])}
            onBulkDelete={() => setBulkDeleteOpen(true)}
            disabled={deleting}
          />

          {loading ? (
            <div className="space-y-2 py-6">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded bg-slate-100" />
              ))}
            </div>
          ) : filteredCategories.length === 0 ? (
            <EmptyState
              icon={FolderKanban}
              title="No categories found"
              description="Adjust filters or create a category to organize products."
            />
          ) : (
            <>
              <Table containerClassName="min-h-0 flex-1 overflow-auto rounded-md border border-border">
                <TableHeader className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_hsl(var(--border))]">
                  <TableRow>
                    <TableHead className="w-9">
                      <input
                        type="checkbox"
                        aria-label="Select all categories on page"
                        checked={allPageSelected}
                        onChange={toggleSelectPage}
                        className="h-4 w-4 cursor-pointer rounded border-border accent-primary"
                      />
                    </TableHead>
                    <TableHead>Category Name</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="text-right">Products</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagination.items.map((cat) => (
                  <TableRow key={cat.id}>
                    <TableCell>
                      <input
                        type="checkbox"
                        aria-label={`Select ${cat.name}`}
                        checked={selectedIds.includes(cat.id)}
                        onChange={() => toggleSelectOne(cat.id)}
                        className="h-4 w-4 cursor-pointer rounded border-border accent-primary"
                      />
                    </TableCell>
                    <TableCell className="text-xs font-semibold">{cat.name}</TableCell>
                    <TableCell className="max-w-md truncate text-xs text-muted-foreground">
                      {cat.description ?? '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      <Badge variant="secondary" className="font-mono">
                        {cat.productCount}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <ActiveStatusBadge isActive={cat.isActive} />
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDate(cat.createdAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Edit category"
                          aria-label={`Edit ${cat.name}`}
                          onClick={() => openEdit(cat)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title={cat.isActive ? 'Deactivate category' : 'Activate category'}
                          aria-label={`Toggle ${cat.name}`}
                          onClick={() => void handleToggleActive(cat)}
                        >
                          <Power className="h-4 w-4 text-muted-foreground" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Delete category"
                          aria-label={`Delete ${cat.name}`}
                          onClick={() => {
                            setDeleteTarget(cat);
                            setReassignCategoryId('');
                          }}
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <TablePagination
              className="mt-3 shrink-0"
              page={pagination.page}
              totalPages={pagination.totalPages}
              totalItems={pagination.totalItems}
              startIndex={pagination.startIndex}
              endIndex={pagination.endIndex}
              onPageChange={pagination.setPage}
            />
          </>
          )}
        </CardContent>
      </Card>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Category' : 'Create Category'}</DialogTitle>
            <DialogDescription>Define a retail category for product grouping and analytics.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3.5">
            {formError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {formError}
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="cat-name">Category Name</Label>
              <Input id="cat-name" placeholder="e.g., Bakery & Bread" {...form.register('name')} />
              {duplicateCategoryName ? (
                <p className="text-xs text-red-600">
                  A category named "{duplicateCategoryName.name}" already exists.
                </p>
              ) : (
                form.formState.errors.name && (
                  <p className="text-xs text-red-600">{form.formState.errors.name.message}</p>
                )
              )}
            </div>
            <div className="space-y-1">
              <Label htmlFor="cat-desc">Description</Label>
              <Textarea id="cat-desc" placeholder="Optional category description..." {...form.register('description')} />
            </div>
            <div className="flex items-center justify-between rounded-md border border-border bg-slate-50 px-3 py-2">
              <span className="text-xs font-medium">Active Category</span>
              <Switch
                checked={form.watch('isActive')}
                onCheckedChange={(v) => form.setValue('isActive', v)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting
                  ? 'Saving...'
                  : editing
                    ? 'Save Changes'
                    : 'Create Category'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Move "{deleteTarget?.name}" to Trash?</DialogTitle>
            <DialogDescription>
              {deleteTarget && deleteTarget.productCount > 0
                ? `This category still has ${deleteTarget.productCount} active product(s). Select another category to reassign those products before moving it to Trash.`
                : 'This category will be moved to the Trash bin where you can restore or permanently delete it later.'}
            </DialogDescription>
          </DialogHeader>

          {deleteTarget && deleteTarget.productCount > 0 && (
            <div className="space-y-1.5">
              <Label>Reassign Associated Products To</Label>
              {otherCategories.length === 0 ? (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  No other active categories are available. Create or activate another category
                  first before moving this one to Trash.
                </p>
              ) : (
                <Select value={reassignCategoryId} onValueChange={setReassignCategoryId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose target category..." />
                  </SelectTrigger>
                  <SelectContent>
                    {otherCategories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={
                deleting ||
                Boolean(deleteTarget && deleteTarget.productCount > 0 && !reassignCategoryId)
              }
              onClick={() => void handleDelete()}
            >
              {deleting
                ? 'Moving...'
                : deleteTarget && deleteTarget.productCount > 0
                  ? 'Reassign & Move to Trash'
                  : 'Move to Trash'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title={`Move ${selectedIds.length} categories to Trash?`}
        description="Empty selected categories will be moved to Trash. Any selected category that still has active products assigned will be skipped until reassigned."
        confirmLabel="Move to Trash"
        variant="destructive"
        isLoading={deleting}
        onConfirm={handleBulkSoftDelete}
      />

      <TrashBinModal
        open={trashOpen}
        onOpenChange={setTrashOpen}
        title="Categories Trash Bin"
        description="Restore soft-deleted categories or permanently remove them."
        itemLabel="category"
        items={deletedCategories.map((c) => ({
          id: c.id,
          title: c.name,
          subtitle: c.description ?? 'No description',
          badge: c.productCount > 0 ? `${c.productCount} linked` : undefined,
          deletedAt: c.deletedAt,
        }))}
        onRestore={handleRestoreCategories}
        onHardDelete={handleHardDeleteCategories}
      />
    </div>
  );
}
