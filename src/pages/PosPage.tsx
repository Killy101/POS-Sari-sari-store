import { useCallback, useEffect, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AlertCircle, CheckCircle2, Loader2, ScanBarcode, ShoppingCart, X, Zap } from 'lucide-react';
import { toast } from 'sonner';
import type {
  PackagingType,
  ProductWithInventory,
  SalePriceTier,
  TransactionDetail,
} from '@/types/models';
import { repositories } from '@/data/repositories';
import { lookupScannedCode } from '@/services/scannerService';
import { useAuthStore } from '@/store/useAuthStore';
import { useAppStore } from '@/store/useAppStore';
import { calculateCartTotals, usePosStore } from '@/store/usePosStore';
import { validateAndClampDiscount } from '@/lib/checkoutRules';
import { analyzeBarcodeInput } from '@/lib/barcode';
import { resolveProductSaleSpec } from '@/lib/posCart';
import { usePosCatalog } from '@/hooks/usePosCatalog';
import { usePosShortcuts } from '@/hooks/usePosShortcuts';
import { hasOpenDialog } from '@/lib/shortcuts';
import { cn, formatCurrency, roundCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { UnknownBarcodeDialog } from '@/components/pos/UnknownBarcodeDialog';
import { CheckoutPipelineDialog } from '@/components/pos/CheckoutPipelineDialog';
import type { CheckoutPayload } from '@/components/pos/CheckoutDialog';
import { PosProductGrid } from '@/components/pos/PosProductGrid';
import { PosCartPanel } from '@/components/pos/PosCartPanel';

interface ScanFeedback {
  type: 'success' | 'warning' | 'error';
  message: string;
}

export function PosPage() {
  const user = useAuthStore((s) => s.user);
  const settings = useAppStore((s) => s.settings);
  const dataVersion = useAppStore((s) => s.dataVersion);
  const bumpDataVersion = useAppStore((s) => s.bumpDataVersion);
  const items = usePosStore((s) => s.items);
  const parkedCarts = usePosStore((s) => s.parkedCarts);
  const selectedCustomer = usePosStore((s) => s.selectedCustomer);
  const discountType = usePosStore((s) => s.discountType);
  const discountValue = usePosStore((s) => s.discountValue);
  const discountReason = usePosStore((s) => s.discountReason);
  const addRegisteredProduct = usePosStore((s) => s.addRegisteredProduct);
  const addQuickSaleItem = usePosStore((s) => s.addQuickSaleItem);
  const updateQuantity = usePosStore((s) => s.updateQuantity);
  const changeLineUnit = usePosStore((s) => s.changeLineUnit);
  const removeItem = usePosStore((s) => s.removeItem);
  const setCustomer = usePosStore((s) => s.setCustomer);
  const setDiscount = usePosStore((s) => s.setDiscount);
  const clearDiscount = usePosStore((s) => s.clearDiscount);
  const clearCart = usePosStore((s) => s.clearCart);
  const holdCurrentCart = usePosStore((s) => s.holdCurrentCart);
  const resumeParkedCart = usePosStore((s) => s.resumeParkedCart);
  const removeParkedCart = usePosStore((s) => s.removeParkedCart);
  const syncWithCatalog = usePosStore((s) => s.syncWithCatalog);

  const symbol = settings?.general.currencySymbol ?? '₱';
  const preventNegative = settings?.pos.preventNegativeInventory ?? true;
  const taxRate = settings?.general.taxRatePercent ?? 0;

  const handleCatalogSynced = useCallback(
    (liveProducts: ProductWithInventory[]) => {
      const res = syncWithCatalog(liveProducts, preventNegative);
      if (res.warnings.length > 0) {
        const suffix = res.warnings.length > 1 ? ` (+${res.warnings.length - 1} more)` : '';
        toast.warning(`${res.warnings[0]}${suffix}`);
      }
    },
    [syncWithCatalog, preventNegative]
  );

  const catalog = usePosCatalog({
    dataVersion,
    selectedCustomer,
    onSyncCustomer: setCustomer,
    onProductsLoaded: handleCatalogSynced,
  });

  const [scannerValue, setScannerValue] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<ScanFeedback | null>(null);
  const scannerRef = useRef<HTMLInputElement>(null);
  const scanQueueRef = useRef<string[]>([]);
  const scanBusyRef = useRef(false);

  const [unknownCode, setUnknownCode] = useState<string | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showCheckoutPipeline, setShowCheckoutPipeline] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [completedTx, setCompletedTx] = useState<TransactionDetail | null>(null);
  const checkoutInFlightRef = useRef(false);

  const canApplyDiscount = user?.role === 'admin' && Boolean(settings?.pos.allowDiscounts);

  // Clear any leftover cart discount when a non-admin user is signed in.
  useEffect(() => {
    if (user && user.role !== 'admin' && discountValue > 0) {
      clearDiscount();
    }
  }, [user, discountValue, clearDiscount]);

  const anyModalOpen =
    Boolean(unknownCode) || showClearConfirm || showCheckoutPipeline || mobileCartOpen;

  // Maintain automatic focus on the inline HID scanner input on desktop pointer devices.
  useEffect(() => {
    const isTouchPointer =
      typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
    if (!anyModalOpen && !hasOpenDialog() && !isTouchPointer) {
      const id = window.setTimeout(() => scannerRef.current?.focus(), 60);
      return () => window.clearTimeout(id);
    }
  }, [anyModalOpen]);

  const openCheckoutPipeline = useCallback(() => {
    if (items.length === 0) {
      toast.warning('Cart is empty. Add products before proceeding to checkout.');
      return;
    }
    setMobileCartOpen(false);
    setCompletedTx(null);
    setShowCheckoutPipeline(true);
  }, [items.length]);

  usePosShortcuts({
    disabled: anyModalOpen,
    onOpenCheckout: openCheckoutPipeline,
  });

  const handleAddProduct = useCallback(
    (
      product: ProductWithInventory,
      options?: { saleUnit?: PackagingType; priceTier?: SalePriceTier }
    ) => {
      const res = addRegisteredProduct(product, preventNegative, options);
      if (!res.ok) {
        setScanFeedback({ type: 'error', message: res.message ?? 'Unable to add item.' });
        toast.error(res.message);
        return false;
      }
      const spec = resolveProductSaleSpec(product, options);
      const label =
        spec.saleUnit === 'pack'
          ? `${product.name} (Pack · ${spec.priceTier === 'retail' ? 'Retail' : 'Wholesale'})`
          : product.name;
      setScanFeedback({
        type: 'success',
        message: `Added ${label} (${formatCurrency(spec.unitPrice, symbol)})`,
      });
      return true;
    },
    [addRegisteredProduct, preventNegative, symbol]
  );

  const processSingleScan = useCallback(
    async (rawCode: string): Promise<'continue' | 'pause'> => {
      const trimmed = rawCode.trim();
      if (!trimmed) return 'continue';

      const analysis = analyzeBarcodeInput(trimmed);
      let codeToLookup = trimmed;
      if (analysis.status === 'duplicate_scan') {
        codeToLookup = analysis.code;
        const msg = `Duplicate scan detected ("${analysis.code}" scanned twice). Kept single code.`;
        setScanFeedback({ type: 'warning', message: msg });
        toast.warning(msg);
      } else if (analysis.status === 'concatenated_scan') {
        const msg =
          analysis.message ??
          'Multiple barcodes detected in one scan. Please clear and scan one item.';
        setScanFeedback({ type: 'error', message: msg });
        toast.error(msg);
        return 'continue';
      }

      try {
        const result = await lookupScannedCode(codeToLookup);
        if (result.status === 'invalid') {
          setScanFeedback({ type: 'error', message: result.message });
          toast.error(result.message);
          return 'continue';
        }
        if (result.status === 'inactive') {
          setScanFeedback({ type: 'warning', message: result.message });
          toast.warning(result.message);
          return 'continue';
        }
        if (result.status === 'not_found') {
          setScanFeedback({ type: 'warning', message: result.message });
          setUnknownCode(result.parsed.code);
          return 'pause';
        }
        if (result.product) {
          handleAddProduct(result.product);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Barcode lookup failed.';
        setScanFeedback({ type: 'error', message: msg });
        toast.error(msg);
      }
      return 'continue';
    },
    [handleAddProduct]
  );

  // Processes queued HID barcode scans sequentially without blurring the input.
  const processScanInput = useCallback(
    async (rawCode: string) => {
      const trimmed = rawCode.trim();
      setScannerValue('');
      if (!trimmed) return;

      scanQueueRef.current.push(trimmed);
      if (scanBusyRef.current) return;

      scanBusyRef.current = true;
      setIsScanning(true);
      try {
        while (scanQueueRef.current.length > 0) {
          const nextCode = scanQueueRef.current.shift()!;
          const outcome = await processSingleScan(nextCode);
          if (outcome === 'pause') {
            scanQueueRef.current = [];
            break;
          }
        }
      } finally {
        scanBusyRef.current = false;
        setIsScanning(false);
        const isTouchPointer =
          typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
        if (!hasOpenDialog() && !isTouchPointer) {
          scannerRef.current?.focus();
        }
      }
    },
    [processSingleScan]
  );

  const totals = calculateCartTotals(items, discountType, discountValue, taxRate);

  const handleApplyDiscount = (
    type: 'fixed' | 'percent',
    num: number,
    reason: string,
    silent = false
  ): boolean => {
    if (!user || user.role !== 'admin') {
      if (!silent) toast.error('Only admins can apply POS discounts.');
      return false;
    }

    const requestedAmount =
      type === 'percent'
        ? roundCurrency(totals.subtotal * (Math.min(100, Math.max(0, num)) / 100))
        : roundCurrency(Math.max(0, num));

    if (settings) {
      try {
        validateAndClampDiscount(totals.subtotal, requestedAmount, user, settings, reason);
      } catch (err) {
        if (!silent) {
          toast.error(err instanceof Error ? err.message : 'Unable to apply discount.');
        }
        return false;
      }
    }

    setDiscount(type, num, reason);
    if (!silent) toast.success('Discount applied.');
    return true;
  };

  const handleCompleteSale = async (payload: CheckoutPayload) => {
    if (!user || checkoutInFlightRef.current) return;
    checkoutInFlightRef.current = true;
    setIsCheckingOut(true);
    try {
      const tx = await repositories.transactions.createSale(
        {
          items: items.map((i) => ({
            productId: i.productId,
            name: i.name,
            sku: i.sku,
            barcode: i.barcode,
            categoryName: i.categoryName,
            unitPrice: i.unitPrice,
            costPrice: i.costPrice,
            quantity: i.quantity,
            saleUnit: i.saleUnit,
            priceTier: i.priceTier,
            piecesPerUnit: i.piecesPerUnit,
            isQuickSale: i.isQuickSale,
          })),
          customerId: selectedCustomer?.id ?? null,
          discountAmount: totals.discountAmount,
          discountReason: discountReason || null,
          paymentMethod: payload.paymentMethod,
          amountTendered: payload.amountTendered,
          paymentReference: payload.paymentReference,
          payments: payload.payments,
        },
        user
      );

      clearCart();
      setCompletedTx(tx);
      setScanFeedback({ type: 'success', message: `Sale ${tx.receiptNumber} completed.` });
      bumpDataVersion();
      toast.success(`Sale ${tx.receiptNumber} saved! Receipt preview ready.`);
    } finally {
      checkoutInFlightRef.current = false;
      setIsCheckingOut(false);
    }
  };

  if (!user) return null;

  const cartPanelProps = {
    items,
    parkedCarts,
    customers: catalog.customers,
    selectedCustomer,
    totals,
    taxRate,
    symbol,
    onSelectCustomer: setCustomer,
    onUpdateQuantity: (lineId: string, qty: number): boolean => {
      const res = updateQuantity(lineId, qty, preventNegative);
      if (!res.ok) toast.error(res.message);
      return res.ok;
    },
    onChangeLineUnit: (lineId: string, saleUnit: PackagingType, priceTier: SalePriceTier) => {
      const res = changeLineUnit(lineId, saleUnit, priceTier, preventNegative);
      if (!res.ok) toast.error(res.message);
    },
    onRemoveItem: removeItem,
    onRequestClearCart: () => setShowClearConfirm(true),
    onHoldCart: (label?: string) => {
      const res = holdCurrentCart(label);
      if (res.ok) toast.info('Cart saved to On Hold. Resume it anytime from On Hold.');
    },
    onResumeCart: (id: string) => {
      resumeParkedCart(id);
      if (!catalog.isLoading && !catalog.loadError) {
        const syncRes = syncWithCatalog(catalog.products, preventNegative);
        const resumedCustomer = usePosStore.getState().selectedCustomer;
        if (resumedCustomer) {
          const liveCust = catalog.customers.find((c) => c.id === resumedCustomer.id) ?? null;
          setCustomer(liveCust);
        }
        if (syncRes.warnings.length > 0) {
          const suffix =
            syncRes.warnings.length > 1 ? ` (+${syncRes.warnings.length - 1} more)` : '';
          toast.warning(`${syncRes.warnings[0]}${suffix}`);
          return;
        }
      }
      toast.success('Resumed parked cart.');
    },
    onRemoveParkedCart: (id: string) => {
      removeParkedCart(id);
      toast.info('Removed parked cart.');
    },
    onProceedCheckout: openCheckoutPipeline,
  };

  return (
    <div className="flex flex-col gap-4 pb-24 lg:grid lg:h-[calc(100dvh-3rem)] lg:min-h-[600px] lg:grid-cols-12 lg:pb-0">
      <div className="flex min-h-0 flex-col gap-3 lg:col-span-7 xl:col-span-8">
        <Card className="p-3.5">
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ScanBarcode className="h-4 w-4 text-primary" />
                <span className="text-xs font-semibold uppercase tracking-wide text-foreground">
                  HID Barcode &amp; QR Scanner Input
                </span>
              </div>
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <ScanBarcode className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  ref={scannerRef}
                  data-pos-scanner="true"
                  value={scannerValue}
                  onChange={(e) => setScannerValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.currentTarget.blur();
                      return;
                    }
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void processScanInput(e.currentTarget.value);
                    }
                  }}
                  placeholder="Scan barcode/QR or type code and press Enter..."
                  className="h-10 pl-9 font-mono text-sm"
                  aria-label="HID barcode scanner input"
                />
              </div>
              <Button
                type="button"
                disabled={isScanning}
                onClick={() => void processScanInput(scannerValue)}
                className="h-10"
              >
                {isScanning ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Scan'}
              </Button>
              {settings?.pos.enableQuickSale && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-10"
                  onClick={() => setUnknownCode('MANUAL-QS')}
                >
                  <Zap className="h-4 w-4" />
                  <span className="hidden sm:inline">Quick Sale</span>
                </Button>
              )}
            </div>

            {scanFeedback && (
              <div
                className={cn(
                  'flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs',
                  scanFeedback.type === 'success' &&
                    'border-emerald-200 bg-emerald-50 text-emerald-800',
                  scanFeedback.type === 'warning' &&
                    'border-amber-200 bg-amber-50 text-amber-800',
                  scanFeedback.type === 'error' && 'border-red-200 bg-red-50 text-red-700'
                )}
              >
                {scanFeedback.type === 'success' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{scanFeedback.message}</span>
              </div>
            )}
          </div>
        </Card>

        <PosProductGrid
          products={catalog.filteredProducts}
          categories={catalog.categories}
          cartItems={items}
          search={catalog.search}
          categoryFilter={catalog.categoryFilter}
          symbol={symbol}
          preventNegative={preventNegative}
          isLoading={catalog.isLoading}
          loadError={catalog.loadError}
          onRetryLoad={() => void catalog.reload()}
          onSearchChange={catalog.setSearch}
          onCategoryFilterChange={catalog.setCategoryFilter}
          onAddProduct={handleAddProduct}
        />
      </div>

      <div className="hidden min-h-0 lg:col-span-5 lg:flex lg:flex-col xl:col-span-4">
        <PosCartPanel {...cartPanelProps} className="h-full" />
      </div>

      {/* Sticky mobile and tablet cart bar */}
      <div className="no-print fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-2 border-t border-border bg-card/95 px-3 py-2.5 shadow-lg backdrop-blur sm:px-4 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileCartOpen(true)}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg border border-border bg-slate-50 px-3 py-1.5 text-left transition-colors hover:bg-slate-100"
        >
          <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            <ShoppingCart className="h-4 w-4" />
            {totals.totalUnits > 0 && (
              <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] font-bold text-primary-foreground">
                {totals.totalUnits}
              </span>
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-foreground">
              {items.length === 0 ? 'Cart Empty' : `View Cart (${totals.totalUnits})`}
            </p>
            <p className="font-mono text-xs font-bold text-primary">
              {formatCurrency(totals.totalAmount, symbol)}
            </p>
          </div>
        </button>
        <Button
          type="button"
          className="min-h-11 shrink-0 px-4"
          disabled={items.length === 0}
          onClick={openCheckoutPipeline}
        >
          Checkout
        </Button>
      </div>

      {/* Slide-over mobile and tablet cart drawer */}
      <DialogPrimitive.Root open={mobileCartOpen} onOpenChange={setMobileCartOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="no-print fixed inset-0 z-40 bg-slate-950/45 backdrop-blur-[1px] lg:hidden data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="no-print fixed inset-y-0 right-0 z-50 flex h-dvh w-full max-w-md flex-col bg-card shadow-2xl outline-none lg:hidden data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right"
          >
            <DialogPrimitive.Title className="sr-only">Current Sale Cart</DialogPrimitive.Title>
            <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
              <span className="text-sm font-semibold text-foreground">Active Cart</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close cart drawer"
                className="h-9 w-9"
                onClick={() => setMobileCartOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <PosCartPanel {...cartPanelProps} className="min-h-0 flex-1 rounded-none border-0 shadow-none" />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      {settings && unknownCode && (
        <UnknownBarcodeDialog
          open={Boolean(unknownCode)}
          onOpenChange={(open) => {
            if (!open) setUnknownCode(null);
          }}
          scannedCode={unknownCode === 'MANUAL-QS' ? '' : unknownCode}
          categories={catalog.categories}
          user={user}
          settings={settings}
          onProductRegistered={(created) => {
            bumpDataVersion();
            void catalog.reload();
            handleAddProduct(created);
          }}
          onQuickSaleAdded={(qs) => {
            addQuickSaleItem(qs);
            setScanFeedback({ type: 'success', message: `Added Quick Sale "${qs.name}" to cart.` });
          }}
          onCategoryCreated={() => {
            bumpDataVersion();
            void catalog.reload();
          }}
        />
      )}

      {settings && (
        <CheckoutPipelineDialog
          open={showCheckoutPipeline}
          onOpenChange={(nextOpen) => {
            setShowCheckoutPipeline(nextOpen);
            if (!nextOpen) {
              setCompletedTx(null);
            }
          }}
          items={items}
          subtotal={totals.subtotal}
          discountType={discountType}
          discountValue={discountValue}
          discountReason={discountReason}
          discountAmount={totals.discountAmount}
          taxAmount={totals.taxAmount}
          totalAmount={totals.totalAmount}
          selectedCustomer={selectedCustomer}
          customers={catalog.customers}
          actor={user}
          canApplyDiscount={canApplyDiscount}
          onApplyDiscount={handleApplyDiscount}
          onClearDiscount={(silent = false) => {
            clearDiscount();
            if (!silent) toast.info('Discount removed.');
          }}
          onSelectCustomer={setCustomer}
          onCustomerCreated={(created) => {
            catalog.upsertCustomer(created);
            bumpDataVersion();
          }}
          settings={settings}
          isSubmitting={isCheckingOut}
          completedTransaction={completedTx}
          onConfirmCheckout={handleCompleteSale}
        />
      )}

      <ConfirmDialog
        open={showClearConfirm}
        onOpenChange={setShowClearConfirm}
        title="Clear current cart?"
        description="All scanned items and applied discounts in this active sale will be removed."
        confirmLabel="Clear Cart"
        onConfirm={() => {
          clearCart();
          setShowClearConfirm(false);
          toast.info('Cart cleared.');
        }}
      />
    </div>
  );
}
