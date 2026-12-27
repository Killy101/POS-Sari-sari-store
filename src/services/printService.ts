import { toast } from 'sonner';
import type { StoreSettings, TransactionDetail } from '@/types/models';
import { buildThermalReceiptHtml } from '@/lib/receiptHtml';
import { useAppStore } from '@/store/useAppStore';

export type ReceiptWidth = '58mm' | '80mm';

export interface PrintReceiptRequest {
  transaction: TransactionDetail;
  width: ReceiptWidth;
  isReprint?: boolean;
  silent?: boolean;
  deviceName?: string;
  settingsOverride?: StoreSettings;
}

export interface PrintResult {
  ok: boolean;
  error?: string;
}

// Builds a synthetic non-persisted sample transaction for thermal printer alignment testing.
export function createTestReceiptTransaction(cashierName = 'POS Test'): TransactionDetail {
  const now = new Date().toISOString();
  const payment = {
    id: 'test_pay_1',
    saleId: 'test_sale_1',
    method: 'cash',
    amountDue: 145,
    amountTendered: 200,
    changeAmount: 55,
    referenceNumber: null,
    paidAt: now,
  };
  return {
    id: 'test_sale_1',
    receiptNumber: 'TEST-PRINT-0001',
    cashierId: 'test_user',
    cashierName,
    customerId: null,
    customerName: 'Walk-in Test',
    subtotal: 150,
    discountAmount: 5,
    discountReason: 'Sample Discount',
    taxAmount: 0,
    totalAmount: 145,
    status: 'completed',
    notes: 'Printer test receipt',
    createdAt: now,
    statusChangedAt: null,
    statusChangeReason: null,
    authorizedByUserId: null,
    authorizedByName: null,
    items: [
      {
        id: 'test_item_1',
        saleId: 'test_sale_1',
        productId: null,
        productNameSnapshot: 'Sample Item A (Piece)',
        skuSnapshot: 'TEST-001',
        barcodeSnapshot: '4800000000001',
        categoryNameSnapshot: 'Test',
        unitPriceSnapshot: 25,
        costPriceSnapshot: 18,
        quantity: 2,
        saleUnit: 'piece',
        priceTier: 'retail',
        piecesPerUnit: 1,
        basePiecesQuantity: 2,
        lineTotal: 50,
        isQuickSale: false,
      },
      {
        id: 'test_item_2',
        saleId: 'test_sale_1',
        productId: null,
        productNameSnapshot: 'Sample Item B (Pack)',
        skuSnapshot: 'TEST-002',
        barcodeSnapshot: '4800000000002',
        categoryNameSnapshot: 'Test',
        unitPriceSnapshot: 100,
        costPriceSnapshot: 80,
        quantity: 1,
        saleUnit: 'pack',
        priceTier: 'wholesale',
        piecesPerUnit: 6,
        basePiecesQuantity: 6,
        lineTotal: 100,
        isQuickSale: false,
      },
    ],
    payment,
    payments: [payment],
    cashPaidAmount: 145,
    utangAmount: 0,
    itemCount: 3,
  };
}

type ReceiptPrintListener = (req: PrintReceiptRequest | null) => void;

const globalPrintState = globalThis as typeof globalThis & {
  __posReceiptPrintListeners?: Set<ReceiptPrintListener>;
  __posActivePrintCleanup?: (() => void) | null;
  __posActivePrintTimer?: number | null;
  __posActivePrintResolve?: ((result: PrintResult) => void) | null;
  __posActiveThermalIframe?: HTMLIFrameElement | null;
};
const listeners =
  globalPrintState.__posReceiptPrintListeners ??
  (globalPrintState.__posReceiptPrintListeners = new Set<ReceiptPrintListener>());

function cancelPendingBrowserPrint(): void {
  if (globalPrintState.__posActivePrintTimer != null) {
    window.clearTimeout(globalPrintState.__posActivePrintTimer);
    globalPrintState.__posActivePrintTimer = null;
  }
  if (globalPrintState.__posActivePrintResolve) {
    const resolvePending = globalPrintState.__posActivePrintResolve;
    globalPrintState.__posActivePrintResolve = null;
    resolvePending({ ok: false, error: 'Print job superseded by a newer request.' });
  }
}

function dispatchPrint(
  cleanup: () => void,
  options?: { silent?: boolean; deviceName?: string }
): Promise<PrintResult> {
  if (typeof window !== 'undefined' && window.posApi?.system.printCurrentWindow) {
    return window.posApi.system
      .printCurrentWindow(options)
      .then((res) => {
        if (!res.ok) {
          toast.error(res.error ? `Print failed: ${res.error}` : 'Unable to print document.');
        }
        return res;
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : 'Unable to print document.';
        toast.error(`Print failed: ${msg}`);
        return { ok: false, error: msg };
      })
      .finally(cleanup);
  }
  if (globalPrintState.__posActivePrintCleanup) {
    window.removeEventListener('afterprint', globalPrintState.__posActivePrintCleanup);
  }
  globalPrintState.__posActivePrintCleanup = cleanup;
  window.addEventListener('afterprint', cleanup, { once: true });
  window.print();
  return Promise.resolve({ ok: true });
}

// Reusable print service using Electron native printing when in desktop mode or browser print fallback.
export const printService = {
  subscribe(listener: ReceiptPrintListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  async printReceipt(request: PrintReceiptRequest): Promise<PrintResult> {
    const resolvedSettings = request.settingsOverride ?? useAppStore.getState().settings;
    const effectiveSilent = request.silent ?? resolvedSettings?.receipt.silentPrint ?? true;

    // In Electron desktop mode, print isolated standalone receipt HTML via a hidden thermal window.
    if (
      typeof window !== 'undefined' &&
      window.posApi?.system.printReceiptHtml &&
      resolvedSettings
    ) {
      const html = buildThermalReceiptHtml({
        transaction: request.transaction,
        settings: resolvedSettings,
        width: request.width,
        isReprint: request.isReprint,
      });
      try {
        const res = await window.posApi.system.printReceiptHtml({
          html,
          width: request.width,
          silent: effectiveSilent,
          deviceName: request.deviceName,
        });
        if (!res.ok) {
          toast.error(res.error ? `Print failed: ${res.error}` : 'Unable to print receipt.');
        }
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to print receipt.';
        toast.error(`Print failed: ${msg}`);
        return { ok: false, error: msg };
      }
    }

    cancelPendingBrowserPrint();
    listeners.forEach((fn) => fn(request));
    document.body.classList.remove('printing-report');
    document.body.classList.add('printing-receipt');

    // Wait for React to commit the receipt portal to document.body before printing.
    return new Promise<PrintResult>((resolve) => {
      globalPrintState.__posActivePrintResolve = resolve;
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          globalPrintState.__posActivePrintTimer = window.setTimeout(() => {
            globalPrintState.__posActivePrintTimer = null;
            const currentResolve = globalPrintState.__posActivePrintResolve;
            globalPrintState.__posActivePrintResolve = null;
            const cleanup = () => {
              document.body.classList.remove('printing-receipt');
              listeners.forEach((fn) => fn(null));
              if (globalPrintState.__posActivePrintCleanup === cleanup) {
                globalPrintState.__posActivePrintCleanup = null;
              }
            };
            void dispatchPrint(cleanup, {
              silent: effectiveSilent,
              deviceName: request.deviceName,
            }).then((res) => currentResolve?.(res));
          }, 60);
        });
      });
    });
  },

  async printThermalHtml(params: {
    html: string;
    width: ReceiptWidth;
    silent?: boolean;
    deviceName?: string;
  }): Promise<PrintResult> {
    const resolvedSettings = useAppStore.getState().settings;
    const effectiveSilent = params.silent ?? resolvedSettings?.receipt.silentPrint ?? true;

    if (typeof window !== 'undefined' && window.posApi?.system.printReceiptHtml) {
      try {
        const res = await window.posApi.system.printReceiptHtml({
          html: params.html,
          width: params.width,
          silent: effectiveSilent,
          deviceName: params.deviceName,
        });
        if (!res.ok) {
          toast.error(res.error ? `Print failed: ${res.error}` : 'Unable to print statement.');
        }
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to print statement.';
        toast.error(`Print failed: ${msg}`);
        return { ok: false, error: msg };
      }
    }

    if (typeof document === 'undefined') return { ok: false, error: 'Document unavailable.' };
    if (globalPrintState.__posActiveThermalIframe) {
      globalPrintState.__posActiveThermalIframe.remove();
      globalPrintState.__posActiveThermalIframe = null;
    }

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    globalPrintState.__posActiveThermalIframe = iframe;

    let cleaned = false;
    let fallbackTimer: number | null = null;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      if (fallbackTimer != null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      if (globalPrintState.__posActiveThermalIframe === iframe) {
        globalPrintState.__posActiveThermalIframe = null;
      }
      iframe.remove();
    };

    const doc = iframe.contentDocument;
    if (!doc || !iframe.contentWindow) {
      cleanup();
      toast.error('Unable to prepare print preview.');
      return { ok: false, error: 'Unable to prepare print preview.' };
    }
    doc.open();
    doc.write(params.html);
    doc.close();
    iframe.contentWindow.focus();
    iframe.contentWindow.onafterprint = cleanup;
    // Keep the iframe mounted until afterprint fires or a generous safety timeout expires.
    fallbackTimer = window.setTimeout(cleanup, 60000);
    window.setTimeout(() => {
      try {
        iframe.contentWindow?.print();
      } catch {
        cleanup();
      }
    }, 80);
    return { ok: true };
  },

  printReport(): void {
    cancelPendingBrowserPrint();
    document.body.classList.remove('printing-receipt');
    document.body.classList.add('printing-report');

    window.requestAnimationFrame(() => {
      globalPrintState.__posActivePrintTimer = window.setTimeout(() => {
        globalPrintState.__posActivePrintTimer = null;
        const cleanup = () => {
          document.body.classList.remove('printing-report');
          if (globalPrintState.__posActivePrintCleanup === cleanup) {
            globalPrintState.__posActivePrintCleanup = null;
          }
        };
        void dispatchPrint(cleanup);
      }, 60);
    });
  },
};
