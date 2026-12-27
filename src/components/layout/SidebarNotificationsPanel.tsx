import { useEffect, useState } from 'react';
import { AlertTriangle, Check, CheckCheck, Trash2 } from 'lucide-react';
import type { ProductWithInventory } from '@/types/models';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { StockStatusBadge } from '@/components/ui/status-badge';

export interface NotificationItem {
  item: ProductWithInventory;
  isRead: boolean;
}

interface SidebarNotificationsPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notifications: NotificationItem[];
  unreadCount: number;
  canViewInventory: boolean;
  onMarkRead: (ids: string[]) => void;
  onMarkAllRead: () => void;
  onDelete: (ids: string[]) => void;
  onDeleteAll: () => void;
  onOpenInventory: () => void;
}

// Viewport-safe stock alerts dialog accessible across desktop, tablet, and mobile screens.
export function SidebarNotificationsPanel({
  open,
  onOpenChange,
  notifications,
  unreadCount,
  canViewInventory,
  onMarkRead,
  onMarkAllRead,
  onDelete,
  onDeleteAll,
  onOpenInventory,
}: SidebarNotificationsPanelProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Drop stale selections whenever items are deleted or refreshed.
  useEffect(() => {
    const validIds = new Set(notifications.map((n) => n.item.id));
    setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [notifications]);

  const allSelected =
    notifications.length > 0 && notifications.every((n) => selectedIds.includes(n.item.id));

  const selectedUnreadIds = notifications
    .filter((n) => selectedIds.includes(n.item.id) && !n.isRead)
    .map((n) => n.item.id);

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(notifications.map((n) => n.item.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleBulkMarkRead = () => {
    if (!selectedUnreadIds.length) return;
    onMarkRead(selectedUnreadIds);
    setSelectedIds([]);
  };

  const handleBulkDelete = () => {
    if (!selectedIds.length) return;
    onDelete(selectedIds);
    setSelectedIds([]);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85dvh] max-w-md flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-4 py-3.5 pr-12">
          <DialogTitle className="flex items-center gap-2 text-sm">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <span>Notifications</span>
            {unreadCount > 0 && (
              <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                {unreadCount} unread
              </span>
            )}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Low stock and out-of-stock alerts requiring attention.
          </DialogDescription>
        </DialogHeader>

        {notifications.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-slate-50/80 px-4 py-2 text-xs">
            <label className="flex cursor-pointer select-none items-center gap-2 text-muted-foreground hover:text-foreground">
              <input
                type="checkbox"
                aria-label="Select all notifications"
                checked={allSelected}
                onChange={toggleSelectAll}
                className="h-4 w-4 cursor-pointer rounded border-border accent-primary"
              />
              <span>
                {selectedIds.length > 0 ? `${selectedIds.length} selected` : 'Select all'}
              </span>
            </label>

            <div className="flex items-center gap-1">
              {selectedIds.length > 0 ? (
                <>
                  <button
                    type="button"
                    disabled={selectedUnreadIds.length === 0}
                    onClick={handleBulkMarkRead}
                    className="inline-flex min-h-8 items-center gap-1 rounded-md px-2.5 py-1 font-medium text-slate-700 transition-colors hover:bg-slate-200/70 hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    Mark read
                  </button>
                  <button
                    type="button"
                    onClick={handleBulkDelete}
                    className="inline-flex min-h-8 items-center gap-1 rounded-md px-2.5 py-1 font-medium text-red-600 transition-colors hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={unreadCount === 0}
                    onClick={onMarkAllRead}
                    className="inline-flex min-h-8 items-center gap-1 rounded-md px-2.5 py-1 font-medium text-slate-700 transition-colors hover:bg-slate-200/70 hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    Mark all read
                  </button>
                  <button
                    type="button"
                    onClick={onDeleteAll}
                    className="inline-flex min-h-8 items-center gap-1 rounded-md px-2.5 py-1 font-medium text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear all
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        <div className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
          {notifications.length === 0 ? (
            <p className="p-6 text-center text-xs text-muted-foreground">
              No active notifications.
            </p>
          ) : (
            notifications.map(({ item, isRead }) => {
              const isSelected = selectedIds.includes(item.id);
              return (
                <div
                  key={item.id}
                  className={cn(
                    'flex items-start gap-3 px-4 py-3 transition-colors',
                    isRead ? 'bg-slate-50/50' : 'bg-white'
                  )}
                >
                  <input
                    type="checkbox"
                    aria-label={`Select notification for ${item.name}`}
                    checked={isSelected}
                    onChange={() => toggleSelectOne(item.id)}
                    className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-border accent-primary"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {!isRead && (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full bg-red-600"
                          aria-hidden="true"
                        />
                      )}
                      <p
                        className={cn(
                          'truncate text-xs',
                          isRead
                            ? 'font-medium text-muted-foreground'
                            : 'font-semibold text-foreground'
                        )}
                      >
                        {item.name}
                      </p>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <StockStatusBadge status={item.stockStatus} />
                      <span className="text-[11px] text-muted-foreground">
                        Stock: {item.quantityOnHand} (Reorder at {item.reorderLevel})
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={isRead}
                      title={isRead ? 'Read' : 'Mark as read'}
                      aria-label={
                        isRead ? `${item.name} notification read` : `Mark ${item.name} as read`
                      }
                      onClick={() => onMarkRead([item.id])}
                      className={cn(
                        'flex h-8 w-8 items-center justify-center rounded-md transition-colors',
                        isRead
                          ? 'text-emerald-600/70'
                          : 'text-slate-500 hover:bg-slate-100 hover:text-foreground'
                      )}
                    >
                      <Check className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      title="Delete notification"
                      aria-label={`Delete ${item.name} notification`}
                      onClick={() => onDelete([item.id])}
                      className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {canViewInventory && (
          <div className="shrink-0 border-t border-border p-3">
            <Button
              variant="outline"
              size="sm"
              className="h-9 w-full text-xs"
              onClick={onOpenInventory}
            >
              Open Inventory Monitor
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
