import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Download, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import type { PackagingType, StockMovement, StockMovementType } from '@/types/models';
import { repositories } from '@/data/repositories';
import { exportToCsv } from '@/services/exportService';
import { useAppStore } from '@/store/useAppStore';
import { usePagination } from '@/hooks/usePagination';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { formatDateTime, formatMovementUnitDetail } from '@/lib/utils';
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TablePagination } from '@/components/ui/table-pagination';
import { MovementTypeBadge } from '@/components/ui/status-badge';
import { EmptyState } from '@/components/ui/empty-state';

export function StockMovementsPage() {
  const { dataVersion } = useAppStore();
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | StockMovementType>('all');
  const [unitFilter, setUnitFilter] = useState<'all' | PackagingType>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const debouncedSearch = useDebouncedValue(search, 200);
  const requestIdRef = useRef(0);

  const loadMovements = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    try {
      const data = await repositories.inventory.getMovements({
        search: debouncedSearch,
        movementType: typeFilter,
        startDate: startDate ? `${startDate}T00:00:00` : undefined,
        endDate: endDate ? `${endDate}T23:59:59.999` : undefined,
      });
      if (reqId !== requestIdRef.current) return;
      setMovements(data);
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      toast.error(err instanceof Error ? err.message : 'Unable to load stock movements.');
    } finally {
      if (reqId === requestIdRef.current) setLoading(false);
    }
  }, [debouncedSearch, typeFilter, startDate, endDate]);

  useEffect(() => {
    void loadMovements();
  }, [loadMovements, dataVersion]);

  const filteredMovements = useMemo(() => {
    if (unitFilter === 'all') return movements;
    return movements.filter((m) => m.unitType === unitFilter);
  }, [movements, unitFilter]);

  const pagination = usePagination(filteredMovements, 20, [
    search,
    typeFilter,
    unitFilter,
    startDate,
    endDate,
  ]);

  const hasActiveFilters =
    Boolean(search.trim()) ||
    typeFilter !== 'all' ||
    unitFilter !== 'all' ||
    Boolean(startDate) ||
    Boolean(endDate);

  const clearFilters = () => {
    setSearch('');
    setTypeFilter('all');
    setUnitFilter('all');
    setStartDate('');
    setEndDate('');
  };

  const handleExport = () => {
    if (!filteredMovements.length) {
      toast.info('No stock movements to export.');
      return;
    }
    exportToCsv(
      `stock-movements-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { key: 'referenceNumber', header: 'Reference Number' },
        { key: 'product', header: 'Product' },
        { key: 'sku', header: 'SKU' },
        { key: 'type', header: 'Movement Type' },
        { key: 'unitEntry', header: 'Entry Unit' },
        { key: 'change', header: 'Pieces Changed' },
        { key: 'previous', header: 'Previous Pieces' },
        { key: 'next', header: 'New Pieces' },
        { key: 'reason', header: 'Reason' },
        { key: 'user', header: 'User' },
        { key: 'date', header: 'Date and Time' },
      ],
      filteredMovements.map((m) => ({
        referenceNumber: m.referenceNumber,
        product: m.productNameSnapshot,
        sku: m.skuSnapshot,
        type: m.movementType,
        unitEntry: formatMovementUnitDetail(m.unitType, m.unitQuantity, m.piecesPerPackSnapshot),
        change: m.quantityChanged,
        previous: m.previousQuantity,
        next: m.newQuantity,
        reason: m.reason,
        user: m.userName,
        date: formatDateTime(m.createdAt),
      }))
    );
    toast.success(`Exported ${filteredMovements.length} stock movements.`);
  };

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-3rem)] lg:overflow-hidden">
      <PageHeader
        className="mb-0"
        title="Stock Movements Ledger"
        description="Complete append-only audit trail of every inventory change across sales, stock-ins, adjustments, refunds, and voids."
        actions={
          <Button variant="outline" size="sm" onClick={handleExport}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        }
      />

      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <CardContent className="flex min-h-0 flex-1 flex-col p-3.5">
          <div className="mb-3 grid shrink-0 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-12">
            <div className="relative sm:col-span-2 lg:col-span-4 xl:col-span-4">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search stock movements"
                placeholder="Search ref #, product, SKU, reason, or user..."
                className="pl-9"
              />
            </div>

            <div className="xl:col-span-2">
              <Select
                value={typeFilter}
                onValueChange={(v) => setTypeFilter(v as 'all' | StockMovementType)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Movement Type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="initial_stock">Initial Stock</SelectItem>
                  <SelectItem value="stock_in">Stock In</SelectItem>
                  <SelectItem value="sale">Sale</SelectItem>
                  <SelectItem value="adjustment">Adjustment</SelectItem>
                  <SelectItem value="refund">Refund</SelectItem>
                  <SelectItem value="void_reversal">Void Reversal</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="xl:col-span-2">
              <Select
                value={unitFilter}
                onValueChange={(v) => setUnitFilter(v as 'all' | PackagingType)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Entry Unit" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Units</SelectItem>
                  <SelectItem value="piece">By Piece</SelectItem>
                  <SelectItem value="pack">By Pack</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="sm:col-span-2 lg:col-span-2 xl:col-span-4">
              <div className="grid grid-cols-2 gap-1.5 sm:flex sm:items-center">
                <Input
                  type="date"
                  aria-label="Start date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="min-w-0 flex-1"
                />
                <Input
                  type="date"
                  aria-label="End date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="min-w-0 flex-1"
                />
                {hasActiveFilters && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    title="Clear filters"
                    aria-label="Clear movement filters"
                    className="col-span-2 shrink-0 sm:col-span-1"
                    onClick={clearFilters}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </div>

          {loading ? (
            <div className="space-y-2 py-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded bg-slate-100" />
              ))}
            </div>
          ) : filteredMovements.length === 0 ? (
            <EmptyState
              icon={ArrowLeftRight}
              title="No stock movements found"
              description="Adjust filters or date range to inspect inventory history."
            />
          ) : (
            <>
              <Table containerClassName="min-h-0 flex-1 overflow-auto rounded-md border border-border">
                <TableHeader className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_hsl(var(--border))]">
                  <TableRow>
                    <TableHead>Reference #</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead>Movement Type</TableHead>
                    <TableHead>Entry Unit</TableHead>
                    <TableHead className="text-right">Pieces Changed</TableHead>
                    <TableHead className="text-right">Previous</TableHead>
                    <TableHead className="text-right">New</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Date & Time</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagination.items.map((mov) => (
                  <TableRow key={mov.id}>
                    <TableCell className="font-mono text-xs font-medium">
                      {mov.referenceNumber}
                    </TableCell>
                    <TableCell>
                      <p className="max-w-[200px] truncate text-xs font-medium">
                        {mov.productNameSnapshot}
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {mov.skuSnapshot}
                      </p>
                    </TableCell>
                    <TableCell>
                      <MovementTypeBadge type={mov.movementType} />
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      <span className="font-medium capitalize text-foreground">
                        {mov.unitType === 'pack' ? 'By Pack' : 'By Piece'}
                      </span>
                      <p className="font-mono text-[10px]">
                        {formatMovementUnitDetail(
                          mov.unitType,
                          mov.unitQuantity,
                          mov.piecesPerPackSnapshot
                        )}
                      </p>
                    </TableCell>
                    <TableCell
                      className={`text-right font-mono text-xs font-bold ${
                        mov.quantityChanged >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {mov.quantityChanged >= 0 ? `+${mov.quantityChanged}` : mov.quantityChanged} pcs
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs text-muted-foreground">
                      {mov.previousQuantity}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs font-semibold">
                      {mov.newQuantity}
                    </TableCell>
                    <TableCell className="max-w-[220px] truncate text-xs text-muted-foreground">
                      {mov.reason}
                    </TableCell>
                    <TableCell className="text-xs">{mov.userName}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDateTime(mov.createdAt)}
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
    </div>
  );
}
