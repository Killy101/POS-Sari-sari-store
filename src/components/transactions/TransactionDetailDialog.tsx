import { Printer, RotateCcw, Ban } from 'lucide-react';
import type { StoreSettings, TransactionDetail } from '@/types/models';
import { formatCurrency, formatDateTime, getPaymentMethodLabel } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TransactionStatusBadge } from '@/components/ui/status-badge';
import { Separator } from '@/components/ui/separator';

interface TransactionDetailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transaction: TransactionDetail | null;
  settings: StoreSettings | null;
  onReprint: (tx: TransactionDetail) => void;
  onRequestAction: (tx: TransactionDetail, action: 'void' | 'refund') => void;
}

export function TransactionDetailDialog({
  open,
  onOpenChange,
  transaction,
  settings,
  onReprint,
  onRequestAction,
}: TransactionDetailDialogProps) {
  if (!transaction) return null;
  const symbol = settings?.general.currencySymbol ?? '₱';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="font-mono">{transaction.receiptNumber}</DialogTitle>
            <TransactionStatusBadge status={transaction.status} />
          </div>
          <DialogDescription>
            Recorded {formatDateTime(transaction.createdAt)} · Historical item names and unit prices preserved.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 rounded-md border border-border bg-slate-50 p-3.5 text-xs sm:grid-cols-3">
          <div>
            <p className="text-muted-foreground">Cashier</p>
            <p className="mt-0.5 font-medium text-foreground">{transaction.cashierName}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Customer</p>
            <p className="mt-0.5 font-medium text-foreground">
              {transaction.customerName ?? 'Walk-in Customer'}
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">Payment Method</p>
            <p className="mt-0.5 font-medium text-foreground">
              {getPaymentMethodLabel(transaction.payment.method)}
              {transaction.payment.referenceNumber ? ` (${transaction.payment.referenceNumber})` : ''}
            </p>
          </div>
        </div>

        <div className="rounded-md border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item (Historical Snapshot)</TableHead>
                <TableHead className="text-right">Unit Price</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Subtotal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {transaction.items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-medium">{item.productNameSnapshot}</span>
                      {item.isQuickSale && (
                        <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                          Quick Sale
                        </Badge>
                      )}
                      {!item.isQuickSale && item.saleUnit === 'pack' && (
                        <Badge variant="secondary" className="px-1.5 py-0 text-[10px] capitalize">
                          Pack · {item.priceTier}
                        </Badge>
                      )}
                    </div>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      {item.skuSnapshot ?? 'No catalog SKU'}
                      {item.saleUnit === 'pack' ? ` · ${item.piecesPerUnit} pcs/pack` : ''}
                    </p>
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {formatCurrency(item.unitPriceSnapshot, symbol)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {item.saleUnit === 'pack'
                      ? `${item.quantity} pk (${item.basePiecesQuantity} pcs)`
                      : `${item.quantity} pc`}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs font-semibold">
                    {formatCurrency(item.lineTotal, symbol)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <div className="ml-auto w-full max-w-xs space-y-1 text-xs">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Subtotal</span>
            <span className="font-mono">{formatCurrency(transaction.subtotal, symbol)}</span>
          </div>
          {transaction.discountAmount > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span>Discount ({transaction.discountReason ?? 'POS'})</span>
              <span className="font-mono">-{formatCurrency(transaction.discountAmount, symbol)}</span>
            </div>
          )}
          {transaction.taxAmount > 0 && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">Tax</span>
              <span className="font-mono">{formatCurrency(transaction.taxAmount, symbol)}</span>
            </div>
          )}
          <Separator className="my-1.5" />
          <div className="flex justify-between text-sm font-bold">
            <span>Total</span>
            <span className="font-mono">{formatCurrency(transaction.totalAmount, symbol)}</span>
          </div>
          {transaction.payments && transaction.payments.length > 1 && (
            <div className="space-y-0.5 rounded bg-slate-50 p-2 text-[11px]">
              {transaction.payments.map((leg) => (
                <div key={leg.id} className="flex justify-between">
                  <span className="text-muted-foreground">{getPaymentMethodLabel(leg.method)}</span>
                  <span className="font-mono font-medium">{formatCurrency(leg.amountDue, symbol)}</span>
                </div>
              ))}
            </div>
          )}
          {transaction.utangAmount > 0 && (
            <div className="flex justify-between font-medium text-amber-800">
              <span>Paid / Utang Split</span>
              <span className="font-mono">
                {formatCurrency(transaction.cashPaidAmount, symbol)} /{' '}
                {formatCurrency(transaction.utangAmount, symbol)}
              </span>
            </div>
          )}
          <div className="flex justify-between text-muted-foreground">
            <span>Tendered / Change</span>
            <span className="font-mono">
              {formatCurrency(transaction.payment.amountTendered, symbol)} /{' '}
              {formatCurrency(transaction.payment.changeAmount, symbol)}
            </span>
          </div>
        </div>

        {transaction.status !== 'completed' && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
            <p className="font-semibold uppercase">Transaction {transaction.status}</p>
            <p className="mt-0.5">Reason: {transaction.statusChangeReason ?? 'Not specified'}</p>
            <p className="mt-0.5 text-[11px]">
              Authorized by {transaction.authorizedByName ?? 'Admin'} on{' '}
              {formatDateTime(transaction.statusChangedAt)}
            </p>
          </div>
        )}

        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          <div className="flex gap-2">
            {transaction.status === 'completed' && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="text-red-700 hover:text-red-800"
                  onClick={() => onRequestAction(transaction, 'void')}
                >
                  <Ban className="h-3.5 w-3.5" />
                  Void Sale
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="text-amber-800 hover:text-amber-900"
                  onClick={() => onRequestAction(transaction, 'refund')}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Refund Sale
                </Button>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => onReprint(transaction)}>
              <Printer className="h-4 w-4" />
              Reprint Receipt
            </Button>
            <Button type="button" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
