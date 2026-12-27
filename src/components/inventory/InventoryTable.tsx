import { History, Trash2 } from 'lucide-react';
import type { ProductWithInventory } from '@/types/models';
import { cn, formatDateTime, formatStockWithPacks } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { StockStatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface InventoryTableProps {
  items: ProductWithInventory[];
  isAdmin: boolean;
  selectedIds: string[];
  allPageSelected: boolean;
  onToggleSelectPage: () => void;
  onToggleSelectOne: (id: string) => void;
  onStockIn: (productId: string) => void;
  onAdjust: (productId: string) => void;
  onOpenHistory: (product: ProductWithInventory) => void;
  onDelete: (id: string) => void;
}

// Inventory levels table with bulk selection and stock adjustment actions.
export function InventoryTable({
  items,
  isAdmin,
  selectedIds,
  allPageSelected,
  onToggleSelectPage,
  onToggleSelectOne,
  onStockIn,
  onAdjust,
  onOpenHistory,
  onDelete,
}: InventoryTableProps) {
  return (
    <Table containerClassName="min-h-0 flex-1 overflow-auto rounded-md border border-border">
      <TableHeader className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_hsl(var(--border))]">
        <TableRow>
          {isAdmin && (
            <TableHead className="w-9">
              <input
                type="checkbox"
                aria-label="Select all inventory items on page"
                checked={allPageSelected}
                onChange={onToggleSelectPage}
                className="h-4 w-4 cursor-pointer rounded border-border accent-primary"
              />
            </TableHead>
          )}
          <TableHead>Product</TableHead>
          <TableHead className="hidden md:table-cell">SKU</TableHead>
          <TableHead className="hidden lg:table-cell">Category</TableHead>
          <TableHead className="text-right">Current Stock</TableHead>
          <TableHead className="hidden text-right sm:table-cell">Reorder Level</TableHead>
          <TableHead>Stock Status</TableHead>
          <TableHead className="hidden xl:table-cell">Last Updated</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item) => (
          <TableRow
            key={item.id}
            className={cn(
              item.stockStatus === 'out_of_stock' && 'bg-red-50/45 hover:bg-red-50/75',
              item.stockStatus === 'low_stock' && 'bg-amber-50/35 hover:bg-amber-50/65'
            )}
          >
            {isAdmin && (
              <TableCell>
                <input
                  type="checkbox"
                  aria-label={`Select ${item.name}`}
                  checked={selectedIds.includes(item.id)}
                  onChange={() => onToggleSelectOne(item.id)}
                  className="h-4 w-4 cursor-pointer rounded border-border accent-primary"
                />
              </TableCell>
            )}
            <TableCell className="text-xs font-semibold">{item.name}</TableCell>
            <TableCell className="hidden font-mono text-xs md:table-cell">{item.sku}</TableCell>
            <TableCell className="hidden text-xs lg:table-cell">{item.categoryName}</TableCell>
            <TableCell className="text-right font-mono text-xs font-bold">
              {formatStockWithPacks(
                item.quantityOnHand,
                item.packagingType,
                item.piecesPerPack,
                item.unitOfMeasurement
              )}
            </TableCell>
            <TableCell className="hidden text-right font-mono text-xs text-muted-foreground sm:table-cell">
              {item.reorderLevel}
            </TableCell>
            <TableCell>
              <StockStatusBadge status={item.stockStatus} />
            </TableCell>
            <TableCell className="hidden text-xs text-muted-foreground xl:table-cell">
              {formatDateTime(item.inventoryUpdatedAt)}
            </TableCell>
            <TableCell className="text-right">
              <div className="flex justify-end gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 px-2.5 text-xs"
                  onClick={() => onStockIn(item.id)}
                >
                  Stock In
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2.5 text-xs"
                  onClick={() => onAdjust(item.id)}
                >
                  Adjust
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  title="View stock history"
                  aria-label={`History for ${item.name}`}
                  onClick={() => onOpenHistory(item)}
                >
                  <History className="h-4 w-4" />
                </Button>
                {isAdmin && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    title="Move item to Trash"
                    aria-label={`Delete ${item.name}`}
                    onClick={() => onDelete(item.id)}
                  >
                    <Trash2 className="h-4 w-4 text-red-600" />
                  </Button>
                )}
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
