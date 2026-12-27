import { useState } from 'react';
import { Printer, Info } from 'lucide-react';
import type { StoreSettings, TransactionDetail } from '@/types/models';
import { printService } from '@/services/printService';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ReceiptView } from './ReceiptView';

interface PrintReceiptModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transaction: TransactionDetail | null;
  settings: StoreSettings | null;
  isReprint?: boolean;
}

export function PrintReceiptModal({
  open,
  onOpenChange,
  transaction,
  settings,
  isReprint = false,
}: PrintReceiptModalProps) {
  const [isPrinting, setIsPrinting] = useState(false);

  if (!transaction || !settings) return null;

  const width = settings.receipt.receiptWidth ?? '58mm';

  const handlePrint = async () => {
    if (isPrinting) return;
    setIsPrinting(true);
    try {
      await printService.printReceipt({
        transaction,
        width,
        isReprint,
        silent: settings.receipt.silentPrint ?? true,
        deviceName: settings.receipt.printerName || undefined,
      });
    } finally {
      setIsPrinting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isReprint ? 'Reprint Receipt' : 'Receipt Preview'}</DialogTitle>
          <DialogDescription>
            {transaction.receiptNumber} — review thermal receipt and print.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[58dvh] overflow-auto rounded-md bg-slate-100/80 p-3 sm:p-4">
          <ReceiptView
            transaction={transaction}
            settings={settings}
            width={width}
            isReprint={isReprint}
          />
        </div>

        <div className="flex items-start gap-2 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] text-sky-900">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {window.posApi
              ? settings.receipt.silentPrint
                ? `Silent desktop printing enabled (${settings.receipt.printerName || 'System default printer'}).`
                : 'Desktop print dialog active. Enable Silent Print in Receipt Settings for one-click thermal output.'
              : 'Browser print preview active. Launch desktop mode for direct printer selection and silent thermal printing.'}
          </span>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button onClick={() => void handlePrint()} disabled={isPrinting}>
            <Printer className="h-4 w-4" />
            {isPrinting ? 'Printing...' : isReprint ? 'Reprint Receipt' : 'Print Receipt'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
