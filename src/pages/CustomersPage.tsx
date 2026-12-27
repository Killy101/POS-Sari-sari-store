import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { BookPlus, Plus, Search, Trash2, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import type { CustomerWithStats } from '@/types/models';
import { repositories } from '@/data/repositories';
import { customerFormSchema } from '@/lib/validation';
import { useAuthStore } from '@/store/useAuthStore';
import { useAppStore } from '@/store/useAppStore';
import { usePosStore } from '@/store/usePosStore';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { usePagination } from '@/hooks/usePagination';
import { formatCurrency, roundCurrency } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { TablePagination } from '@/components/ui/table-pagination';
import { EmptyState } from '@/components/ui/empty-state';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { BulkActionBar } from '@/components/ui/bulk-action-bar';
import { TrashBinModal } from '@/components/ui/trash-bin-modal';
import { CustomersTable } from '@/components/customers/CustomersTable';
import { CustomerFormDialog } from '@/components/customers/CustomerFormDialog';
import { CustomerLedgerDialog } from '@/components/customers/CustomerLedgerDialog';
import { CustomerUtangPayModal } from '@/components/customers/CustomerUtangPayModal';
import { CustomerManualUtangModal } from '@/components/customers/CustomerManualUtangModal';

export function CustomersPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user)!;
  const { settings, dataVersion, bumpDataVersion } = useAppStore();
  const setPosCustomer = usePosStore((s) => s.setCustomer);
  const symbol = settings?.general.currencySymbol ?? '₱';

  const [customers, setCustomers] = useState<CustomerWithStats[]>([]);
  const [allCustomers, setAllCustomers] = useState<CustomerWithStats[]>([]);
  const [deletedCustomers, setDeletedCustomers] = useState<CustomerWithStats[]>([]);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 200);
  const requestIdRef = useRef(0);
  const [utangFilter, setUtangFilter] = useState<'all' | 'with_utang' | 'clear'>('all');
  const [purchaseFilter, setPurchaseFilter] = useState<'all' | 'has_purchases' | 'none'>('all');
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerWithStats | null>(null);
  const [initialUtangInput, setInitialUtangInput] = useState('');
  const [initialUtangNotes, setInitialUtangNotes] = useState('');
  const [ledgerCustomer, setLedgerCustomer] = useState<CustomerWithStats | null>(null);
  const [payCustomer, setPayCustomer] = useState<CustomerWithStats | null>(null);
  const [manualUtangOpen, setManualUtangOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [softDeleteIds, setSoftDeleteIds] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);

  const isAdmin = user.role === 'admin';

  const form = useForm({
    resolver: zodResolver(customerFormSchema),
    defaultValues: { name: '', phone: '', email: '', address: '', notes: '' },
  });

  const loadCustomers = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    try {
      const [list, fullList, trashed] = await Promise.all([
        repositories.customers.getAll(debouncedSearch),
        debouncedSearch.trim() ? repositories.customers.getAll() : Promise.resolve(null),
        isAdmin ? repositories.customers.getDeleted() : Promise.resolve([]),
      ]);
      if (reqId !== requestIdRef.current) return;
      setCustomers(list);
      setAllCustomers(fullList ?? list);
      setDeletedCustomers(trashed);
      const validIds = new Set(list.map((c) => c.id));
      setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      toast.error(err instanceof Error ? err.message : 'Unable to load customers.');
    } finally {
      if (reqId === requestIdRef.current) setLoading(false);
    }
  }, [debouncedSearch, isAdmin]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers, dataVersion]);

  const openCreate = () => {
    setEditing(null);
    setInitialUtangInput('');
    setInitialUtangNotes('');
    form.reset({ name: '', phone: '', email: '', address: '', notes: '' });
    setFormOpen(true);
  };

  const openEdit = (c: CustomerWithStats) => {
    setEditing(c);
    setInitialUtangInput('');
    setInitialUtangNotes('');
    form.reset({
      name: c.name,
      phone: c.phone ?? '',
      email: c.email ?? '',
      address: c.address ?? '',
      notes: c.notes ?? '',
    });
    setFormOpen(true);
  };

  const handleSave = form.handleSubmit(async (values) => {
    try {
      if (editing) {
        await repositories.customers.update(editing.id, values, user);
        toast.success(`Updated customer "${values.name}".`);
      } else {
        const parsedUtang = roundCurrency(parseFloat(initialUtangInput) || 0);
        if (parsedUtang < 0) {
          toast.warning('Initial utang balance cannot be negative.');
          return;
        }
        await repositories.customers.create(
          {
            ...values,
            initialUtangAmount: isAdmin && parsedUtang > 0 ? parsedUtang : undefined,
            initialUtangNotes:
              isAdmin && parsedUtang > 0 ? initialUtangNotes.trim() || null : undefined,
          },
          user
        );
        toast.success(
          isAdmin && parsedUtang > 0
            ? `Added "${values.name}" with ${formatCurrency(parsedUtang, symbol)} utang balance.`
            : `Added customer "${values.name}".`
        );
      }
      setFormOpen(false);
      bumpDataVersion();
      await loadCustomers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save customer.');
    }
  });

  const handleAssignToPos = (customer: CustomerWithStats) => {
    setPosCustomer(customer);
    toast.success(`Assigned "${customer.name}" to POS for cash or utang checkout.`);
    navigate('/pos');
  };

  const filteredCustomers = useMemo(() => {
    return customers.filter((c) => {
      if (utangFilter === 'with_utang' && c.utangBalance <= 0) return false;
      if (utangFilter === 'clear' && c.utangBalance > 0) return false;
      if (purchaseFilter === 'has_purchases' && c.totalPurchases <= 0) return false;
      if (purchaseFilter === 'none' && c.totalPurchases > 0) return false;
      return true;
    });
  }, [customers, utangFilter, purchaseFilter]);

  const pagination = usePagination(filteredCustomers, 20, [
    search,
    utangFilter,
    purchaseFilter,
  ]);

  const hasActiveFilters =
    Boolean(search.trim()) || utangFilter !== 'all' || purchaseFilter !== 'all';

  const clearFilters = () => {
    setSearch('');
    setUtangFilter('all');
    setPurchaseFilter('all');
  };

  const totalReceivables = roundCurrency(
    allCustomers.reduce((sum, c) => sum + c.utangBalance, 0)
  );
  const activeUtangAccounts = allCustomers.filter((c) => c.utangBalance > 0).length;

  const allPageSelected =
    pagination.items.length > 0 && pagination.items.every((c) => selectedIds.includes(c.id));

  const toggleSelectPage = () => {
    if (allPageSelected) {
      const pageSet = new Set(pagination.items.map((c) => c.id));
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pagination.items.map((c) => c.id)])));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleConfirmSoftDelete = async () => {
    if (!softDeleteIds?.length) return;
    setDeleting(true);
    try {
      const res = await repositories.customers.softDelete(softDeleteIds, user);
      if (res.processedIds.length > 0) {
        toast.success(`Moved ${res.processedIds.length} customer(s) to Trash.`);
      }
      if (res.skipped.length > 0) {
        toast.warning(res.skipped[0].reason);
      }
      setSoftDeleteIds(null);
      setSelectedIds((prev) => prev.filter((id) => !res.processedIds.includes(id)));
      bumpDataVersion();
      await loadCustomers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to move customer(s) to Trash.');
    } finally {
      setDeleting(false);
    }
  };

  const handleRestoreCustomers = async (ids: string[]) => {
    const res = await repositories.customers.restore(ids, user);
    if (res.processedIds.length > 0) {
      toast.success(`Restored ${res.processedIds.length} customer(s) from Trash.`);
    }
    if (res.skipped.length > 0) {
      toast.warning(res.skipped[0].reason);
    }
    bumpDataVersion();
    await loadCustomers();
  };

  const handleHardDeleteCustomers = async (ids: string[]) => {
    const res = await repositories.customers.hardDelete(ids, user);
    if (res.processedIds.length > 0) {
      toast.success(`Permanently deleted ${res.processedIds.length} customer(s).`);
    }
    if (res.skipped.length > 0) {
      toast.warning(res.skipped[0].reason);
    }
    bumpDataVersion();
    await loadCustomers();
  };

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-3rem)] lg:overflow-hidden">
      <PageHeader
        className="mb-0"
        title="Customer Ledger"
        description="Register store customers, track utang balances and cash/utang split sales, record repayments, and start POS transactions."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setTrashOpen(true)}
                  title="View soft-deleted customers"
                >
                  <Trash2 className="h-4 w-4 text-red-600" />
                  Trash
                  {deletedCustomers.length > 0 && (
                    <Badge variant="secondary" className="ml-1 px-1.5 py-0 font-mono text-[10px]">
                      {deletedCustomers.length}
                    </Badge>
                  )}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={allCustomers.length === 0}
                  onClick={() => setManualUtangOpen(true)}
                >
                  <BookPlus className="h-4 w-4" />
                  Add Manual Utang
                </Button>
              </>
            )}
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Add Customer
            </Button>
          </div>
        }
      />

      <div className="grid shrink-0 gap-2.5 sm:grid-cols-3">
        <Card>
          <CardContent className="px-3.5 py-2.5">
            <p className="text-[11px] text-muted-foreground">Registered Customers</p>
            <p className="mt-0.5 font-mono text-lg font-bold">{allCustomers.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="px-3.5 py-2.5">
            <p className="text-[11px] text-muted-foreground">Accounts with Utang Balance</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-amber-700">
              {activeUtangAccounts}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="px-3.5 py-2.5">
            <p className="text-[11px] text-muted-foreground">Total Outstanding Utang</p>
            <p className="mt-0.5 font-mono text-lg font-bold text-amber-800">
              {formatCurrency(totalReceivables, symbol)}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <CardContent className="flex min-h-0 flex-1 flex-col p-3.5">
          <div className="mb-3 grid shrink-0 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
            <div className="relative sm:col-span-2 lg:col-span-6">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search customers"
                placeholder="Search customer by name, phone, email..."
                className="pl-9"
              />
            </div>

            <div className="lg:col-span-3">
              <Select
                value={utangFilter}
                onValueChange={(v) => setUtangFilter(v as 'all' | 'with_utang' | 'clear')}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Utang Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Balances</SelectItem>
                  <SelectItem value="with_utang">With Utang Balance</SelectItem>
                  <SelectItem value="clear">No Utang Balance</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-1.5 lg:col-span-3">
              <Select
                value={purchaseFilter}
                onValueChange={(v) => setPurchaseFilter(v as 'all' | 'has_purchases' | 'none')}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Purchase Activity" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Activity</SelectItem>
                  <SelectItem value="has_purchases">Has Purchases</SelectItem>
                  <SelectItem value="none">No Purchases Yet</SelectItem>
                </SelectContent>
              </Select>
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  title="Clear filters"
                  aria-label="Clear customer filters"
                  className="shrink-0"
                  onClick={clearFilters}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>

          {isAdmin && (
            <BulkActionBar
              selectedCount={selectedIds.length}
              itemLabel="customer"
              onClear={() => setSelectedIds([])}
              onBulkDelete={() => setSoftDeleteIds(selectedIds)}
              disabled={deleting}
            />
          )}

          {loading ? (
            <div className="space-y-2 py-6">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded bg-slate-100" />
              ))}
            </div>
          ) : filteredCustomers.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No customers found"
              description="Adjust filters or add customer profiles to track purchases and utang credit balances."
            />
          ) : (
            <>
              <CustomersTable
                items={pagination.items}
                isAdmin={isAdmin}
                symbol={symbol}
                selectedIds={selectedIds}
                allPageSelected={allPageSelected}
                onToggleSelectPage={toggleSelectPage}
                onToggleSelectOne={toggleSelectOne}
                onAssignToPos={handleAssignToPos}
                onOpenLedger={setLedgerCustomer}
                onOpenPay={setPayCustomer}
                onEdit={openEdit}
                onDelete={(id) => setSoftDeleteIds([id])}
              />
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

      <CustomerFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        editing={editing}
        isAdmin={isAdmin}
        symbol={symbol}
        form={form}
        initialUtangInput={initialUtangInput}
        initialUtangNotes={initialUtangNotes}
        onInitialUtangChange={setInitialUtangInput}
        onInitialUtangNotesChange={setInitialUtangNotes}
        onSubmit={handleSave}
      />

      <CustomerLedgerDialog
        customer={ledgerCustomer}
        open={Boolean(ledgerCustomer)}
        onOpenChange={(open) => {
          if (!open) setLedgerCustomer(null);
        }}
        symbol={symbol}
        settings={settings}
        user={user}
        onStartPosUtang={(c) => {
          setLedgerCustomer(null);
          handleAssignToPos(c);
        }}
        onLedgerUpdated={async () => {
          bumpDataVersion();
          await loadCustomers();
        }}
      />

      <CustomerUtangPayModal
        customer={payCustomer}
        open={Boolean(payCustomer)}
        onOpenChange={(open) => {
          if (!open) setPayCustomer(null);
        }}
        symbol={symbol}
        user={user}
        onPaymentRecorded={async () => {
          bumpDataVersion();
          await loadCustomers();
        }}
      />

      {isAdmin && (
        <>
          <CustomerManualUtangModal
            open={manualUtangOpen}
            onOpenChange={setManualUtangOpen}
            customers={allCustomers}
            symbol={symbol}
            user={user}
            onRecorded={async () => {
              bumpDataVersion();
              await loadCustomers();
            }}
          />

          <ConfirmDialog
            open={Boolean(softDeleteIds?.length)}
            onOpenChange={(open) => {
              if (!open) setSoftDeleteIds(null);
            }}
            title={
              softDeleteIds && softDeleteIds.length > 1
                ? `Move ${softDeleteIds.length} customers to Trash?`
                : 'Move customer to Trash?'
            }
            description="Trashed customers are hidden from POS and Customer Ledger. Their utang ledger history is preserved if restored, or deleted permanently when emptied from Trash."
            confirmLabel="Move to Trash"
            variant="destructive"
            isLoading={deleting}
            onConfirm={handleConfirmSoftDelete}
          />

          <TrashBinModal
            open={trashOpen}
            onOpenChange={setTrashOpen}
            title="Customer Ledger Trash Bin"
            description="Restore soft-deleted customers with their utang balances intact, or permanently remove them."
            itemLabel="customer"
            items={deletedCustomers.map((c) => ({
              id: c.id,
              title: c.name,
              badge:
                c.utangBalance > 0
                  ? `Utang: ${formatCurrency(c.utangBalance, symbol)}`
                  : undefined,
              subtitle: [c.phone, c.address].filter(Boolean).join(' · ') || 'No contact info',
              deletedAt: c.deletedAt,
            }))}
            onRestore={handleRestoreCustomers}
            onHardDelete={handleHardDeleteCustomers}
          />
        </>
      )}
    </div>
  );
}
