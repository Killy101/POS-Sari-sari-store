import { useEffect, useRef, useState } from 'react';
import { Percent, X } from 'lucide-react';
import type { DiscountPreset, DiscountType, PublicUser, StoreSettings } from '@/types/models';
import { formatCurrency, formatDecimalInput } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface CheckoutDiscountEditorProps {
  subtotal: number;
  discountType: DiscountType;
  discountValue: number;
  discountReason: string;
  discountAmount: number;
  symbol: string;
  actor: PublicUser;
  settings: StoreSettings;
  canApplyDiscount: boolean;
  onApplyDiscount: (type: DiscountType, value: number, reason: string, silent?: boolean) => boolean;
  onClearDiscount: (silent?: boolean) => void;
}

// Renders an always-visible inline percent/peso discount input box for admins inside Checkout.
export function CheckoutDiscountEditor({
  subtotal,
  discountType,
  discountValue,
  discountReason,
  discountAmount,
  symbol,
  actor,
  settings,
  canApplyDiscount,
  onApplyDiscount,
  onClearDiscount,
}: CheckoutDiscountEditorProps) {
  const isAdmin = actor.role === 'admin';
  const defaultType = settings.pos.defaultDiscountType ?? 'percent';
  const [draftType, setDraftType] = useState<DiscountType>(
    discountAmount > 0 ? discountType : defaultType
  );
  const [draftValue, setDraftValue] = useState(discountAmount > 0 ? String(discountValue) : '');
  const [draftReason, setDraftReason] = useState(discountAmount > 0 ? discountReason : '');
  const [localError, setLocalError] = useState<string | null>(null);

  const activePresets = (settings.pos.discountPresets ?? []).filter((p) => p.isActive);
  const requireReason = Boolean(settings.pos.requireDiscountReason);

  const prevDiscountAmountRef = useRef(discountAmount);

  // Sync local inputs when discount is cleared externally (for example after completing a sale).
  useEffect(() => {
    const wasApplied = prevDiscountAmountRef.current > 0;
    prevDiscountAmountRef.current = discountAmount;
    if (discountAmount <= 0 && wasApplied) {
      setDraftType(defaultType);
      setDraftValue('');
      setDraftReason('');
      setLocalError(null);
    } else if (discountAmount <= 0 && !draftValue) {
      setDraftType(defaultType);
    }
  }, [discountAmount, draftValue, defaultType]);

  if (!isAdmin || !canApplyDiscount) {
    return null;
  }

  const syncDiscount = (nextType: DiscountType, rawValue: string, rawReason: string) => {
    const trimmed = rawValue.trim();
    if (!trimmed) {
      setLocalError(null);
      if (discountAmount > 0) onClearDiscount(true);
      return;
    }

    const parsed = parseFloat(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setLocalError('Enter a valid non-negative discount.');
      if (discountAmount > 0) onClearDiscount(true);
      return;
    }
    if (parsed === 0) {
      setLocalError(null);
      if (discountAmount > 0) onClearDiscount(true);
      return;
    }
    if (nextType === 'percent' && parsed > 100) {
      setLocalError('Percentage discount cannot exceed 100%.');
      if (discountAmount > 0) onClearDiscount(true);
      return;
    }
    if (requireReason && !rawReason.trim()) {
      setLocalError('Enter a discount reason to apply.');
      if (discountAmount > 0) onClearDiscount(true);
      return;
    }

    const ok = onApplyDiscount(nextType, parsed, rawReason.trim() || 'POS Discount', true);
    if (!ok && discountAmount > 0) {
      onClearDiscount(true);
    }
    setLocalError(ok ? null : 'Unable to apply discount.');
  };

  const handleTypeChange = (nextType: DiscountType) => {
    setDraftType(nextType);
    syncDiscount(nextType, draftValue, draftReason);
  };

  const handleValueChange = (nextValue: string) => {
    setDraftValue(nextValue);
    syncDiscount(draftType, nextValue, draftReason);
  };

  const handleReasonChange = (nextReason: string) => {
    setDraftReason(nextReason);
    if (draftValue.trim()) {
      syncDiscount(draftType, draftValue, nextReason);
    } else {
      setLocalError(null);
    }
  };

  const handleApplyPreset = (preset: DiscountPreset) => {
    setDraftType(preset.type);
    setDraftValue(String(preset.value));
    setDraftReason(preset.label);
    const ok = onApplyDiscount(preset.type, preset.value, preset.label, true);
    setLocalError(ok ? null : 'Unable to apply preset.');
  };

  const handleClear = () => {
    setDraftValue('');
    setDraftReason('');
    setLocalError(null);
    onClearDiscount();
  };

  return (
    <div className="space-y-2 py-1">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Percent className="h-3 w-3 text-muted-foreground" />
          <span className={discountAmount > 0 ? 'font-medium text-emerald-700' : 'text-muted-foreground'}>
            Discount
            {discountAmount > 0 && discountType === 'percent' ? ` (${discountValue}%)` : ''}
          </span>
          <div className="inline-flex rounded-md border border-border bg-card p-0.5">
            <button
              type="button"
              onClick={() => handleTypeChange('percent')}
              className={`rounded px-2.5 py-1 text-xs font-semibold transition-colors ${
                draftType === 'percent'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              %
            </button>
            <button
              type="button"
              onClick={() => handleTypeChange('fixed')}
              className={`rounded px-2.5 py-1 text-xs font-semibold transition-colors ${
                draftType === 'fixed'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {symbol}
            </button>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span
            className={
              discountAmount > 0
                ? 'font-mono font-semibold text-emerald-700'
                : 'font-mono text-muted-foreground'
            }
          >
            -{formatCurrency(discountAmount, symbol)}
          </span>
          {(discountAmount > 0 || draftValue.trim()) && (
            <button
              type="button"
              aria-label="Clear discount"
              title="Clear discount"
              onClick={handleClear}
              className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-red-50 hover:text-red-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Input
          id="checkout-discount-input"
          type="number"
          step="0.01"
          min="0"
          max={draftType === 'percent' ? 100 : subtotal}
          placeholder={
            draftType === 'percent' ? 'Discount % (e.g. 10)' : `Discount (${symbol})`
          }
          value={draftValue}
          onChange={(e) => handleValueChange(e.target.value)}
          onBlur={() => {
            if (draftType === 'fixed' && draftValue.trim()) {
              const formatted = formatDecimalInput(draftValue, { min: 0, max: subtotal });
              setDraftValue(formatted);
              syncDiscount(draftType, formatted, draftReason);
            }
          }}
          className="h-8 bg-card font-mono text-xs"
        />
        <Input
          id="checkout-discount-reason"
          placeholder={requireReason ? 'Reason (required)' : 'Reason (optional)'}
          value={draftReason}
          onChange={(e) => handleReasonChange(e.target.value)}
          className="h-8 bg-card text-xs"
        />
      </div>

      {activePresets.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {activePresets.map((preset) => (
            <Button
              key={preset.id}
              type="button"
              size="sm"
              variant="outline"
              className="h-6 bg-card px-2 text-[11px]"
              onClick={() => handleApplyPreset(preset)}
            >
              {preset.label}
            </Button>
          ))}
        </div>
      )}

      {localError && <p className="text-[11px] text-red-600">{localError}</p>}
    </div>
  );
}
