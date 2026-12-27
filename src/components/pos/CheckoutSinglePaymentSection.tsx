import { Banknote, BookOpen, CreditCard, Smartphone, Wallet } from 'lucide-react';
import type { PaymentMethod } from '@/types/models';
import { formatCurrency, formatDecimalInput, getPaymentMethodLabel, roundCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface CheckoutSinglePaymentSectionProps {
  singleMethods: PaymentMethod[];
  paymentMethod: PaymentMethod;
  totalAmount: number;
  tenderedInput: string;
  numericTendered: number;
  changeAmount: number;
  insufficientSingle: boolean;
  quickCashOptions: number[];
  reference: string;
  symbol: string;
  onSelectMethod: (method: PaymentMethod) => void;
  onTenderedChange: (value: string) => void;
  onReferenceChange: (value: string) => void;
}

function renderMethodIcon(method: PaymentMethod) {
  if (method === 'cash') return <Banknote className="h-4 w-4 shrink-0" />;
  if (method === 'card') return <CreditCard className="h-4 w-4 shrink-0" />;
  if (method === 'ewallet') return <Smartphone className="h-4 w-4 shrink-0" />;
  if (method === 'credit') return <BookOpen className="h-4 w-4 shrink-0" />;
  return <Wallet className="h-4 w-4 shrink-0" />;
}

// Single-tender payment method selector, cash tendered input, and change display.
export function CheckoutSinglePaymentSection({
  singleMethods,
  paymentMethod,
  totalAmount,
  tenderedInput,
  numericTendered,
  changeAmount,
  insufficientSingle,
  quickCashOptions,
  reference,
  symbol,
  onSelectMethod,
  onTenderedChange,
  onReferenceChange,
}: CheckoutSinglePaymentSectionProps) {
  return (
    <>
      <div className="space-y-2">
        <Label>Payment Method</Label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {singleMethods.map((method) => (
            <Button
              key={method}
              type="button"
              variant={paymentMethod === method ? 'default' : 'outline'}
              size="sm"
              title={getPaymentMethodLabel(method)}
              className="justify-start gap-1.5 px-2.5"
              onClick={() => onSelectMethod(method)}
            >
              {renderMethodIcon(method)}
              <span className="truncate">
                {method === 'credit' ? 'Utang' : getPaymentMethodLabel(method)}
              </span>
            </Button>
          ))}
        </div>
      </div>

      {paymentMethod === 'cash' && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="tendered-amount">Amount Tendered ({symbol})</Label>
            <Input
              id="tendered-amount"
              type="number"
              step="0.01"
              min="0"
              value={tenderedInput}
              onChange={(e) => onTenderedChange(e.target.value)}
              onBlur={() =>
                onTenderedChange(formatDecimalInput(tenderedInput, { min: 0 }) || '0.00')
              }
              className="h-11 font-mono text-lg font-semibold"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {quickCashOptions.map((amt) => (
              <Button
                key={amt}
                type="button"
                size="sm"
                variant="secondary"
                className="font-mono text-xs"
                onClick={() => onTenderedChange(amt.toFixed(2))}
              >
                {formatCurrency(amt, symbol)}
              </Button>
            ))}
          </div>

          <div
            className={`flex items-center justify-between rounded-md border px-3.5 py-2.5 ${
              insufficientSingle
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
            }`}
          >
            <span className="text-xs font-medium">
              {insufficientSingle ? 'Shortage' : 'Change Due'}
            </span>
            <span className="font-mono text-lg font-bold">
              {insufficientSingle
                ? formatCurrency(roundCurrency(totalAmount - numericTendered), symbol)
                : formatCurrency(changeAmount, symbol)}
            </span>
          </div>
        </div>
      )}

      {paymentMethod !== 'cash' && paymentMethod !== 'credit' && (
        <div className="space-y-1.5">
          <Label htmlFor="pay-ref">Approval / Reference Number (Optional)</Label>
          <Input
            id="pay-ref"
            placeholder="e.g., POS approval code or e-wallet ref"
            value={reference}
            onChange={(e) => onReferenceChange(e.target.value)}
          />
        </div>
      )}
    </>
  );
}
