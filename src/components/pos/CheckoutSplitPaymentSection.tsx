import type { PaymentMethod } from '@/types/models';
import { formatCurrency, formatDecimalInput, getPaymentMethodLabel, roundCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface CheckoutSplitPaymentSectionProps {
  paidMethods: PaymentMethod[];
  splitPaidMethod: PaymentMethod;
  splitSecondMethod: PaymentMethod;
  splitPaidAmountInput: string;
  splitUtangAmountInput: string;
  splitCashTenderedInput: string;
  splitPaidApplied: number;
  splitSecondAmount: number;
  splitCashTendered: number;
  splitCashChange: number;
  insufficientSplitCash: boolean;
  reference: string;
  totalAmount: number;
  symbol: string;
  onSplitPaidMethodChange: (method: PaymentMethod) => void;
  onSplitSecondMethodChange: (method: PaymentMethod) => void;
  onSplitPaidChange: (raw: string) => void;
  onSplitPaidBlur: () => void;
  onSplitUtangChange: (raw: string) => void;
  onSplitUtangBlur: () => void;
  onSplitCashTenderedChange: (raw: string) => void;
  onReferenceChange: (raw: string) => void;
}

// Multi-tender and cash-plus-utang split payment section inside Complete Checkout.
export function CheckoutSplitPaymentSection({
  paidMethods,
  splitPaidMethod,
  splitSecondMethod,
  splitPaidAmountInput,
  splitUtangAmountInput,
  splitCashTenderedInput,
  splitPaidApplied,
  splitSecondAmount,
  splitCashTendered,
  splitCashChange,
  insufficientSplitCash,
  reference,
  totalAmount,
  symbol,
  onSplitPaidMethodChange,
  onSplitSecondMethodChange,
  onSplitPaidChange,
  onSplitPaidBlur,
  onSplitUtangChange,
  onSplitUtangBlur,
  onSplitCashTenderedChange,
  onReferenceChange,
}: CheckoutSplitPaymentSectionProps) {
  const needsReference =
    (splitPaidApplied > 0 && splitPaidMethod !== 'cash' && splitPaidMethod !== 'credit') ||
    (splitSecondAmount > 0 && splitSecondMethod !== 'cash' && splitSecondMethod !== 'credit');

  return (
    <div className="space-y-3 rounded-md border border-border p-3.5">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>Paid Now Method</Label>
          <Select value={splitPaidMethod} onValueChange={onSplitPaidMethodChange}>
            <SelectTrigger className="h-9 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {paidMethods.map((m) => (
                <SelectItem key={m} value={m}>
                  {getPaymentMethodLabel(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Remaining Balance Method</Label>
          <Select value={splitSecondMethod} onValueChange={onSplitSecondMethodChange}>
            <SelectTrigger className="h-9 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="credit">Utang (Customer Ledger)</SelectItem>
              {paidMethods
                .filter((m) => m !== splitPaidMethod)
                .map((m) => (
                  <SelectItem key={m} value={m}>
                    {getPaymentMethodLabel(m)}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="split-paid-amt">
            {getPaymentMethodLabel(splitPaidMethod)} Paid ({symbol})
          </Label>
          <Input
            id="split-paid-amt"
            type="number"
            step="0.01"
            min="0"
            max={totalAmount}
            value={splitPaidAmountInput}
            onChange={(e) => onSplitPaidChange(e.target.value)}
            onBlur={onSplitPaidBlur}
            className="font-mono font-semibold"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="split-utang-amt">
            {splitSecondMethod === 'credit'
              ? `Utang Total (${symbol})`
              : `${getPaymentMethodLabel(splitSecondMethod)} (${symbol})`}
          </Label>
          <Input
            id="split-utang-amt"
            type="number"
            step="0.01"
            min="0"
            max={totalAmount}
            value={splitUtangAmountInput}
            onChange={(e) => onSplitUtangChange(e.target.value)}
            onBlur={onSplitUtangBlur}
            className="font-mono font-semibold text-amber-800"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-8 text-xs"
          onClick={() => onSplitPaidChange('0.00')}
        >
          Full{' '}
          {splitSecondMethod === 'credit' ? 'Utang' : getPaymentMethodLabel(splitSecondMethod)}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-8 text-xs"
          onClick={() => onSplitPaidChange(roundCurrency(totalAmount / 2).toFixed(2))}
        >
          50% / 50% Split
        </Button>
        {splitPaidMethod === 'cash' && splitPaidApplied > 0 && (
          <div className="ml-auto flex items-center gap-1.5 text-xs">
            <Label htmlFor="split-cash-tendered" className="text-[11px] text-muted-foreground">
              Cash Tendered:
            </Label>
            <Input
              id="split-cash-tendered"
              type="number"
              step="0.01"
              min="0"
              value={splitCashTenderedInput}
              onChange={(e) => onSplitCashTenderedChange(e.target.value)}
              onBlur={() =>
                onSplitCashTenderedChange(
                  formatDecimalInput(splitCashTenderedInput, { min: 0 }) || '0.00'
                )
              }
              className="h-8 w-24 font-mono text-xs"
            />
          </div>
        )}
      </div>

      {insufficientSplitCash && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
          Short by {formatCurrency(roundCurrency(splitPaidApplied - splitCashTendered), symbol)} on
          cash tendered.
        </div>
      )}

      {needsReference && (
        <div className="space-y-1.5">
          <Label htmlFor="split-ref" className="text-xs">
            Reference Number (Optional)
          </Label>
          <Input
            id="split-ref"
            placeholder="e.g. GCASH-928341 or CARD-4412"
            value={reference}
            onChange={(e) => onReferenceChange(e.target.value)}
            className="h-9 text-xs"
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 rounded-md border border-slate-200 bg-slate-50 p-2.5 text-center text-xs sm:grid-cols-3">
        <div>
          <p className="text-[10px] text-muted-foreground">
            {getPaymentMethodLabel(splitPaidMethod)}
          </p>
          <p className="font-mono font-bold text-emerald-700">
            {formatCurrency(splitPaidApplied, symbol)}
          </p>
        </div>
        <div>
          <p className="text-[10px] text-muted-foreground">
            {splitSecondMethod === 'credit'
              ? 'Utang Added'
              : getPaymentMethodLabel(splitSecondMethod)}
          </p>
          <p className="font-mono font-bold text-amber-700">
            {formatCurrency(splitSecondAmount, symbol)}
          </p>
        </div>
        <div>
          <p className="text-[10px] text-muted-foreground">Cash Change</p>
          <p className="font-mono font-bold text-foreground">
            {formatCurrency(splitCashChange, symbol)}
          </p>
        </div>
      </div>
    </div>
  );
}
