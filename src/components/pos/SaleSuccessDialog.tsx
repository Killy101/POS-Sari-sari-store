import { useState } from 'react';
import { Check, CheckCircle2, ChevronRight, Printer, X } from 'lucide-react';
import { toast } from 'sonner';
import type { StoreSettings, TransactionDetail } from '@/types/models';
import { printService } from '@/services/printService';
import { Button } from '@/components/ui/button';
import { ReceiptView } from '@/components/receipt/ReceiptView';

export interface ReceiptPanelProps {
  transaction: TransactionDetail;
  settings: StoreSettings;
  onClose: () => void;
}

// Renders step 2 (Receipt Preview) modal card inside the Checkout-to-Receipt pipeline.
export function ReceiptPanel({ transaction, settings, onClose }: ReceiptPanelProps) {
  const width = settings.receipt.receiptWidth ?? '58mm';
  const [isPrinting, setIsPrinting] = useState(false);

  const handleGenerateReceipt = async () => {
    if (isPrinting) return;
    setIsPrinting(true);
    try {
      const res = await printService.printReceipt({
        transaction,
        width,
        silent: settings.receipt.silentPrint ?? true,
        deviceName: settings.receipt.printerName || undefined,
      });
      if (res.ok) {
        toast.success(`Printing receipt ${transaction.receiptNumber}...`);
      }
    } finally {
      setIsPrinting(false);
    }
  };

  return (
    <div className="relative flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-lg border border-border bg-card shadow-xl">
      <div className="border-b border-border bg-emerald-50/70 px-6 py-3">
        <div className="flex items-center justify-between pr-7">
          <div className="flex items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-white">
                <Check className="h-3 w-3" />
              </span>
              Checkout
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-emerald-600" />
            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
                2
              </span>
              Receipt
            </span>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close receipt preview"
          onClick={onClose}
          className="absolute right-4 top-3 rounded-sm p-1 opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-4 overflow-y-auto p-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold leading-none tracking-tight">
              Sale Completed — Receipt Preview
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Receipt{' '}
              <span className="font-mono font-semibold text-foreground">
                {transaction.receiptNumber}
              </span>{' '}
              has been saved.
            </p>
          </div>
        </div>

        <div className="max-h-[54dvh] overflow-auto rounded-md bg-slate-100/80 p-3 sm:p-4">
          <ReceiptView transaction={transaction} settings={settings} width={width} />
        </div>

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-between">
          <Button type="button" variant="outline" onClick={onClose}>
            Close &amp; New Sale
          </Button>
          <Button
            type="button"
            onClick={handleGenerateReceipt}
            disabled={isPrinting}
            className="gap-1.5"
          >
            <Printer className="h-4 w-4" />
            {isPrinting ? 'Printing...' : 'Generate Receipt'}
          </Button>
        </div>
      </div>
    </div>
  );
}
