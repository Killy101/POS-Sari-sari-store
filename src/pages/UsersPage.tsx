import { useCallback, useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { KeyRound, Pencil, Plus, Power, Search, UserCog } from 'lucide-react';
import { toast } from 'sonner';
import type { PublicUser, UserRole } from '@/types/models';
import { repositories } from '@/data/repositories';
import { createUserSchema, resetPasswordSchema, updateUserSchema } from '@/lib/validation';
import { useAuthStore } from '@/store/useAuthStore';
import { useAppStore } from '@/store/useAppStore';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { usePagination } from '@/hooks/usePagination';
import { formatDateTime } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TablePagination } from '@/components/ui/table-pagination';
import { ActiveStatusBadge } from '@/components/ui/status-badge';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';

export function UsersPage() {
  const currentUser = useAuthStore((s) => s.user)!;
  const refreshUser = useAuthStore((s) => s.refreshUser);
  const { dataVersion, bumpDataVersion } = useAppStore();

  const [users, setUsers] = useState<PublicUser[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [editUser, setEditUser] = useState<PublicUser | null>(null);
  const [resetTarget, setResetTarget] = useState<PublicUser | null>(null);
  const [toggleTarget, setToggleTarget] = useState<PublicUser | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const createForm = useForm({
    resolver: zodResolver(createUserSchema),
    defaultValues: {
      fullName: '',
      username: '',
      email: '',
      role: 'user' as UserRole,
      password: '',
      overridePin: '',
    },
  });

  const editForm = useForm({
    resolver: zodResolver(updateUserSchema),
    defaultValues: {
      fullName: '',
      username: '',
      email: '',
      role: 'user' as UserRole,
      overridePin: '',
    },
  });

  const resetForm = useForm({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '', confirmPassword: '' },
  });

  const debouncedSearch = useDebouncedValue(search, 200);
  const requestIdRef = useRef(0);

  const loadUsers = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    try {
      const list = await repositories.users.getAll(debouncedSearch);
      if (reqId !== requestIdRef.current) return;
      setUsers(list);
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      toast.error(err instanceof Error ? err.message : 'Unable to load users.');
    } finally {
      if (reqId === requestIdRef.current) setLoading(false);
    }
  }, [debouncedSearch]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers, dataVersion]);

  const pagination = usePagination(users, 20, [debouncedSearch]);

  const handleCreate = createForm.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await repositories.users.create(values, currentUser);
      toast.success(`Created ${values.role} account "${values.username}".`);
      setCreateOpen(false);
      bumpDataVersion();
      await loadUsers();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create user.';
      setFormError(msg);
      toast.error(msg);
    }
  });

  const handleEdit = editForm.handleSubmit(async (values) => {
    if (!editUser) return;
    setFormError(null);
    try {
      const updated = await repositories.users.update(editUser.id, values, currentUser);
      if (updated.id === currentUser.id) refreshUser(updated);
      toast.success(`Updated user "${updated.username}".`);
      setEditUser(null);
      bumpDataVersion();
      await loadUsers();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update user.';
      setFormError(msg);
      toast.error(msg);
    }
  });

  const handleResetPassword = resetForm.handleSubmit(async (values) => {
    if (!resetTarget) return;
    try {
      await repositories.users.resetPassword(resetTarget.id, values.password, currentUser);
      toast.success(`Password reset for "${resetTarget.username}".`);
      setResetTarget(null);
      resetForm.reset();
      bumpDataVersion();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to reset password.');
    }
  });

  const [toggling, setToggling] = useState(false);

  const handleToggleActive = async () => {
    if (!toggleTarget || toggling) return;
    setToggling(true);
    try {
      await repositories.users.toggleActive(toggleTarget.id, !toggleTarget.isActive, currentUser);
      toast.success(
        `${toggleTarget.isActive ? 'Deactivated' : 'Reactivated'} "${toggleTarget.username}".`
      );
      setToggleTarget(null);
      bumpDataVersion();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update account status.');
    } finally {
      setToggling(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-3rem)] lg:overflow-hidden">
      <PageHeader
        className="mb-0"
        title="User Management"
        description="Manage store accounts, Admin and User role assignments, and password resets."
        actions={
          <Button
            size="sm"
            onClick={() => {
              setFormError(null);
              createForm.reset({
                fullName: '',
                username: '',
                email: '',
                role: 'user',
                password: '',
                overridePin: '',
              });
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Create User
          </Button>
        }
      />

      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <CardContent className="flex min-h-0 flex-1 flex-col p-3.5">
          <div className="mb-3 max-w-sm shrink-0">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search users"
                placeholder="Search by name, username, email, or role..."
                className="pl-9"
              />
            </div>
          </div>

          {loading ? (
            <div className="space-y-2 py-6">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded bg-slate-100" />
              ))}
            </div>
          ) : users.length === 0 ? (
            <EmptyState icon={UserCog} title="No users matched your search" />
          ) : (
            <>
            <Table containerClassName="min-h-0 flex-1 overflow-auto rounded-md border border-border">
              <TableHeader className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_hsl(var(--border))]">
                <TableRow>
                  <TableHead>Full Name</TableHead>
                  <TableHead>Username</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last Login</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagination.items.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell className="text-xs font-semibold">{u.fullName}</TableCell>
                    <TableCell className="font-mono text-xs">{u.username}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{u.email}</TableCell>
                    <TableCell>
                      <Badge
                        variant={u.role === 'admin' ? 'default' : 'secondary'}
                        className="capitalize"
                      >
                        {u.role}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <ActiveStatusBadge isActive={u.isActive} />
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDateTime(u.lastLoginAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Edit user and role"
                          aria-label={`Edit ${u.username}`}
                          onClick={() => {
                            setFormError(null);
                            setEditUser(u);
                            editForm.reset({
                              fullName: u.fullName,
                              username: u.username,
                              email: u.email,
                              role: u.role,
                              overridePin: '',
                            });
                          }}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Reset password"
                          aria-label={`Reset password for ${u.username}`}
                          onClick={() => {
                            resetForm.reset({ password: '', confirmPassword: '' });
                            setResetTarget(u);
                          }}
                        >
                          <KeyRound className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title={u.isActive ? 'Deactivate user' : 'Reactivate user'}
                          aria-label={`Toggle active for ${u.username}`}
                          disabled={u.id === currentUser.id}
                          onClick={() => setToggleTarget(u)}
                        >
                          <Power className="h-4 w-4 text-muted-foreground" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <TablePagination
              className="mt-3 shrink-0"
              page={pagination.page}
              totalPages={pagination.totalPages}
              totalItems={pagination.totalItems}
              startIndex={pagination.startIndex}
              endIndex={pagination.endIndex}
              onPageChange={pagination.setPage}
            />
            </>
          )}
        </CardContent>
      </Card>

      {/* Create user dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Create Store User</DialogTitle>
            <DialogDescription>Assign Admin or User permissions.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-3">
            {formError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {formError}
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="nu-name">Full Name</Label>
              <Input id="nu-name" placeholder="Staff display name" {...createForm.register('fullName')} />
              {createForm.formState.errors.fullName && (
                <p className="text-xs text-red-600">{createForm.formState.errors.fullName.message}</p>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="nu-user">Username</Label>
                <Input id="nu-user" placeholder="user4" {...createForm.register('username')} />
                {createForm.formState.errors.username && (
                  <p className="text-xs text-red-600">{createForm.formState.errors.username.message}</p>
                )}
              </div>
              <div className="space-y-1">
                <Label>Role</Label>
                <Select
                  value={createForm.watch('role')}
                  onValueChange={(v) => createForm.setValue('role', v as UserRole)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="user">User</SelectItem>
                    <SelectItem value="admin">Admin</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="nu-email">Email</Label>
              <Input id="nu-email" type="email" placeholder="user@demo.local" {...createForm.register('email')} />
              {createForm.formState.errors.email && (
                <p className="text-xs text-red-600">{createForm.formState.errors.email.message}</p>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="nu-pass">Initial Password</Label>
                <Input id="nu-pass" type="password" {...createForm.register('password')} />
                {createForm.formState.errors.password && (
                  <p className="text-xs text-red-600">{createForm.formState.errors.password.message}</p>
                )}
              </div>
              {createForm.watch('role') === 'admin' && (
                <div className="space-y-1">
                  <Label htmlFor="nu-pin">Override PIN (4-6 digits)</Label>
                  <Input id="nu-pin" type="password" placeholder="Optional" {...createForm.register('overridePin')} />
                  {createForm.formState.errors.overridePin && (
                    <p className="text-xs text-red-600">{createForm.formState.errors.overridePin.message}</p>
                  )}
                </div>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createForm.formState.isSubmitting}>
                {createForm.formState.isSubmitting ? 'Creating...' : 'Create User'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit user dialog */}
      <Dialog
        open={Boolean(editUser)}
        onOpenChange={(open) => {
          if (!open) setEditUser(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit User — {editUser?.username}</DialogTitle>
            <DialogDescription>Update profile details or change role assignment.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEdit} className="space-y-3">
            {formError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {formError}
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="eu-name">Full Name</Label>
              <Input id="eu-name" {...editForm.register('fullName')} />
              {editForm.formState.errors.fullName && (
                <p className="text-xs text-red-600">{editForm.formState.errors.fullName.message}</p>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="eu-user">Username</Label>
                <Input id="eu-user" {...editForm.register('username')} />
                {editForm.formState.errors.username && (
                  <p className="text-xs text-red-600">
                    {editForm.formState.errors.username.message}
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <Label>Role</Label>
                <Select
                  value={editForm.watch('role')}
                  onValueChange={(v) => editForm.setValue('role', v as UserRole)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="user">User</SelectItem>
                    <SelectItem value="admin">Admin</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="eu-email">Email</Label>
              <Input id="eu-email" type="email" {...editForm.register('email')} />
              {editForm.formState.errors.email && (
                <p className="text-xs text-red-600">{editForm.formState.errors.email.message}</p>
              )}
            </div>
            {editForm.watch('role') === 'admin' && (
              <div className="space-y-1">
                <Label htmlFor="eu-pin">New Override PIN (4-6 digits)</Label>
                <Input
                  id="eu-pin"
                  type="password"
                  placeholder="Leave blank to keep current PIN"
                  {...editForm.register('overridePin')}
                />
                {editForm.formState.errors.overridePin && (
                  <p className="text-xs text-red-600">
                    {editForm.formState.errors.overridePin.message}
                  </p>
                )}
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditUser(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={editForm.formState.isSubmitting}>
                {editForm.formState.isSubmitting ? 'Saving...' : 'Save Changes'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reset password dialog */}
      <Dialog
        open={Boolean(resetTarget)}
        onOpenChange={(open) => {
          if (!open) setResetTarget(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Reset Password</DialogTitle>
            <DialogDescription>
              Set a new password for <span className="font-mono font-semibold">{resetTarget?.username}</span>.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleResetPassword} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="rp-new">New Password</Label>
              <Input id="rp-new" type="password" {...resetForm.register('password')} />
              {resetForm.formState.errors.password && (
                <p className="text-xs text-red-600">{resetForm.formState.errors.password.message}</p>
              )}
            </div>
            <div className="space-y-1">
              <Label htmlFor="rp-confirm">Confirm Password</Label>
              <Input id="rp-confirm" type="password" {...resetForm.register('confirmPassword')} />
              {resetForm.formState.errors.confirmPassword && (
                <p className="text-xs text-red-600">
                  {resetForm.formState.errors.confirmPassword.message}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setResetTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={resetForm.formState.isSubmitting}>
                {resetForm.formState.isSubmitting ? 'Resetting...' : 'Reset Password'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        onOpenChange={(open) => {
          if (!open) setToggleTarget(null);
        }}
        title={toggleTarget?.isActive ? 'Deactivate user account?' : 'Reactivate user account?'}
        description={
          toggleTarget?.isActive
            ? `"${toggleTarget.username}" will no longer be able to sign in.`
            : `"${toggleTarget?.username}" will regain access with their assigned role.`
        }
        confirmLabel={toggleTarget?.isActive ? 'Deactivate' : 'Reactivate'}
        variant={toggleTarget?.isActive ? 'destructive' : 'default'}
        isLoading={toggling}
        onConfirm={handleToggleActive}
      />
    </div>
  );
}
