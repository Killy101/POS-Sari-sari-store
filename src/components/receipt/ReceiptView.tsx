import type { StoreSettings, TransactionDetail } from '@/types/models';
import type { ReceiptWidth } from '@/services/printService';
import { cn, formatCurrency, formatDateTime, getPaymentMethodLabel } from '@/lib/utils';

interface ReceiptViewProps {
  transaction: TransactionDetail;
  settings: StoreSettings;
  width?: ReceiptWidth;
  isReprint?: boolean;
  forPrint?: boolean;
}

export function ReceiptView({
  transaction,
  settings,
  width,
  isReprint = false,
  forPrint = false,
}: ReceiptViewProps) {
  const effectiveWidth = width ?? settings.receipt.receiptWidth;
  const symbol = settings.general.currencySymbol;
  const isNarrow = effectiveWidth === '58mm';

  return (
    <div
      className={cn(
        'mx-auto bg-white font-mono text-slate-900',
        forPrint
          ? isNarrow
            ? 'thermal-receipt-58mm'
            : 'thermal-receipt-80mm'
          : isNarrow
            ? 'w-full max-w-[240px] rounded-md border border-border p-3 text-[11px] shadow-sm'
            : 'w-full max-w-[320px] rounded-md border border-border p-4 text-xs shadow-sm'
      )}
    >
      <div className="text-center">
        <p className={cn('font-bold uppercase tracking-wide', isNarrow ? 'text-xs' : 'text-sm')}>
          {settings.general.storeName}
        </p>
        {settings.receipt.headerMessage && (
          <p className="mt-0.5 text-[10px] text-slate-600">{settings.receipt.headerMessage}</p>
        )}
        {settings.general.storeAddress && (
          <p className="mt-1 text-[10px] leading-snug text-slate-700">
            {settings.general.storeAddress}
          </p>
        )}
        {settings.general.storePhone && (
          <p className="text-[10px] text-slate-700">Tel: {settings.general.storePhone}</p>
        )}
        {isReprint && (
          <p className="mt-1.5 inline-block border border-slate-800 px-2 py-0.5 text-[10px] font-bold uppercase">
            Reprint Copy
          </p>
        )}
        {transaction.status !== 'completed' && (
          <p className="mt-1 text-[10px] font-bold uppercase text-red-700">
            Status: {transaction.status}
          </p>
        )}
      </div>

      <div className="my-2 border-t border-dashed border-slate-400" />

      <div className="space-y-0.5 text-[10px]">
        <div className="flex justify-between gap-2">
          <span className="text-slate-600">Receipt:</span>
          <span className="font-semibold">{transaction.receiptNumber}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-slate-600">Date:</span>
          <span>{formatDateTime(transaction.createdAt)}</span>
        </div>
        {settings.receipt.showCashierName && (
          <div className="flex justify-between gap-2">
            <span className="text-slate-600">Cashier:</span>
            <span>{transaction.cashierName}</span>
          </div>
        )}
        {settings.receipt.showCustomerInfo && transaction.customerName && (
          <div className="flex justify-between gap-2">
            <span className="text-slate-600">Customer:</span>
            <span>{transaction.customerName}</span>
          </div>
        )}
      </div>

      <div className="my-2 border-t border-dashed border-slate-400" />

      <div className="space-y-1.5">
        <div className="flex justify-between text-[10px] font-semibold uppercase text-slate-600">
          <span>Item</span>
          <span>Amount</span>
        </div>
        {transaction.items.map((item) => (
          <div key={item.id} className="space-y-0.5">
            <div className="flex justify-between gap-2 font-medium">
              <span className="break-words">
                {item.productNameSnapshot}
                {item.isQuickSale ? ' [QS]' : ''}
                {!item.isQuickSale && item.saleUnit === 'pack'
                  ? ` [${item.priceTier === 'wholesale' ? 'Wholesale Pack' : 'Pack'}]`
                  : ''}
              </span>
              <span className="shrink-0">{formatCurrency(item.lineTotal, symbol)}</span>
            </div>
            <div className="text-[10px] text-slate-600">
              {item.quantity}{' '}
              {item.saleUnit === 'pack'
                ? `${item.quantity === 1 ? 'pack' : 'packs'} (${item.basePiecesQuantity} pcs)`
                : item.quantity === 1
                  ? 'pc'
                  : 'pcs'}{' '}
              x {formatCurrency(item.unitPriceSnapshot, symbol)}
            </div>
          </div>
        ))}
      </div>

      <div className="my-2 border-t border-dashed border-slate-400" />

      <div className="space-y-1 text-[11px]">
        <div className="flex justify-between">
          <span>
            Subtotal ({transaction.itemCount} {transaction.itemCount === 1 ? 'item' : 'items'})
          </span>
          <span>{formatCurrency(transaction.subtotal, symbol)}</span>
        </div>
        {settings.receipt.showDiscounts && transaction.discountAmount > 0 && (
          <div className="flex justify-between">
            <span>Discount</span>
            <span>-{formatCurrency(transaction.discountAmount, symbol)}</span>
          </div>
        )}
        {settings.receipt.showTaxDetails && (
          <div className="flex justify-between">
            <span>Tax ({settings.general.taxRatePercent}%)</span>
            <span>{formatCurrency(transaction.taxAmount, symbol)}</span>
          </div>
        )}
        <div className="flex justify-between border-t border-slate-800 pt-1 text-xs font-bold">
          <span>TOTAL</span>
          <span>{formatCurrency(transaction.totalAmount, symbol)}</span>
        </div>
      </div>

      <div className="my-2 border-t border-dashed border-slate-400" />

      <div className="space-y-0.5 text-[10px]">
        <div className="flex justify-between">
          <span>Payment Method</span>
          <span className="font-semibold">{getPaymentMethodLabel(transaction.payment.method)}</span>
        </div>
        {transaction.payments && transaction.payments.length > 1 && (
          <div className="my-1 space-y-0.5 border-y border-dashed border-slate-300 py-1">
            {transaction.payments.map((leg) => (
              <div key={leg.id} className="flex justify-between">
                <span>{getPaymentMethodLabel(leg.method)}</span>
                <span className="font-semibold">{formatCurrency(leg.amountDue, symbol)}</span>
              </div>
            ))}
          </div>
        )}
        {transaction.utangAmount > 0 && (
          <>
            <div className="flex justify-between">
              <span>Paid Now</span>
              <span>{formatCurrency(transaction.cashPaidAmount, symbol)}</span>
            </div>
            <div className="flex justify-between font-semibold">
              <span>Utang Charged</span>
              <span>{formatCurrency(transaction.utangAmount, symbol)}</span>
            </div>
          </>
        )}
        {(transaction.cashPaidAmount > 0 || transaction.utangAmount === 0) && (
          <>
            <div className="flex justify-between">
              <span>Amount Tendered</span>
              <span>{formatCurrency(transaction.payment.amountTendered, symbol)}</span>
            </div>
            <div className="flex justify-between font-semibold">
              <span>Change</span>
              <span>{formatCurrency(transaction.payment.changeAmount, symbol)}</span>
            </div>
          </>
        )}
        {transaction.payment.referenceNumber && (
          <div className="flex justify-between">
            <span>Reference</span>
            <span>{transaction.payment.referenceNumber}</span>
          </div>
        )}
      </div>

      <div className="my-2 border-t border-dashed border-slate-400" />

      <p className="text-center text-[10px] leading-snug text-slate-700">
        {settings.receipt.footerMessage}
      </p>
      <p className="mt-1.5 text-center text-[9px] text-slate-500">
        Paper width: {effectiveWidth}
      </p>
    </div>
  );
}
