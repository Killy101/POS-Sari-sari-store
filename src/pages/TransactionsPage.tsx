import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Eye, Printer, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import type { TransactionDetail, TransactionStatus } from '@/types/models';
import { repositories } from '@/data/repositories';
import { exportToCsv } from '@/services/exportService';
import { useAuthStore } from '@/store/useAuthStore';
import { useAppStore } from '@/store/useAppStore';
import { usePagination } from '@/hooks/usePagination';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { formatCurrency, formatDateTime, getPaymentMethodLabel } from '@/lib/utils';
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
import { TransactionStatusBadge } from '@/components/ui/status-badge';
import { EmptyState } from '@/components/ui/empty-state';
import { TransactionDetailDialog } from '@/components/transactions/TransactionDetailDialog';
import { VoidRefundDialog } from '@/components/transactions/VoidRefundDialog';
import { PrintReceiptModal } from '@/components/receipt/PrintReceiptModal';

export function TransactionsPage() {
  const user = useAuthStore((s) => s.user)!;
  const { settings, dataVersion, bumpDataVersion } = useAppStore();
  const [transactions, setTransactions] = useState<TransactionDetail[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | TransactionStatus>('all');
  const [utangFilter, setUtangFilter] = useState<'all' | 'with_utang' | 'paid_in_full'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [selectedTx, setSelectedTx] = useState<TransactionDetail | null>(null);
  const [printTx, setPrintTx] = useState<{ tx: TransactionDetail; isReprint: boolean } | null>(null);
  const [voidRefundState, setVoidRefundState] = useState<{
    tx: TransactionDetail;
    action: 'void' | 'refund';
  } | null>(null);

  const symbol = settings?.general.currencySymbol ?? '₱';
  const debouncedSearch = useDebouncedValue(search, 200);
  const requestIdRef = useRef(0);

  const loadTransactions = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    try {
      const restrictToUser =
        user.role === 'user' && !(settings?.user.cashierCanViewAllTransactions ?? true);
      const data = await repositories.transactions.getAll({
        search: debouncedSearch,
        paymentMethod: paymentFilter,
        status: statusFilter,
        cashierId: restrictToUser ? user.id : undefined,
        startDate: startDate ? `${startDate}T00:00:00` : undefined,
        endDate: endDate ? `${endDate}T23:59:59.999` : undefined,
      });
      if (reqId !== requestIdRef.current) return;
      setTransactions(data);
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      toast.error(err instanceof Error ? err.message : 'Unable to load transactions.');
    } finally {
      if (reqId === requestIdRef.current) setLoading(false);
    }
  }, [debouncedSearch, paymentFilter, statusFilter, startDate, endDate, user, settings]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions, dataVersion]);

  const filteredTransactions = useMemo(() => {
    if (utangFilter === 'all') return transactions;
    return transactions.filter((tx) =>
      utangFilter === 'with_utang' ? tx.utangAmount > 0 : tx.utangAmount <= 0
    );
  }, [transactions, utangFilter]);

  const pagination = usePagination(filteredTransactions, 20, [
    search,
    paymentFilter,
    statusFilter,
    utangFilter,
    startDate,
    endDate,
  ]);

  const hasActiveFilters =
    Boolean(search.trim()) ||
    paymentFilter !== 'all' ||
    statusFilter !== 'all' ||
    utangFilter !== 'all' ||
    Boolean(startDate) ||
    Boolean(endDate);

  const clearFilters = () => {
    setSearch('');
    setPaymentFilter('all');
    setStatusFilter('all');
    setUtangFilter('all');
    setStartDate('');
    setEndDate('');
  };

  const handleExportCsv = () => {
    if (!filteredTransactions.length) {
      toast.info('No transactions to export.');
      return;
    }
    exportToCsv(
      `transactions-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { key: 'receiptNumber', header: 'Receipt Number' },
        { key: 'date', header: 'Transaction Date' },
        { key: 'cashier', header: 'Cashier' },
        { key: 'customer', header: 'Customer' },
        { key: 'items', header: 'Items Count' },
        { key: 'subtotal', header: 'Subtotal' },
        { key: 'discount', header: 'Discount' },
        { key: 'total', header: 'Total Amount' },
        { key: 'paidNow', header: 'Paid Now' },
        { key: 'utangAmount', header: 'Utang Charged' },
        { key: 'paymentMethod', header: 'Payment Method' },
        { key: 'status', header: 'Status' },
      ],
      filteredTransactions.map((t) => ({
        receiptNumber: t.receiptNumber,
        date: formatDateTime(t.createdAt),
        cashier: t.cashierName,
        customer: t.customerName ?? 'Walk-in',
        items: t.itemCount,
        subtotal: t.subtotal.toFixed(2),
        discount: t.discountAmount.toFixed(2),
        total: t.totalAmount.toFixed(2),
        paidNow: t.cashPaidAmount.toFixed(2),
        utangAmount: t.utangAmount.toFixed(2),
        paymentMethod: getPaymentMethodLabel(t.payment.method),
        status: t.status,
      }))
    );
    toast.success(`Exported ${filteredTransactions.length} transactions to CSV.`);
  };

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-3rem)] lg:overflow-hidden">
      <PageHeader
        className="mb-0"
        title="Transactions"
        description="Search receipts, inspect historical line items, reprint receipts, and manage authorized voids or refunds."
        actions={
          <Button variant="outline" size="sm" onClick={handleExportCsv}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        }
      />

      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <CardContent className="flex min-h-0 flex-1 flex-col p-3.5">
          <div className="mb-3 grid shrink-0 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-12">
            <div className="relative sm:col-span-2 lg:col-span-3 xl:col-span-3">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search transactions"
                placeholder="Search receipt #, cashier, customer..."
                className="pl-9"
              />
            </div>

            <div className="xl:col-span-2">
              <Select value={paymentFilter} onValueChange={setPaymentFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Payment" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Payments</SelectItem>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="card">Card</SelectItem>
                  <SelectItem value="ewallet">E-Wallet</SelectItem>
                  <SelectItem value="credit">Utang (Credit)</SelectItem>
                  <SelectItem value="split">Split Payment</SelectItem>
                  {(settings?.pos.customPaymentMethods ?? []).map((m) => (
                    <SelectItem key={m} value={m}>
                      {getPaymentMethodLabel(m)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="xl:col-span-2">
              <Select
                value={statusFilter}
                onValueChange={(v) => setStatusFilter(v as 'all' | TransactionStatus)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="voided">Voided</SelectItem>
                  <SelectItem value="refunded">Refunded</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="xl:col-span-2">
              <Select
                value={utangFilter}
                onValueChange={(v) => setUtangFilter(v as 'all' | 'with_utang' | 'paid_in_full')}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Balance Type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Sales</SelectItem>
                  <SelectItem value="with_utang">With Utang</SelectItem>
                  <SelectItem value="paid_in_full">Paid in Full</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="sm:col-span-2 lg:col-span-3 xl:col-span-3">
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
                    aria-label="Clear transaction filters"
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
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded bg-slate-100" />
              ))}
            </div>
          ) : filteredTransactions.length === 0 ? (
            <EmptyState
              title="No transactions found"
              description="Adjust your search or date filters to view matching receipts."
            />
          ) : (
            <>
              <Table containerClassName="min-h-0 flex-1 overflow-auto rounded-md border border-border">
                <TableHeader className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_hsl(var(--border))]">
                  <TableRow>
                    <TableHead>Receipt Number</TableHead>
                    <TableHead className="hidden sm:table-cell">Date & Time</TableHead>
                    <TableHead className="hidden lg:table-cell">Cashier</TableHead>
                    <TableHead className="hidden xl:table-cell">Customer</TableHead>
                    <TableHead className="hidden text-right md:table-cell">Items</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="hidden md:table-cell">Payment</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagination.items.map((tx) => (
                  <TableRow key={tx.id}>
                    <TableCell className="font-mono text-xs font-semibold">
                      {tx.receiptNumber}
                    </TableCell>
                    <TableCell className="hidden text-xs text-muted-foreground sm:table-cell">
                      {formatDateTime(tx.createdAt)}
                    </TableCell>
                    <TableCell className="hidden text-xs lg:table-cell">{tx.cashierName}</TableCell>
                    <TableCell className="hidden text-xs text-muted-foreground xl:table-cell">
                      {tx.customerName ?? 'Walk-in'}
                    </TableCell>
                    <TableCell className="hidden text-right font-mono text-xs md:table-cell">
                      {tx.itemCount}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs font-semibold">
                      {formatCurrency(tx.totalAmount, symbol)}
                    </TableCell>
                    <TableCell className="hidden text-xs md:table-cell">
                      <p>{getPaymentMethodLabel(tx.payment.method)}</p>
                      {tx.utangAmount > 0 && (
                        <p className="font-mono text-[10px] text-amber-700">
                          Paid {formatCurrency(tx.cashPaidAmount, symbol)} · Utang{' '}
                          {formatCurrency(tx.utangAmount, symbol)}
                        </p>
                      )}
                    </TableCell>
                    <TableCell>
                      <TransactionStatusBadge status={tx.status} />
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          title="View transaction details"
                          aria-label={`View ${tx.receiptNumber}`}
                          onClick={() => setSelectedTx(tx)}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Reprint receipt"
                          aria-label={`Reprint ${tx.receiptNumber}`}
                          onClick={() => setPrintTx({ tx, isReprint: true })}
                        >
                          <Printer className="h-4 w-4" />
                        </Button>
                      </div>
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

      <TransactionDetailDialog
        open={Boolean(selectedTx)}
        onOpenChange={(open) => {
          if (!open) setSelectedTx(null);
        }}
        transaction={selectedTx}
        settings={settings}
        onReprint={(tx) => setPrintTx({ tx, isReprint: true })}
        onRequestAction={(tx, action) => setVoidRefundState({ tx, action })}
      />

      <VoidRefundDialog
        open={Boolean(voidRefundState)}
        onOpenChange={(open) => {
          if (!open) setVoidRefundState(null);
        }}
        transaction={voidRefundState?.tx ?? null}
        action={voidRefundState?.action ?? 'void'}
        currentUser={user}
        onCompleted={(updated) => {
          setSelectedTx(updated);
          bumpDataVersion();
          void loadTransactions();
        }}
      />

      <PrintReceiptModal
        open={Boolean(printTx)}
        onOpenChange={(open) => {
          if (!open) setPrintTx(null);
        }}
        transaction={printTx?.tx ?? null}
        settings={settings}
        isReprint={printTx?.isReprint ?? true}
      />
    </div>
  );
}
