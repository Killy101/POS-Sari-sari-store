import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { DashboardSummary } from '@/types/repositories';
import {
  cn,
  formatCurrency,
  formatDateTime,
  formatNumber,
  getPaymentMethodLabel,
} from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import {
  MovementTypeBadge,
  StockStatusBadge,
  TransactionStatusBadge,
} from '@/components/ui/status-badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

type ActivityTab = 'transactions' | 'alerts' | 'products' | 'movements';

const TAB_LINKS: Record<ActivityTab, { to: string; label: string }> = {
  transactions: { to: '/transactions', label: 'All Sales' },
  alerts: { to: '/inventory', label: 'Restock' },
  products: { to: '/reports', label: 'Reports' },
  movements: { to: '/stock-movements', label: 'Ledger' },
};

interface DashboardActivityCardProps {
  summary: DashboardSummary;
  symbol: string;
}

// Tabbed operational feed combining recent sales, stock alerts, top items, and movements.
export function DashboardActivityCard({ summary, symbol }: DashboardActivityCardProps) {
  const [activeTab, setActiveTab] = useState<ActivityTab>('transactions');
  const alertCount = summary.lowStockAlerts.length;
  const linkMeta = TAB_LINKS[activeTab];

  return (
    <Card className="flex min-h-[260px] flex-1 flex-col lg:min-h-0">
      <CardHeader className="space-y-2 px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm">Live Store Activity</CardTitle>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" asChild>
            <Link to={linkMeta.to}>
              {linkMeta.label} <ArrowRight className="h-3 w-3" />
            </Link>
          </Button>
        </div>

        <div className="grid grid-cols-4 gap-1 rounded-md border border-border bg-slate-50 p-0.5">
          {(
            [
              { id: 'transactions', label: 'Sales' },
              { id: 'alerts', label: 'Alerts', count: alertCount },
              { id: 'products', label: 'Top Items' },
              { id: 'movements', label: 'Stock' },
            ] as Array<{ id: ActivityTab; label: string; count?: number }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'flex items-center justify-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium transition-colors',
                activeTab === tab.id
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <span className="truncate">{tab.label}</span>
              {tab.count != null && tab.count > 0 && (
                <Badge
                  variant="destructive"
                  className="h-4 min-w-[16px] justify-center px-1 py-0 font-mono text-[9px]"
                >
                  {tab.count}
                </Badge>
              )}
            </button>
          ))}
        </div>
      </CardHeader>

      <CardContent className="min-h-0 flex-1 overflow-y-auto px-3 pb-2.5 pt-0">
        {activeTab === 'transactions' &&
          (summary.recentTransactions.length === 0 ? (
            <EmptyState title="No transactions in range" className="py-8" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="h-8 px-2 text-[11px]">Receipt</TableHead>
                  <TableHead className="h-8 px-2 text-[11px]">Method</TableHead>
                  <TableHead className="h-8 px-2 text-right text-[11px]">Total</TableHead>
                  <TableHead className="h-8 px-2 text-[11px]">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.recentTransactions.slice(0, 8).map((tx) => (
                  <TableRow key={tx.id}>
                    <TableCell className="px-2 py-1.5">
                      <p className="font-mono text-[11px] font-medium">{tx.receiptNumber}</p>
                      <p className="truncate text-[10px] text-muted-foreground">{tx.cashierName}</p>
                    </TableCell>
                    <TableCell className="px-2 py-1.5 text-[11px]">
                      {getPaymentMethodLabel(tx.payment.method)}
                    </TableCell>
                    <TableCell className="px-2 py-1.5 text-right font-mono text-[11px] font-semibold">
                      {formatCurrency(tx.totalAmount, symbol)}
                    </TableCell>
                    <TableCell className="px-2 py-1.5">
                      <TransactionStatusBadge status={tx.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ))}

        {activeTab === 'alerts' &&
          (summary.lowStockAlerts.length === 0 ? (
            <EmptyState
              title="All stock levels healthy"
              description="No low-stock or out-of-stock products."
              className="py-8"
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="h-8 px-2 text-[11px]">Product</TableHead>
                  <TableHead className="h-8 px-2 text-right text-[11px]">Stock</TableHead>
                  <TableHead className="h-8 px-2 text-[11px]">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.lowStockAlerts.slice(0, 10).map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="px-2 py-1.5">
                      <p className="max-w-[160px] truncate text-[11px] font-medium">{item.name}</p>
                      <p className="font-mono text-[10px] text-muted-foreground">
                        {item.sku} · min {item.reorderLevel}
                      </p>
                    </TableCell>
                    <TableCell className="px-2 py-1.5 text-right font-mono text-[11px] font-semibold">
                      {item.quantityOnHand}
                    </TableCell>
                    <TableCell className="px-2 py-1.5">
                      <StockStatusBadge status={item.stockStatus} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ))}

        {activeTab === 'products' &&
          (summary.bestSellingProducts.length === 0 ? (
            <EmptyState title="No product sales recorded" className="py-8" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="h-8 px-2 text-[11px]">Product</TableHead>
                  <TableHead className="h-8 px-2 text-right text-[11px]">Qty</TableHead>
                  <TableHead className="h-8 px-2 text-right text-[11px]">Sales</TableHead>
                  <TableHead className="h-8 px-2 text-right text-[11px]">Income</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.bestSellingProducts.slice(0, 8).map((p) => (
                  <TableRow key={`${p.productId ?? p.name}`}>
                    <TableCell className="px-2 py-1.5">
                      <p className="max-w-[140px] truncate text-[11px] font-medium">{p.name}</p>
                      <p className="text-[10px] text-muted-foreground">
                        Cost {formatCurrency(p.cost, symbol)}
                      </p>
                    </TableCell>
                    <TableCell className="px-2 py-1.5 text-right font-mono text-[11px]">
                      {formatNumber(p.quantitySold)}
                    </TableCell>
                    <TableCell className="px-2 py-1.5 text-right font-mono text-[11px] font-semibold">
                      {formatCurrency(p.revenue, symbol)}
                    </TableCell>
                    <TableCell
                      className={cn(
                        'px-2 py-1.5 text-right font-mono text-[11px] font-semibold',
                        p.profit >= 0 ? 'text-emerald-700' : 'text-red-700'
                      )}
                    >
                      {formatCurrency(p.profit, symbol)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ))}

        {activeTab === 'movements' &&
          (summary.recentMovements.length === 0 ? (
            <EmptyState title="No movements logged yet" className="py-8" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="h-8 px-2 text-[11px]">Product</TableHead>
                  <TableHead className="h-8 px-2 text-[11px]">Type</TableHead>
                  <TableHead className="h-8 px-2 text-right text-[11px]">Change</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.recentMovements.slice(0, 8).map((mov) => (
                  <TableRow key={mov.id}>
                    <TableCell className="px-2 py-1.5">
                      <p className="max-w-[155px] truncate text-[11px] font-medium">
                        {mov.productNameSnapshot}
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {formatDateTime(mov.createdAt)}
                      </p>
                    </TableCell>
                    <TableCell className="px-2 py-1.5">
                      <MovementTypeBadge type={mov.movementType} />
                    </TableCell>
                    <TableCell
                      className={cn(
                        'px-2 py-1.5 text-right font-mono text-[11px] font-semibold',
                        mov.quantityChanged >= 0 ? 'text-emerald-700' : 'text-red-700'
                      )}
                    >
                      {mov.quantityChanged >= 0 ? `+${mov.quantityChanged}` : mov.quantityChanged}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ))}
      </CardContent>
    </Card>
  );
}
