import { Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Menu, Search } from 'lucide-react';
import { toast } from 'sonner';
import storeLogo from '@/assets/store-logo.png';
import { ALL_NAV_ITEMS } from './navigation';
import { Sidebar } from './Sidebar';
import { useAppStore } from '@/store/useAppStore';
import { useAuthStore } from '@/store/useAuthStore';
import { hasPermission } from '@/services/authService';
import { hasOpenDialog, isEditableElement } from '@/lib/shortcuts';
import { printService, type PrintReceiptRequest } from '@/services/printService';
import { ReceiptView } from '@/components/receipt/ReceiptView';
import { Button } from '@/components/ui/button';

function RouteLoadingFallback() {
  return (
    <div className="space-y-4 py-2">
      <div className="h-8 w-56 animate-pulse rounded-md bg-slate-200/70" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-lg border border-border bg-card" />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-lg border border-border bg-card" />
    </div>
  );
}

export function AppLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const settings = useAppStore((s) => s.settings);
  const loadAppContext = useAppStore((s) => s.loadAppContext);
  const setMobileMenuOpen = useAppStore((s) => s.setMobileMenuOpen);
  const setGlobalSearchOpen = useAppStore((s) => s.setGlobalSearchOpen);
  const { user, logout } = useAuthStore();
  const [printJob, setPrintJob] = useState<PrintReceiptRequest | null>(null);
  const lastActivityRef = useRef<number>(Date.now());

  useEffect(() => {
    void loadAppContext();
    return printService.subscribe((req) => setPrintJob(req));
  }, [loadAppContext]);

  // Global 1 keyboard shortcut to navigate to the POS / Checkout module.
  useEffect(() => {
    if (!user || !hasPermission(user, 'access_pos')) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '1' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (hasOpenDialog()) return;
      if (isEditableElement(e.target)) return;
      e.preventDefault();
      if (location.pathname !== '/pos') {
        navigate('/pos');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, location.pathname, navigate]);

  // Enforces configured idle session timeout by automatically signing out inactive users.
  useEffect(() => {
    if (!user) return;
    const timeoutMinutes = Math.max(5, settings?.user.sessionTimeoutMinutes ?? 60);
    const timeoutMs = timeoutMinutes * 60 * 1000;
    lastActivityRef.current = Date.now();

    const markActive = () => {
      lastActivityRef.current = Date.now();
    };
    const events: Array<keyof WindowEventMap> = ['mousemove', 'mousedown', 'keydown', 'touchstart'];
    events.forEach((evt) => window.addEventListener(evt, markActive, { passive: true }));

    const interval = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= timeoutMs) {
        window.clearInterval(interval);
        void logout().then(() => {
          toast.warning(`Signed out after ${timeoutMinutes} minutes of inactivity.`);
          navigate('/login', { replace: true });
        });
      }
    }, 15000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, markActive));
      window.clearInterval(interval);
    };
  }, [user, settings?.user.sessionTimeoutMinutes, logout, navigate]);

  const currentNavItem = ALL_NAV_ITEMS.find(
    (item) =>
      location.pathname === item.path || location.pathname.startsWith(`${item.path}/`)
  );
  const storeName = settings?.general.storeName ?? 'Annie & Nitoy Store';

  return (
    <>
      <div id="app-shell" className="flex h-dvh w-full overflow-hidden bg-background">
        <Sidebar />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <header className="no-print sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3 sm:px-4 lg:hidden">
            <div className="flex min-w-0 items-center gap-2">
              <Button
                variant="outline"
                size="icon"
                aria-label="Open navigation menu"
                className="h-10 w-10 shrink-0"
                onClick={() => setMobileMenuOpen(true)}
              >
                <Menu className="h-5 w-5" />
              </Button>
              <img
                src={storeLogo}
                alt={storeName}
                className="h-7 w-7 shrink-0 object-contain"
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold leading-tight text-foreground">
                  {currentNavItem?.label ?? storeName}
                </p>
                <p className="truncate text-[11px] leading-tight text-muted-foreground">
                  {storeName}
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="icon"
              aria-label="Search modules and records"
              className="h-10 w-10 shrink-0"
              onClick={() => setGlobalSearchOpen(true)}
            >
              <Search className="h-4 w-4" />
            </Button>
          </header>

          <main className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4 lg:p-6">
            <Suspense fallback={<RouteLoadingFallback />}>
              <Outlet />
            </Suspense>
          </main>
        </div>
      </div>

      {typeof document !== 'undefined' &&
        createPortal(
          <div id="receipt-print-portal" className="hidden">
            {printJob && (printJob.settingsOverride ?? settings) && (
              <ReceiptView
                transaction={printJob.transaction}
                settings={(printJob.settingsOverride ?? settings)!}
                width={printJob.width}
                isReprint={printJob.isReprint}
                forPrint
              />
            )}
          </div>,
          document.body
        )}
    </>
  );
}
