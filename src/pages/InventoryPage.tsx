import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  Download,
  PackagePlus,
  PackageX,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  CategoryWithCount,
  PackagingType,
  ProductWithInventory,
  StockMovement,
  StockStatus,
} from '@/types/models';
import { repositories } from '@/data/repositories';
import { exportToCsv } from '@/services/exportService';
import { useAuthStore } from '@/store/useAuthStore';
import { useAppStore } from '@/store/useAppStore';
import { usePagination } from '@/hooks/usePagination';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { formatDateTime, formatNumber, formatStockWithPacks } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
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
import { Badge } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { BulkActionBar } from '@/components/ui/bulk-action-bar';
import { TrashBinModal } from '@/components/ui/trash-bin-modal';
import { StockAdjustmentDialog } from '@/components/inventory/StockAdjustmentDialog';
import { InventoryTable } from '@/components/inventory/InventoryTable';
import { StockHistoryDialog } from '@/components/inventory/StockHistoryDialog';

export function InventoryPage() {
  const user = useAuthStore((s) => s.user)!;
  const isAdmin = user.role === 'admin';
  const { dataVersion, bumpDataVersion } = useAppStore();

  const [items, setItems] = useState<ProductWithInventory[]>([]);
  const [allItems, setAllItems] = useState<ProductWithInventory[]>([]);
  const [deletedItems, setDeletedItems] = useState<ProductWithInventory[]>([]);
  const [categories, setCategories] = useState<CategoryWithCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [trashOpen, setTrashOpen] = useState(false);
  const [softDeleteIds, setSoftDeleteIds] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState<'all' | StockStatus>('all');
  const [unitFilter, setUnitFilter] = useState<'all' | PackagingType>('all');

  const [adjustState, setAdjustState] = useState<{
    open: boolean;
    productId: string | null;
    lockProduct: boolean;
    type: 'stock_in' | 'adjustment_add' | 'adjustment_deduct' | 'correction';
  }>({ open: false, productId: null, lockProduct: false, type: 'stock_in' });

  const [historyProduct, setHistoryProduct] = useState<ProductWithInventory | null>(null);
  const [historyRows, setHistoryRows] = useState<StockMovement[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const debouncedSearch = useDebouncedValue(search, 200);
  const requestIdRef = useRef(0);
  const historyReqIdRef = useRef(0);

  const loadInventory = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    try {
      const hasServerFilter =
        Boolean(debouncedSearch.trim()) || categoryFilter !== 'all' || stockFilter !== 'all';
      const [filtered, full, trashed, cats] = await Promise.all([
        repositories.inventory.getAll({
          search: debouncedSearch,
          categoryId: categoryFilter,
          stockStatus: stockFilter,
        }),
        hasServerFilter ? repositories.inventory.getAll() : Promise.resolve(null),
        isAdmin ? repositories.products.getDeleted() : Promise.resolve([]),
        repositories.categories.getAll(),
      ]);
      if (reqId !== requestIdRef.current) return;
      setItems(filtered);
      setAllItems(full ?? filtered);
      setDeletedItems(trashed);
      setCategories(cats);
      const validIds = new Set(filtered.map((p) => p.id));
      setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      toast.error(err instanceof Error ? err.message : 'Unable to load inventory.');
    } finally {
      if (reqId === requestIdRef.current) setLoading(false);
    }
  }, [debouncedSearch, categoryFilter, stockFilter, isAdmin]);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory, dataVersion]);

  const filteredItems = useMemo(() => {
    const base =
      unitFilter === 'all' ? items : items.filter((item) => item.packagingType === unitFilter);
    const rank: Record<StockStatus, number> = {
      out_of_stock: 0,
      low_stock: 1,
      in_stock: 2,
    };
    return [...base].sort((a, b) => {
      if (rank[a.stockStatus] !== rank[b.stockStatus]) {
        return rank[a.stockStatus] - rank[b.stockStatus];
      }
      if (a.quantityOnHand !== b.quantityOnHand) {
        return a.quantityOnHand - b.quantityOnHand;
      }
      return a.name.localeCompare(b.name);
    });
  }, [items, unitFilter]);

  const pagination = usePagination(filteredItems, 20, [
    search,
    categoryFilter,
    stockFilter,
    unitFilter,
  ]);

  const hasActiveFilters =
    Boolean(search.trim()) ||
    categoryFilter !== 'all' ||
    stockFilter !== 'all' ||
    unitFilter !== 'all';

  const clearFilters = () => {
    setSearch('');
    setCategoryFilter('all');
    setStockFilter('all');
    setUnitFilter('all');
  };

  const openHistory = async (product: ProductWithInventory) => {
    const reqId = ++historyReqIdRef.current;
    setHistoryProduct(product);
    setHistoryRows([]);
    setHistoryLoading(true);
    try {
      const rows = await repositories.inventory.getProductHistory(product.id);
      if (reqId === historyReqIdRef.current) {
        setHistoryRows(rows);
      }
    } catch (err) {
      if (reqId === historyReqIdRef.current) {
        toast.error(err instanceof Error ? err.message : 'Unable to load stock history.');
      }
    } finally {
      if (reqId === historyReqIdRef.current) {
        setHistoryLoading(false);
      }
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
        toast.success(`Moved ${res.processedIds.length} inventory item(s) to Trash.`);
      }
      if (res.skipped.length > 0) {
        toast.warning(res.skipped[0].reason);
      }
      setSoftDeleteIds(null);
      setSelectedIds((prev) => prev.filter((id) => !res.processedIds.includes(id)));
      bumpDataVersion();
      await loadInventory();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to move item(s) to Trash.');
    } finally {
      setDeleting(false);
    }
  };

  const handleRestoreItems = async (ids: string[]) => {
    const res = await repositories.products.restore(ids, user);
    if (res.processedIds.length > 0) {
      toast.success(`Restored ${res.processedIds.length} inventory item(s) from Trash.`);
    }
    if (res.skipped.length > 0) {
      toast.warning(res.skipped.map((s) => `${s.name}: ${s.reason}`).join(' '));
    }
    bumpDataVersion();
    await loadInventory();
  };

  const handleHardDeleteItems = async (ids: string[]) => {
    const res = await repositories.products.hardDelete(ids, user);
    if (res.processedIds.length > 0) {
      toast.success(`Permanently deleted ${res.processedIds.length} item(s).`);
    }
    if (res.skipped.length > 0) {
      toast.warning(res.skipped[0].reason);
    }
    bumpDataVersion();
    await loadInventory();
  };

  const handleExport = () => {
    if (!filteredItems.length) {
      toast.info('No inventory rows to export.');
      return;
    }
    exportToCsv(
      `inventory-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { key: 'sku', header: 'SKU' },
        { key: 'name', header: 'Product' },
        { key: 'category', header: 'Category' },
        { key: 'stock', header: 'Current Stock' },
        { key: 'reorder', header: 'Reorder Level' },
        { key: 'status', header: 'Stock Status' },
        { key: 'updated', header: 'Last Updated' },
      ],
      filteredItems.map((i) => ({
        sku: i.sku,
        name: i.name,
        category: i.categoryName,
        stock: i.quantityOnHand,
        reorder: i.reorderLevel,
        status: i.stockStatus,
        updated: formatDateTime(i.inventoryUpdatedAt),
      }))
    );
    toast.success(`Exported ${filteredItems.length} inventory records.`);
  };

  const totalUnits = allItems.reduce((s, p) => s + p.quantityOnHand, 0);
  const lowCount = allItems.filter((p) => p.stockStatus === 'low_stock').length;
  const outCount = allItems.filter((p) => p.stockStatus === 'out_of_stock').length;

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-3rem)] lg:overflow-hidden">
      <PageHeader
        className="mb-0"
        title="Inventory Monitoring"
        description="Monitor stock availability, perform audited stock-ins, adjustments, and physical corrections."
        actions={
          <>
            {isAdmin && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setTrashOpen(true)}
                title="View soft-deleted inventory items"
              >
                <Trash2 className="h-4 w-4 text-red-600" />
                Trash
                {deletedItems.length > 0 && (
                  <Badge variant="secondary" className="ml-1 px-1.5 py-0 font-mono text-[10px]">
                    {deletedItems.length}
                  </Badge>
                )}
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={handleExport}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={allItems.length === 0}
              onClick={() =>
                setAdjustState({
                  open: true,
                  productId: items[0]?.id ?? allItems[0]?.id ?? null,
                  lockProduct: false,
                  type: 'correction',
                })
              }
            >
              <SlidersHorizontal className="h-4 w-4" />
              Stock Adjustment
            </Button>
            <Button
              size="sm"
              disabled={allItems.length === 0}
              onClick={() =>
                setAdjustState({
                  open: true,
                  productId: items[0]?.id ?? allItems[0]?.id ?? null,
                  lockProduct: false,
                  type: 'stock_in',
                })
              }
            >
              <PackagePlus className="h-4 w-4" />
              Stock In
            </Button>
          </>
        }
      />

      <div className="grid shrink-0 gap-2.5 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => setStockFilter('all')}
          className="text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
        >
          <StatCard
            compact
            title="Total Units on Hand"
            value={formatNumber(totalUnits)}
            subtitle={`Across ${allItems.length} tracked SKUs`}
            icon={Boxes}
          />
        </button>
        <button
          type="button"
          onClick={() => setStockFilter((prev) => (prev === 'low_stock' ? 'all' : 'low_stock'))}
          className="text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
        >
          <StatCard
            compact
            title="Low Stock Items"
            value={formatNumber(lowCount)}
            subtitle={
              stockFilter === 'low_stock'
                ? 'Filtered · click to show all'
                : 'Click to filter low stock'
            }
            icon={AlertTriangle}
            tone="warning"
          />
        </button>
        <button
          type="button"
          onClick={() =>
            setStockFilter((prev) => (prev === 'out_of_stock' ? 'all' : 'out_of_stock'))
          }
          className="text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
        >
          <StatCard
            compact
            title="Out of Stock Items"
            value={formatNumber(outCount)}
            subtitle={
              stockFilter === 'out_of_stock'
                ? 'Filtered · click to show all'
                : 'Shown first · click to filter'
            }
            icon={PackageX}
            tone="destructive"
          />
        </button>
      </div>

      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <CardContent className="flex min-h-0 flex-1 flex-col p-3.5">
          <div className="mb-3 grid shrink-0 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-12">
            <div className="relative sm:col-span-2 lg:col-span-3 xl:col-span-5">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search inventory"
                placeholder="Search product, SKU, barcode, or category..."
                className="pl-9"
              />
            </div>

            <div className="xl:col-span-3">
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
                  <SelectItem value="all">All Statuses</SelectItem>
                  <SelectItem value="in_stock">In Stock</SelectItem>
                  <SelectItem value="low_stock">Low Stock</SelectItem>
                  <SelectItem value="out_of_stock">Out of Stock</SelectItem>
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
                  aria-label="Clear inventory filters"
                  className="shrink-0"
                  onClick={clearFilters}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>

          {isAdmin && (
            <BulkActionBar
              selectedCount={selectedIds.length}
              itemLabel="item"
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
          ) : filteredItems.length === 0 ? (
            <EmptyState
              icon={Boxes}
              title="No matching inventory records"
              description="Try clearing your stock or category filters."
            />
          ) : (
            <>
              <InventoryTable
                items={pagination.items}
                isAdmin={isAdmin}
                selectedIds={selectedIds}
                allPageSelected={allPageSelected}
                onToggleSelectPage={toggleSelectPage}
                onToggleSelectOne={toggleSelectOne}
                onStockIn={(productId) =>
                  setAdjustState({
                    open: true,
                    productId,
                    lockProduct: true,
                    type: 'stock_in',
                  })
                }
                onAdjust={(productId) =>
                  setAdjustState({
                    open: true,
                    productId,
                    lockProduct: true,
                    type: 'correction',
                  })
                }
                onOpenHistory={(item) => void openHistory(item)}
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

      <StockAdjustmentDialog
        open={adjustState.open}
        onOpenChange={(open) => setAdjustState((prev) => ({ ...prev, open }))}
        products={allItems}
        initialProductId={adjustState.productId}
        lockProduct={adjustState.lockProduct}
        initialType={adjustState.type}
        actor={user}
        onCompleted={() => {
          bumpDataVersion();
        }}
      />

      <StockHistoryDialog
        product={historyProduct}
        rows={historyRows}
        loading={historyLoading}
        onClose={() => setHistoryProduct(null)}
      />

      {isAdmin && (
        <>
          <ConfirmDialog
            open={Boolean(softDeleteIds?.length)}
            onOpenChange={(open) => {
              if (!open) setSoftDeleteIds(null);
            }}
            title={
              softDeleteIds && softDeleteIds.length > 1
                ? `Move ${softDeleteIds.length} inventory items to Trash?`
                : 'Move inventory item to Trash?'
            }
            description="Trashed items are removed from active Inventory, Products, and POS. You can restore them with their stock intact or permanently delete them in Trash."
            confirmLabel="Move to Trash"
            variant="destructive"
            isLoading={deleting}
            onConfirm={handleConfirmSoftDelete}
          />

          <TrashBinModal
            open={trashOpen}
            onOpenChange={setTrashOpen}
            title="Inventory Trash Bin"
            description="Restore soft-deleted products & inventory records, or permanently delete them."
            itemLabel="item"
            items={deletedItems.map((p) => ({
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
            onRestore={handleRestoreItems}
            onHardDelete={handleHardDeleteItems}
          />
        </>
      )}
    </div>
  );
}
