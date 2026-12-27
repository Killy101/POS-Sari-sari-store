import { create } from 'zustand';
import type {
  CustomerWithStats,
  PackagingType,
  ProductWithInventory,
  SalePriceTier,
} from '@/types/models';
import {
  addProductToCartItems,
  changeCartItemUnit,
  createQuickSaleLine,
  summarizeCartItems,
  syncCartItemsWithCatalog,
  updateCartItemQuantity,
  type AddProductOptions,
  type PosCartItem,
  type QuickSaleItemInput,
} from '@/lib/posCart';
import { generateId, roundCurrency } from '@/lib/utils';

export type { PosCartItem };

export interface ParkedCart {
  id: string;
  label: string;
  items: PosCartItem[];
  selectedCustomer: CustomerWithStats | null;
  discountType: 'fixed' | 'percent';
  discountValue: number;
  discountReason: string;
  parkedAt: string;
}

const PARKED_CARTS_STORAGE_KEY = 'minimart_pos_parked_carts_v1';

// Loads persisted on-hold carts safely in browser environments.
function loadParkedCarts(): ParkedCart[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(PARKED_CARTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ParkedCart[]) : [];
  } catch {
    return [];
  }
}

// Saves on-hold carts to localStorage so held sales survive page reloads.
function saveParkedCarts(carts: ParkedCart[]) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(PARKED_CARTS_STORAGE_KEY, JSON.stringify(carts));
  } catch {
    // Ignore storage quota or restricted-context errors.
  }
}

interface PosState {
  items: PosCartItem[];
  selectedCustomer: CustomerWithStats | null;
  discountType: 'fixed' | 'percent';
  discountValue: number;
  discountReason: string;
  parkedCarts: ParkedCart[];
  addRegisteredProduct: (
    product: ProductWithInventory,
    preventNegativeInventory: boolean,
    options?: AddProductOptions
  ) => { ok: boolean; message?: string };
  addQuickSaleItem: (input: QuickSaleItemInput) => void;
  updateQuantity: (
    lineId: string,
    quantity: number,
    preventNegativeInventory: boolean
  ) => { ok: boolean; message?: string };
  changeLineUnit: (
    lineId: string,
    saleUnit: PackagingType,
    priceTier: SalePriceTier,
    preventNegativeInventory: boolean
  ) => { ok: boolean; message?: string };
  removeItem: (lineId: string) => void;
  setCustomer: (customer: CustomerWithStats | null) => void;
  setDiscount: (type: 'fixed' | 'percent', value: number, reason: string) => void;
  clearDiscount: () => void;
  clearCart: () => void;
  holdCurrentCart: (label?: string) => { ok: boolean; message?: string };
  resumeParkedCart: (parkedId: string) => void;
  removeParkedCart: (parkedId: string) => void;
  syncWithCatalog: (
    products: ProductWithInventory[],
    preventNegativeInventory: boolean
  ) => { changed: boolean; warnings: string[] };
}

export const usePosStore = create<PosState>((set, get) => ({
  items: [],
  selectedCustomer: null,
  discountType: 'fixed',
  discountValue: 0,
  discountReason: '',
  parkedCarts: loadParkedCarts(),

  addRegisteredProduct(product, preventNegativeInventory, options) {
    const res = addProductToCartItems(get().items, product, preventNegativeInventory, options);
    if (!res.ok) return { ok: false, message: res.message };
    set({ items: res.items });
    return { ok: true };
  },

  addQuickSaleItem(input) {
    set({ items: [...get().items, createQuickSaleLine(input)] });
  },

  updateQuantity(lineId, quantity, preventNegativeInventory) {
    const res = updateCartItemQuantity(get().items, lineId, quantity, preventNegativeInventory);
    if (!res.ok) return { ok: false, message: res.message };
    set({ items: res.items });
    return { ok: true };
  },

  changeLineUnit(lineId, saleUnit, priceTier, preventNegativeInventory) {
    const res = changeCartItemUnit(
      get().items,
      lineId,
      saleUnit,
      priceTier,
      preventNegativeInventory
    );
    if (!res.ok) return { ok: false, message: res.message };
    set({ items: res.items });
    return { ok: true };
  },

  removeItem(lineId) {
    set({ items: get().items.filter((i) => i.lineId !== lineId) });
  },

  setCustomer(customer) {
    set({ selectedCustomer: customer });
  },

  setDiscount(discountType, discountValue, discountReason) {
    set({
      discountType,
      discountValue: Math.max(0, discountValue),
      discountReason: discountReason.trim(),
    });
  },

  clearDiscount() {
    set({ discountType: 'fixed', discountValue: 0, discountReason: '' });
  },

  clearCart() {
    set({
      items: [],
      selectedCustomer: null,
      discountType: 'fixed',
      discountValue: 0,
      discountReason: '',
    });
  },

  holdCurrentCart(label?: string) {
    const state = get();
    if (state.items.length === 0) {
      return { ok: false, message: 'Cannot hold an empty cart.' };
    }
    const cleanLabel =
      label?.trim() ||
      state.selectedCustomer?.name ||
      `Held Sale #${state.parkedCarts.length + 1}`;
    const parked: ParkedCart = {
      id: generateId('hold'),
      label: cleanLabel,
      items: state.items,
      selectedCustomer: state.selectedCustomer,
      discountType: state.discountType,
      discountValue: state.discountValue,
      discountReason: state.discountReason,
      parkedAt: new Date().toISOString(),
    };
    const nextParked = [parked, ...state.parkedCarts];
    saveParkedCarts(nextParked);
    set({
      parkedCarts: nextParked,
      items: [],
      selectedCustomer: null,
      discountType: 'fixed',
      discountValue: 0,
      discountReason: '',
    });
    return { ok: true };
  },

  resumeParkedCart(parkedId: string) {
    const state = get();
    const target = state.parkedCarts.find((p) => p.id === parkedId);
    if (!target) return;

    // Automatically park the current non-empty cart so items are never lost when switching.
    let remaining = state.parkedCarts.filter((p) => p.id !== parkedId);
    if (state.items.length > 0) {
      remaining = [
        {
          id: generateId('hold'),
          label: state.selectedCustomer?.name || `Held Sale #${remaining.length + 1}`,
          items: state.items,
          selectedCustomer: state.selectedCustomer,
          discountType: state.discountType,
          discountValue: state.discountValue,
          discountReason: state.discountReason,
          parkedAt: new Date().toISOString(),
        },
        ...remaining,
      ];
    }

    saveParkedCarts(remaining);
    set({
      items: target.items,
      selectedCustomer: target.selectedCustomer,
      discountType: target.discountType,
      discountValue: target.discountValue,
      discountReason: target.discountReason,
      parkedCarts: remaining,
    });
  },

  removeParkedCart(parkedId: string) {
    const nextParked = get().parkedCarts.filter((p) => p.id !== parkedId);
    saveParkedCarts(nextParked);
    set({ parkedCarts: nextParked });
  },

  syncWithCatalog(products, preventNegativeInventory) {
    const res = syncCartItemsWithCatalog(get().items, products, preventNegativeInventory);
    if (res.changed) {
      set({ items: res.items });
    }
    return { changed: res.changed, warnings: res.warnings };
  },
}));

// Computes subtotal, discount amount, tax amount, and grand total for the active POS cart.
export function calculateCartTotals(
  items: PosCartItem[],
  discountType: 'fixed' | 'percent',
  discountValue: number,
  taxRatePercent: number
) {
  const { subtotal, totalUnits } = summarizeCartItems(items);
  const rawDiscount =
    discountType === 'percent'
      ? roundCurrency(subtotal * (Math.min(100, Math.max(0, discountValue)) / 100))
      : roundCurrency(Math.max(0, discountValue));
  const discountAmount = Math.min(subtotal, rawDiscount);
  const afterDiscount = roundCurrency(Math.max(0, subtotal - discountAmount));
  const taxAmount = roundCurrency(afterDiscount * (Math.max(0, taxRatePercent) / 100));
  const totalAmount = roundCurrency(afterDiscount + taxAmount);

  return { subtotal, discountAmount, taxAmount, totalAmount, totalUnits };
}
