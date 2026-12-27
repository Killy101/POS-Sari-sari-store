import { useEffect, useState } from 'react';
import { Banknote } from 'lucide-react';
import { toast } from 'sonner';
import type { CustomerWithStats, PaymentMethod, PublicUser } from '@/types/models';
import { repositories } from '@/data/repositories';
import { formatCurrency, formatDecimalInput, roundCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface CustomerUtangPayModalProps {
  customer: CustomerWithStats | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  symbol: string;
  user: PublicUser;
  onPaymentRecorded: () => Promise<void>;
}

// Modal for recording full or partial repayments against a customer's utang ledger balance.
export function CustomerUtangPayModal({
  customer,
  open,
  onOpenChange,
  symbol,
  user,
  onPaymentRecorded,
}: CustomerUtangPayModalProps) {
  const [amountInput, setAmountInput] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && customer) {
      const roundedBalance = roundCurrency(customer.utangBalance);
      setAmountInput(roundedBalance > 0 ? roundedBalance.toFixed(2) : '');
      setPaymentMethod('cash');
      setReference('');
      setNotes('');
    }
  }, [open, customer]);

  if (!customer) return null;

  const roundedBalance = roundCurrency(customer.utangBalance);
  const numericAmount = roundCurrency(parseFloat(amountInput) || 0);
  const remainingAfter = roundCurrency(Math.max(0, roundedBalance - numericAmount));
  const exceedsBalance = numericAmount > roundedBalance + 0.005;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      toast.warning('Enter a valid repayment amount greater than zero.');
      return;
    }
    if (exceedsBalance) {
      toast.warning(
        `Amount cannot exceed outstanding balance (${formatCurrency(customer.utangBalance, symbol)}).`
      );
      return;
    }

    setSubmitting(true);
    try {
      await repositories.customers.recordRepayment(
        {
          customerId: customer.id,
          amount: numericAmount,
          paymentMethod,
          referenceNumber: reference.trim() || null,
          notes: notes.trim() || null,
        },
        user
      );
      toast.success(
        `Recorded ${formatCurrency(numericAmount, symbol)} utang payment for ${customer.name}.`
      );
      onOpenChange(false);
      await onPaymentRecorded();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to record repayment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Banknote className="h-4 w-4 text-emerald-700" />
            Pay Utang Balance
          </DialogTitle>
          <DialogDescription>
            Record a full or partial ledger repayment for{' '}
            <span className="font-semibold text-foreground">{customer.name}</span>.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-2.5 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs sm:grid-cols-2">
            <div>
              <p className="text-[11px] text-amber-800">Current Utang Balance</p>
              <p className="mt-0.5 font-mono text-base font-bold text-amber-900">
                {formatCurrency(customer.utangBalance, symbol)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-emerald-800">Balance After Payment</p>
              <p className="mt-0.5 font-mono text-base font-bold text-emerald-700">
                {formatCurrency(remainingAfter, symbol)}
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="pay-utang-amount">Payment Amount ({symbol})</Label>
              <div className="flex gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-8 px-2.5 text-[11px]"
                  onClick={() =>
                    setAmountInput(roundCurrency(roundedBalance / 2).toFixed(2))
                  }
                >
                  50%
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-8 px-2.5 text-[11px]"
                  onClick={() => setAmountInput(roundedBalance.toFixed(2))}
                >
                  Full Balance
                </Button>
              </div>
            </div>
            <Input
              id="pay-utang-amount"
              type="number"
              step="0.01"
              min="0.01"
              max={roundedBalance.toFixed(2)}
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              onBlur={() => setAmountInput((v) => formatDecimalInput(v, { min: 0 }))}
              className="h-10 font-mono text-base font-semibold"
              autoFocus
              required
            />
            {exceedsBalance && (
              <p className="text-xs text-red-600">
                Amount exceeds outstanding balance of {formatCurrency(customer.utangBalance, symbol)}.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Payment Method</Label>
              <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                <SelectTrigger className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="ewallet">E-Wallet</SelectItem>
                  <SelectItem value="card">Card</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="pay-utang-ref">Reference (Optional)</Label>
              <Input
                id="pay-utang-ref"
                placeholder="Receipt or e-wallet ref"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                className="text-xs"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="pay-utang-notes">Notes (Optional)</Label>
            <Input
              id="pay-utang-notes"
              placeholder="e.g., Partial bayad or full settlement"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="text-xs"
            />
          </div>

          <DialogFooter className="pt-1">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting || customer.utangBalance <= 0 || numericAmount <= 0 || exceedsBalance}
            >
              <Banknote className="h-4 w-4" />
              {submitting ? 'Saving...' : `Confirm Payment (${formatCurrency(numericAmount, symbol)})`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
