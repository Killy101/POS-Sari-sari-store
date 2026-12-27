import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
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
  formatCurrency,
  formatDateTime,
  formatNumber,
  getPaymentMethodLabel,
  resolveDateRangePreset,
  toDateInputValue,
} from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  MovementTypeBadge,
  StockStatusBadge,
  TransactionStatusBadge,
} from '@/components/ui/status-badge';
import { EmptyState } from '@/components/ui/empty-state';
import { DashboardCharts } from '@/components/dashboard/DashboardCharts';

const PRESET_OPTIONS: Array<{ value: DateRangePreset; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last_7_days', label: 'Last 7 Days' },
  { value: 'last_30_days', label: 'Last 30 Days' },
  { value: 'this_month', label: 'This Month' },
  { value: 'custom', label: 'Custom Date Range' },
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

  const salesLabel = preset === 'today' ? "Today's Total Sales" : 'Total Sales (Selling)';
  const costLabel = preset === 'today' ? "Today's Cost (Puhonan)" : 'Total Cost (Puhonan)';
  const incomeLabel = preset === 'today' ? "Today's Income (Profit)" : 'Total Income (Profit)';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Business Dashboard"
        description="Live operational KPIs and charts derived directly from transaction and inventory records."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select value={preset} onValueChange={(v) => setPreset(v as DateRangePreset)}>
              <SelectTrigger className="w-44">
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
                  className="w-36"
                />
                <span className="text-xs text-muted-foreground">to</span>
                <Input
                  type="date"
                  aria-label="Dashboard end date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="w-36"
                />
              </div>
            )}
            <Button asChild size="sm">
              <Link to="/pos">Open POS</Link>
            </Button>
          </div>
        }
      />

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
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg border border-border bg-card" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              title={salesLabel}
              value={formatCurrency(summary.kpis.netSales, symbol)}
              subtitle={`Gross: ${formatCurrency(summary.kpis.grossSales, symbol)} · Disc: ${formatCurrency(summary.kpis.discounts, symbol)}`}
              icon={Banknote}
              tone="info"
            />
            <StatCard
              title={costLabel}
              value={formatCurrency(summary.kpis.totalCost, symbol)}
              subtitle="Cost price (puhonan) of sold items"
              icon={Wallet}
            />
            <StatCard
              title={incomeLabel}
              value={formatCurrency(summary.kpis.totalIncome, symbol)}
              subtitle={`Sales − Cost · ${summary.kpis.profitMarginPercent.toFixed(1)}% margin`}
              icon={TrendingUp}
              tone={summary.kpis.totalIncome >= 0 ? 'success' : 'destructive'}
            />
            <StatCard
              title="Total Transactions"
              value={formatNumber(summary.kpis.totalTransactions)}
              subtitle={`${summary.kpis.completedTransactions} completed · Avg ${formatCurrency(summary.kpis.averageTransactionValue, symbol)}`}
              icon={ReceiptText}
            />
            <StatCard
              title="Total Products"
              value={formatNumber(summary.kpis.totalProducts)}
              subtitle="Active catalog SKUs"
              icon={Package}
            />
            <StatCard
              title="Low Stock Products"
              value={formatNumber(summary.kpis.lowStockProducts)}
              subtitle="At or below reorder level"
              icon={AlertTriangle}
              tone="warning"
            />
            <StatCard
              title="Out-of-Stock Products"
              value={formatNumber(summary.kpis.outOfStockProducts)}
              subtitle="Needs immediate restock"
              icon={PackageX}
              tone="destructive"
            />
            <StatCard
              title="Registered Customers"
              value={formatNumber(summary.kpis.totalCustomers)}
              subtitle="Store customer directory"
              icon={Users}
            />
          </div>

          <DashboardCharts summary={summary} currencySymbol={symbol} />

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                <div>
                  <CardTitle>Recent Transactions</CardTitle>
                  <CardDescription>Latest receipts in the selected date window</CardDescription>
                </div>
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/transactions">
                    View all <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </CardHeader>
              <CardContent>
                {summary.recentTransactions.length === 0 ? (
                  <EmptyState title="No transactions in selected range" className="py-8" />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Receipt</TableHead>
                        <TableHead>Cashier</TableHead>
                        <TableHead>Method</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {summary.recentTransactions.slice(0, 6).map((tx) => (
                        <TableRow key={tx.id}>
                          <TableCell className="font-mono text-xs font-medium">
                            {tx.receiptNumber}
                          </TableCell>
                          <TableCell className="text-xs">{tx.cashierName}</TableCell>
                          <TableCell className="text-xs">
                            {getPaymentMethodLabel(tx.payment.method)}
                          </TableCell>
                          <TableCell className="text-right text-xs font-semibold">
                            {formatCurrency(tx.totalAmount, symbol)}
                          </TableCell>
                          <TableCell>
                            <TransactionStatusBadge status={tx.status} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                <div>
                  <CardTitle>Low-Stock Alerts</CardTitle>
                  <CardDescription>Items requiring replenishment</CardDescription>
                </div>
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/inventory">
                    Restock <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </CardHeader>
              <CardContent>
                {summary.lowStockAlerts.length === 0 ? (
                  <EmptyState title="No low-stock items" description="All catalog items have healthy stock." className="py-8" />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Product</TableHead>
                        <TableHead className="text-right">Stock</TableHead>
                        <TableHead className="text-right">Reorder</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {summary.lowStockAlerts.slice(0, 6).map((item) => (
                        <TableRow key={item.id}>
                          <TableCell>
                            <p className="text-xs font-medium">{item.name}</p>
                            <p className="text-[11px] text-muted-foreground">{item.sku}</p>
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs font-semibold">
                            {item.quantityOnHand}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs text-muted-foreground">
                            {item.reorderLevel}
                          </TableCell>
                          <TableCell>
                            <StockStatusBadge status={item.stockStatus} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                <div>
                  <CardTitle>Top-Selling Products</CardTitle>
                  <CardDescription>Cost (puhonan), selling sales, and income by product</CardDescription>
                </div>
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/reports">
                    Reports <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </CardHeader>
              <CardContent>
                {summary.bestSellingProducts.length === 0 ? (
                  <EmptyState title="No product sales recorded" className="py-8" />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Product</TableHead>
                        <TableHead className="text-right">Units</TableHead>
                        <TableHead className="text-right">Cost</TableHead>
                        <TableHead className="text-right">Sales</TableHead>
                        <TableHead className="text-right">Income</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {summary.bestSellingProducts.slice(0, 6).map((p) => (
                        <TableRow key={`${p.productId ?? p.name}`}>
                          <TableCell>
                            <p className="text-xs font-medium">{p.name}</p>
                            <p className="text-[11px] text-muted-foreground">{p.categoryName}</p>
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs">
                            {formatNumber(p.quantitySold)}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs text-muted-foreground">
                            {formatCurrency(p.cost, symbol)}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs font-semibold">
                            {formatCurrency(p.revenue, symbol)}
                          </TableCell>
                          <TableCell
                            className={`text-right font-mono text-xs font-semibold ${
                              p.profit >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {formatCurrency(p.profit, symbol)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                <div>
                  <CardTitle>Recent Inventory Movements</CardTitle>
                  <CardDescription>Latest stock-in, sales, and adjustment records</CardDescription>
                </div>
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/stock-movements">
                    Ledger <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </CardHeader>
              <CardContent>
                {summary.recentMovements.length === 0 ? (
                  <EmptyState title="No movements logged yet" className="py-8" />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Product</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead className="text-right">Change</TableHead>
                        <TableHead>Date</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {summary.recentMovements.slice(0, 6).map((mov) => (
                        <TableRow key={mov.id}>
                          <TableCell>
                            <p className="max-w-[180px] truncate text-xs font-medium">
                              {mov.productNameSnapshot}
                            </p>
                            <p className="font-mono text-[11px] text-muted-foreground">
                              {mov.referenceNumber}
                            </p>
                          </TableCell>
                          <TableCell>
                            <MovementTypeBadge type={mov.movementType} />
                          </TableCell>
                          <TableCell
                            className={`text-right font-mono text-xs font-semibold ${
                              mov.quantityChanged >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {mov.quantityChanged >= 0 ? `+${mov.quantityChanged}` : mov.quantityChanged}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {formatDateTime(mov.createdAt)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
