import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { DateRangeFilter, DateRangePreset, PackagingType, StockStatus } from '@/types/models';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(amount: number, symbol = '₱'): string {
  const safe = roundCurrency(Number.isFinite(amount) ? amount : 0);
  const isNeg = safe < 0;
  const formatted = Math.abs(safe).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${isNeg ? '-' : ''}${symbol}${formatted}`;
}

export function formatNumber(value: number): string {
  return (Number.isFinite(value) ? value : 0).toLocaleString('en-US');
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

export function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function generateId(prefix: string): string {
  const uuid =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}-${Math.random().toString(16).slice(2, 10)}-${Math.random().toString(16).slice(2, 10)}`;
  return `${prefix}_${uuid}`;
}

export function generateReceiptNumber(sequence: number, date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const seq = String(sequence).padStart(4, '0');
  return `RCP-${yyyy}${mm}${dd}-${seq}`;
}

export function generateMovementRef(prefix: string, sequence: number): string {
  const seq = String(sequence).padStart(5, '0');
  return `${prefix}-${seq}`;
}

// Generates a unique readable SKU from category and product names.
export function generateSkuFromProductAndCategory(
  productName: string,
  categoryName: string,
  existingSkus: string[] = []
): string {
  const toCode = (value: string, length: number, fallback: string): string => {
    const cleaned = value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    return cleaned.slice(0, length) || fallback;
  };
  const catCode = toCode(categoryName, 3, 'CAT');
  const prodCode = toCode(productName, 3, 'PRD');
  const prefix = `${catCode}-${prodCode}`;
  const used = new Set(existingSkus.map((s) => s.trim().toUpperCase()));

  let seq = 1;
  let candidate = `${prefix}-${String(seq).padStart(3, '0')}`;
  while (used.has(candidate)) {
    seq += 1;
    candidate = `${prefix}-${String(seq).padStart(3, '0')}`;
  }
  return candidate;
}

export function computeStockStatus(quantityOnHand: number, reorderLevel: number): StockStatus {
  if (quantityOnHand <= 0) return 'out_of_stock';
  if (quantityOnHand <= reorderLevel) return 'low_stock';
  return 'in_stock';
}

// Formats base piece stock alongside its pack equivalent when pack sizing is configured.
export function formatStockWithPacks(
  quantityInPieces: number,
  packagingType: PackagingType,
  piecesPerPack: number,
  unitLabel = 'pcs'
): string {
  const safeQty = Math.floor(Number.isFinite(quantityInPieces) ? quantityInPieces : 0);
  if (packagingType === 'pack' && piecesPerPack > 1) {
    const absQty = Math.abs(safeQty);
    const fullPacks = Math.floor(absQty / piecesPerPack);
    const remPieces = absQty % piecesPerPack;
    const sign = safeQty < 0 ? '-' : '';
    const packText =
      remPieces > 0
        ? `${sign}${fullPacks} ${fullPacks === 1 ? 'pack' : 'packs'} + ${remPieces} pcs`
        : `${sign}${fullPacks} ${fullPacks === 1 ? 'pack' : 'packs'}`;
    return `${safeQty} pcs (${packText})`;
  }
  return `${safeQty} ${unitLabel}`;
}

// Formats a stock movement delta showing pack conversion details when applicable.
export function formatMovementUnitDetail(
  unitType: PackagingType,
  unitQuantity: number,
  piecesPerPack: number
): string {
  if (unitType === 'pack' && piecesPerPack > 1) {
    const label = unitQuantity === 1 ? 'pack' : 'packs';
    return `${unitQuantity} ${label} (${piecesPerPack} pcs/pack)`;
  }
  return `${unitQuantity} ${unitQuantity === 1 ? 'pc' : 'pcs'}`;
}

export function getPaymentMethodLabel(method: string): string {
  switch (method.toLowerCase()) {
    case 'cash':
      return 'Cash';
    case 'card':
      return 'Card';
    case 'ewallet':
      return 'E-Wallet';
    case 'credit':
      return 'Utang (Credit)';
    case 'split':
      return 'Split Payment';
    default:
      return method
        .split(/[_-\s]+/)
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
        .join(' ');
  }
}

export function resolveDateRangePreset(
  preset: DateRangePreset,
  customStart?: string,
  customEnd?: string
): DateRangeFilter {
  const now = new Date();
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);

  switch (preset) {
    case 'today':
      return {
        preset,
        startDate: startOfToday.toISOString(),
        endDate: endOfToday.toISOString(),
      };
    case 'yesterday': {
      const yStart = new Date(startOfToday);
      yStart.setDate(yStart.getDate() - 1);
      const yEnd = new Date(endOfToday);
      yEnd.setDate(yEnd.getDate() - 1);
      return {
        preset,
        startDate: yStart.toISOString(),
        endDate: yEnd.toISOString(),
      };
    }
    case 'last_7_days': {
      const start = new Date(startOfToday);
      start.setDate(start.getDate() - 6);
      return {
        preset,
        startDate: start.toISOString(),
        endDate: endOfToday.toISOString(),
      };
    }
    case 'last_30_days': {
      const start = new Date(startOfToday);
      start.setDate(start.getDate() - 29);
      return {
        preset,
        startDate: start.toISOString(),
        endDate: endOfToday.toISOString(),
      };
    }
    case 'this_month': {
      const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      return {
        preset,
        startDate: start.toISOString(),
        endDate: endOfToday.toISOString(),
      };
    }
    case 'custom': {
      const s = customStart ? new Date(`${customStart}T00:00:00`) : startOfToday;
      const e = customEnd ? new Date(`${customEnd}T23:59:59.999`) : endOfToday;
      return {
        preset,
        startDate: Number.isNaN(s.getTime()) ? startOfToday.toISOString() : s.toISOString(),
        endDate: Number.isNaN(e.getTime()) ? endOfToday.toISOString() : e.toISOString(),
      };
    }
  }
}

export function toDateInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

// Rounds currency values to two decimal places while safely handling negatives and non-finite inputs.
export function roundCurrency(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const sign = n < 0 ? -1 : 1;
  const scaled = Math.round((Math.abs(n) + 1e-12) * 100);
  return scaled === 0 ? 0 : (sign * scaled) / 100;
}

// Formats a numeric input string to two decimal places (e.g., 50 -> 50.00) while preserving blank input.
export function formatDecimalInput(
  raw: string | number | null | undefined,
  options?: { min?: number; max?: number }
): string {
  if (raw === null || raw === undefined) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';
  const parsed = parseFloat(trimmed);
  if (!Number.isFinite(parsed)) return '';
  let clamped = parsed;
  if (options?.min !== undefined) clamped = Math.max(options.min, clamped);
  if (options?.max !== undefined) clamped = Math.min(options.max, clamped);
  return roundCurrency(clamped).toFixed(2);
}

// Normalizes catalog names by collapsing whitespace and lowercasing for exact-match checks.
export function normalizeCatalogName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

// Finds an existing record whose normalized name exactly matches candidateName.
export function findDuplicateByName<T extends { id: string; name: string }>(
  items: T[],
  candidateName: string,
  excludeId?: string
): T | null {
  const target = normalizeCatalogName(candidateName);
  if (!target) return null;
  return (
    items.find((item) => item.id !== excludeId && normalizeCatalogName(item.name) === target) ??
    null
  );
}
