import { useEffect, useState } from 'react';
import { BookPlus } from 'lucide-react';
import { toast } from 'sonner';
import type { CustomerWithStats, PublicUser } from '@/types/models';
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
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';

interface CustomerManualUtangModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customers: CustomerWithStats[];
  initialCustomer?: CustomerWithStats | null;
  lockCustomer?: boolean;
  symbol: string;
  user: PublicUser;
  onRecorded: () => Promise<void>;
}

// Admin modal for recording verbal or manual customer utang balances outside POS checkout.
export function CustomerManualUtangModal({
  open,
  onOpenChange,
  customers,
  initialCustomer = null,
  lockCustomer = false,
  symbol,
  user,
  onRecorded,
}: CustomerManualUtangModalProps) {
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [amountInput, setAmountInput] = useState('');
  const [notes, setNotes] = useState('');
  const [reference, setReference] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setSelectedCustomerId(initialCustomer?.id ?? '');
      setAmountInput('');
      setNotes('');
      setReference('');
    }
  }, [open, initialCustomer]);

  const activeCustomer =
    (lockCustomer && initialCustomer) ||
    customers.find((c) => c.id === selectedCustomerId) ||
    initialCustomer ||
    null;

  const numericAmount = roundCurrency(parseFloat(amountInput) || 0);
  const currentBalance = activeCustomer?.utangBalance ?? 0;
  const newBalance = roundCurrency(currentBalance + Math.max(0, numericAmount));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCustomer) {
      toast.warning('Select a customer first.');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      toast.warning('Enter a valid utang amount greater than zero.');
      return;
    }
    if (notes.trim().length < 2) {
      toast.warning('Describe the verbal utang or items taken.');
      return;
    }

    setSubmitting(true);
    try {
      await repositories.customers.recordManualUtang(
        {
          customerId: activeCustomer.id,
          amount: numericAmount,
          notes: notes.trim(),
          referenceNumber: reference.trim() || null,
        },
        user
      );
      toast.success(
        `Added manual utang of ${formatCurrency(numericAmount, symbol)} for ${activeCustomer.name}.`
      );
      onOpenChange(false);
      await onRecorded();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to record manual utang.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BookPlus className="h-4 w-4 text-amber-700" />
            Add Manual / Verbal Utang
          </DialogTitle>
          <DialogDescription>
            Record a verbal utang or previous notebook balance directly to a customer&apos;s ledger
            without creating a POS transaction.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {!lockCustomer ? (
            <div className="space-y-1.5">
              <Label>Customer</Label>
              <SearchableSelect
                value={selectedCustomerId}
                onValueChange={setSelectedCustomerId}
                options={customers.map((c) => ({
                  value: c.id,
                  label:
                    c.utangBalance > 0
                      ? `${c.name} (Bal: ${formatCurrency(c.utangBalance, symbol)})`
                      : c.name,
                  description: c.phone ?? undefined,
                  keywords: `${c.phone ?? ''} ${c.email ?? ''}`,
                }))}
                placeholder="Search or select customer..."
                searchPlaceholder="Search customer name or phone..."
                emptyText="No matching customer found."
                ariaLabel="Select customer for manual utang"
              />
            </div>
          ) : (
            activeCustomer && (
              <div className="rounded-md border border-border bg-slate-50 px-3 py-2 text-xs">
                <p className="font-semibold text-foreground">{activeCustomer.name}</p>
                <p className="text-[11px] text-muted-foreground">
                  {activeCustomer.phone ?? 'No phone on file'}
                </p>
              </div>
            )
          )}

          {activeCustomer && (
            <div className="grid grid-cols-1 gap-2.5 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs sm:grid-cols-2">
              <div>
                <p className="text-[11px] text-amber-800">Current Utang</p>
                <p className="mt-0.5 font-mono text-base font-bold text-amber-900">
                  {formatCurrency(currentBalance, symbol)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-amber-800">New Utang Balance</p>
                <p className="mt-0.5 font-mono text-base font-bold text-amber-950">
                  {formatCurrency(newBalance, symbol)}
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="mu-amount">Utang Amount ({symbol})</Label>
              <Input
                id="mu-amount"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="0.00"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                onBlur={() => setAmountInput((v) => formatDecimalInput(v, { min: 0 }))}
                className="h-10 font-mono text-base font-semibold"
                autoFocus={lockCustomer}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mu-ref">Reference (Optional)</Label>
              <Input
                id="mu-ref"
                placeholder="e.g., Notebook p. 12"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                className="h-10 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="mu-notes">Items / Verbal Utang Note</Label>
            <Textarea
              id="mu-notes"
              placeholder="e.g., 2kg rice, 1x cooking oil (verbal order)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              required
            />
            <p className="text-[11px] text-muted-foreground">
              Shown in the customer ledger and printed on the Utang Ledger Statement receipt.
            </p>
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
              disabled={submitting || !activeCustomer || numericAmount <= 0 || notes.trim().length < 2}
            >
              <BookPlus className="h-4 w-4" />
              {submitting
                ? 'Saving...'
                : `Add Utang (${formatCurrency(Math.max(0, numericAmount), symbol)})`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
