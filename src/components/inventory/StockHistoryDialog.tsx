import type { ProductWithInventory, StockMovement } from '@/types/models';
import { formatDateTime, formatMovementUnitDetail, formatStockWithPacks } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { MovementTypeBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface StockHistoryDialogProps {
  product: ProductWithInventory | null;
  rows: StockMovement[];
  loading?: boolean;
  onClose: () => void;
}

// Product-level stock movement history modal extracted from InventoryPage.
export function StockHistoryDialog({
  product,
  rows,
  loading = false,
  onClose,
}: StockHistoryDialogProps) {
  return (
    <Dialog
      open={Boolean(product)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Stock History — {product?.name}</DialogTitle>
          <DialogDescription>
            SKU: {product?.sku} · Current Stock:{' '}
            {product
              ? formatStockWithPacks(
                  product.quantityOnHand,
                  product.packagingType,
                  product.piecesPerPack,
                  product.unitOfMeasurement
                )
              : '0'}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="space-y-2 py-4">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="h-9 animate-pulse rounded-md bg-slate-100" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState title="No movements recorded yet" className="py-8" />
        ) : (
          <div className="max-h-[55dvh] overflow-y-auto rounded-md border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ref</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Change</TableHead>
                  <TableHead className="text-right">Prev -&gt; New</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>User / Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-mono text-xs">{row.referenceNumber}</TableCell>
                    <TableCell>
                      <MovementTypeBadge type={row.movementType} />
                    </TableCell>
                    <TableCell
                      className={`text-right font-mono text-xs font-semibold ${
                        row.quantityChanged >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      <p>
                        {row.quantityChanged >= 0
                          ? `+${row.quantityChanged} pcs`
                          : `${row.quantityChanged} pcs`}
                      </p>
                      <p className="text-[10px] font-normal text-muted-foreground">
                        {formatMovementUnitDetail(
                          row.unitType,
                          row.unitQuantity,
                          row.piecesPerPackSnapshot
                        )}
                      </p>
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs text-muted-foreground">
                      {row.previousQuantity} -&gt; {row.newQuantity}
                    </TableCell>
                    <TableCell className="max-w-[180px] truncate text-xs">{row.reason}</TableCell>
                    <TableCell className="text-[11px] text-muted-foreground">
                      <p>{row.userName}</p>
                      <p>{formatDateTime(row.createdAt)}</p>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
