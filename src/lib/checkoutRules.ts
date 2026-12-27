import type {
  PackagingType,
  PaymentMethod,
  PublicUser,
  SalePriceTier,
  StoreSettings,
} from '../types/models';
import type { CreateTransactionInput, PaymentSplitInput } from '../types/repositories';
import { roundCurrency } from './utils';

interface PriceableProduct {
  sellingPrice: number;
  packagingType: PackagingType;
  piecesPerPack: number;
  wholesalePackPrice: number | null;
  retailPackPrice: number | null;
}

export interface NormalizedPaymentLeg {
  method: PaymentMethod;
  amountDue: number;
  amountTendered: number;
  changeAmount: number;
  referenceNumber: string | null;
}

export interface ResolvedSalePayments {
  legs: NormalizedPaymentLeg[];
  primaryMethod: PaymentMethod;
  utangAmount: number;
  cashPaidAmount: number;
  totalTendered: number;
  totalChange: number;
}

// Resolves the authoritative unit price for a catalog product from stored pricing fields.
export function resolveCatalogUnitPrice(
  product: PriceableProduct,
  saleUnit: PackagingType,
  priceTier: SalePriceTier
): number {
  if (saleUnit === 'piece') {
    return roundCurrency(product.sellingPrice);
  }
  const packPieces = Math.max(2, product.piecesPerPack);
  if (priceTier === 'wholesale') {
    return roundCurrency(
      product.wholesalePackPrice ?? product.retailPackPrice ?? product.sellingPrice * packPieces
    );
  }
  return roundCurrency(
    product.retailPackPrice ?? product.wholesalePackPrice ?? product.sellingPrice * packPieces
  );
}

// Validates and clamps POS discount amounts against store policy and cashier role limits.
export function validateAndClampDiscount(
  subtotal: number,
  requestedDiscount: number,
  cashier: PublicUser,
  settings: StoreSettings,
  discountReason?: string | null
): number {
  const safeDiscount = roundCurrency(Math.max(0, Number.isFinite(requestedDiscount) ? requestedDiscount : 0));
  if (safeDiscount <= 0) return 0;

  if (cashier.role !== 'admin') {
    throw new Error('Only admins can apply POS discounts.');
  }

  if (!settings.pos.allowDiscounts) {
    throw new Error('Discounts are currently disabled in Store Settings.');
  }

  if (settings.pos.requireDiscountReason && !discountReason?.trim()) {
    throw new Error('A discount reason is required by Store Settings.');
  }

  return roundCurrency(Math.min(subtotal, safeDiscount));
}

// Normalizes single or split sale payments including cash and customer utang splits.
export function resolveSalePayments(
  input: CreateTransactionInput,
  totalAmount: number,
  hasCustomer: boolean
): ResolvedSalePayments {
  const safeTotal = roundCurrency(totalAmount);
  if (!Number.isFinite(safeTotal) || safeTotal < 0) {
    throw new Error('Invalid sale total amount.');
  }

  // Fully discounted zero-total sales settle cleanly without requiring a non-zero tender.
  if (safeTotal === 0) {
    const rawMethod = String(input.paymentMethod || 'cash').trim().toLowerCase();
    const zeroMethod: PaymentMethod =
      !rawMethod || rawMethod === 'split' || rawMethod === 'credit' ? 'cash' : rawMethod;
    return {
      legs: [
        {
          method: zeroMethod,
          amountDue: 0,
          amountTendered: 0,
          changeAmount: 0,
          referenceNumber: input.paymentReference?.trim() || null,
        },
      ],
      primaryMethod: zeroMethod,
      utangAmount: 0,
      cashPaidAmount: 0,
      totalTendered: 0,
      totalChange: 0,
    };
  }

  if (input.payments && input.payments.length > 0) {
    for (const split of input.payments) {
      const amt = Number(split.amount);
      if (!Number.isFinite(amt) || amt < 0) {
        throw new Error(`Invalid payment amount for ${String(split.method || 'payment')}.`);
      }
    }
  }

  const rawSplits: PaymentSplitInput[] =
    input.payments && input.payments.length > 0
      ? input.payments.filter((p) => Number(p.amount) > 0)
      : [
          {
            method: input.paymentMethod,
            amount: safeTotal,
            amountTendered: input.amountTendered,
            referenceNumber: input.paymentReference ?? null,
          },
        ];

  if (rawSplits.length === 0) {
    throw new Error('At least one payment leg with an amount greater than zero is required.');
  }

  const legs: NormalizedPaymentLeg[] = [];
  const seenMethods = new Set<string>();
  let appliedTotal = 0;
  let utangAmount = 0;

  for (const split of rawSplits) {
    const method = String(split.method || '').trim().toLowerCase();
    if (!method) {
      throw new Error('Payment method is required for every payment leg.');
    }
    if (method === 'split') {
      throw new Error('Individual payment legs cannot use method "split".');
    }
    if (seenMethods.has(method)) {
      throw new Error(`Duplicate payment method "${method}" in split payment.`);
    }
    seenMethods.add(method);

    const amountDue = roundCurrency(Number(split.amount));
    if (!Number.isFinite(amountDue) || amountDue <= 0) {
      throw new Error(`Invalid payment amount for ${method}.`);
    }

    if (method === 'credit') {
      if (!hasCustomer) {
        throw new Error('Select a registered customer to charge Utang (credit).');
      }
      utangAmount = roundCurrency(utangAmount + amountDue);
      appliedTotal = roundCurrency(appliedTotal + amountDue);
      legs.push({
        method: 'credit',
        amountDue,
        amountTendered: 0,
        changeAmount: 0,
        referenceNumber: split.referenceNumber?.trim() || null,
      });
      continue;
    }

    const tendered = roundCurrency(
      split.amountTendered !== undefined ? Number(split.amountTendered) : amountDue
    );
    if (!Number.isFinite(tendered) || tendered + 0.005 < amountDue) {
      throw new Error(
        `Insufficient tendered amount for ${method}. Required ${amountDue.toFixed(2)}, received ${tendered.toFixed(2)}.`
      );
    }
    const changeAmount = method === 'cash' ? roundCurrency(Math.max(0, tendered - amountDue)) : 0;
    appliedTotal = roundCurrency(appliedTotal + amountDue);
    legs.push({
      method,
      amountDue,
      amountTendered: method === 'cash' ? tendered : amountDue,
      changeAmount,
      referenceNumber: split.referenceNumber?.trim() || null,
    });
  }

  if (Math.abs(appliedTotal - safeTotal) > 0.001) {
    throw new Error(
      `Payment total (${appliedTotal.toFixed(2)}) must match sale total (${safeTotal.toFixed(2)}).`
    );
  }

  const cashPaidAmount = roundCurrency(Math.max(0, safeTotal - utangAmount));
  const totalTendered = roundCurrency(legs.reduce((sum, l) => sum + l.amountTendered, 0));
  const totalChange = roundCurrency(legs.reduce((sum, l) => sum + l.changeAmount, 0));
  const primaryMethod: PaymentMethod = legs.length > 1 ? 'split' : legs[0].method;

  return {
    legs,
    primaryMethod,
    utangAmount,
    cashPaidAmount,
    totalTendered,
    totalChange,
  };
}
