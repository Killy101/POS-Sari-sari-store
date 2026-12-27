import { Banknote, BookOpen, Pencil, ShoppingCart, Trash2 } from 'lucide-react';
import type { CustomerWithStats } from '@/types/models';
import { formatCurrency, formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface CustomersTableProps {
  items: CustomerWithStats[];
  isAdmin: boolean;
  symbol: string;
  selectedIds: string[];
  allPageSelected: boolean;
  onToggleSelectPage: () => void;
  onToggleSelectOne: (id: string) => void;
  onAssignToPos: (customer: CustomerWithStats) => void;
  onOpenLedger: (customer: CustomerWithStats) => void;
  onOpenPay: (customer: CustomerWithStats) => void;
  onEdit: (customer: CustomerWithStats) => void;
  onDelete: (id: string) => void;
}

// Customer ledger table displaying balances, spending history, and POS/repayment actions.
export function CustomersTable({
  items,
  isAdmin,
  symbol,
  selectedIds,
  allPageSelected,
  onToggleSelectPage,
  onToggleSelectOne,
  onAssignToPos,
  onOpenLedger,
  onOpenPay,
  onEdit,
  onDelete,
}: CustomersTableProps) {
  return (
    <Table containerClassName="min-h-0 flex-1 overflow-auto rounded-md border border-border">
      <TableHeader className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_hsl(var(--border))]">
        <TableRow>
          {isAdmin && (
            <TableHead className="w-9">
              <input
                type="checkbox"
                aria-label="Select all customers on page"
                checked={allPageSelected}
                onChange={onToggleSelectPage}
                className="h-4 w-4 cursor-pointer rounded border-border accent-primary"
              />
            </TableHead>
          )}
          <TableHead>Customer Name</TableHead>
          <TableHead className="hidden md:table-cell">Contact</TableHead>
          <TableHead className="hidden xl:table-cell">Registered</TableHead>
          <TableHead className="hidden text-right lg:table-cell">Purchases</TableHead>
          <TableHead className="hidden text-right sm:table-cell">Total Spending</TableHead>
          <TableHead className="text-right">Utang Balance</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((c) => (
          <TableRow key={c.id}>
            {isAdmin && (
              <TableCell>
                <input
                  type="checkbox"
                  aria-label={`Select ${c.name}`}
                  checked={selectedIds.includes(c.id)}
                  onChange={() => onToggleSelectOne(c.id)}
                  className="h-4 w-4 cursor-pointer rounded border-border accent-primary"
                />
              </TableCell>
            )}
            <TableCell>
              <p className="text-xs font-semibold">{c.name}</p>
              {c.address && (
                <p className="max-w-[200px] truncate text-[11px] text-muted-foreground">
                  {c.address}
                </p>
              )}
            </TableCell>
            <TableCell className="hidden text-xs text-muted-foreground md:table-cell">
              <p>{c.phone ?? '—'}</p>
              {c.email && <p className="text-[11px]">{c.email}</p>}
            </TableCell>
            <TableCell className="hidden text-xs text-muted-foreground xl:table-cell">
              {formatDate(c.createdAt)}
            </TableCell>
            <TableCell className="hidden text-right font-mono text-xs lg:table-cell">
              {c.totalPurchases}
            </TableCell>
            <TableCell className="hidden text-right font-mono text-xs font-semibold sm:table-cell">
              {formatCurrency(c.totalSpending, symbol)}
            </TableCell>
            <TableCell className="text-right">
              {c.utangBalance > 0 ? (
                <Badge variant="warning" className="font-mono text-xs">
                  {formatCurrency(c.utangBalance, symbol)}
                </Badge>
              ) : (
                <span className="font-mono text-xs text-muted-foreground">
                  {formatCurrency(0, symbol)}
                </span>
              )}
            </TableCell>
            <TableCell className="text-right">
              <div className="flex justify-end gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 px-2.5 text-xs"
                  onClick={() => onAssignToPos(c)}
                >
                  <ShoppingCart className="h-3.5 w-3.5" />
                  POS
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-8 px-2.5 text-xs"
                  onClick={() => onOpenLedger(c)}
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Ledger
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 border-emerald-200 px-2.5 text-xs text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 disabled:border-border disabled:text-muted-foreground"
                  title={
                    c.utangBalance > 0
                      ? `Pay utang balance (${formatCurrency(c.utangBalance, symbol)})`
                      : 'No outstanding utang balance'
                  }
                  aria-label={`Pay utang for ${c.name}`}
                  disabled={c.utangBalance <= 0}
                  onClick={() => onOpenPay(c)}
                >
                  <Banknote className="h-3.5 w-3.5" />
                  Pay
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  title="Edit customer"
                  aria-label={`Edit ${c.name}`}
                  onClick={() => onEdit(c)}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                {isAdmin && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    title="Move customer to Trash"
                    aria-label={`Delete ${c.name}`}
                    onClick={() => onDelete(c.id)}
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
