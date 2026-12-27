import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Banknote,
  Calculator,
  Package,
  PackageX,
  ReceiptText,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import type { DateRangePreset } from '@/types/models';
import type { DashboardSummary } from '@/types/repositories';
import { repositories } from '@/data/repositories';
import { useAppStore } from '@/store/useAppStore';
import {
  cn,
  formatCurrency,
  formatNumber,
  resolveDateRangePreset,
  toDateInputValue,
} from '@/lib/utils';
import { StatCard } from '@/components/ui/stat-card';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DashboardCharts } from '@/components/dashboard/DashboardCharts';
import { DashboardActivityCard } from '@/components/dashboard/DashboardActivityCard';

const PRESET_OPTIONS: Array<{ value: DateRangePreset; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last_7_days', label: 'Last 7 Days' },
  { value: 'last_30_days', label: 'Last 30 Days' },
  { value: 'this_month', label: 'This Month' },
  { value: 'custom', label: 'Custom Range' },
];

export function DashboardPage() {
  const { settings, dataVersion } = useAppStore();
  const [preset, setPreset] = useState<DateRangePreset>('today');
  const [customStart, setCustomStart] = useState(() => toDateInputValue(new Date().toISOString()));
  const [customEnd, setCustomEnd] = useState(() => toDateInputValue(new Date().toISOString()));
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const symbol = settings?.general.currencySymbol ?? '₱';

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    const range = resolveDateRangePreset(preset, customStart, customEnd);
    void repositories.reports
      .getDashboardSummary(range)
      .then((res) => {
        if (active) setSummary(res);
      })
      .catch((err) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load dashboard metrics.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [preset, customStart, customEnd, dataVersion, retryTick]);

  const salesLabel = preset === 'today' ? "Today's Sales" : 'Total Sales';
  const costLabel = preset === 'today' ? "Today's Cost" : 'Total Cost';
  const netGrossLabel = preset === 'today' ? "Today's Net Gross" : 'Total Net Gross';
  const incomeLabel = preset === 'today' ? "Today's Income" : 'Total Income';

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-3rem)] lg:overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
            Business Dashboard
          </h1>
          <p className="hidden text-xs text-muted-foreground sm:block">
            Live store KPIs, analytics, and activity at a glance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={preset} onValueChange={(v) => setPreset(v as DateRangePreset)}>
            <SelectTrigger className="h-8 w-36 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRESET_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {preset === 'custom' && (
            <div className="flex items-center gap-1.5">
              <Input
                type="date"
                aria-label="Dashboard start date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="h-8 w-32 text-xs"
              />
              <span className="text-xs text-muted-foreground">to</span>
              <Input
                type="date"
                aria-label="Dashboard end date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="h-8 w-32 text-xs"
              />
            </div>
          )}
          <Button asChild size="sm" className="h-8">
            <Link to="/pos">Open POS</Link>
          </Button>
        </div>
      </div>

      {loadError ? (
        <Card className="p-6 text-center">
          <p className="text-sm font-medium text-red-700">{loadError}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => setRetryTick((t) => t + 1)}
          >
            Retry
          </Button>
        </Card>
      ) : loading || !summary ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="grid shrink-0 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-[68px] animate-pulse rounded-lg border border-border bg-card" />
            ))}
          </div>
          <div className="grid shrink-0 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-10 animate-pulse rounded-lg border border-border bg-card" />
            ))}
          </div>
          <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-12">
            <div className="min-h-[280px] animate-pulse rounded-lg border border-border bg-card lg:col-span-7" />
            <div className="min-h-[280px] animate-pulse rounded-lg border border-border bg-card lg:col-span-5" />
          </div>
        </div>
      ) : (
        <>
          <div className="grid shrink-0 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            <StatCard
              compact
              title={salesLabel}
              value={formatCurrency(summary.kpis.netSales, symbol)}
              subtitle={`Gross ${formatCurrency(summary.kpis.grossSales, symbol)} · Disc ${formatCurrency(summary.kpis.discounts, symbol)}`}
              icon={Banknote}
              tone="info"
            />
            <StatCard
              compact
              title={costLabel}
              value={formatCurrency(summary.kpis.totalCost, symbol)}
              subtitle="Cost price (puhonan)"
              icon={Wallet}
            />
            <StatCard
              compact
              title={netGrossLabel}
              value={formatCurrency(summary.kpis.totalNetGross, symbol)}
              subtitle="Cost + Selling"
              icon={Calculator}
              tone="info"
            />
            <StatCard
              compact
              title={incomeLabel}
              value={formatCurrency(summary.kpis.totalIncome, symbol)}
              subtitle={`Sales − Cost · ${summary.kpis.profitMarginPercent.toFixed(1)}%`}
              icon={TrendingUp}
              tone={summary.kpis.totalIncome >= 0 ? 'success' : 'destructive'}
            />
            <StatCard
              compact
              title="Transactions"
              value={formatNumber(summary.kpis.totalTransactions)}
              subtitle={`${summary.kpis.completedTransactions} done · Avg ${formatCurrency(summary.kpis.averageTransactionValue, symbol)}`}
              icon={ReceiptText}
            />
          </div>

          <div className="grid shrink-0 grid-cols-2 gap-2 lg:grid-cols-4">
            <Link
              to="/products"
              className="flex items-center justify-between rounded-md border border-border bg-card px-3 py-2 text-xs transition-colors hover:bg-slate-50"
            >
              <span className="inline-flex items-center gap-2 text-muted-foreground">
                <Package className="h-3.5 w-3.5 text-slate-600" />
                Active Products
              </span>
              <span className="font-mono font-bold text-foreground">
                {formatNumber(summary.kpis.totalProducts)}
              </span>
            </Link>
            <Link
              to="/inventory"
              className={cn(
                'flex items-center justify-between rounded-md border px-3 py-2 text-xs transition-colors',
                summary.kpis.lowStockProducts > 0
                  ? 'border-amber-200 bg-amber-50/60 hover:bg-amber-50'
                  : 'border-border bg-card hover:bg-slate-50'
              )}
            >
              <span className="inline-flex items-center gap-2 text-muted-foreground">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                Low Stock
              </span>
              <span className="font-mono font-bold text-amber-800">
                {formatNumber(summary.kpis.lowStockProducts)}
              </span>
            </Link>
            <Link
              to="/inventory"
              className={cn(
                'flex items-center justify-between rounded-md border px-3 py-2 text-xs transition-colors',
                summary.kpis.outOfStockProducts > 0
                  ? 'border-red-200 bg-red-50/60 hover:bg-red-50'
                  : 'border-border bg-card hover:bg-slate-50'
              )}
            >
              <span className="inline-flex items-center gap-2 text-muted-foreground">
                <PackageX className="h-3.5 w-3.5 text-red-600" />
                Out of Stock
              </span>
              <span className="font-mono font-bold text-red-700">
                {formatNumber(summary.kpis.outOfStockProducts)}
              </span>
            </Link>
            <Link
              to="/customers"
              className="flex items-center justify-between rounded-md border border-border bg-card px-3 py-2 text-xs transition-colors hover:bg-slate-50"
            >
              <span className="inline-flex items-center gap-2 text-muted-foreground">
                <Users className="h-3.5 w-3.5 text-slate-600" />
                Customers
              </span>
              <span className="font-mono font-bold text-foreground">
                {formatNumber(summary.kpis.totalCustomers)}
              </span>
            </Link>
          </div>

          <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-12">
            <div className="flex min-h-0 flex-col lg:col-span-7">
              <DashboardCharts summary={summary} currencySymbol={symbol} />
            </div>
            <div className="flex min-h-0 flex-col lg:col-span-5">
              <DashboardActivityCard summary={summary} symbol={symbol} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
