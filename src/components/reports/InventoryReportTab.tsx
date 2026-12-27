import type { ProductWithInventory, StockMovement } from '@/types/models';
import { usePagination } from '@/hooks/usePagination';
import { formatCurrency, formatDateTime, formatStockWithPacks } from '@/lib/utils';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { MovementTypeBadge, StockStatusBadge } from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TablePagination } from '@/components/ui/table-pagination';

interface InventoryReportTabProps {
  inventory: ProductWithInventory[];
  movements: StockMovement[];
  symbol: string;
  resetDeps: unknown[];
}

// Inventory valuation and paginated period stock movements tab for AnalyticsReportsPage.
export function InventoryReportTab({
  inventory,
  movements,
  symbol,
  resetDeps,
}: InventoryReportTabProps) {
  const movementsPagination = usePagination(movements, 20, resetDeps);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Inventory Valuation Report</CardTitle>
          <CardDescription>Current stock on hand with cost and retail valuation</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">On Hand</TableHead>
                <TableHead className="text-right">Cost Value</TableHead>
                <TableHead className="text-right">Retail Value</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {inventory.map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="text-xs font-medium">{i.name}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{i.categoryName}</TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {formatStockWithPacks(
                      i.quantityOnHand,
                      i.packagingType,
                      i.piecesPerPack,
                      i.unitOfMeasurement
                    )}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {formatCurrency(i.quantityOnHand * i.costPrice, symbol)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs font-semibold">
                    {formatCurrency(i.quantityOnHand * i.sellingPrice, symbol)}
                  </TableCell>
                  <TableCell>
                    <StockStatusBadge status={i.stockStatus} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Stock Movement Report (Selected Period)</CardTitle>
        </CardHeader>
        <CardContent>
          {movements.length === 0 ? (
            <EmptyState title="No movements in selected range" className="py-8" />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ref</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Change</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {movementsPagination.items.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell className="font-mono text-xs">{m.referenceNumber}</TableCell>
                      <TableCell className="text-xs">{m.productNameSnapshot}</TableCell>
                      <TableCell>
                        <MovementTypeBadge type={m.movementType} />
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs font-semibold">
                        {m.quantityChanged >= 0 ? `+${m.quantityChanged}` : m.quantityChanged}
                      </TableCell>
                      <TableCell className="text-xs">{m.userName}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDateTime(m.createdAt)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <TablePagination
                page={movementsPagination.page}
                totalPages={movementsPagination.totalPages}
                totalItems={movementsPagination.totalItems}
                startIndex={movementsPagination.startIndex}
                endIndex={movementsPagination.endIndex}
                onPageChange={movementsPagination.setPage}
              />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
