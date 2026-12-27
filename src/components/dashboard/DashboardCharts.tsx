import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DashboardSummary } from '@/types/repositories';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { cn, formatCurrency } from '@/lib/utils';

const CHART_COLORS = ['#0f172a', '#2563eb', '#0d9488', '#d97706', '#7c3aed', '#e11d48', '#475569', '#059669'];

type PrimaryChartTab = 'daily' | 'weekly' | 'monthly' | 'products';

const PRIMARY_TABS: Array<{ id: PrimaryChartTab; label: string }> = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'products', label: 'Top Items' },
];

interface DashboardChartsProps {
  summary: DashboardSummary;
  currencySymbol: string;
}

// Compact single-viewport analytics column with switchable primary chart and dual breakdown donuts.
export function DashboardCharts({ summary, currencySymbol }: DashboardChartsProps) {
  const [chartTab, setChartTab] = useState<PrimaryChartTab>('daily');

  const topProducts = summary.bestSellingProducts.slice(0, 6).map((p) => ({
    name: p.name.length > 16 ? `${p.name.slice(0, 16)}...` : p.name,
    revenue: p.revenue,
    quantity: p.quantitySold,
  }));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Card className="flex min-h-[220px] flex-1 flex-col">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 px-3.5 py-2.5">
          <CardTitle className="text-sm">Sales Analytics</CardTitle>
          <div className="inline-flex rounded-md border border-border bg-slate-50 p-0.5">
            {PRIMARY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setChartTab(tab.id)}
                className={cn(
                  'rounded px-2 py-1 text-[11px] font-medium transition-colors',
                  chartTab === tab.id
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="min-h-0 flex-1 px-3 pb-2.5 pt-0">
          {chartTab === 'daily' &&
            (summary.dailySalesTrend.length === 0 ? (
              <EmptyState title="No sales data" className="h-full py-4" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={summary.dailySalesTrend}
                  margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} width={48} />
                  <Tooltip formatter={(val: number) => formatCurrency(val, currencySymbol)} />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                  <Area
                    type="monotone"
                    dataKey="grossSales"
                    name="Gross"
                    stroke="#94a3b8"
                    fill="#e2e8f0"
                    fillOpacity={0.5}
                  />
                  <Area
                    type="monotone"
                    dataKey="netSales"
                    name="Net Sales"
                    stroke="#0f172a"
                    fill="#0f172a"
                    fillOpacity={0.14}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ))}

          {chartTab === 'weekly' &&
            (summary.weeklySalesPerformance.length === 0 ? (
              <EmptyState title="No weekly data" className="h-full py-4" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={summary.weeklySalesPerformance}
                  margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="week" tick={{ fontSize: 10, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} width={48} />
                  <Tooltip formatter={(val: number) => formatCurrency(val, currencySymbol)} />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                  <Bar dataKey="grossSales" name="Gross" fill="#cbd5e1" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="netSales" name="Net Sales" fill="#2563eb" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ))}

          {chartTab === 'monthly' &&
            (summary.monthlyRevenue.length === 0 ? (
              <EmptyState title="No monthly data" className="h-full py-4" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={summary.monthlyRevenue}
                  margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} width={48} />
                  <Tooltip formatter={(val: number) => formatCurrency(val, currencySymbol)} />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                  <Bar dataKey="netSales" name="Net Revenue" fill="#0d9488" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="refunds" name="Refunds" fill="#e11d48" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ))}

          {chartTab === 'products' &&
            (topProducts.length === 0 ? (
              <EmptyState title="No product sales in period" className="h-full py-4" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={topProducts}
                  layout="vertical"
                  margin={{ top: 4, right: 10, left: 4, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" tick={{ fontSize: 10, fill: '#64748b' }} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={96}
                    tick={{ fontSize: 10, fill: '#334155' }}
                  />
                  <Tooltip formatter={(val: number) => formatCurrency(val, currencySymbol)} />
                  <Bar dataKey="revenue" name="Revenue" fill="#0f172a" radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ))}
        </CardContent>
      </Card>

      <div className="grid shrink-0 gap-3 sm:grid-cols-2 lg:h-[188px]">
        <Card className="flex min-h-0 flex-col">
          <CardHeader className="px-3.5 py-2">
            <CardTitle className="text-xs font-semibold">Sales by Category</CardTitle>
          </CardHeader>
          <CardContent className="flex min-h-0 flex-1 items-center gap-2 px-3 pb-2.5 pt-0">
            {summary.salesByCategory.length === 0 ? (
              <EmptyState title="No category sales" className="w-full py-4" />
            ) : (
              <>
                <div className="h-[132px] w-[132px] shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={summary.salesByCategory}
                        dataKey="revenue"
                        nameKey="categoryName"
                        cx="50%"
                        cy="50%"
                        innerRadius={32}
                        outerRadius={54}
                        paddingAngle={2}
                      >
                        {summary.salesByCategory.map((entry, idx) => (
                          <Cell
                            key={entry.categoryName}
                            fill={CHART_COLORS[idx % CHART_COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val: number) => formatCurrency(val, currencySymbol)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="min-w-0 flex-1 space-y-1 overflow-y-auto max-h-[132px] pr-1 text-[11px]">
                  {summary.salesByCategory.slice(0, 5).map((entry, idx) => (
                    <div key={entry.categoryName} className="flex items-center justify-between gap-1.5">
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-sm"
                          style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                        />
                        <span className="truncate text-foreground">{entry.categoryName}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                        {entry.sharePercent.toFixed(0)}%
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="flex min-h-0 flex-col">
          <CardHeader className="px-3.5 py-2">
            <CardTitle className="text-xs font-semibold">Payment Methods</CardTitle>
          </CardHeader>
          <CardContent className="flex min-h-0 flex-1 items-center gap-2 px-3 pb-2.5 pt-0">
            {summary.paymentMethodDistribution.length === 0 ? (
              <EmptyState title="No payments" className="w-full py-4" />
            ) : (
              <>
                <div className="h-[132px] w-[132px] shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={summary.paymentMethodDistribution}
                        dataKey="amount"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        innerRadius={32}
                        outerRadius={54}
                        paddingAngle={2}
                      >
                        {summary.paymentMethodDistribution.map((entry, idx) => (
                          <Cell
                            key={entry.method}
                            fill={CHART_COLORS[idx % CHART_COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val: number) => formatCurrency(val, currencySymbol)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="min-w-0 flex-1 space-y-1 overflow-y-auto max-h-[132px] pr-1 text-[11px]">
                  {summary.paymentMethodDistribution.slice(0, 5).map((entry, idx) => (
                    <div key={entry.method} className="flex items-center justify-between gap-1.5">
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-sm"
                          style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                        />
                        <span className="truncate text-foreground">{entry.label}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                        {entry.sharePercent.toFixed(0)}%
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
