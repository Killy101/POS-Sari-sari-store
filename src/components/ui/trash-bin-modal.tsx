import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { formatDateTime } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export interface TrashBinItem {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  deletedAt?: string | null;
}

interface TrashBinModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  itemLabel: string;
  items: TrashBinItem[];
  loading?: boolean;
  onRestore: (ids: string[]) => Promise<void>;
  onHardDelete: (ids: string[]) => Promise<void>;
}

function pluralizeLabel(label: string, count = 2): string {
  if (count === 1) return label;
  return label.endsWith('y') ? `${label.slice(0, -1)}ies` : `${label}s`;
}

// Reusable modal displaying soft-deleted records with single/bulk restore and permanent delete.
export function TrashBinModal({
  open,
  onOpenChange,
  title,
  description,
  itemLabel,
  items,
  loading = false,
  onRestore,
  onHardDelete,
}: TrashBinModalProps) {
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [hardDeleteTargetIds, setHardDeleteTargetIds] = useState<string[] | null>(null);

  useEffect(() => {
    if (open) {
      setSearch('');
      setSelectedIds([]);
      setHardDeleteTargetIds(null);
    }
  }, [open]);

  useEffect(() => {
    const valid = new Set(items.map((i) => i.id));
    setSelectedIds((prev) => prev.filter((id) => valid.has(id)));
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(q)) ||
        (item.badge && item.badge.toLowerCase().includes(q))
    );
  }, [items, search]);

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((item) => selectedIds.includes(item.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      const visible = new Set(filtered.map((i) => i.id));
      setSelectedIds((prev) => prev.filter((id) => !visible.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...filtered.map((i) => i.id)])));
    }
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const runRestore = async (ids: string[]) => {
    if (!ids.length) return;
    setBusy(true);
    try {
      await onRestore(ids);
      setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to restore selected item(s).');
    } finally {
      setBusy(false);
    }
  };

  const confirmHardDelete = async () => {
    if (!hardDeleteTargetIds?.length) return;
    setBusy(true);
    try {
      await onHardDelete(hardDeleteTargetIds);
      setSelectedIds((prev) => prev.filter((id) => !hardDeleteTargetIds.includes(id)));
      setHardDeleteTargetIds(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to permanently delete item(s).');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[88vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash2 className="h-4 w-4 text-red-600" />
              {title}
              <Badge variant="secondary" className="font-mono text-xs">
                {items.length}
              </Badge>
            </DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search deleted ${pluralizeLabel(itemLabel)}...`}
                className="h-8 pl-8 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {selectedIds.length > 0 && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    disabled={busy}
                    onClick={() => void runRestore(selectedIds)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restore Selected ({selectedIds.length})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    className="h-8 text-xs"
                    disabled={busy}
                    onClick={() => setHardDeleteTargetIds(selectedIds)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Permanently ({selectedIds.length})
                  </Button>
                </>
              )}
              {items.length > 0 && selectedIds.length === 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 border-red-200 text-xs text-red-700 hover:bg-red-50 hover:text-red-800"
                  disabled={busy}
                  onClick={() => setHardDeleteTargetIds(items.map((i) => i.id))}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Empty Trash
                </Button>
              )}
            </div>
          </div>

          <div className="max-h-[50vh] overflow-y-auto rounded-md border border-border">
            {loading ? (
              <div className="space-y-2 p-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-9 animate-pulse rounded bg-slate-100" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <EmptyState
                icon={Trash2}
                title={items.length === 0 ? 'Trash bin is empty' : 'No matching deleted items'}
                description={
                  items.length === 0
                    ? `Soft-deleted ${pluralizeLabel(itemLabel)} will appear here so you can restore or permanently delete them.`
                    : 'Try clearing your search filter.'
                }
                className="border-0 py-10"
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-9">
                      <input
                        type="checkbox"
                        aria-label="Select all deleted items"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAll}
                        className="h-4 w-4 cursor-pointer rounded border-border accent-primary"
                      />
                    </TableHead>
                    <TableHead className="capitalize">{itemLabel}</TableHead>
                    <TableHead>Deleted At</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <input
                          type="checkbox"
                          aria-label={`Select ${item.title}`}
                          checked={selectedIds.includes(item.id)}
                          onChange={() => toggleOne(item.id)}
                          className="h-4 w-4 cursor-pointer rounded border-border accent-primary"
                        />
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-foreground">
                            {item.title}
                          </span>
                          {item.badge && (
                            <Badge variant="outline" className="font-mono text-[10px]">
                              {item.badge}
                            </Badge>
                          )}
                        </div>
                        {item.subtitle && (
                          <p className="text-[11px] text-muted-foreground">{item.subtitle}</p>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {item.deletedAt ? formatDateTime(item.deletedAt) : '—'}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                            disabled={busy}
                            onClick={() => void runRestore([item.id])}
                          >
                            <RotateCcw className="h-3 w-3" />
                            Restore
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-red-600 hover:bg-red-50 hover:text-red-700"
                            title="Delete permanently"
                            aria-label={`Permanently delete ${item.title}`}
                            disabled={busy}
                            onClick={() => setHardDeleteTargetIds([item.id])}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>

          <DialogFooter>
            <Button type="button" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(hardDeleteTargetIds?.length)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setHardDeleteTargetIds(null);
        }}
        title={
          hardDeleteTargetIds && hardDeleteTargetIds.length > 1
            ? `Permanently delete ${hardDeleteTargetIds.length} ${pluralizeLabel(itemLabel, hardDeleteTargetIds.length)}?`
            : `Permanently delete this ${itemLabel}?`
        }
        description="This action cannot be undone. Selected records will be permanently removed from the database (historical completed sale receipts remain preserved)."
        confirmLabel="Delete Permanently"
        variant="destructive"
        isLoading={busy}
        onConfirm={confirmHardDelete}
      />
    </>
  );
}
