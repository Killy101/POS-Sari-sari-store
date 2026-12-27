import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Banknote, BookOpen, BookPlus, Printer, ReceiptText, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import type {
  CustomerLedgerEntry,
  CustomerWithStats,
  PublicUser,
  StoreSettings,
  TransactionDetail,
} from '@/types/models';
import { repositories } from '@/data/repositories';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  getPaymentMethodLabel,
} from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TransactionStatusBadge } from '@/components/ui/status-badge';
import { PrintReceiptModal } from '@/components/receipt/PrintReceiptModal';
import { CustomerUtangPayModal } from '@/components/customers/CustomerUtangPayModal';
import { CustomerLedgerReceiptModal } from '@/components/customers/CustomerLedgerReceiptModal';
import { CustomerManualUtangModal } from '@/components/customers/CustomerManualUtangModal';

interface CustomerLedgerDialogProps {
  customer: CustomerWithStats | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  symbol: string;
  settings: StoreSettings | null;
  user: PublicUser;
  onStartPosUtang: (customer: CustomerWithStats) => void;
  onLedgerUpdated: () => Promise<void>;
}

export function CustomerLedgerDialog({
  customer,
  open,
  onOpenChange,
  symbol,
  settings,
  user,
  onStartPosUtang,
  onLedgerUpdated,
}: CustomerLedgerDialogProps) {
  const [liveCustomer, setLiveCustomer] = useState<CustomerWithStats | null>(customer);
  const [ledger, setLedger] = useState<CustomerLedgerEntry[]>([]);
  const [history, setHistory] = useState<TransactionDetail[]>([]);
  const [loading, setLoading] = useState(false);

  const [payModalOpen, setPayModalOpen] = useState(false);
  const [manualUtangModalOpen, setManualUtangModalOpen] = useState(false);
  const [statementReceiptOpen, setStatementReceiptOpen] = useState(false);
  const [saleReceiptTx, setSaleReceiptTx] = useState<TransactionDetail | null>(null);
  const isAdmin = user.role === 'admin';
  const loadReqIdRef = useRef(0);

  const loadDetails = useCallback(async (customerId: string) => {
    const reqId = ++loadReqIdRef.current;
    setLoading(true);
    try {
      const [fresh, entries, txs] = await Promise.all([
        repositories.customers.getById(customerId),
        repositories.customers.getLedger(customerId),
        repositories.customers.getPurchaseHistory(customerId),
      ]);
      if (reqId !== loadReqIdRef.current) return;
      if (fresh) setLiveCustomer(fresh);
      setLedger(entries);
      setHistory(txs);
    } catch (err) {
      if (reqId !== loadReqIdRef.current) return;
      toast.error(err instanceof Error ? err.message : 'Unable to load customer ledger.');
    } finally {
      if (reqId === loadReqIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (open && customer) {
      setLiveCustomer(customer);
      setPayModalOpen(false);
      setManualUtangModalOpen(false);
      setStatementReceiptOpen(false);
      setSaleReceiptTx(null);
      void loadDetails(customer.id);
    }
  }, [open, customer, loadDetails]);

  const txById = useMemo(() => {
    const map = new Map<string, TransactionDetail>();
    for (const tx of history) {
      map.set(tx.id, tx);
    }
    return map;
  }, [history]);

  if (!liveCustomer) return null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <DialogTitle className="flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-primary" />
                  {liveCustomer.name} — Customer Ledger
                </DialogTitle>
                <DialogDescription>
                  Registered {formatDate(liveCustomer.createdAt)} · {liveCustomer.phone ?? 'No phone'}{' '}
                  {liveCustomer.address ? `· ${liveCustomer.address}` : ''}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
              <p className="text-[11px] font-medium text-amber-800">Outstanding Utang</p>
              <p className="mt-1 font-mono text-lg font-bold text-amber-900">
                {formatCurrency(liveCustomer.utangBalance, symbol)}
              </p>
            </div>
            <div className="rounded-md border border-border bg-slate-50 p-3">
              <p className="text-[11px] text-muted-foreground">Total Utang Charged</p>
              <p className="mt-1 font-mono text-base font-semibold">
                {formatCurrency(liveCustomer.totalUtangCharged, symbol)}
              </p>
            </div>
            <div className="rounded-md border border-border bg-slate-50 p-3">
              <p className="text-[11px] text-muted-foreground">Total Utang Paid</p>
              <p className="mt-1 font-mono text-base font-semibold text-emerald-700">
                {formatCurrency(liveCustomer.totalUtangPaid, symbol)}
              </p>
            </div>
            <div className="rounded-md border border-border bg-slate-50 p-3">
              <p className="text-[11px] text-muted-foreground">
                Total Sales ({liveCustomer.totalPurchases})
              </p>
              <p className="mt-1 font-mono text-base font-semibold">
                {formatCurrency(liveCustomer.totalSpending, symbol)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={() => onStartPosUtang(liveCustomer)}>
              <ShoppingCart className="h-4 w-4" />
              New Utang / POS Sale
            </Button>
            {isAdmin && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-amber-200 text-amber-900 hover:bg-amber-50 hover:text-amber-950"
                onClick={() => setManualUtangModalOpen(true)}
              >
                <BookPlus className="h-4 w-4" />
                Add Manual Utang
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={liveCustomer.utangBalance <= 0}
              className="border-emerald-200 text-emerald-800 hover:bg-emerald-50 hover:text-emerald-900"
              onClick={() => setPayModalOpen(true)}
            >
              <Banknote className="h-4 w-4" />
              Pay Utang
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!settings}
              onClick={() => setStatementReceiptOpen(true)}
            >
              <ReceiptText className="h-4 w-4" />
              Generate Receipt
            </Button>
          </div>

          <Tabs defaultValue="ledger">
            <TabsList>
              <TabsTrigger value="ledger">Utang Ledger ({ledger.length})</TabsTrigger>
              <TabsTrigger value="purchases">Purchase History ({history.length})</TabsTrigger>
            </TabsList>

            <TabsContent value="ledger">
              <div className="max-h-72 overflow-y-auto rounded-md border border-border">
                {loading ? (
                  <div className="h-24 animate-pulse bg-slate-100" />
                ) : ledger.length === 0 ? (
                  <EmptyState
                    title="No utang entries yet"
                    description="Utang charges from POS sales and repayments will appear here."
                    className="border-0 py-8"
                  />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Type &amp; Items</TableHead>
                        <TableHead className="text-right">Cash / Split</TableHead>
                        <TableHead className="text-right">Utang Change</TableHead>
                        <TableHead className="text-right">Balance</TableHead>
                        <TableHead className="text-right">Receipt</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {ledger.map((entry) => {
                        const linkedTx = entry.saleId ? txById.get(entry.saleId) : undefined;
                        return (
                          <TableRow key={entry.id}>
                            <TableCell className="text-xs text-muted-foreground">
                              <p>{formatDateTime(entry.createdAt)}</p>
                              <p className="text-[10px]">By {entry.userName}</p>
                            </TableCell>
                            <TableCell className="text-xs">
                              <div className="flex items-center gap-1.5">
                                <Badge
                                  variant={
                                    entry.entryType === 'utang_charge'
                                      ? 'warning'
                                      : entry.entryType === 'utang_payment'
                                        ? 'success'
                                        : 'secondary'
                                  }
                                  className="text-[10px]"
                                >
                                  {entry.entryType === 'utang_charge'
                                    ? entry.saleId
                                      ? 'Utang Sale'
                                      : 'Manual Utang'
                                    : entry.entryType === 'utang_payment'
                                      ? 'Payment'
                                      : 'Reversal'}
                                </Badge>
                                {entry.receiptNumber && (
                                  <span className="font-mono text-[11px] font-medium">
                                    {entry.receiptNumber}
                                  </span>
                                )}
                              </div>
                              {entry.entryType === 'utang_charge' &&
                                linkedTx &&
                                linkedTx.items.length > 0 && (
                                  <p className="mt-1 text-[11px] text-foreground">
                                    {linkedTx.items
                                      .map((item) => `${item.quantity}x ${item.productNameSnapshot}`)
                                      .join(', ')}
                                  </p>
                                )}
                              {entry.notes && (
                                <p className="mt-0.5 text-[11px] text-muted-foreground">
                                  {entry.notes}
                                </p>
                              )}
                            </TableCell>
                            <TableCell className="text-right font-mono text-[11px] text-muted-foreground">
                              {entry.entryType === 'utang_charge' ? (
                                entry.saleId ? (
                                  <>
                                    <p>Total: {formatCurrency(entry.saleTotalAmount, symbol)}</p>
                                    <p className="text-emerald-700">
                                      Cash Paid: {formatCurrency(entry.cashPaidOnSale, symbol)}
                                    </p>
                                  </>
                                ) : (
                                  <span>Verbal / Manual</span>
                                )
                              ) : entry.paymentMethod ? (
                                <span>{getPaymentMethodLabel(entry.paymentMethod)}</span>
                              ) : (
                                '—'
                              )}
                            </TableCell>
                            <TableCell
                              className={`text-right font-mono text-xs font-semibold ${
                                entry.amount > 0 ? 'text-amber-700' : 'text-emerald-700'
                              }`}
                            >
                              {entry.amount > 0 ? '+' : ''}
                              {formatCurrency(entry.amount, symbol)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs font-semibold">
                              {formatCurrency(entry.balanceAfter, symbol)}
                            </TableCell>
                            <TableCell className="text-right">
                              {linkedTx ? (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  title={`View / print receipt ${linkedTx.receiptNumber}`}
                                  aria-label={`Print receipt ${linkedTx.receiptNumber}`}
                                  onClick={() => setSaleReceiptTx(linkedTx)}
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                </Button>
                              ) : (
                                <span className="text-xs text-muted-foreground">—</span>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </div>
            </TabsContent>

            <TabsContent value="purchases">
              <div className="max-h-72 overflow-y-auto rounded-md border border-border">
                {history.length === 0 ? (
                  <EmptyState title="No purchase history yet" className="border-0 py-8" />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Receipt</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Payment / Split</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Receipt</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {history.map((tx) => (
                        <TableRow key={tx.id}>
                          <TableCell className="font-mono text-xs font-medium">
                            {tx.receiptNumber}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {formatDateTime(tx.createdAt)}
                          </TableCell>
                          <TableCell className="text-xs">
                            <p>{getPaymentMethodLabel(tx.payment.method)}</p>
                            {tx.utangAmount > 0 && (
                              <p className="font-mono text-[10px] text-amber-700">
                                Paid {formatCurrency(tx.cashPaidAmount, symbol)} · Utang{' '}
                                {formatCurrency(tx.utangAmount, symbol)}
                              </p>
                            )}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs font-semibold">
                            {formatCurrency(tx.totalAmount, symbol)}
                          </TableCell>
                          <TableCell>
                            <TransactionStatusBadge status={tx.status} />
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title={`View / print receipt ${tx.receiptNumber}`}
                              aria-label={`Print receipt ${tx.receiptNumber}`}
                              onClick={() => setSaleReceiptTx(tx)}
                            >
                              <Printer className="h-3.5 w-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
            </TabsContent>
          </Tabs>

          <DialogFooter>
            <Button onClick={() => onOpenChange(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CustomerUtangPayModal
        customer={liveCustomer}
        open={payModalOpen}
        onOpenChange={setPayModalOpen}
        symbol={symbol}
        user={user}
        onPaymentRecorded={async () => {
          await loadDetails(liveCustomer.id);
          await onLedgerUpdated();
        }}
      />

      {isAdmin && (
        <CustomerManualUtangModal
          open={manualUtangModalOpen}
          onOpenChange={setManualUtangModalOpen}
          customers={[liveCustomer]}
          initialCustomer={liveCustomer}
          lockCustomer
          symbol={symbol}
          user={user}
          onRecorded={async () => {
            await loadDetails(liveCustomer.id);
            await onLedgerUpdated();
          }}
        />
      )}

      <CustomerLedgerReceiptModal
        open={statementReceiptOpen}
        onOpenChange={setStatementReceiptOpen}
        customer={liveCustomer}
        ledger={ledger}
        transactions={history}
        settings={settings}
        printedBy={user.fullName}
      />

      <PrintReceiptModal
        open={Boolean(saleReceiptTx)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setSaleReceiptTx(null);
        }}
        transaction={saleReceiptTx}
        settings={settings}
        isReprint
      />
    </>
  );
}
