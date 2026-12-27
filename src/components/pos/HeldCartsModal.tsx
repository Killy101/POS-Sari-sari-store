import { useMemo, useState } from 'react';
import { Clock, PauseCircle, Play, Search, Trash2, X } from 'lucide-react';
import { calculateCartTotals, type ParkedCart } from '@/store/usePosStore';
import { usePagination } from '@/hooks/usePagination';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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

interface HeldCartsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  parkedCarts: ParkedCart[];
  hasActiveCartItems: boolean;
  activeCartSummary: {
    lineCount: number;
    totalUnits: number;
    totalAmount: number;
  };
  symbol: string;
  taxRate?: number;
  onHoldCurrentCart: (label?: string) => void;
  onResumeCart: (parkedId: string) => void;
  onRemoveParkedCart: (parkedId: string) => void;
}

// Modal listing saved on-hold carts ready to resume, with search, 1-20 pagination, and quick-hold support.
export function HeldCartsModal({
  open,
  onOpenChange,
  parkedCarts,
  hasActiveCartItems,
  activeCartSummary,
  symbol,
  taxRate = 0,
  onHoldCurrentCart,
  onResumeCart,
  onRemoveParkedCart,
}: HeldCartsModalProps) {
  const [search, setSearch] = useState('');
  const [holdLabel, setHoldLabel] = useState('');

  const filteredCarts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return parkedCarts;
    return parkedCarts.filter(
      (cart) =>
        cart.label.toLowerCase().includes(q) ||
        (cart.selectedCustomer?.name.toLowerCase().includes(q) ?? false) ||
        cart.items.some((item) => item.name.toLowerCase().includes(q))
    );
  }, [parkedCarts, search]);

  const pagination = usePagination(filteredCarts, 20, [search, open]);

  const handleSaveCurrent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasActiveCartItems) return;
    onHoldCurrentCart(holdLabel.trim() || undefined);
    setHoldLabel('');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] max-w-3xl flex-col gap-4 overflow-hidden">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary" />
            <DialogTitle>On-Hold Carts ({parkedCarts.length})</DialogTitle>
          </div>
          <DialogDescription>
            View saved carts waiting to be resumed. Resuming a cart automatically parks any active
            cart so no items are lost.
          </DialogDescription>
        </DialogHeader>

        {hasActiveCartItems && (
          <form
            onSubmit={handleSaveCurrent}
            className="flex flex-col gap-2 rounded-md border border-border bg-slate-50/90 p-3 sm:flex-row sm:items-center"
          >
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-foreground">
                Save Current Cart ({activeCartSummary.totalUnits} unit(s) ·{' '}
                {formatCurrency(activeCartSummary.totalAmount, symbol)})
              </p>
              <Input
                value={holdLabel}
                onChange={(e) => setHoldLabel(e.target.value)}
                placeholder="Optional label or customer note (e.g., Table 2, Juan)..."
                className="mt-1.5 h-8 bg-card text-xs"
              />
            </div>
            <Button type="submit" size="sm" className="h-8 shrink-0 gap-1.5 sm:self-end">
              <PauseCircle className="h-3.5 w-3.5" />
              Save to On Hold
            </Button>
          </form>
        )}

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search saved carts by label, customer, or product..."
            className="h-9 pl-9 pr-8 text-xs"
          />
          {search && (
            <button
              type="button"
              aria-label="Clear held carts search"
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="min-h-[220px] flex-1 overflow-y-auto rounded-md border border-border">
          {filteredCarts.length === 0 ? (
            <EmptyState
              icon={Clock}
              title={parkedCarts.length === 0 ? 'No carts on hold' : 'No matching on-hold carts'}
              description={
                parkedCarts.length === 0
                  ? 'Use Hold to save an in-progress sale and resume it later.'
                  : 'Try another search term to find a saved cart.'
              }
              className="py-10"
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Saved Cart / Customer</TableHead>
                  <TableHead className="hidden md:table-cell">Items Preview</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="hidden sm:table-cell">Saved At</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagination.items.map((parked) => {
                  const parkedTotals = calculateCartTotals(
                    parked.items,
                    parked.discountType,
                    parked.discountValue,
                    taxRate
                  );
                  const totalUnits = parkedTotals.totalUnits;
                  const previewNames = parked.items
                    .slice(0, 3)
                    .map((i) => `${i.name} x${i.quantity}`)
                    .join(', ');
                  const extraCount = Math.max(0, parked.items.length - 3);

                  return (
                    <TableRow key={parked.id}>
                      <TableCell className="py-2.5">
                        <p className="text-xs font-semibold text-foreground">{parked.label}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1">
                          <span className="text-[11px] text-muted-foreground">
                            {parked.selectedCustomer?.name ?? 'Walk-in Customer'}
                          </span>
                          {parked.discountValue > 0 && (
                            <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                              Discounted
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="hidden max-w-[240px] py-2.5 md:table-cell">
                        <p className="truncate text-xs text-foreground">{previewNames}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {parked.items.length} line(s) · {totalUnits} unit(s)
                          {extraCount > 0 ? ` (+${extraCount} more)` : ''}
                        </p>
                      </TableCell>
                      <TableCell className="py-2.5 text-right font-mono text-xs font-bold text-foreground">
                        {formatCurrency(parkedTotals.totalAmount, symbol)}
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap py-2.5 text-[11px] text-muted-foreground sm:table-cell">
                        {formatDateTime(parked.parkedAt)}
                      </TableCell>
                      <TableCell className="py-2.5 text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            className="h-8 gap-1 px-2.5 text-xs"
                            onClick={() => {
                              onResumeCart(parked.id);
                              onOpenChange(false);
                            }}
                          >
                            <Play className="h-3.5 w-3.5" />
                            Resume
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Delete held cart ${parked.label}`}
                            className="h-9 w-9 text-muted-foreground hover:text-red-600"
                            onClick={() => onRemoveParkedCart(parked.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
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

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
