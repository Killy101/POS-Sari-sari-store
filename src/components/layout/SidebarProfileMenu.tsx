import { useMemo, useState } from 'react';
import { Bell, ChevronRight, ChevronsUpDown, Keyboard, LogOut } from 'lucide-react';
import type { PublicUser } from '@/types/models';
import { hasPermission } from '@/services/authService';
import { getAlertSignature, useAppStore } from '@/store/useAppStore';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { SidebarNotificationsPanel } from './SidebarNotificationsPanel';

interface SidebarProfileMenuProps {
  user: PublicUser | null;
  initials: string;
  collapsed: boolean;
  showAlerts: boolean;
  onOpenInventory: () => void;
  onOpenShortcuts: () => void;
  onRequestSignOut: () => void;
}

export function SidebarProfileMenu({
  user,
  initials,
  collapsed,
  showAlerts,
  onOpenInventory,
  onOpenShortcuts,
  onRequestSignOut,
}: SidebarProfileMenuProps) {
  const {
    lowStockProducts,
    readAlerts,
    dismissedAlerts,
    markAlertsRead,
    markAllAlertsRead,
    deleteAlerts,
    deleteAllAlerts,
  } = useAppStore();
  const [open, setOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const notifications = useMemo(() => {
    if (!showAlerts) return [];
    return lowStockProducts
      .filter((item) => dismissedAlerts[item.id] !== getAlertSignature(item))
      .map((item) => ({
        item,
        isRead: readAlerts[item.id] === getAlertSignature(item),
      }));
  }, [showAlerts, lowStockProducts, readAlerts, dismissedAlerts]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
  };

  const triggerButton = collapsed ? (
    <button
      type="button"
      aria-label="Open profile menu"
      className={cn(
        'relative mx-auto flex h-9 w-9 items-center justify-center rounded-lg text-xs font-semibold transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        open && 'bg-slate-100'
      )}
    >
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
        {initials}
      </span>
      {unreadCount > 0 && (
        <span className="absolute right-0.5 top-0.5 flex h-2.5 w-2.5 rounded-full bg-red-600 ring-2 ring-card" />
      )}
    </button>
  ) : (
    <button
      type="button"
      aria-label="Open profile menu"
      className={cn(
        'group flex w-full items-center justify-between gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        open && 'bg-slate-100'
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
          {initials}
          {unreadCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-2.5 w-2.5 rounded-full bg-red-600 ring-2 ring-card" />
          )}
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-foreground">{user?.fullName}</p>
          <p className="truncate text-[11px] capitalize text-muted-foreground">{user?.role}</p>
        </div>
      </div>
      <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
    </button>
  );

  return (
    <div className={cn('border-t border-border', collapsed ? 'px-2 py-2.5' : 'p-2.5')}>
      <Popover open={open} onOpenChange={handleOpenChange}>
        <Tooltip open={collapsed && !open ? undefined : false}>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={10} className="flex items-center gap-2">
            <span>{user?.fullName ?? 'Account'}</span>
            <span className="text-[10px] capitalize text-slate-400">{user?.role}</span>
          </TooltipContent>
        </Tooltip>

        <PopoverContent
          side={collapsed ? 'right' : 'top'}
          align={collapsed ? 'end' : 'start'}
          sideOffset={10}
          className={cn(
            'relative rounded-xl border border-border bg-popover p-0 shadow-lg shadow-slate-950/10',
            collapsed ? 'w-60' : 'w-[220px]'
          )}
        >
          <div className="flex items-center gap-2.5 border-b border-border px-3.5 py-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
              {initials}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-foreground">{user?.fullName}</p>
              <div className="mt-0.5 flex items-center gap-1.5">
                <Badge variant="secondary" className="px-1.5 py-0 text-[10px] capitalize">
                  {user?.role}
                </Badge>
                {user?.username && (
                  <span className="truncate text-[11px] text-muted-foreground">
                    @{user.username}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-0.5 p-1.5">
            <button
              type="button"
              aria-expanded={notificationsOpen}
              onClick={() => {
                setOpen(false);
                setNotificationsOpen(true);
              }}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2.5 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                notificationsOpen
                  ? 'bg-slate-100 text-foreground'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-foreground'
              )}
            >
              <span className="flex items-center gap-2.5">
                <Bell
                  className={cn(
                    'h-4 w-4',
                    notificationsOpen ? 'text-foreground' : 'text-slate-500'
                  )}
                />
                <span>Notifications</span>
              </span>
              <span className="flex items-center gap-1.5">
                {unreadCount > 0 && (
                  <span className="flex h-4 min-w-[1.1rem] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
                <ChevronRight
                  className={cn(
                    'h-3.5 w-3.5 transition-colors',
                    notificationsOpen ? 'text-foreground' : 'text-muted-foreground'
                  )}
                />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                handleOpenChange(false);
                onOpenShortcuts();
              }}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex items-center gap-2.5">
                <Keyboard className="h-4 w-4 text-slate-500" />
                <span>Keyboard Shortcuts</span>
              </span>
              <span className="font-mono text-[10px] text-muted-foreground">1 · C · G</span>
            </button>
          </div>

          <div className="border-t border-border p-1.5">
            <button
              type="button"
              onClick={() => {
                handleOpenChange(false);
                onRequestSignOut();
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-red-600 transition-colors hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign Out</span>
            </button>
          </div>

        </PopoverContent>
      </Popover>

      <SidebarNotificationsPanel
        open={notificationsOpen}
        onOpenChange={setNotificationsOpen}
        notifications={notifications}
        unreadCount={unreadCount}
        canViewInventory={hasPermission(user, 'view_inventory')}
        onMarkRead={markAlertsRead}
        onMarkAllRead={markAllAlertsRead}
        onDelete={deleteAlerts}
        onDeleteAll={deleteAllAlerts}
        onOpenInventory={() => {
          setNotificationsOpen(false);
          onOpenInventory();
        }}
      />
    </div>
  );
}
