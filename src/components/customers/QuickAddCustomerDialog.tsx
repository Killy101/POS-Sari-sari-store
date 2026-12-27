import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import type { CustomerWithStats, PublicUser } from '@/types/models';
import { repositories } from '@/data/repositories';
import { customerFormSchema } from '@/lib/validation';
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

interface QuickAddCustomerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actor: PublicUser;
  onCreated: (customer: CustomerWithStats) => void;
}

export function QuickAddCustomerDialog({
  open,
  onOpenChange,
  actor,
  onCreated,
}: QuickAddCustomerDialogProps) {
  const [saving, setSaving] = useState(false);

  const form = useForm({
    resolver: zodResolver(customerFormSchema),
    defaultValues: { name: '', phone: '', email: '', address: '', notes: '' },
  });

  useEffect(() => {
    if (open) {
      form.reset({ name: '', phone: '', email: '', address: '', notes: '' });
    }
  }, [open, form]);

  const handleSubmit = form.handleSubmit(async (values) => {
    setSaving(true);
    try {
      const created = await repositories.customers.create(values, actor);
      const hydrated: CustomerWithStats = {
        ...created,
        totalPurchases: 0,
        totalSpending: 0,
        lastPurchaseAt: null,
        utangBalance: 0,
        totalUtangCharged: 0,
        totalUtangPaid: 0,
      };
      toast.success(`Added customer "${created.name}" and selected for checkout.`);
      onCreated(hydrated);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to register customer.');
    } finally {
      setSaving(false);
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-primary" />
            Add Customer for Utang
          </DialogTitle>
          <DialogDescription>
            Register a new customer permanently without leaving checkout. Your active cart will not
            be reset.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="qac-name">Full Name</Label>
            <Input
              id="qac-name"
              placeholder="e.g., Juan Dela Cruz"
              autoFocus
              {...form.register('name')}
            />
            {form.formState.errors.name && (
              <p className="text-xs text-red-600">{form.formState.errors.name.message}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="qac-phone">Contact Number</Label>
              <Input id="qac-phone" placeholder="09XX-XXX-XXXX" {...form.register('phone')} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="qac-email">Email (Optional)</Label>
              <Input
                id="qac-email"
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
            <Label htmlFor="qac-address">Address (Optional)</Label>
            <Input id="qac-address" placeholder="Street, Barangay" {...form.register('address')} />
          </div>

          <div className="space-y-1">
            <Label htmlFor="qac-notes">Notes (Optional)</Label>
            <Textarea
              id="qac-notes"
              placeholder="Credit limit note or billing detail..."
              {...form.register('notes')}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : 'Save & Select Customer'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
