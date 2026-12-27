import type { StockMovementType, StockStatus, TransactionStatus } from '@/types/models';
import { Badge } from './badge';

export function StockStatusBadge({ status }: { status: StockStatus }) {
  if (status === 'out_of_stock') return <Badge variant="destructive">Out of Stock</Badge>;
  if (status === 'low_stock') return <Badge variant="warning">Low Stock</Badge>;
  return <Badge variant="success">In Stock</Badge>;
}

export function TransactionStatusBadge({ status }: { status: TransactionStatus }) {
  if (status === 'completed') return <Badge variant="success">Completed</Badge>;
  if (status === 'voided') return <Badge variant="destructive">Voided</Badge>;
  return <Badge variant="warning">Refunded</Badge>;
}

export function MovementTypeBadge({ type }: { type: StockMovementType }) {
  const map: Record<
    StockMovementType,
    { label: string; variant: 'default' | 'secondary' | 'success' | 'warning' | 'destructive' | 'info' }
  > = {
    initial_stock: { label: 'Initial Stock', variant: 'secondary' },
    stock_in: { label: 'Stock In', variant: 'success' },
    sale: { label: 'Sale', variant: 'info' },
    adjustment: { label: 'Adjustment', variant: 'warning' },
    refund: { label: 'Refund', variant: 'warning' },
    void_reversal: { label: 'Void Reversal', variant: 'destructive' },
  };
  const cfg = map[type];
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function ActiveStatusBadge({ isActive }: { isActive: boolean }) {
  return isActive ? (
    <Badge variant="success">Active</Badge>
  ) : (
    <Badge variant="secondary">Inactive</Badge>
  );
}
