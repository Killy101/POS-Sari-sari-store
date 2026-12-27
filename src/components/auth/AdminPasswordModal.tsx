import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { toast } from 'sonner';
import type { PublicUser } from '@/types/models';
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
import { Label } from '@/components/ui/label';

interface AdminPasswordModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description: string;
  confirmLabel?: string;
  onAuthorized: (admin: PublicUser) => void | Promise<void>;
}

// Prompts for admin credentials and returns the verified admin actor on success.
export function AdminPasswordModal({
  open,
  onOpenChange,
  title = 'Admin Password Required',
  description,
  confirmLabel = 'Authorize',
  onAuthorized,
}: AdminPasswordModalProps) {
  const [adminUser, setAdminUser] = useState('admin');
  const [adminSecret, setAdminSecret] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    if (open) {
      setAdminUser('admin');
      setAdminSecret('');
      setError(null);
      setVerifying(false);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!adminUser.trim() || !adminSecret.trim()) {
      const msg = 'Enter an admin username and password.';
      setError(msg);
      return;
    }

    setVerifying(true);
    try {
      const verified = await repositories.users.verifyAdminAuthorization(
        adminUser.trim(),
        adminSecret
      );
      if (!verified) {
        const msg = 'Invalid admin password or override PIN.';
        setError(msg);
        toast.error(msg);
        return;
      }
      setAdminSecret('');
      await onAuthorized(verified);
      onOpenChange(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to verify admin credentials.';
      setError(msg);
      toast.error(msg);
    } finally {
      setVerifying(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-primary" />
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="admin-auth-user">Admin Username</Label>
            <Input
              id="admin-auth-user"
              value={adminUser}
              onChange={(e) => setAdminUser(e.target.value)}
              placeholder="admin"
              autoComplete="username"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="admin-auth-pass">Admin Password</Label>
            <Input
              id="admin-auth-pass"
              type="password"
              autoFocus
              value={adminSecret}
              onChange={(e) => setAdminSecret(e.target.value)}
              placeholder="Enter admin password or override PIN"
              autoComplete="current-password"
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={verifying}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={verifying}>
              {verifying ? 'Verifying...' : confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
