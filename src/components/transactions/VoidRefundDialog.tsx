import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import type { PublicUser, TransactionDetail } from '@/types/models';
import { repositories } from '@/data/repositories';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface VoidRefundDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transaction: TransactionDetail | null;
  action: 'void' | 'refund';
  currentUser: PublicUser;
  onCompleted: (updated: TransactionDetail) => void;
}

export function VoidRefundDialog({
  open,
  onOpenChange,
  transaction,
  action,
  currentUser,
  onCompleted,
}: VoidRefundDialogProps) {
  const [reason, setReason] = useState('');
  const [adminUser, setAdminUser] = useState('admin');
  const [adminSecret, setAdminSecret] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const needsAdminOverride = currentUser.role !== 'admin';

  useEffect(() => {
    if (open) {
      setReason('');
      setAdminUser('admin');
      setAdminSecret('');
      setError(null);
    }
  }, [open, transaction?.id, action]);

  if (!transaction) return null;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (reason.trim().length < 3) {
      const msg = 'Please enter a clear reason (at least 3 characters).';
      setError(msg);
      toast.warning(msg);
      return;
    }

    setSubmitting(true);
    try {
      let authorizer: PublicUser = currentUser;
      if (needsAdminOverride) {
        const verified = await repositories.users.verifyAdminAuthorization(adminUser, adminSecret);
        if (!verified) {
          const msg = 'Invalid admin credentials or override PIN.';
          setError(msg);
          toast.error(msg);
          setSubmitting(false);
          return;
        }
        authorizer = verified;
      }

      const updated =
        action === 'void'
          ? await repositories.transactions.voidTransaction(transaction.id, reason, authorizer)
          : await repositories.transactions.refundTransaction(transaction.id, reason, authorizer);

      toast.success(
        `Transaction ${updated.receiptNumber} marked as ${updated.status}. Registered stock restored.`
      );
      onCompleted(updated);
      onOpenChange(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to process request.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-red-700">
            <ShieldAlert className="h-4 w-4" />
            {action === 'void' ? 'Authorize Void Transaction' : 'Authorize Refund Transaction'}
          </DialogTitle>
          <DialogDescription>
            Receipt <span className="font-mono font-semibold">{transaction.receiptNumber}</span>.
            Inventory for registered products will be automatically restored and logged.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleConfirm} className="space-y-3.5">
          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="vr-reason">Reason for {action}</Label>
            <Textarea
              id="vr-reason"
              placeholder="Explain why this transaction is being reversed..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>

          {needsAdminOverride && (
            <div className="space-y-2.5 rounded-md border border-amber-200 bg-amber-50/70 p-3">
              <p className="text-xs font-semibold text-amber-900">
                Admin Authorization Required
              </p>
              <div className="space-y-1">
                <Label htmlFor="vr-admin">Admin Username</Label>
                <Input
                  id="vr-admin"
                  value={adminUser}
                  onChange={(e) => setAdminUser(e.target.value)}
                  className="bg-card"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="vr-secret">Admin Password or Override PIN</Label>
                <Input
                  id="vr-secret"
                  type="password"
                  placeholder="Enter admin password or override PIN"
                  value={adminSecret}
                  onChange={(e) => setAdminSecret(e.target.value)}
                  className="bg-card"
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={submitting}>
              {submitting
                ? 'Authorizing...'
                : action === 'void'
                  ? 'Confirm Void'
                  : 'Confirm Refund'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
