import type {
  Payment,
  PublicUser,
  Sale,
  SaleItem,
  TransactionDetail,
} from '@/types/models';
import type {
  CreateTransactionInput,
  TransactionFilters,
  TransactionRepository,
} from '@/types/repositories';
import { localStoreEngine } from '@/data/storage';
import type { DatabaseState } from '@/data/seed';
import {
  resolveCatalogUnitPrice,
  resolveSalePayments,
  validateAndClampDiscount,
} from '@/lib/checkoutRules';
import { generateId, generateReceiptNumber, roundCurrency } from '@/lib/utils';

// Hydrates a sale record with its line items and single or split payments.
export function hydrateTransaction(db: DatabaseState, sale: Sale): TransactionDetail {
  const items = db.saleItems
    .filter((item) => item.saleId === sale.id)
    .map((item) => {
      const saleUnit = item.saleUnit === 'pack' ? ('pack' as const) : ('piece' as const);
      const priceTier = item.priceTier === 'wholesale' ? ('wholesale' as const) : ('retail' as const);
      const piecesPerUnit = Math.max(1, item.piecesPerUnit ?? 1);
      const basePiecesQuantity = item.basePiecesQuantity ?? item.quantity * piecesPerUnit;
      return { ...item, saleUnit, priceTier, piecesPerUnit, basePiecesQuantity };
    });

  const matchingPayments = db.payments.filter((p) => p.saleId === sale.id);
  const payments: Payment[] =
    matchingPayments.length > 0
      ? matchingPayments
      : [
          {
            id: `pay_missing_${sale.id}`,
            saleId: sale.id,
            method: 'cash',
            amountDue: sale.totalAmount,
            amountTendered: sale.totalAmount,
            changeAmount: 0,
            referenceNumber: null,
            paidAt: sale.createdAt,
          },
        ];

  const utangAmount = roundCurrency(
    payments.filter((p) => p.method === 'credit').reduce((sum, p) => sum + p.amountDue, 0)
  );
  const cashPaidAmount = roundCurrency(Math.max(0, sale.totalAmount - utangAmount));

  const payment: Payment =
    payments.length === 1
      ? payments[0]
      : {
          id: payments[0].id,
          saleId: sale.id,
          method: 'split',
          amountDue: sale.totalAmount,
          amountTendered: roundCurrency(payments.reduce((sum, p) => sum + p.amountTendered, 0)),
          changeAmount: roundCurrency(payments.reduce((sum, p) => sum + p.changeAmount, 0)),
          referenceNumber: payments.map((p) => p.referenceNumber).filter(Boolean).join(', ') || null,
          paidAt: payments[0].paidAt,
        };

  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  return { ...sale, items, payment, payments, cashPaidAmount, utangAmount, itemCount };
}

export const transactionRepository: TransactionRepository = {
  async getAll(filters?: TransactionFilters): Promise<TransactionDetail[]> {
    const db = localStoreEngine.load();
    let list = db.sales.map((sale) => hydrateTransaction(db, sale));

    if (filters?.cashierId && filters.cashierId !== 'all') {
      list = list.filter((t) => t.cashierId === filters.cashierId);
    }
    if (filters?.customerId && filters.customerId !== 'all') {
      list = list.filter((t) => t.customerId === filters.customerId);
    }
    if (filters?.paymentMethod && filters.paymentMethod !== 'all') {
      if (filters.paymentMethod === 'split') {
        list = list.filter((t) => t.payments.length > 1);
      } else {
        const target = filters.paymentMethod.toLowerCase();
        list = list.filter((t) => t.payments.some((p) => p.method.toLowerCase() === target));
      }
    }
    if (filters?.status && filters.status !== 'all') {
      list = list.filter((t) => t.status === filters.status);
    }
    if (filters?.startDate) {
      const startTs = new Date(filters.startDate).getTime();
      list = list.filter((t) => new Date(t.createdAt).getTime() >= startTs);
    }
    if (filters?.endDate) {
      const endTs = new Date(filters.endDate).getTime();
      list = list.filter((t) => new Date(t.createdAt).getTime() <= endTs);
    }
    if (filters?.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter(
        (t) =>
          t.receiptNumber.toLowerCase().includes(q) ||
          t.cashierName.toLowerCase().includes(q) ||
          (t.customerName && t.customerName.toLowerCase().includes(q)) ||
          t.items.some((i) => i.productNameSnapshot.toLowerCase().includes(q))
      );
    }

    list = list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    if (typeof filters?.limit === 'number' && filters.limit > 0) {
      const offset = typeof filters.offset === 'number' && filters.offset > 0 ? filters.offset : 0;
      list = list.slice(offset, offset + filters.limit);
    }
    return list;
  },

  async getById(id: string): Promise<TransactionDetail | null> {
    const db = localStoreEngine.load();
    const sale = db.sales.find((s) => s.id === id);
    return sale ? hydrateTransaction(db, sale) : null;
  },

  async createSale(input: CreateTransactionInput, cashier: PublicUser): Promise<TransactionDetail> {
    return localStoreEngine.runTransaction((draft) => {
      if (!input.items.length) {
        throw new Error('Cannot complete checkout with an empty cart.');
      }

      const now = new Date().toISOString();
      const saleId = generateId('sal');
      const receiptNumber = generateReceiptNumber(draft.receiptSequence++);
      const customer = input.customerId
        ? draft.customers.find((c) => c.id === input.customerId && !c.deletedAt) ?? null
        : null;
      if (input.customerId && !customer) {
        throw new Error('Selected customer no longer exists.');
      }

      // Validate inventory in base pieces across all registered items before mutating state.
      const requestedPiecesByProduct = new Map<string, number>();
      for (const item of input.items) {
        if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
          throw new Error(`Invalid quantity for "${item.name}".`);
        }
        const isQuickSale = Boolean(item.isQuickSale) || !item.productId;
        if (isQuickSale && !draft.settings.pos.enableQuickSale) {
          throw new Error('Quick Sale items are disabled in Store Settings.');
        }
        if (!isQuickSale && item.productId) {
          const prod = draft.products.find((p) => p.id === item.productId && !p.deletedAt);
          if (!prod) throw new Error(`Product "${item.name}" no longer exists.`);
          if (!prod.isActive) throw new Error(`Product "${prod.name}" is inactive.`);
          const saleUnit = item.saleUnit === 'pack' ? 'pack' : 'piece';
          const prodPackSize = prod.packagingType === 'pack' ? Math.max(2, prod.piecesPerPack ?? 1) : 1;
          if (saleUnit === 'pack' && (prod.packagingType !== 'pack' || prodPackSize < 2)) {
            throw new Error(`Product "${prod.name}" is not configured for pack sales.`);
          }
          const piecesPerUnit = saleUnit === 'pack' ? prodPackSize : 1;
          const totalNeeded =
            (requestedPiecesByProduct.get(prod.id) ?? 0) + Math.floor(item.quantity) * piecesPerUnit;
          requestedPiecesByProduct.set(prod.id, totalNeeded);

          const inv = draft.inventory.find((i) => i.productId === prod.id);
          const available = inv?.quantityOnHand ?? 0;
          if (draft.settings.pos.preventNegativeInventory && totalNeeded > available) {
            throw new Error(
              `Insufficient stock for "${prod.name}". Available: ${available} pcs, requested: ${totalNeeded} pcs.`
            );
          }
        }
      }

      let subtotal = 0;
      const createdItems: SaleItem[] = input.items.map((item) => {
        const qty = Math.floor(item.quantity);
        if (item.isQuickSale || !item.productId) {
          const unitPrice = roundCurrency(item.unitPrice);
          if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
            throw new Error(`Invalid price for Quick Sale item "${item.name}".`);
          }
          const lineTotal = roundCurrency(unitPrice * qty);
          subtotal = roundCurrency(subtotal + lineTotal);
          return {
            id: generateId('sli'),
            saleId,
            productId: null,
            productNameSnapshot: item.name.trim(),
            skuSnapshot: null,
            barcodeSnapshot: item.barcode ?? null,
            categoryNameSnapshot: 'Quick Sale',
            unitPriceSnapshot: unitPrice,
            costPriceSnapshot: 0,
            quantity: qty,
            saleUnit: 'piece',
            priceTier: 'retail',
            piecesPerUnit: 1,
            basePiecesQuantity: qty,
            lineTotal,
            isQuickSale: true,
          };
        }

        const prod = draft.products.find((p) => p.id === item.productId)!;
        const cat = draft.categories.find((c) => c.id === prod.categoryId);
        const saleUnit = item.saleUnit === 'pack' ? ('pack' as const) : ('piece' as const);
        const priceTier =
          saleUnit === 'pack' && item.priceTier === 'wholesale'
            ? ('wholesale' as const)
            : ('retail' as const);
        const piecesPerUnit = saleUnit === 'pack' ? Math.max(2, prod.piecesPerPack ?? 1) : 1;
        const basePiecesQuantity = qty * piecesPerUnit;
        const authoritativePrice = resolveCatalogUnitPrice(prod, saleUnit, priceTier);
        const lineTotal = roundCurrency(authoritativePrice * qty);
        subtotal = roundCurrency(subtotal + lineTotal);

        return {
          id: generateId('sli'),
          saleId,
          productId: prod.id,
          productNameSnapshot: prod.name,
          skuSnapshot: prod.sku,
          barcodeSnapshot: prod.barcode,
          categoryNameSnapshot: cat?.name ?? 'Uncategorized',
          unitPriceSnapshot: authoritativePrice,
          costPriceSnapshot: roundCurrency(prod.costPrice * piecesPerUnit),
          quantity: qty,
          saleUnit,
          priceTier,
          piecesPerUnit,
          basePiecesQuantity,
          lineTotal,
          isQuickSale: false,
        };
      });

      const discountAmount = validateAndClampDiscount(
        subtotal,
        input.discountAmount,
        cashier,
        draft.settings,
        input.discountReason
      );
      const afterDiscount = roundCurrency(Math.max(0, subtotal - discountAmount));
      const taxRate = Math.max(0, draft.settings.general.taxRatePercent);
      const taxAmount = roundCurrency(afterDiscount * (taxRate / 100));
      const totalAmount = roundCurrency(afterDiscount + taxAmount);

      const resolvedPayments = resolveSalePayments(input, totalAmount, Boolean(customer));

      const sale: Sale = {
        id: saleId,
        receiptNumber,
        cashierId: cashier.id,
        cashierName: cashier.fullName,
        customerId: customer?.id ?? null,
        customerName: customer?.name ?? null,
        subtotal,
        discountAmount,
        discountReason: discountAmount > 0 ? input.discountReason?.trim() || 'POS Discount' : null,
        taxAmount,
        totalAmount,
        status: 'completed',
        notes: input.notes?.trim() || null,
        createdAt: now,
        statusChangedAt: null,
        statusChangeReason: null,
        authorizedByUserId: null,
        authorizedByName: null,
      };

      const createdPayments: Payment[] = resolvedPayments.legs.map((leg) => ({
        id: generateId('pay'),
        saleId,
        method: leg.method,
        amountDue: leg.amountDue,
        amountTendered: leg.amountTendered,
        changeAmount: leg.changeAmount,
        referenceNumber: leg.referenceNumber,
        paidAt: now,
      }));

      draft.sales.unshift(sale);
      draft.saleItems.push(...createdItems);
      draft.payments.push(...createdPayments);

      // Record customer ledger utang entry when any portion of the sale is charged to credit.
      if (resolvedPayments.utangAmount > 0 && customer) {
        const prevBalance = roundCurrency(
          Math.max(
            0,
            draft.customerLedger
              .filter((l) => l.customerId === customer.id)
              .reduce((sum, l) => sum + l.amount, 0)
          )
        );
        const nextBalance = roundCurrency(prevBalance + resolvedPayments.utangAmount);
        const splitSummary =
          resolvedPayments.cashPaidAmount > 0
            ? `Split sale ${receiptNumber}: paid ${draft.settings.general.currencySymbol}${resolvedPayments.cashPaidAmount.toFixed(2)}, utang ${draft.settings.general.currencySymbol}${resolvedPayments.utangAmount.toFixed(2)}`
            : `Full utang sale ${receiptNumber}`;

        draft.customerLedger.unshift({
          id: generateId('ldg'),
          customerId: customer.id,
          saleId,
          receiptNumber,
          entryType: 'utang_charge',
          amount: resolvedPayments.utangAmount,
          balanceAfter: nextBalance,
          paymentMethod: resolvedPayments.primaryMethod,
          referenceNumber: null,
          notes: splitSummary,
          cashPaidOnSale: resolvedPayments.cashPaidAmount,
          saleTotalAmount: totalAmount,
          userId: cashier.id,
          userName: cashier.fullName,
          createdAt: now,
        });
      }

      // Deduct catalog inventory in base pieces for registered products and record movements.
      for (const line of createdItems) {
        if (!line.isQuickSale && line.productId) {
          let inv = draft.inventory.find((i) => i.productId === line.productId);
          if (!inv) {
            inv = {
              id: generateId('inv'),
              productId: line.productId,
              quantityOnHand: 0,
              reorderLevel: draft.settings.inventory.defaultReorderLevel,
              updatedAt: now,
            };
            draft.inventory.push(inv);
          }
          const prevQty = inv.quantityOnHand;
          inv.quantityOnHand = prevQty - line.basePiecesQuantity;
          inv.updatedAt = now;
          const saleDetail =
            line.saleUnit === 'pack'
              ? `POS Sale ${receiptNumber} (${line.quantity} ${line.quantity === 1 ? 'pack' : 'packs'} / ${line.basePiecesQuantity} pcs)`
              : `POS Sale ${receiptNumber}`;
          draft.stockMovements.unshift({
            id: generateId('mov'),
            referenceNumber: receiptNumber,
            productId: line.productId,
            productNameSnapshot: line.productNameSnapshot,
            skuSnapshot: line.skuSnapshot ?? '',
            movementType: 'sale',
            quantityChanged: -line.basePiecesQuantity,
            previousQuantity: prevQty,
            newQuantity: inv.quantityOnHand,
            unitType: line.saleUnit,
            unitQuantity: line.quantity,
            piecesPerPackSnapshot: line.piecesPerUnit,
            reason: saleDetail,
            userId: cashier.id,
            userName: cashier.fullName,
            createdAt: now,
          });
        }
      }

      const paymentDesc =
        resolvedPayments.utangAmount > 0
          ? `${resolvedPayments.primaryMethod} (paid ${draft.settings.general.currencySymbol}${resolvedPayments.cashPaidAmount.toFixed(2)}, utang ${draft.settings.general.currencySymbol}${resolvedPayments.utangAmount.toFixed(2)})`
          : resolvedPayments.primaryMethod;

      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: cashier.id,
        userName: cashier.fullName,
        userRole: cashier.role,
        action: 'transaction_completion',
        description: `Completed sale ${receiptNumber} with ${createdItems.length} item line(s), total ${draft.settings.general.currencySymbol}${totalAmount.toFixed(2)} via ${paymentDesc}`,
        referenceId: receiptNumber,
        createdAt: now,
      });

      return hydrateTransaction(draft, sale);
    });
  },

  async voidTransaction(
    id: string,
    reason: string,
    authorizedBy: PublicUser
  ): Promise<TransactionDetail> {
    return reverseTransaction(id, 'voided', reason, authorizedBy);
  },

  async refundTransaction(
    id: string,
    reason: string,
    authorizedBy: PublicUser
  ): Promise<TransactionDetail> {
    return reverseTransaction(id, 'refunded', reason, authorizedBy);
  },
};

// Reverses a completed transaction atomically, restoring stock and reversing any utang balance.
function reverseTransaction(
  id: string,
  targetStatus: 'voided' | 'refunded',
  reason: string,
  authorizedBy: PublicUser
): TransactionDetail {
  return localStoreEngine.runTransaction((draft) => {
    const sale = draft.sales.find((s) => s.id === id);
    if (!sale) throw new Error('Transaction not found.');
    if (sale.status !== 'completed') {
      throw new Error(`Transaction ${sale.receiptNumber} is already ${sale.status}.`);
    }
    const trimmedReason = reason.trim();
    if (!trimmedReason) throw new Error('A reason is required for this action.');
    if (authorizedBy.role !== 'admin') {
      throw new Error('Admin authorization is required for voids and refunds.');
    }

    const now = new Date().toISOString();
    sale.status = targetStatus;
    sale.statusChangedAt = now;
    sale.statusChangeReason = trimmedReason;
    sale.authorizedByUserId = authorizedBy.id;
    sale.authorizedByName = authorizedBy.fullName;

    const lines = draft.saleItems.filter((item) => item.saleId === sale.id);
    for (const line of lines) {
      if (!line.isQuickSale && line.productId) {
        const inv = draft.inventory.find((i) => i.productId === line.productId);
        if (inv) {
          const prevQty = inv.quantityOnHand;
          const saleUnit = line.saleUnit === 'pack' ? ('pack' as const) : ('piece' as const);
          const piecesPerUnit = Math.max(1, line.piecesPerUnit ?? 1);
          const baseQty = line.basePiecesQuantity ?? line.quantity * piecesPerUnit;
          inv.quantityOnHand = prevQty + baseQty;
          inv.updatedAt = now;
          draft.stockMovements.unshift({
            id: generateId('mov'),
            referenceNumber: sale.receiptNumber,
            productId: line.productId,
            productNameSnapshot: line.productNameSnapshot,
            skuSnapshot: line.skuSnapshot ?? '',
            movementType: targetStatus === 'voided' ? 'void_reversal' : 'refund',
            quantityChanged: baseQty,
            previousQuantity: prevQty,
            newQuantity: inv.quantityOnHand,
            unitType: saleUnit,
            unitQuantity: line.quantity,
            piecesPerPackSnapshot: piecesPerUnit,
            reason: `${targetStatus === 'voided' ? 'Void' : 'Refund'} ${sale.receiptNumber}: ${trimmedReason}`,
            userId: authorizedBy.id,
            userName: authorizedBy.fullName,
            createdAt: now,
          });
        }
      }
    }

    if (sale.customerId) {
      const utangCharged = roundCurrency(
        draft.payments
          .filter((p) => p.saleId === sale.id && p.method === 'credit')
          .reduce((sum, p) => sum + p.amountDue, 0)
      );
      if (utangCharged > 0) {
        const prevBalance = roundCurrency(
          Math.max(
            0,
            draft.customerLedger
              .filter((l) => l.customerId === sale.customerId)
              .reduce((sum, l) => sum + l.amount, 0)
          )
        );
        const reversalAmount = roundCurrency(Math.min(utangCharged, prevBalance));
        const overpaidAmount = roundCurrency(Math.max(0, utangCharged - reversalAmount));
        const nextBalance = roundCurrency(Math.max(0, prevBalance - reversalAmount));
        const refundSuffix =
          overpaidAmount > 0
            ? ` (Prior repayments exceeded remaining balance; cash refund due: ${draft.settings.general.currencySymbol}${overpaidAmount.toFixed(2)})`
            : '';
        draft.customerLedger.unshift({
          id: generateId('ldg'),
          customerId: sale.customerId,
          saleId: sale.id,
          receiptNumber: sale.receiptNumber,
          entryType: 'utang_reversal',
          amount: reversalAmount > 0 ? -reversalAmount : 0,
          balanceAfter: nextBalance,
          paymentMethod: 'credit',
          referenceNumber: sale.receiptNumber,
          notes: `${targetStatus === 'voided' ? 'Void' : 'Refund'} reversal for ${sale.receiptNumber}: ${trimmedReason}${refundSuffix}`,
          cashPaidOnSale: 0,
          saleTotalAmount: sale.totalAmount,
          userId: authorizedBy.id,
          userName: authorizedBy.fullName,
          createdAt: now,
        });
      }
    }

    draft.activityLogs.unshift({
      id: generateId('log'),
      userId: authorizedBy.id,
      userName: authorizedBy.fullName,
      userRole: authorizedBy.role,
      action: targetStatus === 'voided' ? 'void' : 'refund',
      description: `Authorized ${targetStatus} for ${sale.receiptNumber}: ${trimmedReason}`,
      referenceId: sale.receiptNumber,
      createdAt: now,
    });

    return hydrateTransaction(draft, sale);
  });
}
