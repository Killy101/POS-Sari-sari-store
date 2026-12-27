import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Download, Lock, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import type { ActivityActionType, ActivityLog, PublicUser, UserRole } from '@/types/models';
import { repositories } from '@/data/repositories';
import { exportToCsv } from '@/services/exportService';
import { useAppStore } from '@/store/useAppStore';
import { usePagination } from '@/hooks/usePagination';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { formatDateTime } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TablePagination } from '@/components/ui/table-pagination';
import { EmptyState } from '@/components/ui/empty-state';

const ACTION_LABELS: Record<ActivityActionType, { label: string; variant: 'default' | 'secondary' | 'success' | 'warning' | 'destructive' | 'info' }> = {
  login: { label: 'Login', variant: 'secondary' },
  logout: { label: 'Logout', variant: 'secondary' },
  product_registration: { label: 'Product Registered', variant: 'success' },
  product_modification: { label: 'Product Modified', variant: 'info' },
  price_change: { label: 'Price Change', variant: 'warning' },
  stock_adjustment: { label: 'Stock Adjustment', variant: 'warning' },
  transaction_completion: { label: 'Sale Completed', variant: 'success' },
  void: { label: 'Transaction Void', variant: 'destructive' },
  refund: { label: 'Transaction Refund', variant: 'destructive' },
  user_creation: { label: 'User Created', variant: 'info' },
  user_modification: { label: 'User Modified', variant: 'info' },
  user_deactivation: { label: 'User Deactivated', variant: 'destructive' },
  category_change: { label: 'Category Change', variant: 'secondary' },
  customer_change: { label: 'Customer Change', variant: 'secondary' },
  utang_repayment: { label: 'Utang Repayment', variant: 'success' },
  settings_change: { label: 'Settings Change', variant: 'warning' },
};

export function ActivityLogsPage() {
  const { dataVersion } = useAppStore();
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<'all' | ActivityActionType>('all');
  const [userFilter, setUserFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const debouncedSearch = useDebouncedValue(search, 200);
  const requestIdRef = useRef(0);

  const loadLogs = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    try {
      const [logRows, userRows] = await Promise.all([
        repositories.activityLogs.getAll({
          search: debouncedSearch,
          action: actionFilter,
          userId: userFilter,
          startDate: startDate ? `${startDate}T00:00:00` : undefined,
          endDate: endDate ? `${endDate}T23:59:59.999` : undefined,
        }),
        repositories.users.getAll(),
      ]);
      if (reqId !== requestIdRef.current) return;
      setLogs(logRows);
      setUsers(userRows);
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      toast.error(err instanceof Error ? err.message : 'Unable to load activity logs.');
    } finally {
      if (reqId === requestIdRef.current) setLoading(false);
    }
  }, [debouncedSearch, actionFilter, userFilter, startDate, endDate]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs, dataVersion]);

  const filteredLogs = useMemo(() => {
    if (roleFilter === 'all') return logs;
    return logs.filter((log) => log.userRole === roleFilter);
  }, [logs, roleFilter]);

  const pagination = usePagination(filteredLogs, 20, [
    search,
    actionFilter,
    userFilter,
    roleFilter,
    startDate,
    endDate,
  ]);

  const hasActiveFilters =
    Boolean(search.trim()) ||
    actionFilter !== 'all' ||
    userFilter !== 'all' ||
    roleFilter !== 'all' ||
    Boolean(startDate) ||
    Boolean(endDate);

  const clearFilters = () => {
    setSearch('');
    setActionFilter('all');
    setUserFilter('all');
    setRoleFilter('all');
    setStartDate('');
    setEndDate('');
  };

  const handleExport = () => {
    if (!filteredLogs.length) {
      toast.info('No logs to export.');
      return;
    }
    exportToCsv(
      `activity-logs-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { key: 'date', header: 'Date & Time' },
        { key: 'user', header: 'User' },
        { key: 'role', header: 'Role' },
        { key: 'action', header: 'Action' },
        { key: 'description', header: 'Description' },
        { key: 'reference', header: 'Reference' },
      ],
      filteredLogs.map((l) => ({
        date: formatDateTime(l.createdAt),
        user: l.userName,
        role: l.userRole,
        action: ACTION_LABELS[l.action]?.label ?? l.action,
        description: l.description,
        reference: l.referenceId ?? '',
      }))
    );
    toast.success(`Exported ${filteredLogs.length} activity log entries.`);
  };

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-3rem)] lg:overflow-hidden">
      <PageHeader
        className="mb-0"
        title="Activity Logs"
        description="Append-only operational audit trail tracking logins, sales, price updates, stock adjustments, voids, refunds, and user changes."
        actions={
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="gap-1 py-1">
              <Lock className="h-3 w-3" />
              Append-Only Audit Log
            </Badge>
            <Button variant="outline" size="sm" onClick={handleExport}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
          </div>
        }
      />

      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <CardContent className="flex min-h-0 flex-1 flex-col p-3.5">
          <div className="mb-3 grid shrink-0 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-12">
            <div className="relative sm:col-span-2 lg:col-span-3 xl:col-span-3">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search activity logs"
                placeholder="Search description, user, or ref..."
                className="pl-9"
              />
            </div>

            <div className="xl:col-span-2">
              <Select
                value={actionFilter}
                onValueChange={(v) => setActionFilter(v as 'all' | ActivityActionType)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="All Actions" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Actions</SelectItem>
                  {(Object.keys(ACTION_LABELS) as ActivityActionType[]).map((key) => (
                    <SelectItem key={key} value={key}>
                      {ACTION_LABELS[key].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="xl:col-span-2">
              <Select value={userFilter} onValueChange={setUserFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="All Users" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Users</SelectItem>
                  {users.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.fullName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="xl:col-span-2">
              <Select
                value={roleFilter}
                onValueChange={(v) => setRoleFilter(v as 'all' | UserRole)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="All Roles" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Roles</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                  <SelectItem value="user">User / Cashier</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="sm:col-span-2 lg:col-span-3 xl:col-span-3">
              <div className="grid grid-cols-2 gap-1.5 sm:flex sm:items-center">
                <Input
                  type="date"
                  aria-label="Start date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="min-w-0 flex-1"
                />
                <Input
                  type="date"
                  aria-label="End date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="min-w-0 flex-1"
                />
                {hasActiveFilters && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    title="Clear filters"
                    aria-label="Clear activity log filters"
                    className="col-span-2 shrink-0 sm:col-span-1"
                    onClick={clearFilters}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </div>

          {loading ? (
            <div className="space-y-2 py-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded bg-slate-100" />
              ))}
            </div>
          ) : filteredLogs.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="No matching activity logs"
              description="Adjust your search or date filter."
            />
          ) : (
            <>
              <Table containerClassName="min-h-0 flex-1 overflow-auto rounded-md border border-border">
                <TableHeader className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_hsl(var(--border))]">
                  <TableRow>
                    <TableHead>Date & Time</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead>Reference</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagination.items.map((log) => {
                  const cfg = ACTION_LABELS[log.action] ?? {
                    label: log.action,
                    variant: 'secondary' as const,
                  };
                  return (
                    <TableRow key={log.id}>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDateTime(log.createdAt)}
                      </TableCell>
                      <TableCell>
                        <p className="text-xs font-medium">{log.userName}</p>
                        <p className="text-[11px] capitalize text-muted-foreground">{log.userRole}</p>
                      </TableCell>
                      <TableCell>
                        <Badge variant={cfg.variant}>{cfg.label}</Badge>
                      </TableCell>
                      <TableCell className="max-w-md text-xs text-foreground">
                        {log.description}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {log.referenceId ?? '—'}
                      </TableCell>
                    </TableRow>
                  );
                })}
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
    </div>
  );
}
