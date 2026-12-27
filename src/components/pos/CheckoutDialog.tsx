import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, Split, X } from 'lucide-react';
import { toast } from 'sonner';
import type {
  CustomerWithStats,
  DiscountType,
  PaymentMethod,
  PublicUser,
  StoreSettings,
} from '@/types/models';
import type { PaymentSplitInput } from '@/types/repositories';
import type { PosCartItem } from '@/lib/posCart';
import { isEditableElement } from '@/lib/shortcuts';
import { formatCurrency, formatDecimalInput, roundCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { QuickAddCustomerDialog } from '@/components/customers/QuickAddCustomerDialog';
import { CheckoutDiscountEditor } from '@/components/pos/CheckoutDiscountEditor';
import { CheckoutSinglePaymentSection } from '@/components/pos/CheckoutSinglePaymentSection';
import { CheckoutSplitPaymentSection } from '@/components/pos/CheckoutSplitPaymentSection';
import { CheckoutUtangSection } from '@/components/pos/CheckoutUtangSection';

export interface CheckoutPayload {
  paymentMethod: PaymentMethod;
  amountTendered: number;
  paymentReference?: string;
  payments?: PaymentSplitInput[];
}

export interface CheckoutPanelProps {
  active: boolean;
  items: PosCartItem[];
  subtotal: number;
  discountType: DiscountType;
  discountValue: number;
  discountReason: string;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  selectedCustomer: CustomerWithStats | null;
  customers: CustomerWithStats[];
  actor: PublicUser;
  canApplyDiscount: boolean;
  onApplyDiscount: (type: DiscountType, value: number, reason: string, silent?: boolean) => boolean;
  onClearDiscount: (silent?: boolean) => void;
  onSelectCustomer: (customer: CustomerWithStats | null) => void;
  onCustomerCreated: (customer: CustomerWithStats) => void;
  settings: StoreSettings;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirmCheckout: (payload: CheckoutPayload) => Promise<void>;
}

// Renders step 1 (Checkout) modal card inside the Checkout-to-Receipt pipeline.
export function CheckoutPanel({
  active,
  items,
  subtotal,
  discountType,
  discountValue,
  discountReason,
  discountAmount,
  taxAmount,
  totalAmount,
  selectedCustomer,
  customers,
  actor,
  canApplyDiscount,
  onApplyDiscount,
  onClearDiscount,
  onSelectCustomer,
  onCustomerCreated,
  settings,
  isSubmitting,
  onClose,
  onConfirmCheckout,
}: CheckoutPanelProps) {
  const symbol = settings.general.currencySymbol;
  const paidMethods: PaymentMethod[] = [
    'cash',
    'card',
    'ewallet',
    ...settings.pos.customPaymentMethods.filter((m) => m !== 'credit'),
  ];
  const singleMethods: PaymentMethod[] = [...paidMethods, 'credit'];

  const [isSplitMode, setIsSplitMode] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    settings.pos.defaultPaymentMethod
  );
  const [tenderedInput, setTenderedInput] = useState<string>('');
  const [reference, setReference] = useState<string>('');

  // Split payment state for Paid Now plus Utang or second tender.
  const [splitPaidMethod, setSplitPaidMethod] = useState<PaymentMethod>('cash');
  const [splitPaidAmountInput, setSplitPaidAmountInput] = useState<string>('0.00');
  const [splitUtangAmountInput, setSplitUtangAmountInput] = useState<string>('0.00');
  const [splitCashTenderedInput, setSplitCashTenderedInput] = useState<string>('0.00');
  const [splitSecondMethod, setSplitSecondMethod] = useState<PaymentMethod>('credit');
  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitLockRef = useRef(false);
  const wasActiveRef = useRef(false);
  const prevTotalRef = useRef(totalAmount);

  useEffect(() => {
    if (active && !wasActiveRef.current) {
      const initialMethod = settings.pos.defaultPaymentMethod;
      setIsSplitMode(false);
      setPaymentMethod(initialMethod);
      setTenderedInput(totalAmount.toFixed(2));
      setReference('');
      setSplitPaidMethod('cash');
      const half = roundCurrency(totalAmount / 2);
      const remainder = roundCurrency(Math.max(0, totalAmount - half));
      setSplitPaidAmountInput(half.toFixed(2));
      setSplitUtangAmountInput(remainder.toFixed(2));
      setSplitCashTenderedInput(half.toFixed(2));
      setSplitSecondMethod('credit');
      setAddCustomerOpen(false);
      setError(null);
      submitLockRef.current = false;
      prevTotalRef.current = totalAmount;
    }
    wasActiveRef.current = active;
  }, [active, totalAmount, settings.pos.defaultPaymentMethod]);

  const splitPaidInputRef = useRef(splitPaidAmountInput);
  splitPaidInputRef.current = splitPaidAmountInput;

  // Keep exact-cash tendered and split paid inputs synced when a checkout discount updates totalAmount.
  useEffect(() => {
    if (!active) return;
    const prevTotal = prevTotalRef.current;
    if (Math.abs(prevTotal - totalAmount) < 0.005) return;

    setTenderedInput((current) => {
      const parsed = parseFloat(current);
      if (!Number.isFinite(parsed) || Math.abs(parsed - prevTotal) < 0.01) {
        return totalAmount.toFixed(2);
      }
      return current;
    });

    const parsedPaid = parseFloat(splitPaidInputRef.current);
    const exceedsTotal = !Number.isFinite(parsedPaid) || parsedPaid > totalAmount;
    const clampedPaid = exceedsTotal
      ? roundCurrency(Math.min(totalAmount, Math.max(0, parsedPaid || 0)))
      : roundCurrency(Math.max(0, parsedPaid));
    const nextRemainder = roundCurrency(Math.max(0, totalAmount - clampedPaid));

    setSplitUtangAmountInput(nextRemainder.toFixed(2));
    if (exceedsTotal) {
      setSplitPaidAmountInput(clampedPaid.toFixed(2));
      setSplitCashTenderedInput(clampedPaid.toFixed(2));
    }
    prevTotalRef.current = totalAmount;
  }, [active, totalAmount]);

  const numericTendered =
    paymentMethod === 'cash' ? parseFloat(tenderedInput) || 0 : totalAmount;
  const changeAmount =
    paymentMethod === 'cash' ? roundCurrency(Math.max(0, numericTendered - totalAmount)) : 0;

  const splitPaidApplied = roundCurrency(
    Math.min(totalAmount, Math.max(0, parseFloat(splitPaidAmountInput) || 0))
  );
  const splitSecondAmount = roundCurrency(Math.max(0, totalAmount - splitPaidApplied));
  const splitCashTendered =
    splitPaidMethod === 'cash'
      ? roundCurrency(parseFloat(splitCashTenderedInput) || 0)
      : splitPaidApplied;
  const splitCashChange =
    splitPaidMethod === 'cash'
      ? roundCurrency(Math.max(0, splitCashTendered - splitPaidApplied))
      : 0;

  const usesUtang =
    (!isSplitMode && paymentMethod === 'credit' && totalAmount > 0) ||
    (isSplitMode && splitSecondMethod === 'credit' && splitSecondAmount > 0);
  const utangCharged = !isSplitMode
    ? paymentMethod === 'credit' && totalAmount > 0
      ? totalAmount
      : 0
    : splitSecondMethod === 'credit'
      ? splitSecondAmount
      : 0;

  const missingCustomerForUtang = usesUtang && !selectedCustomer;
  const insufficientSingle =
    !isSplitMode && paymentMethod === 'cash' && numericTendered < totalAmount;
  const insufficientSplitCash =
    isSplitMode &&
    splitPaidMethod === 'cash' &&
    splitPaidApplied > 0 &&
    splitCashTendered < splitPaidApplied;
  const canSubmit = !missingCustomerForUtang && !insufficientSingle && !insufficientSplitCash;

  const quickCashOptions = Array.from(
    new Set([
      totalAmount,
      Math.ceil(totalAmount / 50) * 50,
      Math.ceil(totalAmount / 100) * 100,
      Math.ceil(totalAmount / 500) * 500,
      1000,
    ])
  )
    .filter((amt) => amt >= totalAmount)
    .slice(0, 4);

  const handleSplitPaidChange = (raw: string) => {
    setSplitPaidAmountInput(raw);
    const parsed = parseFloat(raw);
    const paidVal = Number.isFinite(parsed)
      ? roundCurrency(Math.min(totalAmount, Math.max(0, parsed)))
      : 0;
    setSplitUtangAmountInput(roundCurrency(Math.max(0, totalAmount - paidVal)).toFixed(2));
    if (Number.isFinite(parsed) && parsed >= 0) {
      setSplitCashTenderedInput(paidVal.toFixed(2));
    }
  };

  const handleSplitPaidBlur = () => {
    const formatted = formatDecimalInput(splitPaidAmountInput, { min: 0, max: totalAmount }) || '0.00';
    const paidVal = roundCurrency(parseFloat(formatted) || 0);
    setSplitPaidAmountInput(formatted);
    setSplitUtangAmountInput(roundCurrency(Math.max(0, totalAmount - paidVal)).toFixed(2));
    const currentTendered = roundCurrency(parseFloat(splitCashTenderedInput) || 0);
    if (currentTendered < paidVal) {
      setSplitCashTenderedInput(formatted);
    }
  };

  const handleSplitUtangChange = (raw: string) => {
    setSplitUtangAmountInput(raw);
    const parsed = parseFloat(raw);
    const utangVal = Number.isFinite(parsed)
      ? roundCurrency(Math.min(totalAmount, Math.max(0, parsed)))
      : 0;
    const paidVal = roundCurrency(Math.max(0, totalAmount - utangVal));
    setSplitPaidAmountInput(paidVal.toFixed(2));
    setSplitCashTenderedInput(paidVal.toFixed(2));
  };

  const handleSplitUtangBlur = () => {
    const formatted = formatDecimalInput(splitUtangAmountInput, { min: 0, max: totalAmount }) || '0.00';
    const utangVal = roundCurrency(parseFloat(formatted) || 0);
    const paidVal = roundCurrency(Math.max(0, totalAmount - utangVal));
    setSplitUtangAmountInput(formatted);
    setSplitPaidAmountInput(paidVal.toFixed(2));
    setSplitCashTenderedInput(paidVal.toFixed(2));
  };

  const submitCheckout = useCallback(async () => {
    if (submitLockRef.current || isSubmitting) return;
    if (missingCustomerForUtang) {
      const msg = 'Select or register a customer to charge Utang (credit).';
      setError(msg);
      toast.warning(msg);
      return;
    }
    if (insufficientSingle || insufficientSplitCash) {
      const msg = 'Tendered cash is less than the required cash portion.';
      setError(msg);
      toast.warning(msg);
      return;
    }

    submitLockRef.current = true;
    setError(null);
    try {
      if (isSplitMode && totalAmount > 0) {
        const legs: PaymentSplitInput[] = [];
        if (splitPaidApplied > 0) {
          legs.push({
            method: splitPaidMethod,
            amount: splitPaidApplied,
            amountTendered: splitPaidMethod === 'cash' ? splitCashTendered : splitPaidApplied,
            referenceNumber: splitPaidMethod === 'cash' ? null : reference || null,
          });
        }
        if (splitSecondAmount > 0) {
          legs.push({
            method: splitSecondMethod,
            amount: splitSecondAmount,
            amountTendered: splitSecondAmount,
            referenceNumber: splitSecondMethod === 'credit' ? null : reference || null,
          });
        }
        await onConfirmCheckout({
          paymentMethod: legs.length > 1 ? 'split' : legs[0]?.method ?? 'cash',
          amountTendered: roundCurrency(
            legs.reduce((s, l) => s + (l.amountTendered ?? l.amount), 0)
          ),
          paymentReference: reference || undefined,
          payments: legs,
        });
      } else {
        await onConfirmCheckout({
          paymentMethod: totalAmount === 0 ? 'cash' : paymentMethod,
          amountTendered: totalAmount === 0 ? 0 : numericTendered,
          paymentReference:
            totalAmount === 0 || paymentMethod === 'cash' || paymentMethod === 'credit'
              ? undefined
              : reference,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Checkout failed.';
      setError(msg);
      toast.error(msg);
    } finally {
      submitLockRef.current = false;
    }
  }, [
    isSubmitting,
    missingCustomerForUtang,
    insufficientSingle,
    insufficientSplitCash,
    isSplitMode,
    splitPaidApplied,
    splitPaidMethod,
    splitCashTendered,
    reference,
    splitSecondAmount,
    splitSecondMethod,
    onConfirmCheckout,
    paymentMethod,
    numericTendered,
    totalAmount,
  ]);

  // Keyboard shortcut G completes the sale inside Complete Checkout without duplicates.
  useEffect(() => {
    if (!active || addCustomerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'g' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (isEditableElement(e.target)) return;
      e.preventDefault();
      if (submitLockRef.current || isSubmitting) return;
      void submitCheckout();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, addCustomerOpen, isSubmitting, submitCheckout]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitCheckout();
  };

  return (
    <>
      <div className="relative flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-border bg-card shadow-xl">
        <div className="border-b border-border bg-slate-50/80 px-6 py-3">
          <div className="flex items-center justify-between pr-7">
            <div className="flex items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-primary">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
                  1
                </span>
                Checkout
              </span>
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <span className="flex h-5 w-5 items-center justify-center rounded-full border border-border bg-card text-[11px] font-semibold">
                  2
                </span>
                Receipt
              </span>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close checkout"
            disabled={isSubmitting}
            onClick={onClose}
            className="absolute right-2.5 top-2 flex h-9 w-9 items-center justify-center rounded-md opacity-70 transition-opacity hover:bg-slate-200/70 hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
            <div className="space-y-1">
              <h2 className="text-base font-semibold leading-none tracking-tight">
                Complete Checkout
              </h2>
              <p className="text-xs text-muted-foreground">
                Pay in full, charge to customer Utang, or split between Cash and Utang. Press{' '}
                <span className="font-mono font-semibold text-foreground">G</span> (when not typing in
                a field) to complete sale.
              </p>
            </div>
            <div className="rounded-md border border-border bg-slate-50 p-3.5 text-sm">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Order Summary ({items.reduce((s, i) => s + i.quantity, 0)} units)</span>
                <span>
                  {selectedCustomer ? `Customer: ${selectedCustomer.name}` : 'Walk-in Customer'}
                </span>
              </div>
              <Separator className="my-2.5" />
              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span>{formatCurrency(subtotal, symbol)}</span>
                </div>
                <CheckoutDiscountEditor
                  subtotal={subtotal}
                  discountType={discountType}
                  discountValue={discountValue}
                  discountReason={discountReason}
                  discountAmount={discountAmount}
                  symbol={symbol}
                  actor={actor}
                  settings={settings}
                  canApplyDiscount={canApplyDiscount}
                  onApplyDiscount={onApplyDiscount}
                  onClearDiscount={onClearDiscount}
                />
                {taxAmount > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      Tax ({settings.general.taxRatePercent}%)
                    </span>
                    <span>{formatCurrency(taxAmount, symbol)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-1.5 text-base font-bold text-foreground">
                  <span>Final Total</span>
                  <span>{formatCurrency(totalAmount, symbol)}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-md border border-border bg-slate-50 px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <Split className="h-4 w-4 text-primary" />
                <div>
                  <p className="text-xs font-semibold">
                    Split Payment (Cash + Utang / Multi-Tender)
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Split the bill between cash paid now and customer utang balance.
                  </p>
                </div>
              </div>
              <Switch
                checked={isSplitMode}
                onCheckedChange={(checked) => {
                  setIsSplitMode(checked);
                  setReference('');
                }}
              />
            </div>

            {!isSplitMode ? (
              <CheckoutSinglePaymentSection
                singleMethods={singleMethods}
                paymentMethod={paymentMethod}
                totalAmount={totalAmount}
                tenderedInput={tenderedInput}
                numericTendered={numericTendered}
                changeAmount={changeAmount}
                insufficientSingle={insufficientSingle}
                quickCashOptions={quickCashOptions}
                reference={reference}
                symbol={symbol}
                onSelectMethod={(method) => {
                  setPaymentMethod(method);
                  if (method !== 'cash') setTenderedInput(totalAmount.toFixed(2));
                }}
                onTenderedChange={setTenderedInput}
                onReferenceChange={setReference}
              />
            ) : (
              <CheckoutSplitPaymentSection
                paidMethods={paidMethods}
                splitPaidMethod={splitPaidMethod}
                splitSecondMethod={splitSecondMethod}
                splitPaidAmountInput={splitPaidAmountInput}
                splitUtangAmountInput={splitUtangAmountInput}
                splitCashTenderedInput={splitCashTenderedInput}
                splitPaidApplied={splitPaidApplied}
                splitSecondAmount={splitSecondAmount}
                splitCashTendered={splitCashTendered}
                splitCashChange={splitCashChange}
                insufficientSplitCash={insufficientSplitCash}
                reference={reference}
                totalAmount={totalAmount}
                symbol={symbol}
                onSplitPaidMethodChange={(nextMethod) => {
                  setSplitPaidMethod(nextMethod);
                  if (nextMethod === splitSecondMethod) {
                    setSplitSecondMethod('credit');
                  }
                }}
                onSplitSecondMethodChange={setSplitSecondMethod}
                onSplitPaidChange={handleSplitPaidChange}
                onSplitPaidBlur={handleSplitPaidBlur}
                onSplitUtangChange={handleSplitUtangChange}
                onSplitUtangBlur={handleSplitUtangBlur}
                onSplitCashTenderedChange={setSplitCashTenderedInput}
                onReferenceChange={setReference}
              />
            )}

            {usesUtang && (
              <CheckoutUtangSection
                customers={customers}
                selectedCustomer={selectedCustomer}
                utangCharged={utangCharged}
                symbol={symbol}
                onSelectCustomer={onSelectCustomer}
                onOpenAddCustomer={() => setAddCustomerOpen(true)}
              />
            )}

            {error && (
              <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </p>
            )}
          </div>

          <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-border bg-card px-4 py-3 sm:flex-row sm:justify-end sm:px-6">
            <Button
              type="button"
              variant="outline"
              className="min-h-10"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!canSubmit || isSubmitting}
              className="h-auto min-h-10 gap-1.5 whitespace-normal py-2 text-center"
            >
              <Check className="h-4 w-4 shrink-0" />
              <span>
                {isSubmitting
                  ? 'Processing Sale...'
                  : utangCharged > 0 && splitPaidApplied > 0 && isSplitMode
                    ? `Complete Split (${formatCurrency(splitPaidApplied, symbol)} + ${formatCurrency(utangCharged, symbol)} Utang)`
                    : utangCharged > 0
                      ? `Record Utang (${formatCurrency(utangCharged, symbol)})`
                      : `Complete Sale (${formatCurrency(totalAmount, symbol)})`}
              </span>
            </Button>
          </div>
        </form>
      </div>

      <QuickAddCustomerDialog
        open={addCustomerOpen}
        onOpenChange={setAddCustomerOpen}
        actor={actor}
        onCreated={(created) => {
          onCustomerCreated(created);
          onSelectCustomer(created);
          setError(null);
        }}
      />
    </>
  );
}
