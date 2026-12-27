import type { UseFormReturn } from 'react-hook-form';
import type { CustomerWithStats } from '@/types/models';
import { formatDecimalInput } from '@/lib/utils';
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

export interface CustomerFormValues {
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
}

interface CustomerFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: CustomerWithStats | null;
  isAdmin: boolean;
  symbol: string;
  form: UseFormReturn<CustomerFormValues>;
  initialUtangInput: string;
  initialUtangNotes: string;
  onInitialUtangChange: (value: string) => void;
  onInitialUtangNotesChange: (value: string) => void;
  onSubmit: (e: React.FormEvent) => void;
}

// Add/Edit customer dialog with optional initial utang balance inputs for admins.
export function CustomerFormDialog({
  open,
  onOpenChange,
  editing,
  isAdmin,
  symbol,
  form,
  initialUtangInput,
  initialUtangNotes,
  onInitialUtangChange,
  onInitialUtangNotesChange,
  onSubmit,
}: CustomerFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit Customer' : 'Add Customer'}</DialogTitle>
          <DialogDescription>
            Collect only the operational details needed for store receipts and utang ledger tracking.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="cu-name">Customer Name</Label>
            <Input id="cu-name" placeholder="Full name or store account" {...form.register('name')} />
            {form.formState.errors.name && (
              <p className="text-xs text-red-600">{form.formState.errors.name.message}</p>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="cu-phone">Phone (Optional)</Label>
              <Input id="cu-phone" placeholder="09XX-XXX-XXXX" {...form.register('phone')} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cu-email">Email (Optional)</Label>
              <Input
                id="cu-email"
                type="email"
                placeholder="name@example.com"
                {...form.register('email')}
              />
              {form.formState.errors.email && (
                <p className="text-xs text-red-600">{form.formState.errors.email.message}</p>
              )}
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="cu-addr">Address (Optional)</Label>
            <Input id="cu-addr" placeholder="Street, Barangay" {...form.register('address')} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="cu-notes">Operational Notes (Optional)</Label>
            <Textarea
              id="cu-notes"
              placeholder="Credit terms or billing note..."
              {...form.register('notes')}
            />
          </div>
          {!editing && isAdmin && (
            <div className="space-y-2.5 rounded-md border border-amber-200 bg-amber-50/70 p-3">
              <div>
                <p className="text-xs font-semibold text-amber-900">
                  Initial / Verbal Utang Balance (Optional)
                </p>
                <p className="text-[11px] text-amber-800">
                  Record an existing notebook or verbal utang balance immediately without POS
                  checkout.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="cu-init-utang" className="text-xs">
                    Utang Amount ({symbol})
                  </Label>
                  <Input
                    id="cu-init-utang"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={initialUtangInput}
                    onChange={(e) => onInitialUtangChange(e.target.value)}
                    onBlur={() =>
                      onInitialUtangChange(formatDecimalInput(initialUtangInput, { min: 0 }))
                    }
                    className="bg-white font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="cu-init-utang-notes" className="text-xs">
                    Verbal / Items Note
                  </Label>
                  <Input
                    id="cu-init-utang-notes"
                    placeholder="e.g., 2kg rice (verbal)"
                    value={initialUtangNotes}
                    onChange={(e) => onInitialUtangNotesChange(e.target.value)}
                    className="bg-white text-xs"
                  />
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting
                ? 'Saving...'
                : editing
                  ? 'Save Changes'
                  : 'Add Customer'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
