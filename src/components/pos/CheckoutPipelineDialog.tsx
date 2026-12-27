import { useEffect, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import type {
  CustomerWithStats,
  DiscountType,
  PublicUser,
  StoreSettings,
  TransactionDetail,
} from '@/types/models';
import type { PosCartItem } from '@/lib/posCart';
import { cn } from '@/lib/utils';
import { CheckoutPanel, type CheckoutPayload } from '@/components/pos/CheckoutDialog';
import { ReceiptPanel } from '@/components/pos/SaleSuccessDialog';

interface CheckoutPipelineDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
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
  completedTransaction: TransactionDetail | null;
  onConfirmCheckout: (payload: CheckoutPayload) => Promise<void>;
}

const SLIDE_DURATION_MS = 320;

// Orchestrates the Checkout-to-Receipt modal pipeline where Checkout slides right to reveal Receipt.
export function CheckoutPipelineDialog({
  open,
  onOpenChange,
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
  completedTransaction,
  onConfirmCheckout,
}: CheckoutPipelineDialogProps) {
  const [checkoutExiting, setCheckoutExiting] = useState(false);
  const [receiptEntered, setReceiptEntered] = useState(false);
  const [checkoutMounted, setCheckoutMounted] = useState(true);
  const [checkoutSnapshot, setCheckoutSnapshot] = useState({
    items,
    subtotal,
    discountType,
    discountValue,
    discountReason,
    discountAmount,
    taxAmount,
    totalAmount,
    selectedCustomer,
  });

  const isReceiptStage = Boolean(completedTransaction);

  // Preserve the completed checkout summary while the Checkout modal slides out.
  useEffect(() => {
    if (!completedTransaction) {
      setCheckoutSnapshot({
        items,
        subtotal,
        discountType,
        discountValue,
        discountReason,
        discountAmount,
        taxAmount,
        totalAmount,
        selectedCustomer,
      });
    }
  }, [
    completedTransaction,
    items,
    subtotal,
    discountType,
    discountValue,
    discountReason,
    discountAmount,
    taxAmount,
    totalAmount,
    selectedCustomer,
  ]);

  useEffect(() => {
    if (!open) {
      setCheckoutExiting(false);
      setReceiptEntered(false);
      setCheckoutMounted(true);
      return;
    }

    if (!completedTransaction) {
      setCheckoutExiting(false);
      setReceiptEntered(false);
      setCheckoutMounted(true);
      return;
    }

    // Slide the Checkout modal out to the right and reveal the Receipt modal into center.
    setCheckoutExiting(true);
    let innerRaf = 0;
    const enterRaf = window.requestAnimationFrame(() => {
      innerRaf = window.requestAnimationFrame(() => {
        setReceiptEntered(true);
      });
    });
    const unmountTimer = window.setTimeout(() => {
      setCheckoutMounted(false);
    }, SLIDE_DURATION_MS);

    return () => {
      window.cancelAnimationFrame(enterRaf);
      if (innerRaf) window.cancelAnimationFrame(innerRaf);
      window.clearTimeout(unmountTimer);
    };
  }, [open, completedTransaction]);

  const handleRequestClose = () => {
    if (isSubmitting) return;
    onOpenChange(false);
  };

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && isSubmitting) return;
        onOpenChange(nextOpen);
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[1px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => {
            if (isSubmitting) e.preventDefault();
          }}
          onPointerDownOutside={(e) => {
            if (isSubmitting) e.preventDefault();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden p-4 focus:outline-none pointer-events-none"
        >
          <DialogPrimitive.Title className="sr-only">
            {isReceiptStage ? 'Sale Completed Receipt Preview' : 'Complete Checkout'}
          </DialogPrimitive.Title>

          <div className="relative flex w-full max-w-lg items-center justify-center">
            {checkoutMounted && (
              <div
                className={cn(
                  'pointer-events-auto flex w-full justify-center transition-all duration-300 ease-in-out will-change-transform',
                  checkoutExiting
                    ? 'pointer-events-none translate-x-[115%] scale-95 opacity-0'
                    : 'translate-x-0 scale-100 opacity-100'
                )}
              >
                <CheckoutPanel
                  active={open && !isReceiptStage}
                  items={checkoutSnapshot.items}
                  subtotal={checkoutSnapshot.subtotal}
                  discountType={checkoutSnapshot.discountType}
                  discountValue={checkoutSnapshot.discountValue}
                  discountReason={checkoutSnapshot.discountReason}
                  discountAmount={checkoutSnapshot.discountAmount}
                  taxAmount={checkoutSnapshot.taxAmount}
                  totalAmount={checkoutSnapshot.totalAmount}
                  selectedCustomer={checkoutSnapshot.selectedCustomer}
                  customers={customers}
                  actor={actor}
                  canApplyDiscount={canApplyDiscount}
                  onApplyDiscount={onApplyDiscount}
                  onClearDiscount={onClearDiscount}
                  onSelectCustomer={onSelectCustomer}
                  onCustomerCreated={onCustomerCreated}
                  settings={settings}
                  isSubmitting={isSubmitting}
                  onClose={handleRequestClose}
                  onConfirmCheckout={onConfirmCheckout}
                />
              </div>
            )}

            {completedTransaction && (
              <div
                className={cn(
                  'pointer-events-auto flex w-full justify-center transition-all duration-300 ease-out will-change-transform',
                  checkoutMounted ? 'absolute inset-0 items-center' : 'relative',
                  receiptEntered
                    ? 'translate-x-0 scale-100 opacity-100'
                    : '-translate-x-12 scale-95 opacity-0'
                )}
              >
                <ReceiptPanel
                  transaction={completedTransaction}
                  settings={settings}
                  onClose={handleRequestClose}
                />
              </div>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
