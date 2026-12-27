import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Banknote,
  Calculator,
  Download,
  Percent,
  Printer,
  RotateCcw,
  Search,
  TrendingUp,
} from 'lucide-react';
import { toast } from 'sonner';
import type { DateRangePreset, ProductWithInventory, StockMovement } from '@/types/models';
import type { DashboardSummary } from '@/types/repositories';
import { repositories } from '@/data/repositories';
import { exportAnalyticsTabCsv } from '@/lib/reportExports';
import { printService } from '@/services/printService';
import { useAppStore } from '@/store/useAppStore';
import {
  formatCurrency,
  formatNumber,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { EmptyState } from '@/components/ui/empty-state';
import { InventoryReportTab } from '@/components/reports/InventoryReportTab';
import {
  CashierPerformanceCard,
  PaymentSummaryCard,
} from '@/components/reports/CashierAndPaymentTabs';

export function AnalyticsReportsPage() {
  const { settings, dataVersion } = useAppStore();
  const symbol = settings?.general.currencySymbol ?? '₱';

  const [preset, setPreset] = useState<DateRangePreset>('last_30_days');
  const [customStart, setCustomStart] = useState(() => toDateInputValue(new Date().toISOString()));
  const [customEnd, setCustomEnd] = useState(() => toDateInputValue(new Date().toISOString()));
  const [activeTab, setActiveTab] = useState('sales');
  const [search, setSearch] = useState('');

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [inventory, setInventory] = useState<ProductWithInventory[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setLoadError(null);
    const range = resolveDateRangePreset(preset, customStart, customEnd);
    Promise.all([
      repositories.reports.getDashboardSummary(range),
      repositories.inventory.getAll(),
      repositories.inventory.getMovements({
        startDate: range.startDate,
        endDate: range.endDate,
      }),
    ])
      .then(([rep, inv, mov]) => {
        if (!mounted) return;
        setSummary(rep);
        setInventory(inv);
        setMovements(mov);
      })
      .catch((err) => {
        if (!mounted) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load analytics reports.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [preset, customStart, customEnd, dataVersion, retryTick]);

  const handleExportActiveTab = () => {
    if (!summary) return;
    exportAnalyticsTabCsv({ activeTab, summary, inventory, search });
    toast.success('Report exported to CSV.');
  };

  const filteredProducts = (summary?.bestSellingProducts ?? []).filter(
    (p) =>
      !search.trim() ||
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.sku.toLowerCase().includes(search.toLowerCase()) ||
      p.categoryName.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Analytics & Reports"
        description="Financial breakdowns separating gross sales, discounts, refunds, and net sales across products, categories, inventory, and cashiers."
        actions={
          <>
            <Select value={preset} onValueChange={(v) => setPreset(v as DateRangePreset)}>
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="today">Today</SelectItem>
                <SelectItem value="yesterday">Yesterday</SelectItem>
                <SelectItem value="last_7_days">Last 7 Days</SelectItem>
                <SelectItem value="last_30_days">Last 30 Days</SelectItem>
                <SelectItem value="this_month">This Month</SelectItem>
                <SelectItem value="custom">Custom Range</SelectItem>
              </SelectContent>
            </Select>
            {preset === 'custom' && (
              <>
                <Input
                  type="date"
                  aria-label="Report start date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="w-36"
                />
                <Input
                  type="date"
                  aria-label="Report end date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="w-36"
                />
              </>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={loading || !summary || Boolean(loadError)}
              onClick={handleExportActiveTab}
            >
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={loading || !summary || Boolean(loadError)}
              onClick={() => printService.printReport()}
            >
              <Printer className="h-4 w-4" />
              Print Report
            </Button>
          </>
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
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg border border-border bg-card" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <StatCard
              title="Gross Sales"
              value={formatCurrency(summary.kpis.grossSales, symbol)}
              subtitle="Before discounts and refunds"
              icon={Banknote}
              tone="info"
            />
            <StatCard
              title="Total Discounts"
              value={formatCurrency(summary.kpis.discounts, symbol)}
              subtitle="Applied POS discounts"
              icon={Percent}
              tone="warning"
            />
            <StatCard
              title="Refunds"
              value={formatCurrency(summary.kpis.refunds, symbol)}
              subtitle={`${summary.kpis.refundedTransactions} refunded · ${summary.kpis.voidedTransactions} voided`}
              icon={RotateCcw}
              tone="destructive"
            />
            <StatCard
              title="Net Sales"
              value={formatCurrency(summary.kpis.netSales, symbol)}
              subtitle={`${summary.kpis.completedTransactions} completed sales`}
              icon={TrendingUp}
              tone="success"
            />
            <StatCard
              title="Total Net Gross"
              value={formatCurrency(summary.kpis.totalNetGross, symbol)}
              subtitle="Cost + Selling (sold items)"
              icon={Calculator}
              tone="info"
            />
          </div>

          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="no-print flex h-auto flex-wrap justify-start gap-1">
              <TabsTrigger value="sales">Sales (Daily / Weekly / Monthly)</TabsTrigger>
              <TabsTrigger value="products">Product Performance</TabsTrigger>
              <TabsTrigger value="categories">Category Performance</TabsTrigger>
              <TabsTrigger value="inventory">Inventory & Movements</TabsTrigger>
              <TabsTrigger value="cashiers">Cashier Performance</TabsTrigger>
              <TabsTrigger value="payments">Payment Methods</TabsTrigger>
            </TabsList>

            <TabsContent value="sales" className="space-y-4">
              <div className="grid gap-4 lg:grid-cols-2">
                <Card className="print-break-inside-avoid">
                  <CardHeader className="pb-2">
                    <CardTitle>Daily Sales Breakdown</CardTitle>
                    <CardDescription>Gross and net sales per day</CardDescription>
                  </CardHeader>
                  <CardContent className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={summary.dailySalesTrend}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} width={56} />
                        <Tooltip formatter={(v: number) => formatCurrency(v, symbol)} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="grossSales" name="Gross Sales" fill="#94a3b8" radius={[3, 3, 0, 0]} />
                        <Bar dataKey="netSales" name="Net Sales" fill="#0f172a" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>

                <Card className="print-break-inside-avoid">
                  <CardHeader className="pb-2">
                    <CardTitle>Weekly & Monthly Summary</CardTitle>
                    <CardDescription>Monthly revenue vs. refunds</CardDescription>
                  </CardHeader>
                  <CardContent className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={summary.monthlyRevenue}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} width={56} />
                        <Tooltip formatter={(v: number) => formatCurrency(v, symbol)} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="netSales" name="Net Sales" fill="#0d9488" radius={[3, 3, 0, 0]} />
                        <Bar dataKey="refunds" name="Refunds" fill="#e11d48" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle>Weekly Performance Table</CardTitle>
                </CardHeader>
                <CardContent>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Week</TableHead>
                        <TableHead className="text-right">Transactions</TableHead>
                        <TableHead className="text-right">Gross Sales</TableHead>
                        <TableHead className="text-right">Net Sales</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {summary.weeklySalesPerformance.map((w) => (
                        <TableRow key={w.week}>
                          <TableCell className="text-xs font-medium">{w.week}</TableCell>
                          <TableCell className="text-right font-mono text-xs">{w.transactions}</TableCell>
                          <TableCell className="text-right font-mono text-xs">
                            {formatCurrency(w.grossSales, symbol)}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs font-semibold">
                            {formatCurrency(w.netSales, symbol)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="products">
              <Card>
                <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Product Performance & Best-Sellers</CardTitle>
                    <CardDescription>Ranked by revenue with estimated gross profit</CardDescription>
                  </div>
                  <div className="relative w-full sm:w-64 no-print">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filter products..."
                      className="pl-9"
                    />
                  </div>
                </CardHeader>
                <CardContent>
                  {filteredProducts.length === 0 ? (
                    <EmptyState title="No product sales in selected date range" />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Product</TableHead>
                          <TableHead>SKU</TableHead>
                          <TableHead>Category</TableHead>
                          <TableHead className="text-right">Units Sold</TableHead>
                          <TableHead className="text-right">Revenue</TableHead>
                          <TableHead className="text-right">Est. Margin</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredProducts.map((p) => (
                          <TableRow key={`${p.productId ?? p.name}`}>
                            <TableCell className="text-xs font-medium">{p.name}</TableCell>
                            <TableCell className="font-mono text-xs text-muted-foreground">{p.sku}</TableCell>
                            <TableCell className="text-xs">{p.categoryName}</TableCell>
                            <TableCell className="text-right font-mono text-xs">
                              {formatNumber(p.quantitySold)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs font-semibold">
                              {formatCurrency(p.revenue, symbol)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs text-emerald-700">
                              {formatCurrency(p.profit, symbol)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="categories">
              <Card>
                <CardHeader>
                  <CardTitle>Category Performance</CardTitle>
                  <CardDescription>Revenue contribution and units sold by category</CardDescription>
                </CardHeader>
                <CardContent>
                  {summary.salesByCategory.length === 0 ? (
                    <EmptyState title="No category sales in selected range" />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Category</TableHead>
                          <TableHead className="text-right">Units Sold</TableHead>
                          <TableHead className="text-right">Revenue</TableHead>
                          <TableHead className="text-right">Revenue Share</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {summary.salesByCategory.map((c) => (
                          <TableRow key={c.categoryName}>
                            <TableCell className="text-xs font-semibold">{c.categoryName}</TableCell>
                            <TableCell className="text-right font-mono text-xs">
                              {formatNumber(c.quantitySold)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs font-semibold">
                              {formatCurrency(c.revenue, symbol)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs">
                              {c.sharePercent.toFixed(1)}%
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="inventory">
              <InventoryReportTab
                inventory={inventory}
                movements={movements}
                symbol={symbol}
                resetDeps={[preset, customStart, customEnd]}
              />
            </TabsContent>

            <TabsContent value="cashiers">
              <CashierPerformanceCard rows={summary.cashierPerformance} symbol={symbol} />
            </TabsContent>

            <TabsContent value="payments">
              <PaymentSummaryCard rows={summary.paymentMethodDistribution} symbol={symbol} />
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}
