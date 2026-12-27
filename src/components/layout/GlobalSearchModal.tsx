import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeftRight,
  CornerDownLeft,
  FolderKanban,
  Package,
  ReceiptText,
  Search,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { ALL_NAV_ITEMS } from './navigation';
import { repositories } from '@/data/repositories';
import { hasPermission } from '@/services/authService';
import { useAuthStore } from '@/store/useAuthStore';
import { useAppStore } from '@/store/useAppStore';
import { cn, formatCurrency, formatStockWithPacks } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

interface GlobalSearchModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigate?: () => void;
}

interface SearchResultItem {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  meta?: string;
  path: string;
  icon: LucideIcon;
}

const NAV_KEYWORDS: Record<string, string> = {
  '/dashboard': 'overview kpi sales home metrics summary',
  '/pos': 'checkout cashier scan barcode cart sale quick sell',
  '/transactions': 'receipts history void refund payments orders',
  '/products': 'catalog items sku barcode price pack piece',
  '/categories': 'departments groups product types',
  '/inventory': 'stock levels restock low out of stock adjust',
  '/stock-movements': 'audit trail stock in deduction history ledger',
  '/customers': 'buyers clients profiles contacts spending ledger utang',
  '/reports': 'analytics profit margin revenue charts export csv',
  '/users': 'accounts staff roles admin password pin',
  '/activity-logs': 'audit events logins changes security',
  '/settings': 'store config receipt width tax backup sqlite restore',
};

export function GlobalSearchModal({ open, onOpenChange, onNavigate }: GlobalSearchModalProps) {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const { settings } = useAppStore();
  const symbol = settings?.general.currencySymbol ?? '₱';

  const [query, setQuery] = useState('');
  const [dataResults, setDataResults] = useState<SearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const permittedNavItems = useMemo(
    () => ALL_NAV_ITEMS.filter((item) => hasPermission(user, item.permission)),
    [user]
  );

  // Reset input and focus when the search dialog opens.
  useEffect(() => {
    if (open) {
      setQuery('');
      setDataResults([]);
      setActiveIndex(0);
      const id = window.setTimeout(() => inputRef.current?.focus(), 40);
      return () => window.clearTimeout(id);
    }
  }, [open]);

  const moduleResults = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    return permittedNavItems
      .filter((item) => {
        if (!q) return true;
        const keywords = NAV_KEYWORDS[item.path] ?? '';
        return (
          item.label.toLowerCase().includes(q) ||
          item.breadcrumbGroup.toLowerCase().includes(q) ||
          keywords.includes(q)
        );
      })
      .map((item) => ({
        id: `nav:${item.path}`,
        group: 'Modules & Pages',
        title: item.label,
        subtitle: item.breadcrumbGroup,
        path: item.path,
        icon: item.icon,
      }));
  }, [permittedNavItems, query]);

  // Query permitted repositories whenever the user enters a search term.
  useEffect(() => {
    const q = query.trim();
    if (!open || !user || q.length < 2) {
      setDataResults([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    const timer = window.setTimeout(async () => {
      try {
        const tasks: Array<Promise<SearchResultItem[]>> = [];

        if (hasPermission(user, 'view_products')) {
          tasks.push(
            repositories.products.getAll({ search: q }).then((list) =>
              list.slice(0, 5).map((p) => ({
                id: `prd:${p.id}`,
                group: 'Products',
                title: p.name,
                subtitle: `${p.sku}${p.barcode ? ` · ${p.barcode}` : ''} · ${p.categoryName}`,
                meta: `${formatCurrency(p.sellingPrice, symbol)} · ${formatStockWithPacks(
                  p.quantityOnHand,
                  p.packagingType,
                  p.piecesPerPack,
                  p.unitOfMeasurement
                )}`,
                path: '/products',
                icon: Package,
              }))
            )
          );
        }

        if (hasPermission(user, 'manage_categories')) {
          tasks.push(
            repositories.categories.getAll(q).then((list) =>
              list.slice(0, 4).map((c) => ({
                id: `cat:${c.id}`,
                group: 'Categories',
                title: c.name,
                subtitle: c.description ?? `${c.productCount} product(s)`,
                meta: `${c.productCount} item(s)`,
                path: '/categories',
                icon: FolderKanban,
              }))
            )
          );
        }

        if (hasPermission(user, 'view_transactions')) {
          const restrictToUser =
            user.role === 'user' && !(settings?.user.cashierCanViewAllTransactions ?? true);
          tasks.push(
            repositories.transactions
              .getAll({ search: q, cashierId: restrictToUser ? user.id : undefined })
              .then((list) =>
                list.slice(0, 5).map((tx) => ({
                  id: `tx:${tx.id}`,
                  group: 'Transactions',
                  title: tx.receiptNumber,
                  subtitle: `${tx.customerName ?? 'Walk-in'} · ${tx.cashierName}`,
                  meta: `${formatCurrency(tx.totalAmount, symbol)} · ${tx.status}`,
                  path: '/transactions',
                  icon: ReceiptText,
                }))
              )
          );
        }

        if (hasPermission(user, 'manage_customers')) {
          tasks.push(
            repositories.customers.getAll(q).then((list) =>
              list.slice(0, 4).map((c) => ({
                id: `cust:${c.id}`,
                group: 'Customer Ledger',
                title: c.name,
                subtitle: [c.phone, c.email].filter(Boolean).join(' · ') || 'Customer profile',
                meta: `${c.totalPurchases} sale(s)`,
                path: '/customers',
                icon: Users,
              }))
            )
          );
        }

        if (hasPermission(user, 'view_stock_movements')) {
          tasks.push(
            repositories.inventory.getMovements({ search: q }).then((list) =>
              list.slice(0, 4).map((m) => ({
                id: `mov:${m.id}`,
                group: 'Stock Movements',
                title: `${m.referenceNumber} — ${m.productNameSnapshot}`,
                subtitle: m.reason,
                meta: `${m.quantityChanged >= 0 ? '+' : ''}${m.quantityChanged} pcs`,
                path: '/stock-movements',
                icon: ArrowLeftRight,
              }))
            )
          );
        }

        if (hasPermission(user, 'manage_users')) {
          tasks.push(
            repositories.users.getAll(q).then((list) =>
              list.slice(0, 4).map((u) => ({
                id: `usr:${u.id}`,
                group: 'Users',
                title: u.fullName,
                subtitle: `@${u.username} · ${u.email}`,
                meta: u.role,
                path: '/users',
                icon: UserCog,
              }))
            )
          );
        }

        if (hasPermission(user, 'view_activity_logs')) {
          tasks.push(
            repositories.activityLogs.getAll({ search: q }).then((list) =>
              list.slice(0, 4).map((log) => ({
                id: `log:${log.id}`,
                group: 'Activity Logs',
                title: log.description,
                subtitle: `${log.userName} · ${log.action}`,
                path: '/activity-logs',
                icon: Activity,
              }))
            )
          );
        }

        const settled = await Promise.all(tasks);
        if (!cancelled) {
          setDataResults(settled.flat());
          setActiveIndex(0);
        }
      } catch {
        if (!cancelled) {
          setDataResults([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, user, settings, symbol]);

  const combinedResults = useMemo(
    () => [...moduleResults, ...dataResults],
    [moduleResults, dataResults]
  );

  const groupedResults = useMemo(() => {
    const map = new Map<string, SearchResultItem[]>();
    for (const item of combinedResults) {
      const bucket = map.get(item.group) ?? [];
      bucket.push(item);
      map.set(item.group, bucket);
    }
    return Array.from(map.entries());
  }, [combinedResults]);

  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const keyboardNavRef = useRef(false);

  useEffect(() => {
    if (keyboardNavRef.current && activeIndex >= 0) {
      itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
      keyboardNavRef.current = false;
    }
  }, [activeIndex]);

  const handleSelect = (item: SearchResultItem) => {
    onOpenChange(false);
    onNavigate?.();
    navigate(item.path);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!combinedResults.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      keyboardNavRef.current = true;
      setActiveIndex((prev) => (prev + 1) % combinedResults.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      keyboardNavRef.current = true;
      setActiveIndex((prev) => (prev - 1 + combinedResults.length) % combinedResults.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const selected = combinedResults[activeIndex];
      if (selected) handleSelect(selected);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Global Search</DialogTitle>
        <DialogDescription className="sr-only">
          Search across pages, products, categories, transactions, customers, inventory, and logs.
        </DialogDescription>

        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3 pr-10">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search modules, products, barcodes, receipts, customers..."
            className="h-8 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
          />
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {loading ? (
            <div className="space-y-1.5 p-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded-md bg-slate-100" />
              ))}
            </div>
          ) : combinedResults.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm font-medium text-foreground">No matching results</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Try another module name, product, SKU, barcode, receipt number, or customer.
              </p>
            </div>
          ) : (
            <div className="space-y-3 p-1">
              {groupedResults.map(([groupName, items]) => (
                <div key={groupName}>
                  <p className="mb-1 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {groupName}
                  </p>
                  <ul className="space-y-0.5">
                    {items.map((item) => {
                      const flatIdx = combinedResults.findIndex((r) => r.id === item.id);
                      const isActive = flatIdx === activeIndex;
                      const Icon = item.icon;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            ref={(el) => {
                              itemRefs.current[flatIdx] = el;
                            }}
                            onMouseEnter={() => {
                              keyboardNavRef.current = false;
                              setActiveIndex(flatIdx);
                            }}
                            onClick={() => handleSelect(item)}
                            className={cn(
                              'flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left transition-colors',
                              isActive
                                ? 'bg-slate-100 text-foreground'
                                : 'text-slate-700 hover:bg-slate-50'
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-foreground">
                                  {item.title}
                                </p>
                                {item.subtitle && (
                                  <p className="truncate text-[11px] text-muted-foreground">
                                    {item.subtitle}
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              {item.meta && (
                                <Badge variant="secondary" className="font-mono text-[10px] capitalize">
                                  {item.meta}
                                </Badge>
                              )}
                              {isActive && (
                                <CornerDownLeft className="h-3.5 w-3.5 text-muted-foreground" />
                              )}
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border bg-slate-50/70 px-4 py-2 text-[11px] text-muted-foreground">
          <span>Use Up/Down arrows and Enter to navigate</span>
          <span className="font-mono">Ctrl+K</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
