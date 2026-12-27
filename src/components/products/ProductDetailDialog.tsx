import { useEffect, useState } from 'react';
import { History, Package } from 'lucide-react';
import type { PriceHistoryEntry, ProductWithInventory } from '@/types/models';
import { repositories } from '@/data/repositories';
import { formatCurrency, formatDateTime, formatStockWithPacks } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ActiveStatusBadge, StockStatusBadge } from '@/components/ui/status-badge';
import { EmptyState } from '@/components/ui/empty-state';

interface ProductDetailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: ProductWithInventory | null;
  currencySymbol: string;
}

export function ProductDetailDialog({
  open,
  onOpenChange,
  product,
  currencySymbol,
}: ProductDetailDialogProps) {
  const [history, setHistory] = useState<PriceHistoryEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    if (!open || !product) {
      setHistory([]);
      setLoadingHistory(false);
      return;
    }
    let active = true;
    setHistory([]);
    setLoadingHistory(true);
    void repositories.products
      .getPriceHistory(product.id)
      .then((rows) => {
        if (active) setHistory(rows);
      })
      .catch(() => {
        if (active) setHistory([]);
      })
      .finally(() => {
        if (active) setLoadingHistory(false);
      });
    return () => {
      active = false;
    };
  }, [open, product]);

  if (!product) return null;

  const margin =
    product.sellingPrice > 0
      ? (((product.sellingPrice - product.costPrice) / product.sellingPrice) * 100).toFixed(1)
      : '0.0';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle>{product.name}</DialogTitle>
            <ActiveStatusBadge isActive={product.isActive} />
          </div>
          <DialogDescription>
            SKU: <span className="font-mono">{product.sku}</span> · Barcode:{' '}
            <span className="font-mono">{product.barcode ?? 'None'}</span>
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 rounded-md border border-border bg-slate-50 p-3.5 text-xs sm:grid-cols-3">
          <div>
            <p className="text-muted-foreground">Category</p>
            <p className="mt-0.5 font-medium">{product.categoryName}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Packaging</p>
            <p className="mt-0.5 font-medium">
              {product.packagingType === 'pack'
                ? `By Pack (${product.piecesPerPack} pcs / pack)`
                : `By Piece (${product.unitOfMeasurement})`}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">Cost (Puhonan) / Retail Piece</p>
            <p className="mt-0.5 font-mono font-medium">
              {formatCurrency(product.costPrice, currencySymbol)} /{' '}
              {formatCurrency(product.sellingPrice, currencySymbol)} ({margin}% margin)
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">Inventory Status</p>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold">
                {formatStockWithPacks(
                  product.quantityOnHand,
                  product.packagingType,
                  product.piecesPerPack,
                  product.unitOfMeasurement
                )}
              </span>
              <StockStatusBadge status={product.stockStatus} />
            </div>
          </div>
          {product.packagingType === 'pack' && (
            <div className="sm:col-span-3 flex flex-wrap gap-4 border-t border-border pt-2">
              <div>
                <p className="text-muted-foreground">Pack Cost (Puhonan)</p>
                <p className="font-mono font-medium">
                  {formatCurrency(product.costPrice * product.piecesPerPack, currencySymbol)} / pack
                </p>
              </div>
              {product.wholesalePackPrice !== null && (
                <div>
                  <p className="text-muted-foreground">Wholesale Pack Price</p>
                  <p className="font-mono font-semibold text-foreground">
                    {formatCurrency(product.wholesalePackPrice, currencySymbol)} / pack
                  </p>
                </div>
              )}
              {product.retailPackPrice !== null && (
                <div>
                  <p className="text-muted-foreground">Retail Pack Price</p>
                  <p className="font-mono font-semibold text-foreground">
                    {formatCurrency(product.retailPackPrice, currencySymbol)} / pack
                  </p>
                </div>
              )}
            </div>
          )}
          {product.description && (
            <div className="sm:col-span-3">
              <p className="text-muted-foreground">Description</p>
              <p className="mt-0.5 text-foreground">{product.description}</p>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <History className="h-3.5 w-3.5" />
            Price Change History
          </div>
          {loadingHistory ? (
            <div className="space-y-2 py-3">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div key={idx} className="h-8 animate-pulse rounded-md bg-slate-100" />
              ))}
            </div>
          ) : history.length === 0 ? (
            <EmptyState
              icon={Package}
              title="No price changes recorded"
              description="Selling and cost price updates will be tracked here automatically."
              className="py-6"
            />
          ) : (
            <div className="rounded-md border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Selling Price</TableHead>
                    <TableHead>Cost Price (Puhonan)</TableHead>
                    <TableHead>Changed By</TableHead>
                    <TableHead>Reason</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDateTime(entry.changedAt)}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {formatCurrency(entry.previousSellingPrice, currencySymbol)} -&gt;{' '}
                        <span className="font-semibold">
                          {formatCurrency(entry.newSellingPrice, currencySymbol)}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {formatCurrency(entry.previousCostPrice, currencySymbol)} -&gt;{' '}
                        {formatCurrency(entry.newCostPrice, currencySymbol)}
                      </TableCell>
                      <TableCell className="text-xs">{entry.changedByName}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {entry.reason ?? '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
