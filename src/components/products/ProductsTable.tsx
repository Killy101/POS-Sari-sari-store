import { ArrowUpDown, Eye, Package, PackagePlus, Pencil, Power, Trash2 } from 'lucide-react';
import type { ProductWithInventory } from '@/types/models';
import { formatCurrency, formatStockWithPacks } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ActiveStatusBadge, StockStatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export type ProductSortKey = 'name' | 'sku' | 'sellingPrice' | 'quantityOnHand';

interface ProductsTableProps {
  items: ProductWithInventory[];
  canManage: boolean;
  symbol: string;
  selectedIds: string[];
  allPageSelected: boolean;
  onToggleSelectPage: () => void;
  onToggleSelectOne: (id: string) => void;
  onSort: (key: ProductSortKey) => void;
  onView: (product: ProductWithInventory) => void;
  onStockIn: (product: ProductWithInventory) => void;
  onEdit: (product: ProductWithInventory) => void;
  onToggleActive: (product: ProductWithInventory) => void;
  onDelete: (id: string) => void;
}

// Product catalog data table with sortable columns, bulk selection, and row actions.
export function ProductsTable({
  items,
  canManage,
  symbol,
  selectedIds,
  allPageSelected,
  onToggleSelectPage,
  onToggleSelectOne,
  onSort,
  onView,
  onStockIn,
  onEdit,
  onToggleActive,
  onDelete,
}: ProductsTableProps) {
  return (
    <Table containerClassName="min-h-0 flex-1 overflow-auto rounded-md border border-border">
      <TableHeader className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_hsl(var(--border))]">
        <TableRow>
          {canManage && (
            <TableHead className="w-9">
              <input
                type="checkbox"
                aria-label="Select all products on page"
                checked={allPageSelected}
                onChange={onToggleSelectPage}
                className="h-4 w-4 cursor-pointer rounded border-border accent-primary"
              />
            </TableHead>
          )}
          <TableHead>
            <button
              type="button"
              onClick={() => onSort('name')}
              className="inline-flex items-center gap-1 hover:text-foreground"
            >
              Product <ArrowUpDown className="h-3 w-3" />
            </button>
          </TableHead>
          <TableHead className="hidden md:table-cell">
            <button
              type="button"
              onClick={() => onSort('sku')}
              className="inline-flex items-center gap-1 hover:text-foreground"
            >
              SKU <ArrowUpDown className="h-3 w-3" />
            </button>
          </TableHead>
          <TableHead className="hidden xl:table-cell">Barcode</TableHead>
          <TableHead className="hidden lg:table-cell">Category</TableHead>
          <TableHead className="hidden text-right xl:table-cell">Cost</TableHead>
          <TableHead className="text-right">
            <button
              type="button"
              onClick={() => onSort('sellingPrice')}
              className="inline-flex items-center gap-1 hover:text-foreground"
            >
              Selling Price <ArrowUpDown className="h-3 w-3" />
            </button>
          </TableHead>
          <TableHead className="text-right">
            <button
              type="button"
              onClick={() => onSort('quantityOnHand')}
              className="inline-flex items-center gap-1 hover:text-foreground"
            >
              Stock <ArrowUpDown className="h-3 w-3" />
            </button>
          </TableHead>
          <TableHead className="hidden sm:table-cell">Status</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((product) => (
          <TableRow key={product.id}>
            {canManage && (
              <TableCell>
                <input
                  type="checkbox"
                  aria-label={`Select ${product.name}`}
                  checked={selectedIds.includes(product.id)}
                  onChange={() => onToggleSelectOne(product.id)}
                  className="h-4 w-4 cursor-pointer rounded border-border accent-primary"
                />
              </TableCell>
            )}
            <TableCell>
              <div className="flex items-center gap-2.5">
                {product.imageUrl ? (
                  <img
                    src={product.imageUrl}
                    alt={product.name}
                    className="h-8 w-8 rounded border border-border object-cover"
                  />
                ) : (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-border bg-slate-50 text-muted-foreground">
                    <Package className="h-4 w-4" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="max-w-[220px] truncate text-xs font-semibold text-foreground">
                    {product.name}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {product.packagingType === 'pack'
                      ? `Pack of ${product.piecesPerPack} pcs`
                      : `Unit: ${product.unitOfMeasurement}`}
                  </p>
                </div>
              </div>
            </TableCell>
            <TableCell className="hidden font-mono text-xs md:table-cell">{product.sku}</TableCell>
            <TableCell className="hidden font-mono text-xs text-muted-foreground xl:table-cell">
              {product.barcode ?? 'No barcode'}
            </TableCell>
            <TableCell className="hidden text-xs lg:table-cell">{product.categoryName}</TableCell>
            <TableCell className="hidden text-right font-mono text-xs text-muted-foreground xl:table-cell">
              {formatCurrency(product.costPrice, symbol)}
            </TableCell>
            <TableCell className="text-right font-mono text-xs">
              <p className="font-semibold">
                {formatCurrency(product.sellingPrice, symbol)}
                {product.packagingType === 'pack' ? '/pc' : ''}
              </p>
              {product.packagingType === 'pack' && product.wholesalePackPrice !== null && (
                <p className="text-[10px] text-muted-foreground">
                  Pack: {formatCurrency(product.wholesalePackPrice, symbol)}
                  {product.retailPackPrice !== null
                    ? ` / ${formatCurrency(product.retailPackPrice, symbol)}`
                    : ''}
                </p>
              )}
            </TableCell>
            <TableCell className="text-right">
              <div className="flex items-center justify-end gap-1.5">
                <span className="font-mono text-xs font-semibold">
                  {formatStockWithPacks(
                    product.quantityOnHand,
                    product.packagingType,
                    product.piecesPerPack,
                    product.unitOfMeasurement
                  )}
                </span>
                <StockStatusBadge status={product.stockStatus} />
              </div>
            </TableCell>
            <TableCell className="hidden sm:table-cell">
              <ActiveStatusBadge isActive={product.isActive} />
            </TableCell>
            <TableCell className="text-right">
              <div className="flex justify-end gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  title="View details and price history"
                  aria-label={`View ${product.name}`}
                  onClick={() => onView(product)}
                >
                  <Eye className="h-4 w-4" />
                </Button>
                {canManage ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Add product stock (by piece or pack)"
                    aria-label={`Add stock for ${product.name}`}
                    onClick={() => onStockIn(product)}
                  >
                    <PackagePlus className="h-4 w-4 text-emerald-700" />
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 border-emerald-200 px-2 text-xs text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800"
                    title="Add product stock (Admin password required)"
                    aria-label={`Add stock for ${product.name}`}
                    onClick={() => onStockIn(product)}
                  >
                    <PackagePlus className="h-3.5 w-3.5" />
                    Add Stock
                  </Button>
                )}
                {canManage && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Edit product or price"
                      aria-label={`Edit ${product.name}`}
                      onClick={() => onEdit(product)}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      title={product.isActive ? 'Deactivate product' : 'Activate product'}
                      aria-label={`Toggle status for ${product.name}`}
                      onClick={() => onToggleActive(product)}
                    >
                      <Power className="h-4 w-4 text-muted-foreground" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Move product to Trash"
                      aria-label={`Delete ${product.name}`}
                      onClick={() => onDelete(product.id)}
                    >
                      <Trash2 className="h-4 w-4 text-red-600" />
                    </Button>
                  </>
                )}
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
