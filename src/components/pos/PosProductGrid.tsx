import { useMemo, useState } from 'react';
import { AlertCircle, Loader2, Plus, RefreshCw, Search, X } from 'lucide-react';
import type {
  CategoryWithCount,
  PackagingType,
  ProductWithInventory,
  SalePriceTier,
  StockStatus,
} from '@/types/models';
import type { PosCartItem } from '@/lib/posCart';
import { usePagination } from '@/hooks/usePagination';
import { cn, formatCurrency, formatStockWithPacks } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { TablePagination } from '@/components/ui/table-pagination';
import { EmptyState } from '@/components/ui/empty-state';
import { StockStatusBadge } from '@/components/ui/status-badge';

interface PosProductGridProps {
  products: ProductWithInventory[];
  categories: CategoryWithCount[];
  cartItems: PosCartItem[];
  search: string;
  categoryFilter: string;
  symbol: string;
  preventNegative: boolean;
  isLoading?: boolean;
  loadError?: string | null;
  onRetryLoad?: () => void;
  onSearchChange: (value: string) => void;
  onCategoryFilterChange: (value: string) => void;
  onAddProduct: (
    product: ProductWithInventory,
    options?: { saleUnit?: PackagingType; priceTier?: SalePriceTier }
  ) => void;
}

// Manual POS product search, filters, and paginated table list directly on the POS page.
export function PosProductGrid({
  products,
  categories,
  cartItems,
  search,
  categoryFilter,
  symbol,
  preventNegative,
  isLoading = false,
  loadError = null,
  onRetryLoad,
  onSearchChange,
  onCategoryFilterChange,
  onAddProduct,
}: PosProductGridProps) {
  const [stockFilter, setStockFilter] = useState<'all' | StockStatus>('all');
  const [unitFilter, setUnitFilter] = useState<'all' | PackagingType>('all');
  const trimmedSearch = search.trim();

  const displayedProducts = useMemo(() => {
    return products.filter((p) => {
      if (stockFilter !== 'all' && p.stockStatus !== stockFilter) return false;
      if (unitFilter !== 'all' && p.packagingType !== unitFilter) return false;
      return true;
    });
  }, [products, stockFilter, unitFilter]);

  const pagination = usePagination(displayedProducts, 20, [
    search,
    categoryFilter,
    stockFilter,
    unitFilter,
  ]);

  const cartQtyByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cartItems) {
      if (item.isQuickSale || !item.productId) continue;
      map.set(item.productId, (map.get(item.productId) ?? 0) + item.quantity);
    }
    return map;
  }, [cartItems]);

  const hasActiveFilters =
    Boolean(trimmedSearch) ||
    categoryFilter !== 'all' ||
    stockFilter !== 'all' ||
    unitFilter !== 'all';

  const clearAllFilters = () => {
    onSearchChange('');
    onCategoryFilterChange('all');
    setStockFilter('all');
    setUnitFilter('all');
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && trimmedSearch) {
      e.preventDefault();
      onSearchChange('');
      return;
    }
    if (e.key === 'Enter' && trimmedSearch) {
      e.preventDefault();
      const q = trimmedSearch.toLowerCase();
      const exactMatch = displayedProducts.find(
        (p) =>
          (p.barcode && p.barcode.toLowerCase() === q) ||
          p.sku.toLowerCase() === q ||
          p.name.toLowerCase() === q
      );
      const candidate =
        exactMatch ??
        displayedProducts.find((p) => !preventNegative || p.quantityOnHand > 0) ??
        displayedProducts[0];
      if (candidate) {
        onAddProduct(candidate);
      }
    }
  };

  return (
    <Card className="flex min-h-0 flex-1 flex-col overflow-hidden p-3.5">
      <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-12">
        <div className="relative sm:col-span-2 xl:col-span-5">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search name, barcode, SKU (Enter to add)..."
            className="h-10 pl-9 pr-9 text-xs"
            aria-label="Manual product search"
          />
          {trimmedSearch && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear product search"
              className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="xl:col-span-3">
          <Select value={categoryFilter} onValueChange={onCategoryFilterChange}>
            <SelectTrigger className="h-10 text-xs">
              <SelectValue placeholder="All Categories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {categories
                .filter((c) => c.isActive)
                .map((c) => (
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
            <SelectTrigger className="h-10 text-xs">
              <SelectValue placeholder="Stock" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Stock</SelectItem>
              <SelectItem value="in_stock">In Stock</SelectItem>
              <SelectItem value="low_stock">Low Stock</SelectItem>
              <SelectItem value="out_of_stock">Out of Stock</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-1.5 sm:col-span-2 xl:col-span-2">
          <Select
            value={unitFilter}
            onValueChange={(v) => setUnitFilter(v as 'all' | PackagingType)}
          >
            <SelectTrigger className="h-10 text-xs">
              <SelectValue placeholder="Unit" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Units</SelectItem>
              <SelectItem value="piece">Piece</SelectItem>
              <SelectItem value="pack">Pack</SelectItem>
            </SelectContent>
          </Select>
          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              title="Clear filters"
              aria-label="Clear product filters"
              className="h-10 w-10 shrink-0"
              onClick={clearAllFilters}
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto rounded-md border border-border">
        {isLoading ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span>Loading products...</span>
          </div>
        ) : loadError ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-center">
            <AlertCircle className="h-6 w-6 text-red-500" />
            <p className="text-xs font-medium text-foreground">{loadError}</p>
            {onRetryLoad && (
              <Button type="button" size="sm" variant="outline" onClick={onRetryLoad}>
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </Button>
            )}
          </div>
        ) : displayedProducts.length === 0 ? (
          <EmptyState
            title="No matching products"
            description="Try another search term, adjust filters, or scan a barcode above."
          />
        ) : (
          <>
            {/* Compact touch-friendly card list on small screens */}
            <div className="divide-y divide-border sm:hidden">
              {pagination.items.map((product) => {
                const isPackProd = product.packagingType === 'pack' && product.piecesPerPack > 1;
                const outOfStock = preventNegative && product.quantityOnHand <= 0;
                const canAddPack =
                  !preventNegative || product.quantityOnHand >= product.piecesPerPack;
                const inCartQty = cartQtyByProduct.get(product.id) ?? 0;

                return (
                  <div
                    key={product.id}
                    className={cn('space-y-2.5 p-3', outOfStock && 'opacity-60')}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-foreground">
                            {product.name}
                          </span>
                          {inCartQty > 0 && (
                            <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                              In cart: {inCartQty}
                            </Badge>
                          )}
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                          {product.sku} · {product.categoryName}
                        </p>
                      </div>
                      <div className="shrink-0 text-right font-mono">
                        <p className="text-sm font-bold text-foreground">
                          {formatCurrency(product.sellingPrice, symbol)}
                          {isPackProd ? '/pc' : ''}
                        </p>
                        {isPackProd && product.wholesalePackPrice !== null && (
                          <p className="text-[11px] text-muted-foreground">
                            Pk(W) {formatCurrency(product.wholesalePackPrice, symbol)}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <StockStatusBadge status={product.stockStatus} />
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {formatStockWithPacks(
                            product.quantityOnHand,
                            product.packagingType,
                            product.piecesPerPack,
                            product.unitOfMeasurement
                          )}
                        </span>
                      </div>

                      {!isPackProd ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={outOfStock}
                          className="h-10 gap-1.5 px-3.5 text-xs"
                          onClick={() => onAddProduct(product)}
                        >
                          <Plus className="h-4 w-4" />
                          Add
                        </Button>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={outOfStock}
                            className="h-10 px-3 text-xs"
                            onClick={() =>
                              onAddProduct(product, { saleUnit: 'piece', priceTier: 'retail' })
                            }
                          >
                            +Pc
                          </Button>
                          {product.wholesalePackPrice !== null && (
                            <Button
                              type="button"
                              size="sm"
                              variant="default"
                              disabled={!canAddPack}
                              className="h-10 px-3 text-xs"
                              onClick={() =>
                                onAddProduct(product, { saleUnit: 'pack', priceTier: 'wholesale' })
                              }
                            >
                              +Pack(W)
                            </Button>
                          )}
                          {product.retailPackPrice !== null && (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              disabled={!canAddPack}
                              className="h-10 px-3 text-xs"
                              onClick={() =>
                                onAddProduct(product, { saleUnit: 'pack', priceTier: 'retail' })
                              }
                            >
                              +Pack(R)
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="hidden sm:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead className="hidden xl:table-cell">Category</TableHead>
                    <TableHead>Stock</TableHead>
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagination.items.map((product) => {
                    const isPackProd = product.packagingType === 'pack' && product.piecesPerPack > 1;
                    const outOfStock = preventNegative && product.quantityOnHand <= 0;
                    const canAddPack =
                      !preventNegative || product.quantityOnHand >= product.piecesPerPack;
                    const inCartQty = cartQtyByProduct.get(product.id) ?? 0;

                    return (
                      <TableRow key={product.id} className={cn(outOfStock && 'opacity-60')}>
                        <TableCell className="py-2.5">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="max-w-[200px] truncate text-xs font-semibold text-foreground xl:max-w-[300px]">
                                {product.name}
                              </span>
                              {inCartQty > 0 && (
                                <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                                  In cart: {inCartQty}
                                </Badge>
                              )}
                              {isPackProd && (
                                <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                                  {product.piecesPerPack} pcs/pk
                                </Badge>
                              )}
                            </div>
                            <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                              {product.sku} {product.barcode ? `· ${product.barcode}` : '· No barcode'}
                            </p>
                          </div>
                        </TableCell>
                        <TableCell className="hidden py-2.5 text-xs text-muted-foreground xl:table-cell">
                          {product.categoryName}
                        </TableCell>
                        <TableCell className="py-2.5">
                          <div className="flex flex-col gap-0.5">
                            <span className="font-mono text-[11px] text-foreground">
                              {formatStockWithPacks(
                                product.quantityOnHand,
                                product.packagingType,
                                product.piecesPerPack,
                                product.unitOfMeasurement
                              )}
                            </span>
                            <div className="w-fit">
                              <StockStatusBadge status={product.stockStatus} />
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="py-2.5 text-right font-mono text-xs">
                          <p className="font-bold text-foreground">
                            {formatCurrency(product.sellingPrice, symbol)}
                            {isPackProd ? '/pc' : ''}
                          </p>
                          {isPackProd && product.wholesalePackPrice !== null && (
                            <p className="text-[10px] text-muted-foreground">
                              Pk(W) {formatCurrency(product.wholesalePackPrice, symbol)}
                            </p>
                          )}
                          {isPackProd && product.retailPackPrice !== null && (
                            <p className="text-[10px] text-muted-foreground">
                              Pk(R) {formatCurrency(product.retailPackPrice, symbol)}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="py-2.5 text-right">
                          {!isPackProd ? (
                            <Button
                              type="button"
                              size="sm"
                              disabled={outOfStock}
                              className="h-9 gap-1 px-3 text-xs"
                              onClick={() => onAddProduct(product)}
                            >
                              <Plus className="h-3.5 w-3.5" />
                              Add
                            </Button>
                          ) : (
                            <div className="flex flex-wrap justify-end gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={outOfStock}
                                className="h-9 px-2.5 text-xs"
                                onClick={() =>
                                  onAddProduct(product, { saleUnit: 'piece', priceTier: 'retail' })
                                }
                              >
                                +Pc
                              </Button>
                              {product.wholesalePackPrice !== null && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="default"
                                  disabled={!canAddPack}
                                  className="h-9 px-2.5 text-xs"
                                  onClick={() =>
                                    onAddProduct(product, { saleUnit: 'pack', priceTier: 'wholesale' })
                                  }
                                >
                                  +Pack(W)
                                </Button>
                              )}
                              {product.retailPackPrice !== null && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  disabled={!canAddPack}
                                  className="h-9 px-2.5 text-xs"
                                  onClick={() =>
                                    onAddProduct(product, { saleUnit: 'pack', priceTier: 'retail' })
                                  }
                                >
                                  +Pack(R)
                                </Button>
                              )}
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </div>

      <TablePagination
        page={pagination.page}
        totalPages={pagination.totalPages}
        totalItems={pagination.totalItems}
        startIndex={pagination.startIndex}
        endIndex={pagination.endIndex}
        onPageChange={pagination.setPage}
        compact
      />
    </Card>
  );
}
