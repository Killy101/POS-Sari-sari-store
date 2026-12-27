import { useEffect, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { PanelLeftClose, PanelLeftOpen, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import storeLogo from '@/assets/store-logo.png';
import { NAV_SECTIONS } from './navigation';
import { GlobalSearchModal } from './GlobalSearchModal';
import { KeyboardShortcutsModal } from './KeyboardShortcutsModal';
import { SidebarProfileMenu } from './SidebarProfileMenu';
import { useAuthStore } from '@/store/useAuthStore';
import { useAppStore } from '@/store/useAppStore';
import { hasPermission } from '@/services/authService';
import { hasOpenDialog } from '@/lib/shortcuts';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

export function Sidebar() {
  const { user, logout } = useAuthStore();
  const {
    sidebarCollapsed,
    toggleSidebar,
    mobileMenuOpen,
    setMobileMenuOpen,
    globalSearchOpen,
    setGlobalSearchOpen,
    settings,
  } = useAppStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  // Close the mobile drawer automatically when resizing up to desktop width.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const handleChange = () => {
      if (mq.matches) setMobileMenuOpen(false);
    };
    handleChange();
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, [setMobileMenuOpen]);

  // Open the centered global search modal with Ctrl+K or Cmd+K.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        const isOpen = useAppStore.getState().globalSearchOpen;
        if (!isOpen && hasOpenDialog()) return;
        e.preventDefault();
        setGlobalSearchOpen(!isOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setGlobalSearchOpen]);

  const showAlerts = settings?.inventory.enableLowStockNotifications ?? true;

  const handleConfirmLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
      setSignOutConfirmOpen(false);
      setMobileMenuOpen(false);
      toast.success('Signed out successfully.');
      navigate('/login', { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to sign out.');
    } finally {
      setSigningOut(false);
    }
  };

  const initials = (user?.fullName ?? 'U')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const renderNav = (collapsed: boolean) => {
    const visibleSections = NAV_SECTIONS.map((section) => ({
      ...section,
      items: section.items.filter((item) => hasPermission(user, item.permission)),
    })).filter((section) => section.items.length > 0);

    return (
      <div className="flex h-full flex-col bg-card">
        <div
          className={cn(
            'flex h-14 shrink-0 items-center border-b border-border',
            collapsed ? 'justify-center px-2' : 'justify-between gap-2 px-3'
          )}
        >
          {collapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={toggleSidebar}
                  aria-label="Expand sidebar"
                  className="group relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  <img
                    src={storeLogo}
                    alt={settings?.general.storeName ?? 'Annie & Nitoy Store'}
                    className="h-9 w-9 object-contain transition-opacity duration-150 group-hover:opacity-0 group-focus-visible:opacity-0"
                  />
                  <PanelLeftOpen className="absolute h-4 w-4 text-foreground opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right" sideOffset={10}>
                Expand sidebar
              </TooltipContent>
            </Tooltip>
          ) : (
            <>
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <img
                  src={storeLogo}
                  alt={settings?.general.storeName ?? 'Annie & Nitoy Store'}
                  className="h-9 w-9 shrink-0 object-contain"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {settings?.general.storeName ?? 'Annie & Nitoy Store'}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">Retail Operations</p>
                </div>
              </div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Collapse sidebar"
                    className="hidden h-9 w-9 shrink-0 lg:inline-flex"
                    onClick={toggleSidebar}
                  >
                    <PanelLeftClose className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="right" sideOffset={10}>
                  Collapse sidebar
                </TooltipContent>
              </Tooltip>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close navigation menu"
                className="h-9 w-9 shrink-0 lg:hidden"
                onClick={() => setMobileMenuOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </>
          )}
        </div>

        <div className={cn('shrink-0 pt-3', collapsed ? 'px-2 pb-1' : 'px-2.5 pb-1')}>
          {collapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label="Search all modules"
                  onClick={() => setGlobalSearchOpen(true)}
                  className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg border border-border/80 bg-slate-50/80 text-slate-600 transition-all hover:border-slate-300 hover:bg-white hover:text-foreground hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Search className="h-4 w-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right" sideOffset={10} className="flex items-center gap-2">
                <span>Search</span>
                <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                  Ctrl K
                </kbd>
              </TooltipContent>
            </Tooltip>
          ) : (
            <button
              type="button"
              aria-label="Search all modules"
              onClick={() => setGlobalSearchOpen(true)}
              className="group flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-border bg-slate-50/80 px-2.5 text-xs text-muted-foreground transition-all hover:border-slate-300 hover:bg-white hover:text-foreground hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Search className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-colors group-hover:text-slate-600" />
                <span className="truncate">Search...</span>
              </span>
              <kbd className="pointer-events-none shrink-0 rounded border border-border bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-400">
                Ctrl K
              </kbd>
            </button>
          )}
        </div>

        <nav
          className={cn(
            'flex-1 overflow-y-auto overflow-x-hidden',
            collapsed ? 'space-y-2 px-2 py-2' : 'space-y-5 px-2.5 py-3'
          )}
          aria-label="Primary Navigation"
        >
          {visibleSections.map((section, sectionIdx) => (
            <div key={section.title}>
              {collapsed ? (
                sectionIdx > 0 && <div className="mx-auto mb-2 h-px w-5 bg-border/80" />
              ) : (
                <p className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {section.title}
                </p>
              )}
              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    location.pathname === item.path ||
                    location.pathname.startsWith(`${item.path}/`);
                  const link = (
                    <NavLink
                      to={item.path}
                      aria-label={collapsed ? item.label : undefined}
                      onClick={() => setMobileMenuOpen(false)}
                      className={cn(
                        'flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
                        collapsed && 'mx-auto h-10 w-10 justify-center p-0',
                        isActive
                          ? 'bg-primary text-primary-foreground shadow-sm'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-foreground'
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </NavLink>
                  );

                  return (
                    <li key={item.path}>
                      {collapsed ? (
                        <Tooltip>
                          <TooltipTrigger asChild>{link}</TooltipTrigger>
                          <TooltipContent side="right" sideOffset={10}>
                            {item.label}
                          </TooltipContent>
                        </Tooltip>
                      ) : (
                        link
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <SidebarProfileMenu
          user={user}
          initials={initials}
          collapsed={collapsed}
          showAlerts={showAlerts}
          onOpenInventory={() => {
            setMobileMenuOpen(false);
            navigate('/inventory');
          }}
          onOpenShortcuts={() => {
            setMobileMenuOpen(false);
            setShortcutsOpen(true);
          }}
          onRequestSignOut={() => {
            setMobileMenuOpen(false);
            setSignOutConfirmOpen(true);
          }}
        />
      </div>
    );
  };

  return (
    <TooltipProvider delayDuration={100} skipDelayDuration={200}>
      <aside
        className={cn(
          'no-print hidden shrink-0 border-r border-border transition-[width] duration-200 lg:block',
          sidebarCollapsed ? 'w-16' : 'w-60'
        )}
      >
        {renderNav(sidebarCollapsed)}
      </aside>

      <DialogPrimitive.Root open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="no-print fixed inset-0 z-40 bg-slate-950/45 backdrop-blur-[1px] lg:hidden data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="no-print fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] border-r border-border bg-card shadow-xl outline-none lg:hidden data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left"
          >
            <DialogPrimitive.Title className="sr-only">Navigation Menu</DialogPrimitive.Title>
            {renderNav(false)}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <GlobalSearchModal
        open={globalSearchOpen}
        onOpenChange={setGlobalSearchOpen}
        onNavigate={() => setMobileMenuOpen(false)}
      />

      <KeyboardShortcutsModal open={shortcutsOpen} onOpenChange={setShortcutsOpen} />

      <ConfirmDialog
        open={signOutConfirmOpen}
        onOpenChange={setSignOutConfirmOpen}
        title="Confirm Sign Out"
        description="Are you sure you want to sign out of your account? You will need to sign in again to continue."
        cancelLabel="Cancel"
        confirmLabel="Confirm Sign Out"
        variant="destructive"
        isLoading={signingOut}
        onConfirm={handleConfirmLogout}
      />
    </TooltipProvider>
  );
}
