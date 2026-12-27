import { useMemo } from 'react';
import { Printer, ReceiptText } from 'lucide-react';
import type {
  CustomerLedgerEntry,
  CustomerWithStats,
  StoreSettings,
  TransactionDetail,
} from '@/types/models';
import { buildCustomerLedgerReceiptHtml } from '@/lib/receiptHtml';
import { printService } from '@/services/printService';
import { formatCurrency, formatDateTime, getPaymentMethodLabel } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface CustomerLedgerReceiptModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customer: CustomerWithStats | null;
  ledger: CustomerLedgerEntry[];
  transactions: TransactionDetail[];
  settings: StoreSettings | null;
  printedBy: string;
}

// Previews and prints an itemized thermal Utang Ledger Statement so customers can verify every charge and payment.
export function CustomerLedgerReceiptModal({
  open,
  onOpenChange,
  customer,
  ledger,
  transactions,
  settings,
  printedBy,
}: CustomerLedgerReceiptModalProps) {
  const txById = useMemo(() => {
    const map = new Map<string, TransactionDetail>();
    for (const tx of transactions) {
      map.set(tx.id, tx);
    }
    return map;
  }, [transactions]);

  if (!customer || !settings) return null;

  const symbol = settings.general.currencySymbol;
  const width = settings.receipt.receiptWidth ?? '58mm';

  const handlePrint = () => {
    const html = buildCustomerLedgerReceiptHtml({
      customer,
      ledger,
      transactions,
      settings,
      width,
      printedBy,
    });
    printService.printThermalHtml({
      html,
      width,
      silent: settings.receipt.silentPrint ?? true,
      deviceName: settings.receipt.printerName || undefined,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ReceiptText className="h-4 w-4 text-primary" />
            Utang Ledger Statement Receipt
          </DialogTitle>
          <DialogDescription>
            Itemized utang charges, payments, and remaining balance for {customer.name}.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[58vh] overflow-y-auto rounded-md bg-slate-100/80 p-4">
          <div
            className="mx-auto rounded border border-border bg-white p-3.5 font-mono text-[11px] leading-relaxed text-black shadow-sm"
            style={{ maxWidth: width === '58mm' ? '260px' : '340px' }}
          >
            <div className="text-center">
              <p className="text-xs font-bold uppercase tracking-wide">
                {settings.general.storeName}
              </p>
              {settings.general.storeAddress && (
                <p className="text-[10px]">{settings.general.storeAddress}</p>
              )}
              {settings.general.storePhone && (
                <p className="text-[10px]">Tel: {settings.general.storePhone}</p>
              )}
              <span className="mt-1 inline-block border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase">
                Utang Ledger Statement
              </span>
            </div>

            <div className="my-2 border-t border-dashed border-black" />

            <div className="space-y-0.5 text-[10px]">
              <div className="flex justify-between gap-2">
                <span>Customer:</span>
                <span className="font-bold">{customer.name}</span>
              </div>
              {customer.phone && (
                <div className="flex justify-between gap-2">
                  <span>Phone:</span>
                  <span>{customer.phone}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span>Staff:</span>
                <span>{printedBy}</span>
              </div>
            </div>

            <div className="my-2 border-t border-dashed border-black" />

            <div className="space-y-0.5 text-[10px]">
              <div className="flex justify-between gap-2">
                <span>Total Utang Charged</span>
                <span>{formatCurrency(customer.totalUtangCharged, symbol)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Total Paid</span>
                <span>{formatCurrency(customer.totalUtangPaid, symbol)}</span>
              </div>
              <div className="mt-1 flex justify-between gap-2 border-t border-black pt-1 text-xs font-bold">
                <span>BALANCE DUE</span>
                <span>{formatCurrency(customer.utangBalance, symbol)}</span>
              </div>
            </div>

            <div className="my-2 border-t border-dashed border-black" />

            <p className="mb-1 text-[10px] font-bold uppercase">
              Ledger Breakdown ({ledger.length})
            </p>

            {ledger.length === 0 ? (
              <p className="py-2 text-center text-[10px] text-slate-600">
                No utang ledger entries recorded.
              </p>
            ) : (
              <div className="divide-y divide-dotted divide-black">
                {ledger.map((entry) => {
                  const linkedTx = entry.saleId ? txById.get(entry.saleId) : undefined;
                  const typeLabel =
                    entry.entryType === 'utang_charge'
                      ? entry.saleId
                        ? 'UTANG SALE'
                        : 'MANUAL UTANG'
                      : entry.entryType === 'utang_payment'
                        ? 'PAYMENT'
                        : 'REVERSAL';

                  return (
                    <div key={entry.id} className="space-y-0.5 py-1.5 text-[10px]">
                      <div className="flex justify-between gap-2 font-bold">
                        <span>
                          {typeLabel}
                          {entry.receiptNumber ? ` (${entry.receiptNumber})` : ''}
                        </span>
                        <span>
                          {entry.amount > 0 ? '+' : ''}
                          {formatCurrency(entry.amount, symbol)}
                        </span>
                      </div>
                      <p className="text-[9px] text-slate-700">{formatDateTime(entry.createdAt)}</p>

                      {entry.entryType === 'utang_charge' && linkedTx && linkedTx.items.length > 0 && (
                        <div className="pl-2 text-[10px]">
                          {linkedTx.items.map((item) => (
                            <div key={item.id} className="flex justify-between gap-2">
                              <span className="truncate">
                                - {item.quantity} {item.saleUnit === 'pack' ? 'pack' : 'pc'}{' '}
                                {item.productNameSnapshot}
                              </span>
                              <span className="shrink-0">
                                {formatCurrency(item.lineTotal, symbol)}
                              </span>
                            </div>
                          ))}
                          {entry.cashPaidOnSale > 0 && (
                            <div className="flex justify-between gap-2 text-slate-700">
                              <span>Cash Paid on Sale</span>
                              <span>{formatCurrency(entry.cashPaidOnSale, symbol)}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {entry.entryType === 'utang_payment' && entry.paymentMethod && (
                        <p className="text-[10px] text-slate-700">
                          Method: {getPaymentMethodLabel(entry.paymentMethod)}
                          {entry.referenceNumber ? ` · Ref: ${entry.referenceNumber}` : ''}
                        </p>
                      )}

                      {entry.notes && !(entry.entryType === 'utang_charge' && linkedTx) && (
                        <p className="text-[10px] text-slate-700">{entry.notes}</p>
                      )}

                      <div className="flex justify-between gap-2">
                        <span>Balance After</span>
                        <span className="font-bold">
                          {formatCurrency(entry.balanceAfter, symbol)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {settings.receipt.footerMessage && (
              <>
                <div className="my-2 border-t border-dashed border-black" />
                <p className="text-center text-[10px]">{settings.receipt.footerMessage}</p>
              </>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button type="button" onClick={handlePrint}>
            <Printer className="h-4 w-4" />
            Print Receipt
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
