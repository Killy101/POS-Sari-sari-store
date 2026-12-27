import { useEffect, useState } from 'react';
import { Printer, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import type { StoreSettings } from '@/types/models';
import type { PrinterDeviceInfo } from '@/types/electron';
import { createTestReceiptTransaction, printService } from '@/services/printService';
import { useAuthStore } from '@/store/useAuthStore';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';

interface ReceiptSettingsTabProps {
  draft: StoreSettings;
  onChange: (next: StoreSettings) => void;
}

export function ReceiptSettingsTab({ draft, onChange }: ReceiptSettingsTabProps) {
  const user = useAuthStore((s) => s.user);
  const [printers, setPrinters] = useState<PrinterDeviceInfo[]>([]);
  const [loadingPrinters, setLoadingPrinters] = useState(false);

  const refreshPrinters = async () => {
    if (!window.posApi?.system.listPrinters) return;
    setLoadingPrinters(true);
    try {
      const list = await window.posApi.system.listPrinters();
      setPrinters(list);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to list installed printers.');
    } finally {
      setLoadingPrinters(false);
    }
  };

  useEffect(() => {
    void refreshPrinters();
  }, []);

  const handlePrintTestReceipt = async () => {
    const sampleTx = createTestReceiptTransaction(user?.fullName ?? 'POS Test');
    const res = await printService.printReceipt({
      transaction: sampleTx,
      width: draft.receipt.receiptWidth,
      silent: draft.receipt.silentPrint ?? true,
      deviceName: draft.receipt.printerName || undefined,
      settingsOverride: draft,
    });
    if (res.ok) {
      toast.success(`Printing ${draft.receipt.receiptWidth} test receipt...`);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Thermal Receipt & Printer Settings</CardTitle>
        <CardDescription>
          Customize 58mm and 80mm receipt fields, messages, and silent desktop thermal printing.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="rc-header">Receipt Header Tagline</Label>
            <Input
              id="rc-header"
              value={draft.receipt.headerMessage}
              onChange={(e) =>
                onChange({
                  ...draft,
                  receipt: { ...draft.receipt, headerMessage: e.target.value },
                })
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label>Default Thermal Paper Width</Label>
            <Select
              value={draft.receipt.receiptWidth}
              onValueChange={(v) =>
                onChange({
                  ...draft,
                  receipt: { ...draft.receipt, receiptWidth: v as '58mm' | '80mm' },
                })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="58mm">58mm Thermal Paper</SelectItem>
                <SelectItem value="80mm">80mm Thermal Paper</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="rc-footer">Receipt Footer Message</Label>
            <Textarea
              id="rc-footer"
              value={draft.receipt.footerMessage}
              onChange={(e) =>
                onChange({
                  ...draft,
                  receipt: { ...draft.receipt, footerMessage: e.target.value },
                })
              }
            />
          </div>
        </div>

        <div className="rounded-md border border-border bg-slate-50 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Printer className="h-4 w-4 text-primary" />
              <div>
                <p className="text-xs font-semibold">Silent Desktop Receipt Printing</p>
                <p className="text-[11px] text-muted-foreground">
                  Print directly to the selected thermal printer without opening the OS print dialog.
                </p>
              </div>
            </div>
            <Switch
              checked={Boolean(draft.receipt.silentPrint)}
              onCheckedChange={(checked) =>
                onChange({
                  ...draft,
                  receipt: { ...draft.receipt, silentPrint: checked },
                })
              }
            />
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1 space-y-1">
              <Label className="text-xs">Target Desktop Printer</Label>
              <Select
                value={draft.receipt.printerName || '__system_default__'}
                onValueChange={(v) =>
                  onChange({
                    ...draft,
                    receipt: {
                      ...draft.receipt,
                      printerName: v === '__system_default__' ? '' : v,
                    },
                  })
                }
              >
                <SelectTrigger className="bg-white text-xs">
                  <SelectValue placeholder="System Default Printer" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__system_default__">System Default Printer</SelectItem>
                  {draft.receipt.printerName &&
                    !printers.some((p) => p.name === draft.receipt.printerName) && (
                      <SelectItem value={draft.receipt.printerName}>
                        {draft.receipt.printerName} (Offline)
                      </SelectItem>
                    )}
                  {printers.map((p) => (
                    <SelectItem key={p.name} value={p.name}>
                      {p.displayName} {p.isDefault ? '(Default)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {window.posApi && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loadingPrinters}
                onClick={() => void refreshPrinters()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {loadingPrinters ? 'Scanning...' : 'Refresh Printers'}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={handlePrintTestReceipt}
              className="gap-1.5"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Test Receipt ({draft.receipt.receiptWidth})
            </Button>
          </div>
          {!window.posApi && (
            <p className="text-[11px] text-muted-foreground">
              Browser mode tip: in the print popup, choose your USB thermal printer, set Margins to
              None, Scale to 100%, and uncheck Headers &amp; footers.
            </p>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {[
            { key: 'showCashierName', label: 'Show Cashier Name' },
            { key: 'showCustomerInfo', label: 'Show Customer Information' },
            { key: 'showTaxDetails', label: 'Show Tax Details' },
            { key: 'showDiscounts', label: 'Show Discount Breakdown' },
          ].map((item) => {
            const k = item.key as keyof typeof draft.receipt;
            return (
              <div
                key={item.key}
                className="flex items-center justify-between rounded-md border border-border bg-slate-50 px-3.5 py-2.5"
              >
                <span className="text-xs font-medium">{item.label}</span>
                <Switch
                  checked={Boolean(draft.receipt[k])}
                  onCheckedChange={(checked) =>
                    onChange({
                      ...draft,
                      receipt: { ...draft.receipt, [k]: checked },
                    })
                  }
                />
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
