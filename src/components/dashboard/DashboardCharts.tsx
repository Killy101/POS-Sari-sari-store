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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { formatCurrency } from '@/lib/utils';

const CHART_COLORS = ['#0f172a', '#2563eb', '#0d9488', '#d97706', '#7c3aed', '#e11d48', '#475569', '#059669'];

interface DashboardChartsProps {
  summary: DashboardSummary;
  currencySymbol: string;
}

export function DashboardCharts({ summary, currencySymbol }: DashboardChartsProps) {
  const topProducts = summary.bestSellingProducts.slice(0, 6).map((p) => ({
    name: p.name.length > 18 ? `${p.name.slice(0, 18)}...` : p.name,
    revenue: p.revenue,
    quantity: p.quantitySold,
  }));

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle>Daily Sales Trend</CardTitle>
          <CardDescription>Gross and net sales across daily intervals</CardDescription>
        </CardHeader>
        <CardContent className="h-64">
          {summary.dailySalesTrend.length === 0 ? (
            <EmptyState title="No sales data" className="h-full py-6" />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={summary.dailySalesTrend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} width={56} />
                <Tooltip formatter={(val: number) => formatCurrency(val, currencySymbol)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Area
                  type="monotone"
                  dataKey="grossSales"
                  name="Gross Sales"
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
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>Weekly Sales Performance</CardTitle>
          <CardDescription>Rolling 6-week gross vs. net revenue</CardDescription>
        </CardHeader>
        <CardContent className="h-64">
          {summary.weeklySalesPerformance.length === 0 ? (
            <EmptyState title="No weekly data" className="h-full py-6" />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.weeklySalesPerformance} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="week" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} width={56} />
                <Tooltip formatter={(val: number) => formatCurrency(val, currencySymbol)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="grossSales" name="Gross Sales" fill="#cbd5e1" radius={[3, 3, 0, 0]} />
                <Bar dataKey="netSales" name="Net Sales" fill="#2563eb" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>Monthly Revenue</CardTitle>
          <CardDescription>Net revenue and refunds by month</CardDescription>
        </CardHeader>
        <CardContent className="h-64">
          {summary.monthlyRevenue.length === 0 ? (
            <EmptyState title="No monthly data" className="h-full py-6" />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.monthlyRevenue} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} width={56} />
                <Tooltip formatter={(val: number) => formatCurrency(val, currencySymbol)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="netSales" name="Net Revenue" fill="#0d9488" radius={[3, 3, 0, 0]} />
                <Bar dataKey="refunds" name="Refunds" fill="#e11d48" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>Best-Selling Products</CardTitle>
          <CardDescription>Top revenue-generating items in selected period</CardDescription>
        </CardHeader>
        <CardContent className="h-64">
          {topProducts.length === 0 ? (
            <EmptyState title="No product sales in period" className="h-full py-6" />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topProducts} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis type="category" dataKey="name" width={108} tick={{ fontSize: 11, fill: '#334155' }} />
                <Tooltip formatter={(val: number) => formatCurrency(val, currencySymbol)} />
                <Bar dataKey="revenue" name="Revenue" fill="#0f172a" radius={[0, 3, 3, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>Sales by Category</CardTitle>
          <CardDescription>Revenue share across product categories</CardDescription>
        </CardHeader>
        <CardContent>
          {summary.salesByCategory.length === 0 ? (
            <EmptyState title="No category sales in period" className="h-64 py-6" />
          ) : (
            <div className="space-y-3">
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={summary.salesByCategory}
                      dataKey="revenue"
                      nameKey="categoryName"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={74}
                      paddingAngle={2}
                    >
                      {summary.salesByCategory.map((entry, idx) => (
                        <Cell key={entry.categoryName} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val: number) => formatCurrency(val, currencySymbol)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap justify-center gap-x-3 gap-y-1.5 text-[11px] text-muted-foreground">
                {summary.salesByCategory.map((entry, idx) => (
                  <span key={entry.categoryName} className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                    />
                    <span className="max-w-[140px] truncate text-foreground">
                      {entry.categoryName}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>Payment Method Distribution</CardTitle>
          <CardDescription>Completed sales volume by payment tender</CardDescription>
        </CardHeader>
        <CardContent>
          {summary.paymentMethodDistribution.length === 0 ? (
            <EmptyState title="No payments in period" className="h-64 py-6" />
          ) : (
            <div className="space-y-3">
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={summary.paymentMethodDistribution}
                      dataKey="amount"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={74}
                      paddingAngle={2}
                    >
                      {summary.paymentMethodDistribution.map((entry, idx) => (
                        <Cell key={entry.method} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val: number) => formatCurrency(val, currencySymbol)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap justify-center gap-x-3 gap-y-1.5 text-[11px] text-muted-foreground">
                {summary.paymentMethodDistribution.map((entry, idx) => (
                  <span key={entry.method} className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                    />
                    <span className="max-w-[140px] truncate text-foreground">{entry.label}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
