import type { DashboardSummary } from '@/types/repositories';
import { formatCurrency } from '@/lib/utils';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

// Cashier performance breakdown table for AnalyticsReportsPage.
export function CashierPerformanceCard({
  rows,
  symbol,
}: {
  rows: DashboardSummary['cashierPerformance'];
  symbol: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Cashier Performance</CardTitle>
        <CardDescription>Sales volume, discounts, voids, and average ticket per cashier</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <EmptyState title="No cashier activity in selected period" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cashier</TableHead>
                <TableHead className="text-right">Completed</TableHead>
                <TableHead className="text-right">Voided</TableHead>
                <TableHead className="text-right">Refunded</TableHead>
                <TableHead className="text-right">Gross Sales</TableHead>
                <TableHead className="text-right">Discounts</TableHead>
                <TableHead className="text-right">Net Sales</TableHead>
                <TableHead className="text-right">Avg Ticket</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={c.cashierId}>
                  <TableCell className="text-xs font-semibold">{c.cashierName}</TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {c.completedTransactions}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs text-red-700">
                    {c.voidedCount}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs text-amber-700">
                    {c.refundedCount}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {formatCurrency(c.grossSales, symbol)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {formatCurrency(c.discounts, symbol)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs font-semibold">
                    {formatCurrency(c.netSales, symbol)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {formatCurrency(c.avgTicket, symbol)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

// Payment method summary table for AnalyticsReportsPage.
export function PaymentSummaryCard({
  rows,
  symbol,
}: {
  rows: DashboardSummary['paymentMethodDistribution'];
  symbol: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Payment Method Summary</CardTitle>
        <CardDescription>Completed transaction totals grouped by tender type</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <EmptyState title="No completed payments in selected range" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Payment Method</TableHead>
                <TableHead className="text-right">Transactions</TableHead>
                <TableHead className="text-right">Total Collected</TableHead>
                <TableHead className="text-right">Share</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => (
                <TableRow key={p.method}>
                  <TableCell className="text-xs font-semibold">{p.label}</TableCell>
                  <TableCell className="text-right font-mono text-xs">{p.count}</TableCell>
                  <TableCell className="text-right font-mono text-xs font-semibold">
                    {formatCurrency(p.amount, symbol)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {p.sharePercent.toFixed(1)}%
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
