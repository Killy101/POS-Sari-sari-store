import type {
  Customer,
  CustomerLedgerEntry,
  CustomerWithStats,
  PublicUser,
  TransactionDetail,
} from '@/types/models';
import type {
  BulkActionResult,
  CreateCustomerInput,
  CustomerRepository,
  RecordManualUtangInput,
  RecordUtangRepaymentInput,
  UpdateCustomerInput,
} from '@/types/repositories';
import { localStoreEngine } from '@/data/storage';
import type { DatabaseState } from '@/data/seed';
import { generateId, roundCurrency } from '@/lib/utils';
import { hydrateTransaction } from './transactionRepository';

// Computes purchase and utang ledger totals for a customer.
function hydrateCustomer(db: DatabaseState, customer: Customer): CustomerWithStats {
  const completedSales = db.sales.filter(
    (s) => s.customerId === customer.id && s.status === 'completed'
  );
  const totalSpending = roundCurrency(
    completedSales.reduce((sum, s) => sum + s.totalAmount, 0)
  );
  const sorted = [...completedSales].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  const ledgerEntries = db.customerLedger.filter((l) => l.customerId === customer.id);
  const utangBalance = roundCurrency(
    Math.max(0, ledgerEntries.reduce((sum, l) => sum + l.amount, 0))
  );
  const totalUtangCharged = roundCurrency(
    Math.max(
      0,
      ledgerEntries
        .filter((l) => l.entryType === 'utang_charge' || l.entryType === 'utang_reversal')
        .reduce((sum, l) => sum + l.amount, 0)
    )
  );
  const totalUtangPaid = roundCurrency(
    ledgerEntries
      .filter((l) => l.entryType === 'utang_payment')
      .reduce((sum, l) => sum + Math.abs(l.amount), 0)
  );

  return {
    ...customer,
    totalPurchases: completedSales.length,
    totalSpending,
    lastPurchaseAt: sorted[0]?.createdAt ?? null,
    utangBalance,
    totalUtangCharged,
    totalUtangPaid,
  };
}

export const customerRepository: CustomerRepository = {
  async getAll(search?: string): Promise<CustomerWithStats[]> {
    const db = localStoreEngine.load();
    let list = db.customers.filter((c) => !c.deletedAt).map((c) => hydrateCustomer(db, c));

    if (search?.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.phone && c.phone.toLowerCase().includes(q)) ||
          (c.email && c.email.toLowerCase().includes(q)) ||
          (c.address && c.address.toLowerCase().includes(q))
      );
    }

    return list.sort(
      (a, b) =>
        b.utangBalance - a.utangBalance ||
        b.totalSpending - a.totalSpending ||
        a.name.localeCompare(b.name)
    );
  },

  async getDeleted(): Promise<CustomerWithStats[]> {
    const db = localStoreEngine.load();
    return db.customers
      .filter((c) => Boolean(c.deletedAt))
      .map((c) => hydrateCustomer(db, c))
      .sort((a, b) => new Date(b.deletedAt ?? 0).getTime() - new Date(a.deletedAt ?? 0).getTime());
  },

  async getById(id: string): Promise<CustomerWithStats | null> {
    const db = localStoreEngine.load();
    const customer = db.customers.find((c) => c.id === id && !c.deletedAt);
    return customer ? hydrateCustomer(db, customer) : null;
  },

  async create(input: CreateCustomerInput, actor: PublicUser): Promise<Customer> {
    return localStoreEngine.runTransaction((draft) => {
      const name = input.name.trim();
      if (!name) throw new Error('Customer name is required.');
      const initialUtang = roundCurrency(Math.max(0, Number(input.initialUtangAmount ?? 0) || 0));
      if (initialUtang > 0 && actor.role !== 'admin') {
        throw new Error('Admin privileges are required to record manual utang balances.');
      }
      const now = new Date().toISOString();
      const customer: Customer = {
        id: generateId('cus'),
        name,
        phone: input.phone?.trim() || null,
        email: input.email?.trim() || null,
        address: input.address?.trim() || null,
        notes: input.notes?.trim() || null,
        createdAt: now,
        updatedAt: now,
      };
      draft.customers.push(customer);

      if (initialUtang > 0) {
        draft.customerLedger.unshift({
          id: generateId('ldg'),
          customerId: customer.id,
          saleId: null,
          receiptNumber: null,
          entryType: 'utang_charge',
          amount: initialUtang,
          balanceAfter: initialUtang,
          paymentMethod: 'credit',
          referenceNumber: null,
          notes: input.initialUtangNotes?.trim() || 'Opening / verbal utang balance',
          cashPaidOnSale: 0,
          saleTotalAmount: initialUtang,
          userId: actor.id,
          userName: actor.fullName,
          createdAt: now,
        });
      }

      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'customer_change',
        description:
          initialUtang > 0
            ? `Registered customer "${customer.name}" with manual utang of ${initialUtang.toFixed(2)}`
            : `Registered customer "${customer.name}"`,
        referenceId: customer.id,
        createdAt: now,
      });
      return customer;
    });
  },

  async update(id: string, input: UpdateCustomerInput, actor: PublicUser): Promise<Customer> {
    return localStoreEngine.runTransaction((draft) => {
      const customer = draft.customers.find((c) => c.id === id && !c.deletedAt);
      if (!customer) throw new Error('Customer not found or currently in Trash.');
      if (input.name !== undefined) {
        const name = input.name.trim();
        if (!name) throw new Error('Customer name cannot be empty.');
        customer.name = name;
      }
      if (input.phone !== undefined) customer.phone = input.phone?.trim() || null;
      if (input.email !== undefined) customer.email = input.email?.trim() || null;
      if (input.address !== undefined) customer.address = input.address?.trim() || null;
      if (input.notes !== undefined) customer.notes = input.notes?.trim() || null;
      customer.updatedAt = new Date().toISOString();

      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'customer_change',
        description: `Updated customer record "${customer.name}"`,
        referenceId: customer.id,
        createdAt: customer.updatedAt,
      });
      return customer;
    });
  },

  async softDelete(ids: string[], actor: PublicUser): Promise<BulkActionResult> {
    return localStoreEngine.runTransaction((draft) => {
      if (actor.role !== 'admin') {
        throw new Error('Admin privileges are required to delete customers.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      for (const id of uniqueIds) {
        const cust = draft.customers.find((c) => c.id === id);
        if (!cust) {
          skipped.push({ id, name: id, reason: 'Customer not found.' });
          continue;
        }
        if (cust.deletedAt) {
          skipped.push({ id, name: cust.name, reason: 'Already in Trash.' });
          continue;
        }
        cust.deletedAt = now;
        cust.updatedAt = now;
        processedIds.push(id);
        names.push(cust.name);
      }

      if (processedIds.length > 0) {
        draft.activityLogs.unshift({
          id: generateId('log'),
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'customer_change',
          description:
            processedIds.length === 1
              ? `Moved customer "${names[0]}" to Trash`
              : `Moved ${processedIds.length} customer(s) to Trash`,
          referenceId: processedIds[0],
          createdAt: now,
        });
      }

      return { processedIds, skipped };
    });
  },

  async restore(ids: string[], actor: PublicUser): Promise<BulkActionResult> {
    return localStoreEngine.runTransaction((draft) => {
      if (actor.role !== 'admin') {
        throw new Error('Admin privileges are required to restore customers.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      for (const id of uniqueIds) {
        const cust = draft.customers.find((c) => c.id === id);
        if (!cust || !cust.deletedAt) {
          skipped.push({ id, name: cust ? cust.name : id, reason: 'Not in Trash.' });
          continue;
        }
        cust.deletedAt = null;
        cust.updatedAt = now;
        processedIds.push(id);
        names.push(cust.name);
      }

      if (processedIds.length > 0) {
        draft.activityLogs.unshift({
          id: generateId('log'),
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'customer_change',
          description:
            processedIds.length === 1
              ? `Restored customer "${names[0]}" from Trash`
              : `Restored ${processedIds.length} customer(s) from Trash`,
          referenceId: processedIds[0],
          createdAt: now,
        });
      }

      return { processedIds, skipped };
    });
  },

  async hardDelete(ids: string[], actor: PublicUser): Promise<BulkActionResult> {
    return localStoreEngine.runTransaction((draft) => {
      if (actor.role !== 'admin') {
        throw new Error('Admin privileges are required to permanently delete customers.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      for (const id of uniqueIds) {
        const idx = draft.customers.findIndex((c) => c.id === id);
        if (idx === -1) {
          skipped.push({ id, name: id, reason: 'Customer not found.' });
          continue;
        }
        const cust = draft.customers[idx];
        const outstandingUtang = roundCurrency(
          Math.max(
            0,
            draft.customerLedger
              .filter((l) => l.customerId === id)
              .reduce((sum, l) => sum + l.amount, 0)
          )
        );
        if (outstandingUtang > 0) {
          skipped.push({
            id,
            name: cust.name,
            reason: `Cannot permanently delete while customer has an outstanding utang balance of ${outstandingUtang.toFixed(2)}.`,
          });
          continue;
        }
        draft.customers.splice(idx, 1);
        draft.customerLedger = draft.customerLedger.filter((l) => l.customerId !== id);
        draft.sales.forEach((s) => {
          if (s.customerId === id) s.customerId = null;
        });
        processedIds.push(id);
        names.push(cust.name);
      }

      if (processedIds.length > 0) {
        draft.activityLogs.unshift({
          id: generateId('log'),
          userId: actor.id,
          userName: actor.fullName,
          userRole: actor.role,
          action: 'customer_change',
          description:
            processedIds.length === 1
              ? `Permanently deleted customer "${names[0]}"`
              : `Permanently deleted ${processedIds.length} customer(s)`,
          referenceId: processedIds[0],
          createdAt: now,
        });
      }

      return { processedIds, skipped };
    });
  },

  async getPurchaseHistory(customerId: string): Promise<TransactionDetail[]> {
    const db = localStoreEngine.load();
    return db.sales
      .filter((s) => s.customerId === customerId)
      .map((s) => hydrateTransaction(db, s))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  async getLedger(customerId: string): Promise<CustomerLedgerEntry[]> {
    const db = localStoreEngine.load();
    return db.customerLedger
      .filter((l) => l.customerId === customerId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  async recordManualUtang(
    input: RecordManualUtangInput,
    actor: PublicUser
  ): Promise<CustomerLedgerEntry> {
    return localStoreEngine.runTransaction((draft) => {
      if (actor.role !== 'admin') {
        throw new Error('Admin privileges are required to record manual utang entries.');
      }
      const customer = draft.customers.find((c) => c.id === input.customerId && !c.deletedAt);
      if (!customer) throw new Error('Customer not found or currently in Trash.');

      const amount = roundCurrency(Number(input.amount));
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error('Utang amount must be greater than zero.');
      }

      const trimmedNotes = input.notes.trim();
      if (trimmedNotes.length < 2) {
        throw new Error('Enter what the customer took on utang or a verbal note.');
      }

      const currentBalance = roundCurrency(
        Math.max(
          0,
          draft.customerLedger
            .filter((l) => l.customerId === input.customerId)
            .reduce((sum, l) => sum + l.amount, 0)
        )
      );
      const balanceAfter = roundCurrency(currentBalance + amount);
      const now = new Date().toISOString();
      const ref = input.referenceNumber?.trim() || null;

      const entry: CustomerLedgerEntry = {
        id: generateId('ldg'),
        customerId: input.customerId,
        saleId: null,
        receiptNumber: ref,
        entryType: 'utang_charge',
        amount,
        balanceAfter,
        paymentMethod: 'credit',
        referenceNumber: ref,
        notes: trimmedNotes,
        cashPaidOnSale: 0,
        saleTotalAmount: amount,
        userId: actor.id,
        userName: actor.fullName,
        createdAt: now,
      };

      draft.customerLedger.unshift(entry);
      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'customer_change',
        description: `Added manual utang of ${amount.toFixed(2)} for "${customer.name}" (${trimmedNotes}; new balance: ${balanceAfter.toFixed(2)})`,
        referenceId: entry.id,
        createdAt: now,
      });

      return entry;
    });
  },

  async recordRepayment(
    input: RecordUtangRepaymentInput,
    actor: PublicUser
  ): Promise<CustomerLedgerEntry> {
    return localStoreEngine.runTransaction((draft) => {
      const customer = draft.customers.find((c) => c.id === input.customerId && !c.deletedAt);
      if (!customer) throw new Error('Customer not found or currently in Trash.');

      const amount = roundCurrency(Number(input.amount));
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error('Repayment amount must be greater than zero.');
      }

      const method = String(input.paymentMethod || 'cash').trim().toLowerCase();
      if (method === 'credit') {
        throw new Error('Utang repayment must use cash, card, e-wallet, or another paid method.');
      }

      const currentBalance = roundCurrency(
        Math.max(
          0,
          draft.customerLedger
            .filter((l) => l.customerId === input.customerId)
            .reduce((sum, l) => sum + l.amount, 0)
        )
      );
      if (currentBalance <= 0) {
        throw new Error('This customer has no outstanding utang balance.');
      }
      if (amount > currentBalance + 0.005) {
        throw new Error(
          `Repayment (${amount.toFixed(2)}) exceeds outstanding utang balance (${currentBalance.toFixed(2)}).`
        );
      }

      const applied = roundCurrency(Math.min(amount, currentBalance));
      const balanceAfter = roundCurrency(Math.max(0, currentBalance - applied));
      const now = new Date().toISOString();
      const entry: CustomerLedgerEntry = {
        id: generateId('ldg'),
        customerId: input.customerId,
        saleId: null,
        receiptNumber: input.referenceNumber?.trim() || null,
        entryType: 'utang_payment',
        amount: -applied,
        balanceAfter,
        paymentMethod: method,
        referenceNumber: input.referenceNumber?.trim() || null,
        notes: input.notes?.trim() || `Utang repayment via ${method}`,
        cashPaidOnSale: applied,
        saleTotalAmount: 0,
        userId: actor.id,
        userName: actor.fullName,
        createdAt: now,
      };

      draft.customerLedger.unshift(entry);
      draft.activityLogs.unshift({
        id: generateId('log'),
        userId: actor.id,
        userName: actor.fullName,
        userRole: actor.role,
        action: 'utang_repayment',
        description: `Recorded utang repayment of ${applied.toFixed(2)} for "${customer.name}" via ${method} (remaining balance: ${balanceAfter.toFixed(2)})`,
        referenceId: entry.id,
        createdAt: now,
      });

      return entry;
    });
  },
};
