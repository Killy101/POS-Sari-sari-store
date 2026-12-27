import { useEffect, useState } from 'react';
import {
  Clock,
  Minus,
  PauseCircle,
  Plus,
  ShoppingCart,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import type {
  CustomerWithStats,
  PackagingType,
  SalePriceTier,
} from '@/types/models';
import type { ParkedCart, PosCartItem } from '@/store/usePosStore';
import { cn, formatCurrency, roundCurrency } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { HeldCartsModal } from '@/components/pos/HeldCartsModal';

interface PosCartPanelProps {
  items: PosCartItem[];
  parkedCarts: ParkedCart[];
  customers: CustomerWithStats[];
  selectedCustomer: CustomerWithStats | null;
  totals: {
    subtotal: number;
    discountAmount: number;
    taxAmount: number;
    totalAmount: number;
    totalUnits: number;
  };
  taxRate: number;
  symbol: string;
  onSelectCustomer: (customer: CustomerWithStats | null) => void;
  onUpdateQuantity: (lineId: string, qty: number) => boolean;
  onChangeLineUnit: (lineId: string, saleUnit: PackagingType, priceTier: SalePriceTier) => void;
  onRemoveItem: (lineId: string) => void;
  onRequestClearCart: () => void;
  onHoldCart: (label?: string) => void;
  onResumeCart: (parkedId: string) => void;
  onRemoveParkedCart: (parkedId: string) => void;
  onProceedCheckout: () => void;
  className?: string;
}

// Allows clearing and retyping cart line quantities without accidentally removing the item.
function CartQuantityInput({
  itemName,
  quantity,
  onCommit,
}: {
  itemName: string;
  quantity: number;
  onCommit: (nextQty: number) => boolean;
}) {
  const [draft, setDraft] = useState(String(quantity));

  useEffect(() => {
    setDraft(String(quantity));
  }, [quantity]);

  const commitDraft = () => {
    const parsed = parseInt(draft.trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      setDraft(String(quantity));
      return;
    }
    if (parsed !== quantity && !onCommit(parsed)) {
      setDraft(String(quantity));
    }
  };

  return (
    <Input
      type="text"
      inputMode="numeric"
      aria-label={`Quantity for ${itemName}`}
      value={draft}
      onChange={(e) => {
        const digitsOnly = e.target.value.replace(/[^\d]/g, '');
        setDraft(digitsOnly);
        const parsed = parseInt(digitsOnly, 10);
        if (Number.isFinite(parsed) && parsed >= 1 && parsed !== quantity) {
          if (!onCommit(parsed)) {
            setDraft(String(quantity));
          }
        }
      }}
      onBlur={commitDraft}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitDraft();
          e.currentTarget.blur();
        }
      }}
      className="h-9 w-14 text-center font-mono text-xs"
    />
  );
}

export function PosCartPanel({
  items,
  parkedCarts,
  customers,
  selectedCustomer,
  totals,
  taxRate,
  symbol,
  onSelectCustomer,
  onUpdateQuantity,
  onChangeLineUnit,
  onRemoveItem,
  onRequestClearCart,
  onHoldCart,
  onResumeCart,
  onRemoveParkedCart,
  onProceedCheckout,
  className,
}: PosCartPanelProps) {
  const [showHeldModal, setShowHeldModal] = useState(false);

  return (
    <Card className={cn('flex min-h-0 flex-col overflow-hidden', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <ShoppingCart className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Current Sale Cart</h2>
          <Badge variant="secondary">{totals.totalUnits} item(s)</Badge>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {items.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 px-2.5 text-xs"
              onClick={() => onHoldCart()}
              title="Park current cart and start another sale"
            >
              <PauseCircle className="h-3.5 w-3.5" />
              Hold
            </Button>
          )}

          <Button
            type="button"
            variant={parkedCarts.length > 0 ? 'secondary' : 'outline'}
            size="sm"
            className="h-8 px-2.5 text-xs"
            onClick={() => setShowHeldModal(true)}
            title="View saved on-hold carts"
          >
            <Clock className="h-3.5 w-3.5" />
            On Hold ({parkedCarts.length})
          </Button>

          {items.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2.5 text-xs text-red-600 hover:text-red-700"
              onClick={onRequestClearCart}
            >
              Clear
            </Button>
          )}
        </div>
      </div>

      {/* Customer assignment */}
      <div className="space-y-2 border-b border-border bg-slate-50/70 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <UserIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <Select
            value={selectedCustomer?.id ?? 'walk_in'}
            onValueChange={(v) => {
              if (v === 'walk_in') {
                onSelectCustomer(null);
              } else {
                onSelectCustomer(customers.find((c) => c.id === v) ?? null);
              }
            }}
          >
            <SelectTrigger className="h-9 bg-card text-xs">
              <SelectValue placeholder="Walk-in Customer (Optional)" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="walk_in">Walk-in Customer (No selection)</SelectItem>
              {customers.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                  {c.utangBalance > 0
                    ? ` · Utang: ${formatCurrency(c.utangBalance, symbol)}`
                    : c.phone
                      ? ` (${c.phone})`
                      : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center justify-between text-[11px]">
          {selectedCustomer && selectedCustomer.utangBalance > 0 ? (
            <span className="font-medium text-amber-800">
              Customer Utang Balance:{' '}
              <span className="font-mono font-bold">
                {formatCurrency(selectedCustomer.utangBalance, symbol)}
              </span>
            </span>
          ) : (
            <span className="text-muted-foreground">
              {selectedCustomer
                ? `Customer has ${formatCurrency(0, symbol)} utang balance.`
                : 'Select a customer for Utang sales.'}
            </span>
          )}
        </div>
      </div>

      {/* Cart lines */}
      <div className="flex-1 divide-y divide-border overflow-y-auto px-4">
        {items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center py-10 text-center">
            <ShoppingCart className="mb-2 h-8 w-8 text-slate-300" />
            <p className="text-sm font-medium text-foreground">Cart is empty</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Scan a barcode or select a product to begin checkout.
            </p>
          </div>
        ) : (
          items.map((item) => (
            <div key={item.lineId} className="py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-xs font-semibold text-foreground">{item.name}</p>
                    {item.isQuickSale && (
                      <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                        Quick Sale
                      </Badge>
                    )}
                    {!item.isQuickSale && item.saleUnit === 'pack' && (
                      <Badge variant="secondary" className="px-1.5 py-0 text-[10px] capitalize">
                        Pack · {item.priceTier}
                      </Badge>
                    )}
                  </div>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {item.sku ?? item.barcode ?? 'Temporary item'} ·{' '}
                    {formatCurrency(item.unitPrice, symbol)}/
                    {item.saleUnit === 'pack' ? 'pack' : 'pc'}
                    {item.saleUnit === 'pack' && ` (${item.quantity * item.piecesPerUnit} pcs)`}
                  </p>
                  {!item.isQuickSale && item.productPiecesPerPack > 1 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => onChangeLineUnit(item.lineId, 'piece', 'retail')}
                        className={cn(
                          'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                          item.saleUnit === 'piece'
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        )}
                      >
                        Piece
                      </button>
                      {item.wholesalePackPrice !== null && (
                        <button
                          type="button"
                          onClick={() => onChangeLineUnit(item.lineId, 'pack', 'wholesale')}
                          className={cn(
                            'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                            item.saleUnit === 'pack' && item.priceTier === 'wholesale'
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          )}
                        >
                          Pack (W)
                        </button>
                      )}
                      {item.retailPackPrice !== null && (
                        <button
                          type="button"
                          onClick={() => onChangeLineUnit(item.lineId, 'pack', 'retail')}
                          className={cn(
                            'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                            item.saleUnit === 'pack' && item.priceTier === 'retail'
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          )}
                        >
                          Pack (R)
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${item.name}`}
                  className="h-9 w-9 shrink-0 text-muted-foreground hover:text-red-600"
                  onClick={() => onRemoveItem(item.lineId)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Decrease quantity"
                    className="h-9 w-9"
                    onClick={() => onUpdateQuantity(item.lineId, item.quantity - 1)}
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </Button>
                  <CartQuantityInput
                    itemName={item.name}
                    quantity={item.quantity}
                    onCommit={(val) => onUpdateQuantity(item.lineId, val)}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Increase quantity"
                    className="h-9 w-9"
                    onClick={() => onUpdateQuantity(item.lineId, item.quantity + 1)}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <span className="font-mono text-sm font-semibold text-foreground">
                  {formatCurrency(roundCurrency(item.unitPrice * item.quantity), symbol)}
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Totals and checkout trigger */}
      <div className="border-t border-border bg-slate-50/70 p-4">
        <div className="space-y-1.5 text-xs">
          <div className="flex justify-between text-muted-foreground">
            <span>Subtotal</span>
            <span className="font-mono">{formatCurrency(totals.subtotal, symbol)}</span>
          </div>
          {totals.discountAmount > 0 && (
            <div className="flex items-center justify-between text-emerald-700">
              <span>Discount</span>
              <span className="font-mono">-{formatCurrency(totals.discountAmount, symbol)}</span>
            </div>
          )}
          {taxRate > 0 && (
            <div className="flex justify-between text-muted-foreground">
              <span>Tax ({taxRate}%)</span>
              <span className="font-mono">{formatCurrency(totals.taxAmount, symbol)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-border pt-2 text-base font-bold text-foreground">
            <span>Total</span>
            <span className="font-mono">{formatCurrency(totals.totalAmount, symbol)}</span>
          </div>
        </div>

        <Button
          type="button"
          size="lg"
          className="mt-3 h-auto min-h-11 w-full justify-between gap-2 whitespace-normal py-2.5 text-left"
          disabled={items.length === 0}
          onClick={onProceedCheckout}
        >
          <span className="leading-snug">
            Checkout ({formatCurrency(totals.totalAmount, symbol)})
          </span>
          <kbd className="hidden shrink-0 rounded bg-primary-foreground/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold lg:inline-block">
            C
          </kbd>
        </Button>
      </div>

      <HeldCartsModal
        open={showHeldModal}
        onOpenChange={setShowHeldModal}
        parkedCarts={parkedCarts}
        hasActiveCartItems={items.length > 0}
        activeCartSummary={{
          lineCount: items.length,
          totalUnits: totals.totalUnits,
          totalAmount: totals.totalAmount,
        }}
        symbol={symbol}
        taxRate={taxRate}
        onHoldCurrentCart={onHoldCart}
        onResumeCart={onResumeCart}
        onRemoveParkedCart={onRemoveParkedCart}
      />
    </Card>
  );
}
