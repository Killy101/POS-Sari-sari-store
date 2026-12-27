import type {
  PackagingType,
  ProductWithInventory,
  SalePriceTier,
} from '@/types/models';
import { generateId, roundCurrency } from '@/lib/utils';

export interface PosCartItem {
  lineId: string;
  productId: string | null;
  name: string;
  sku: string | null;
  barcode: string | null;
  categoryName: string;
  unitPrice: number;
  costPrice: number;
  quantity: number;
  saleUnit: PackagingType;
  priceTier: SalePriceTier;
  piecesPerUnit: number;
  productPiecesPerPack: number;
  retailPiecePrice: number;
  wholesalePackPrice: number | null;
  retailPackPrice: number | null;
  availableStock: number | null;
  isQuickSale: boolean;
}

export interface AddProductOptions {
  saleUnit?: PackagingType;
  priceTier?: SalePriceTier;
  quantity?: number;
}

export interface QuickSaleItemInput {
  name: string;
  unitPrice: number;
  quantity: number;
  scannedCode?: string | null;
}

export interface CartMutationResult {
  ok: boolean;
  items: PosCartItem[];
  affectedLine?: PosCartItem;
  message?: string;
}

// Counts total base pieces used by a product across all matching cart lines.
export function getCartPiecesForProduct(
  items: PosCartItem[],
  productId: string,
  excludeLineId?: string
): number {
  return items.reduce((sum, item) => {
    if (item.isQuickSale || item.productId !== productId || item.lineId === excludeLineId) {
      return sum;
    }
    return sum + item.quantity * item.piecesPerUnit;
  }, 0);
}

// Resolves unit pricing for piece or pack sale lines.
export function resolveLineUnitPrice(
  saleUnit: PackagingType,
  priceTier: SalePriceTier,
  retailPiecePrice: number,
  wholesalePackPrice: number | null,
  retailPackPrice: number | null,
  piecesPerPack: number
): number {
  if (saleUnit === 'piece') return roundCurrency(retailPiecePrice);
  if (priceTier === 'wholesale') {
    return roundCurrency(
      wholesalePackPrice ?? retailPackPrice ?? retailPiecePrice * piecesPerPack
    );
  }
  return roundCurrency(
    retailPackPrice ?? wholesalePackPrice ?? retailPiecePrice * piecesPerPack
  );
}

// Resolves normalized unit, tier, pieces per unit, and prices for a catalog product.
export function resolveProductSaleSpec(
  product: ProductWithInventory,
  options?: AddProductOptions
) {
  const canSellPack = product.packagingType === 'pack' && product.piecesPerPack > 1;
  const saleUnit: PackagingType =
    options?.saleUnit === 'pack' && canSellPack ? 'pack' : 'piece';
  const priceTier: SalePriceTier =
    saleUnit === 'pack'
      ? (options?.priceTier ?? (product.wholesalePackPrice !== null ? 'wholesale' : 'retail'))
      : 'retail';
  const piecesPerUnit = saleUnit === 'pack' ? product.piecesPerPack : 1;
  const unitPrice = resolveLineUnitPrice(
    saleUnit,
    priceTier,
    product.sellingPrice,
    product.wholesalePackPrice,
    product.retailPackPrice,
    product.piecesPerPack
  );
  const costPrice = roundCurrency(product.costPrice * piecesPerUnit);

  return { canSellPack, saleUnit, priceTier, piecesPerUnit, unitPrice, costPrice };
}

// Adds or increments a registered product line with base-piece stock validation.
export function addProductToCartItems(
  items: PosCartItem[],
  product: ProductWithInventory,
  preventNegativeInventory: boolean,
  options?: AddProductOptions,
  reservedPieces = 0
): CartMutationResult {
  if (!product.isActive) {
    return { ok: false, items, message: `"${product.name}" is inactive.` };
  }

  const qtyToAdd = Math.max(1, Math.floor(options?.quantity ?? 1));
  const { canSellPack, saleUnit, priceTier, piecesPerUnit, unitPrice, costPrice } =
    resolveProductSaleSpec(product, options);
  const addedPieces = qtyToAdd * piecesPerUnit;
  const usedPieces = getCartPiecesForProduct(items, product.id) + Math.max(0, reservedPieces);

  if (preventNegativeInventory && usedPieces + addedPieces > product.quantityOnHand) {
    return {
      ok: false,
      items,
      message: `Insufficient stock for "${product.name}" (${product.quantityOnHand} pcs available, ${usedPieces + addedPieces} pcs needed).`,
    };
  }

  const existing = items.find(
    (i) =>
      !i.isQuickSale &&
      i.productId === product.id &&
      i.saleUnit === saleUnit &&
      i.priceTier === priceTier
  );

  if (existing) {
    const updatedLine: PosCartItem = {
      ...existing,
      quantity: existing.quantity + qtyToAdd,
      unitPrice,
      costPrice,
      availableStock: product.quantityOnHand,
    };
    return {
      ok: true,
      items: items.map((item) => (item.lineId === existing.lineId ? updatedLine : item)),
      affectedLine: updatedLine,
    };
  }

  const newLine: PosCartItem = {
    lineId: generateId('line'),
    productId: product.id,
    name: product.name,
    sku: product.sku,
    barcode: product.barcode,
    categoryName: product.categoryName,
    unitPrice,
    costPrice,
    quantity: qtyToAdd,
    saleUnit,
    priceTier,
    piecesPerUnit,
    productPiecesPerPack: canSellPack ? product.piecesPerPack : 1,
    retailPiecePrice: product.sellingPrice,
    wholesalePackPrice: product.wholesalePackPrice,
    retailPackPrice: product.retailPackPrice,
    availableStock: product.quantityOnHand,
    isQuickSale: false,
  };

  return {
    ok: true,
    items: [...items, newLine],
    affectedLine: newLine,
  };
}

// Appends a temporary quick-sale item to a cart item list.
export function createQuickSaleLine(input: QuickSaleItemInput): PosCartItem {
  const safePrice = roundCurrency(input.unitPrice);
  return {
    lineId: generateId('qline'),
    productId: null,
    name: input.name.trim(),
    sku: null,
    barcode: input.scannedCode?.trim() || null,
    categoryName: 'Quick Sale',
    unitPrice: safePrice,
    costPrice: 0,
    quantity: Math.max(1, Math.floor(input.quantity)),
    saleUnit: 'piece',
    priceTier: 'retail',
    piecesPerUnit: 1,
    productPiecesPerPack: 1,
    retailPiecePrice: safePrice,
    wholesalePackPrice: null,
    retailPackPrice: null,
    availableStock: null,
    isQuickSale: true,
  };
}

// Updates a cart line quantity or removes it when reduced to zero.
export function updateCartItemQuantity(
  items: PosCartItem[],
  lineId: string,
  quantity: number,
  preventNegativeInventory: boolean,
  reservedPieces = 0
): CartMutationResult {
  const target = items.find((i) => i.lineId === lineId);
  if (!target) {
    return { ok: false, items, message: 'Cart item not found.' };
  }

  const safeQty = Math.floor(quantity);
  if (safeQty <= 0) {
    return { ok: true, items: items.filter((i) => i.lineId !== lineId) };
  }

  if (
    !target.isQuickSale &&
    preventNegativeInventory &&
    target.availableStock !== null &&
    target.productId
  ) {
    const otherPieces =
      getCartPiecesForProduct(items, target.productId, lineId) + Math.max(0, reservedPieces);
    const totalNeeded = otherPieces + safeQty * target.piecesPerUnit;
    if (totalNeeded > target.availableStock) {
      return {
        ok: false,
        items,
        message: `Only ${target.availableStock} pc(s) available for "${target.name}" (${totalNeeded} pcs requested).`,
      };
    }
  }

  const updatedLine: PosCartItem = { ...target, quantity: safeQty };
  return {
    ok: true,
    items: items.map((i) => (i.lineId === lineId ? updatedLine : i)),
    affectedLine: updatedLine,
  };
}

// Changes a cart line unit or price tier and merges into a matching line if one exists.
export function changeCartItemUnit(
  items: PosCartItem[],
  lineId: string,
  saleUnit: PackagingType,
  priceTier: SalePriceTier,
  preventNegativeInventory: boolean,
  reservedPieces = 0
): CartMutationResult {
  const target = items.find((i) => i.lineId === lineId);
  if (!target || target.isQuickSale || !target.productId) {
    return { ok: false, items, message: 'Cannot change unit for this item.' };
  }
  if (saleUnit === 'pack' && target.productPiecesPerPack < 2) {
    return { ok: false, items, message: 'This product is not configured for pack sales.' };
  }

  const normalizedTier: SalePriceTier = saleUnit === 'pack' ? priceTier : 'retail';
  const nextPiecesPerUnit = saleUnit === 'pack' ? target.productPiecesPerPack : 1;
  const nextPrice = resolveLineUnitPrice(
    saleUnit,
    normalizedTier,
    target.retailPiecePrice,
    target.wholesalePackPrice,
    target.retailPackPrice,
    target.productPiecesPerPack
  );
  const basePieceCost = roundCurrency(target.costPrice / Math.max(1, target.piecesPerUnit));
  const nextCost = roundCurrency(basePieceCost * nextPiecesPerUnit);

  if (preventNegativeInventory && target.availableStock !== null) {
    const otherPieces =
      getCartPiecesForProduct(items, target.productId, lineId) + Math.max(0, reservedPieces);
    const totalNeeded = otherPieces + target.quantity * nextPiecesPerUnit;
    if (totalNeeded > target.availableStock) {
      return {
        ok: false,
        items,
        message: `Only ${target.availableStock} pc(s) available for "${target.name}" (${totalNeeded} pcs needed).`,
      };
    }
  }

  const duplicate = items.find(
    (i) =>
      i.lineId !== lineId &&
      !i.isQuickSale &&
      i.productId === target.productId &&
      i.saleUnit === saleUnit &&
      i.priceTier === normalizedTier
  );

  if (duplicate) {
    const mergedLine: PosCartItem = {
      ...duplicate,
      quantity: duplicate.quantity + target.quantity,
      unitPrice: nextPrice,
      costPrice: nextCost,
    };
    return {
      ok: true,
      items: items
        .filter((i) => i.lineId !== lineId)
        .map((i) => (i.lineId === duplicate.lineId ? mergedLine : i)),
      affectedLine: mergedLine,
    };
  }

  const updatedLine: PosCartItem = {
    ...target,
    saleUnit,
    priceTier: normalizedTier,
    piecesPerUnit: nextPiecesPerUnit,
    unitPrice: nextPrice,
    costPrice: nextCost,
  };
  return {
    ok: true,
    items: items.map((i) => (i.lineId === lineId ? updatedLine : i)),
    affectedLine: updatedLine,
  };
}

// Atomically merges scanned or staged cart lines into the main POS cart without duplicates.
export function mergeCartItemLists(
  targetItems: PosCartItem[],
  incomingItems: PosCartItem[],
  preventNegativeInventory: boolean
): CartMutationResult {
  if (incomingItems.length === 0) {
    return { ok: true, items: targetItems };
  }

  // Validate combined base pieces per registered product before mutating.
  if (preventNegativeInventory) {
    const piecesByProduct = new Map<string, { name: string; needed: number; available: number }>();
    const accumulate = (list: PosCartItem[]) => {
      for (const item of list) {
        if (item.isQuickSale || !item.productId || item.availableStock === null) continue;
        const current = piecesByProduct.get(item.productId);
        const pieces = item.quantity * item.piecesPerUnit;
        if (current) {
          current.needed += pieces;
          current.available = Math.min(current.available, item.availableStock);
        } else {
          piecesByProduct.set(item.productId, {
            name: item.name,
            needed: pieces,
            available: item.availableStock,
          });
        }
      }
    };
    accumulate(targetItems);
    accumulate(incomingItems);

    for (const check of piecesByProduct.values()) {
      if (check.needed > check.available) {
        return {
          ok: false,
          items: targetItems,
          message: `Insufficient stock for "${check.name}" (${check.available} pcs available, ${check.needed} pcs needed).`,
        };
      }
    }
  }

  const merged = targetItems.map((item) => ({ ...item }));
  for (const incoming of incomingItems) {
    if (incoming.isQuickSale || !incoming.productId) {
      merged.push({ ...incoming, lineId: generateId('qline') });
      continue;
    }

    const matchIndex = merged.findIndex(
      (i) =>
        !i.isQuickSale &&
        i.productId === incoming.productId &&
        i.saleUnit === incoming.saleUnit &&
        i.priceTier === incoming.priceTier
    );

    if (matchIndex >= 0) {
      merged[matchIndex] = {
        ...merged[matchIndex],
        quantity: merged[matchIndex].quantity + incoming.quantity,
        unitPrice: incoming.unitPrice,
        costPrice: incoming.costPrice,
        availableStock: incoming.availableStock ?? merged[matchIndex].availableStock,
      };
    } else {
      merged.push({ ...incoming, lineId: generateId('line') });
    }
  }

  return { ok: true, items: merged };
}

// Summarizes line count, unit count, and subtotal for any cart item list.
export function summarizeCartItems(items: PosCartItem[]) {
  const subtotal = roundCurrency(
    items.reduce((sum, item) => sum + roundCurrency(item.unitPrice * item.quantity), 0)
  );
  const totalUnits = items.reduce((sum, item) => sum + item.quantity, 0);
  return {
    lineCount: items.length,
    totalUnits,
    subtotal,
  };
}

// Filters catalog products by category and search text across name, SKU, barcode, category, and description.
export function filterPosProducts(
  products: ProductWithInventory[],
  search: string,
  categoryFilter: string
): ProductWithInventory[] {
  const query = search.trim().toLowerCase();
  return products.filter((p) => {
    if (categoryFilter !== 'all' && p.categoryId !== categoryFilter) return false;
    if (!query) return true;
    return (
      p.name.toLowerCase().includes(query) ||
      p.sku.toLowerCase().includes(query) ||
      (p.barcode && p.barcode.toLowerCase().includes(query)) ||
      p.categoryName.toLowerCase().includes(query) ||
      (p.description && p.description.toLowerCase().includes(query))
    );
  });
}

export interface CartCatalogSyncResult {
  items: PosCartItem[];
  changed: boolean;
  warnings: string[];
}

// Re-synchronizes cart lines against live catalog prices, active status, and stock levels.
export function syncCartItemsWithCatalog(
  items: PosCartItem[],
  products: ProductWithInventory[],
  preventNegativeInventory: boolean
): CartCatalogSyncResult {
  if (items.length === 0) return { items, changed: false, warnings: [] };

  const productById = new Map(products.map((p) => [p.id, p]));
  const usedPiecesByProduct = new Map<string, number>();
  const nextItems: PosCartItem[] = [];
  const warnings: string[] = [];
  let changed = false;

  for (const item of items) {
    if (item.isQuickSale || !item.productId) {
      nextItems.push(item);
      continue;
    }

    const live = productById.get(item.productId);
    if (!live || !live.isActive) {
      changed = true;
      warnings.push(`Removed "${item.name}" from cart because it is no longer active.`);
      continue;
    }

    const canSellPack = live.packagingType === 'pack' && live.piecesPerPack > 1;
    const saleUnit: PackagingType = item.saleUnit === 'pack' && canSellPack ? 'pack' : 'piece';
    const priceTier: SalePriceTier =
      saleUnit === 'pack'
        ? item.priceTier === 'wholesale' && live.wholesalePackPrice !== null
          ? 'wholesale'
          : item.priceTier === 'retail' && live.retailPackPrice !== null
            ? 'retail'
            : live.wholesalePackPrice !== null
              ? 'wholesale'
              : 'retail'
        : 'retail';
    const piecesPerUnit = saleUnit === 'pack' ? live.piecesPerPack : 1;
    const unitPrice = resolveLineUnitPrice(
      saleUnit,
      priceTier,
      live.sellingPrice,
      live.wholesalePackPrice,
      live.retailPackPrice,
      live.piecesPerPack
    );
    const costPrice = roundCurrency(live.costPrice * piecesPerUnit);

    let nextQty = item.quantity;
    if (preventNegativeInventory) {
      const alreadyUsed = usedPiecesByProduct.get(live.id) ?? 0;
      const remainingPieces = Math.max(0, live.quantityOnHand - alreadyUsed);
      const maxUnits = Math.floor(remainingPieces / piecesPerUnit);
      if (maxUnits <= 0) {
        changed = true;
        warnings.push(`Removed "${live.name}" from cart because it is out of stock.`);
        continue;
      }
      if (nextQty > maxUnits) {
        nextQty = maxUnits;
        changed = true;
        warnings.push(`Adjusted "${live.name}" quantity to ${maxUnits} based on current stock.`);
      }
    }

    usedPiecesByProduct.set(
      live.id,
      (usedPiecesByProduct.get(live.id) ?? 0) + nextQty * piecesPerUnit
    );

    if (saleUnit !== item.saleUnit) {
      warnings.push(`Updated "${live.name}" unit to ${saleUnit} because pack pricing changed.`);
    }
    if (unitPrice !== item.unitPrice) {
      warnings.push(`Updated price for "${live.name}" to current catalog pricing.`);
    }

    const updatedLine: PosCartItem = {
      ...item,
      name: live.name,
      sku: live.sku,
      barcode: live.barcode,
      categoryName: live.categoryName,
      unitPrice,
      costPrice,
      quantity: nextQty,
      saleUnit,
      priceTier,
      piecesPerUnit,
      productPiecesPerPack: canSellPack ? live.piecesPerPack : 1,
      retailPiecePrice: live.sellingPrice,
      wholesalePackPrice: live.wholesalePackPrice,
      retailPackPrice: live.retailPackPrice,
      availableStock: live.quantityOnHand,
    };

    if (
      updatedLine.name !== item.name ||
      updatedLine.sku !== item.sku ||
      updatedLine.barcode !== item.barcode ||
      updatedLine.categoryName !== item.categoryName ||
      updatedLine.unitPrice !== item.unitPrice ||
      updatedLine.costPrice !== item.costPrice ||
      updatedLine.quantity !== item.quantity ||
      updatedLine.saleUnit !== item.saleUnit ||
      updatedLine.priceTier !== item.priceTier ||
      updatedLine.piecesPerUnit !== item.piecesPerUnit ||
      updatedLine.productPiecesPerPack !== item.productPiecesPerPack ||
      updatedLine.retailPiecePrice !== item.retailPiecePrice ||
      updatedLine.wholesalePackPrice !== item.wholesalePackPrice ||
      updatedLine.retailPackPrice !== item.retailPackPrice ||
      updatedLine.availableStock !== item.availableStock
    ) {
      changed = true;
    }

    const mergeIndex = nextItems.findIndex(
      (existing) =>
        !existing.isQuickSale &&
        existing.productId === updatedLine.productId &&
        existing.saleUnit === updatedLine.saleUnit &&
        existing.priceTier === updatedLine.priceTier
    );
    if (mergeIndex >= 0) {
      nextItems[mergeIndex] = {
        ...nextItems[mergeIndex],
        quantity: nextItems[mergeIndex].quantity + updatedLine.quantity,
      };
      changed = true;
    } else {
      nextItems.push(updatedLine);
    }
  }

  return {
    items: changed ? nextItems : items,
    changed,
    warnings,
  };
}
