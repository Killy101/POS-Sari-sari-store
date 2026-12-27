import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Package, Plus, Search, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import type {
  CategoryWithCount,
  PackagingType,
  ProductWithInventory,
  PublicUser,
  StockStatus,
} from '@/types/models';
import { repositories } from '@/data/repositories';
import { hasPermission } from '@/services/authService';
import { useAuthStore } from '@/store/useAuthStore';
import { useAppStore } from '@/store/useAppStore';
import { usePagination } from '@/hooks/usePagination';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { formatCurrency, formatStockWithPacks } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { TablePagination } from '@/components/ui/table-pagination';
import { EmptyState } from '@/components/ui/empty-state';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { BulkActionBar } from '@/components/ui/bulk-action-bar';
import { TrashBinModal } from '@/components/ui/trash-bin-modal';
import { AdminPasswordModal } from '@/components/auth/AdminPasswordModal';
import { ProductsTable } from '@/components/products/ProductsTable';
import { ProductFormDialog } from '@/components/products/ProductFormDialog';
import { ProductDetailDialog } from '@/components/products/ProductDetailDialog';
import { StockAdjustmentDialog } from '@/components/inventory/StockAdjustmentDialog';

type SortField = 'name' | 'sku' | 'sellingPrice' | 'quantityOnHand';

export function ProductsPage() {
  const user = useAuthStore((s) => s.user)!;
  const { settings, dataVersion, bumpDataVersion } = useAppStore();
  const canManage = hasPermission(user, 'manage_products');

  const [products, setProducts] = useState<ProductWithInventory[]>([]);
  const [deletedProducts, setDeletedProducts] = useState<ProductWithInventory[]>([]);
  const [categories, setCategories] = useState<CategoryWithCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [trashOpen, setTrashOpen] = useState(false);
  const [softDeleteIds, setSoftDeleteIds] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState<'all' | StockStatus>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [unitFilter, setUnitFilter] = useState<'all' | PackagingType>('all');
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortAsc, setSortAsc] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductWithInventory | null>(null);
  const [detailProduct, setDetailProduct] = useState<ProductWithInventory | null>(null);
  const [toggleTarget, setToggleTarget] = useState<ProductWithInventory | null>(null);
  const [toggling, setToggling] = useState(false);
  const [stockInProductId, setStockInProductId] = useState<string | null>(null);
  const [pendingStockProduct, setPendingStockProduct] = useState<ProductWithInventory | null>(null);
  const [stockAuthorizedAdmin, setStockAuthorizedAdmin] = useState<PublicUser | null>(null);

  const symbol = settings?.general.currencySymbol ?? '₱';
  const debouncedSearch = useDebouncedValue(search, 200);
  const requestIdRef = useRef(0);

  const loadData = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    try {
      const [prods, trashed, cats] = await Promise.all([
        repositories.products.getAll({
          search: debouncedSearch,
          categoryId: categoryFilter,
          stockStatus: stockFilter,
        }),
        canManage ? repositories.products.getDeleted() : Promise.resolve([]),
        repositories.categories.getAll(),
      ]);
      if (reqId !== requestIdRef.current) return;
      setProducts(prods);
      setDeletedProducts(trashed);
      setCategories(cats);
      const validIds = new Set(prods.map((p) => p.id));
      setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      toast.error(err instanceof Error ? err.message : 'Unable to load products.');
    } finally {
      if (reqId === requestIdRef.current) setLoading(false);
    }
  }, [debouncedSearch, categoryFilter, stockFilter, canManage]);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  const sortedProducts = useMemo(() => {
    const filtered = products.filter((p) => {
      if (statusFilter === 'active' && !p.isActive) return false;
      if (statusFilter === 'inactive' && p.isActive) return false;
      if (unitFilter !== 'all' && p.packagingType !== unitFilter) return false;
      return true;
    });
    filtered.sort((a, b) => {
      const mult = sortAsc ? 1 : -1;
      if (sortField === 'name') return a.name.localeCompare(b.name) * mult;
      if (sortField === 'sku') return a.sku.localeCompare(b.sku) * mult;
      if (sortField === 'sellingPrice') return (a.sellingPrice - b.sellingPrice) * mult;
      return (a.quantityOnHand - b.quantityOnHand) * mult;
    });
    return filtered;
  }, [products, statusFilter, unitFilter, sortField, sortAsc]);

  const pagination = usePagination(sortedProducts, 20, [
    search,
    categoryFilter,
    stockFilter,
    statusFilter,
    unitFilter,
    sortField,
    sortAsc,
  ]);

  const hasActiveFilters =
    Boolean(search.trim()) ||
    categoryFilter !== 'all' ||
    stockFilter !== 'all' ||
    statusFilter !== 'all' ||
    unitFilter !== 'all';

  const clearFilters = () => {
    setSearch('');
    setCategoryFilter('all');
    setStockFilter('all');
    setStatusFilter('all');
    setUnitFilter('all');
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const handleToggleActive = async () => {
    if (!toggleTarget || toggling) return;
    setToggling(true);
    try {
      await repositories.products.toggleActive(toggleTarget.id, !toggleTarget.isActive, user);
      toast.success(
        `${toggleTarget.isActive ? 'Deactivated' : 'Reactivated'} "${toggleTarget.name}".`
      );
      setToggleTarget(null);
      bumpDataVersion();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update product status.');
    } finally {
      setToggling(false);
    }
  };

  const allPageSelected =
    pagination.items.length > 0 && pagination.items.every((p) => selectedIds.includes(p.id));

  const toggleSelectPage = () => {
    if (allPageSelected) {
      const pageSet = new Set(pagination.items.map((p) => p.id));
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pagination.items.map((p) => p.id)])));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleConfirmSoftDelete = async () => {
    if (!softDeleteIds?.length) return;
    setDeleting(true);
    try {
      const res = await repositories.products.softDelete(softDeleteIds, user);
      if (res.processedIds.length > 0) {
        toast.success(`Moved ${res.processedIds.length} product(s) to Trash.`);
      }
      if (res.skipped.length > 0) {
        toast.warning(res.skipped[0].reason);
      }
      setSoftDeleteIds(null);
      setSelectedIds((prev) => prev.filter((id) => !res.processedIds.includes(id)));
      bumpDataVersion();
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to move product(s) to Trash.');
    } finally {
      setDeleting(false);
    }
  };

  const handleRestoreProducts = async (ids: string[]) => {
    const res = await repositories.products.restore(ids, user);
    if (res.processedIds.length > 0) {
      toast.success(`Restored ${res.processedIds.length} product(s) from Trash.`);
    }
    if (res.skipped.length > 0) {
      toast.warning(res.skipped.map((s) => `${s.name}: ${s.reason}`).join(' '));
    }
    bumpDataVersion();
    await loadData();
  };

  const handleHardDeleteProducts = async (ids: string[]) => {
    const res = await repositories.products.hardDelete(ids, user);
    if (res.processedIds.length > 0) {
      toast.success(`Permanently deleted ${res.processedIds.length} product(s).`);
    }
    if (res.skipped.length > 0) {
      toast.warning(res.skipped[0].reason);
    }
    bumpDataVersion();
    await loadData();
  };

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-3rem)] lg:overflow-hidden">
      <PageHeader
        className="mb-0"
        title="Products Catalog"
        description={
          canManage
            ? 'Manage SKUs, retail barcodes, pricing history, and catalog availability.'
            : 'Browse store catalog details, SKUs, barcodes, and current stock levels.'
        }
        actions={
          canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setTrashOpen(true)}
                title="View soft-deleted products"
              >
                <Trash2 className="h-4 w-4 text-red-600" />
                Trash
                {deletedProducts.length > 0 && (
                  <Badge variant="secondary" className="ml-1 px-1.5 py-0 font-mono text-[10px]">
                    {deletedProducts.length}
                  </Badge>
                )}
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setEditingProduct(null);
                  setFormOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Add Product
              </Button>
            </div>
          )
        }
      />

      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <CardContent className="flex min-h-0 flex-1 flex-col p-3.5">
          <div className="mb-3 grid shrink-0 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-12">
            <div className="relative sm:col-span-2 lg:col-span-3 xl:col-span-4">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search products"
                placeholder="Search by product name, SKU, or barcode..."
                className="pl-9"
              />
            </div>

            <div className="xl:col-span-2">
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="xl:col-span-2">
              <Select
                value={stockFilter}
                onValueChange={(v) => setStockFilter(v as 'all' | StockStatus)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Stock Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Stock Levels</SelectItem>
                  <SelectItem value="in_stock">In Stock</SelectItem>
                  <SelectItem value="low_stock">Low Stock</SelectItem>
                  <SelectItem value="out_of_stock">Out of Stock</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="xl:col-span-2">
              <Select
                value={statusFilter}
                onValueChange={(v) => setStatusFilter(v as 'all' | 'active' | 'inactive')}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-1.5 sm:col-span-2 lg:col-span-1 xl:col-span-2">
              <Select
                value={unitFilter}
                onValueChange={(v) => setUnitFilter(v as 'all' | PackagingType)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Unit" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Units</SelectItem>
                  <SelectItem value="piece">By Piece</SelectItem>
                  <SelectItem value="pack">By Pack</SelectItem>
                </SelectContent>
              </Select>
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  title="Clear filters"
                  aria-label="Clear product filters"
                  className="shrink-0"
                  onClick={clearFilters}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>

          {canManage && (
            <BulkActionBar
              selectedCount={selectedIds.length}
              itemLabel="product"
              onClear={() => setSelectedIds([])}
              onBulkDelete={() => setSoftDeleteIds(selectedIds)}
              disabled={deleting}
            />
          )}

          {loading ? (
            <div className="space-y-2 py-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded bg-slate-100" />
              ))}
            </div>
          ) : sortedProducts.length === 0 ? (
            <EmptyState
              icon={Package}
              title="No products found"
              description="Try clearing filters or register a new product."
            />
          ) : (
            <>
              <ProductsTable
                items={pagination.items}
                canManage={canManage}
                symbol={symbol}
                selectedIds={selectedIds}
                allPageSelected={allPageSelected}
                onToggleSelectPage={toggleSelectPage}
                onToggleSelectOne={toggleSelectOne}
                onSort={handleSort}
                onView={setDetailProduct}
                onStockIn={(product) => {
                  if (canManage) {
                    setStockAuthorizedAdmin(null);
                    setStockInProductId(product.id);
                  } else {
                    setPendingStockProduct(product);
                  }
                }}
                onEdit={(product) => {
                  setEditingProduct(product);
                  setFormOpen(true);
                }}
                onToggleActive={setToggleTarget}
                onDelete={(id) => setSoftDeleteIds([id])}
              />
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

      {canManage && (
        <ProductFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          product={editingProduct}
          categories={categories}
          defaultReorderLevel={settings?.inventory.defaultReorderLevel ?? 10}
          actor={user}
          onSaved={() => {
            bumpDataVersion();
            void loadData();
          }}
          onCategoryCreated={() => {
            bumpDataVersion();
            void loadData();
          }}
        />
      )}

      <AdminPasswordModal
        open={Boolean(pendingStockProduct)}
        onOpenChange={(open) => {
          if (!open) setPendingStockProduct(null);
        }}
        title="Admin Password Required"
        description={
          pendingStockProduct
            ? `Enter an admin password to add stock for "${pendingStockProduct.name}".`
            : 'Enter an admin password to add product stock.'
        }
        confirmLabel="Verify & Add Stock"
        onAuthorized={(admin) => {
          if (!pendingStockProduct) return;
          const targetId = pendingStockProduct.id;
          setPendingStockProduct(null);
          setStockAuthorizedAdmin(admin);
          setStockInProductId(targetId);
        }}
      />

      <StockAdjustmentDialog
        open={Boolean(stockInProductId)}
        onOpenChange={(open) => {
          if (!open) {
            setStockInProductId(null);
            setStockAuthorizedAdmin(null);
          }
        }}
        products={products}
        initialProductId={stockInProductId}
        lockProduct
        addStockOnly={!canManage}
        initialType="stock_in"
        actor={canManage ? user : (stockAuthorizedAdmin ?? user)}
        onCompleted={() => {
          setStockAuthorizedAdmin(null);
          bumpDataVersion();
          void loadData();
        }}
      />

      <ProductDetailDialog
        open={Boolean(detailProduct)}
        onOpenChange={(open) => {
          if (!open) setDetailProduct(null);
        }}
        product={detailProduct}
        currencySymbol={symbol}
      />

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        onOpenChange={(open) => {
          if (!open) setToggleTarget(null);
        }}
        title={toggleTarget?.isActive ? 'Deactivate product?' : 'Reactivate product?'}
        description={
          toggleTarget?.isActive
            ? `"${toggleTarget.name}" will no longer be selectable or scannable in POS checkout.`
            : `"${toggleTarget?.name}" will become active and available for POS checkout.`
        }
        confirmLabel={toggleTarget?.isActive ? 'Deactivate' : 'Reactivate'}
        variant={toggleTarget?.isActive ? 'destructive' : 'default'}
        isLoading={toggling}
        onConfirm={handleToggleActive}
      />

      {canManage && (
        <>
          <ConfirmDialog
            open={Boolean(softDeleteIds?.length)}
            onOpenChange={(open) => {
              if (!open) setSoftDeleteIds(null);
            }}
            title={
              softDeleteIds && softDeleteIds.length > 1
                ? `Move ${softDeleteIds.length} products to Trash?`
                : 'Move product to Trash?'
            }
            description="Trashed products are hidden from POS, Products, and Inventory. You can restore or permanently delete them anytime from the Trash bin."
            confirmLabel="Move to Trash"
            variant="destructive"
            isLoading={deleting}
            onConfirm={handleConfirmSoftDelete}
          />

          <TrashBinModal
            open={trashOpen}
            onOpenChange={setTrashOpen}
            title="Products Trash Bin"
            description="Restore soft-deleted products back to Catalog & Inventory, or permanently remove them."
            itemLabel="product"
            items={deletedProducts.map((p) => ({
              id: p.id,
              title: p.name,
              badge: p.sku,
              subtitle: `${p.categoryName} · Stock: ${formatStockWithPacks(
                p.quantityOnHand,
                p.packagingType,
                p.piecesPerPack,
                p.unitOfMeasurement
              )}`,
              deletedAt: p.deletedAt,
            }))}
            onRestore={handleRestoreProducts}
            onHardDelete={handleHardDeleteProducts}
          />
        </>
      )}
    </div>
  );
}
