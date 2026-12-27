import type {
  Customer,
  CustomerLedgerEntry,
  CustomerWithStats,
  PublicUser,
  TransactionDetail,
} from '../../../src/types/models';
import type {
  BulkActionResult,
  CreateCustomerInput,
  CustomerRepository,
  RecordManualUtangInput,
  RecordUtangRepaymentInput,
  UpdateCustomerInput,
} from '../../../src/types/repositories';
import { generateId, roundCurrency } from '../../../src/lib/utils';
import { getDatabase, runInTransaction } from '../connection';
import { appendLogSync, hydrateSalesBatchSync, mapLedgerRow } from './helpers';

function mapCustomerWithStats(row: Record<string, unknown>): CustomerWithStats {
  return {
    id: String(row.id),
    name: String(row.name),
    phone: row.phone ? String(row.phone) : null,
    email: row.email ? String(row.email) : null,
    address: row.address ? String(row.address) : null,
    notes: row.notes ? String(row.notes) : null,
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    totalPurchases: Number(row.total_purchases ?? 0),
    totalSpending: roundCurrency(Number(row.total_spending ?? 0)),
    lastPurchaseAt: row.last_purchase_at ? String(row.last_purchase_at) : null,
    utangBalance: roundCurrency(Math.max(0, Number(row.utang_balance ?? 0))),
    totalUtangCharged: roundCurrency(Math.max(0, Number(row.total_utang_charged ?? 0))),
    totalUtangPaid: roundCurrency(Math.max(0, Number(row.total_utang_paid ?? 0))),
  };
}

const CUSTOMER_STATS_SELECT = `
  SELECT c.*,
         COALESCE(s_agg.total_purchases, 0) AS total_purchases,
         COALESCE(s_agg.total_spending, 0) AS total_spending,
         s_agg.last_purchase_at AS last_purchase_at,
         COALESCE(l_agg.utang_balance, 0) AS utang_balance,
         COALESCE(l_agg.total_utang_charged, 0) AS total_utang_charged,
         COALESCE(l_agg.total_utang_paid, 0) AS total_utang_paid
  FROM customers c
  LEFT JOIN (
    SELECT customer_id,
           COUNT(CASE WHEN status = 'completed' THEN 1 END) AS total_purchases,
           COALESCE(SUM(CASE WHEN status = 'completed' THEN total_amount ELSE 0 END), 0) AS total_spending,
           MAX(CASE WHEN status = 'completed' THEN created_at END) AS last_purchase_at
    FROM sales
    WHERE customer_id IS NOT NULL
    GROUP BY customer_id
  ) s_agg ON s_agg.customer_id = c.id
  LEFT JOIN (
    SELECT customer_id,
           COALESCE(SUM(amount), 0) AS utang_balance,
           COALESCE(SUM(CASE WHEN entry_type IN ('utang_charge', 'utang_reversal') THEN amount ELSE 0 END), 0) AS total_utang_charged,
           COALESCE(SUM(CASE WHEN entry_type = 'utang_payment' THEN ABS(amount) ELSE 0 END), 0) AS total_utang_paid
    FROM customer_ledger
    GROUP BY customer_id
  ) l_agg ON l_agg.customer_id = c.id
`;

export const sqliteCustomerRepo: CustomerRepository = {
  async getAll(search?: string): Promise<CustomerWithStats[]> {
    const db = getDatabase();
    if (search?.trim()) {
      const pattern = `%${search.trim().toLowerCase()}%`;
      const rows = db
        .prepare(
          `${CUSTOMER_STATS_SELECT}
           WHERE c.deleted_at IS NULL
             AND (lower(c.name) LIKE ?
              OR lower(COALESCE(c.phone, '')) LIKE ?
              OR lower(COALESCE(c.email, '')) LIKE ?
              OR lower(COALESCE(c.address, '')) LIKE ?)
           ORDER BY utang_balance DESC, total_spending DESC, c.name ASC;`
        )
        .all(pattern, pattern, pattern, pattern);
      return rows.map(mapCustomerWithStats);
    }

    const rows = db
      .prepare(
        `${CUSTOMER_STATS_SELECT} WHERE c.deleted_at IS NULL ORDER BY utang_balance DESC, total_spending DESC, c.name ASC;`
      )
      .all();
    return rows.map(mapCustomerWithStats);
  },

  async getDeleted(): Promise<CustomerWithStats[]> {
    const rows = getDatabase()
      .prepare(`${CUSTOMER_STATS_SELECT} WHERE c.deleted_at IS NOT NULL ORDER BY c.deleted_at DESC;`)
      .all();
    return rows.map(mapCustomerWithStats);
  },

  async getById(id: string): Promise<CustomerWithStats | null> {
    const row = getDatabase()
      .prepare(`${CUSTOMER_STATS_SELECT} WHERE c.id = ? AND c.deleted_at IS NULL;`)
      .get(id);
    return row ? mapCustomerWithStats(row) : null;
  },

  async create(input: CreateCustomerInput, actor: PublicUser): Promise<Customer> {
    return runInTransaction((db) => {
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
      db.prepare(
        `INSERT INTO customers (id, name, phone, email, address, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?);`
      ).run(
        customer.id,
        customer.name,
        customer.phone,
        customer.email,
        customer.address,
        customer.notes,
        customer.createdAt,
        customer.updatedAt
      );

      if (initialUtang > 0) {
        const entryId = generateId('ldg');
        const utangNotes = input.initialUtangNotes?.trim() || 'Opening / verbal utang balance';
        db.prepare(
          `INSERT INTO customer_ledger (
            id, customer_id, sale_id, receipt_number, entry_type, amount, balance_after,
            payment_method, reference_number, notes, cash_paid_on_sale, sale_total_amount,
            user_id, user_name, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
        ).run(
          entryId,
          customer.id,
          null,
          null,
          'utang_charge',
          initialUtang,
          initialUtang,
          'credit',
          null,
          utangNotes,
          0,
          initialUtang,
          actor.id,
          actor.fullName,
          now
        );
      }

      appendLogSync(
        db,
        actor,
        'customer_change',
        initialUtang > 0
          ? `Registered customer "${customer.name}" with manual utang of ${initialUtang.toFixed(2)}`
          : `Registered customer "${customer.name}"`,
        customer.id,
        now
      );
      return customer;
    });
  },

  async update(id: string, input: UpdateCustomerInput, actor: PublicUser): Promise<Customer> {
    return runInTransaction((db) => {
      const existing = db
        .prepare('SELECT * FROM customers WHERE id = ? AND deleted_at IS NULL;')
        .get(id);
      if (!existing) throw new Error('Customer not found or currently in Trash.');
      const nextName = input.name !== undefined ? input.name.trim() : String(existing.name);
      if (!nextName) throw new Error('Customer name cannot be empty.');
      const now = new Date().toISOString();

      const updated: Customer = {
        id,
        name: nextName,
        phone: input.phone !== undefined ? input.phone?.trim() || null : (existing.phone ? String(existing.phone) : null),
        email: input.email !== undefined ? input.email?.trim() || null : (existing.email ? String(existing.email) : null),
        address: input.address !== undefined ? input.address?.trim() || null : (existing.address ? String(existing.address) : null),
        notes: input.notes !== undefined ? input.notes?.trim() || null : (existing.notes ? String(existing.notes) : null),
        createdAt: String(existing.created_at),
        updatedAt: now,
      };

      db.prepare(
        'UPDATE customers SET name = ?, phone = ?, email = ?, address = ?, notes = ?, updated_at = ? WHERE id = ?;'
      ).run(updated.name, updated.phone, updated.email, updated.address, updated.notes, now, id);

      appendLogSync(db, actor, 'customer_change', `Updated customer record "${updated.name}"`, id, now);
      return updated;
    });
  },

  async softDelete(ids: string[], actor: PublicUser): Promise<BulkActionResult> {
    return runInTransaction((db) => {
      if (actor.role !== 'admin') {
        throw new Error('Admin privileges are required to delete customers.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      for (const id of uniqueIds) {
        const row = db.prepare('SELECT id, name, deleted_at FROM customers WHERE id = ?;').get(id);
        if (!row) {
          skipped.push({ id, name: id, reason: 'Customer not found.' });
          continue;
        }
        if (row.deleted_at) {
          skipped.push({ id, name: String(row.name), reason: 'Already in Trash.' });
          continue;
        }
        db.prepare('UPDATE customers SET deleted_at = ?, updated_at = ? WHERE id = ?;').run(
          now,
          now,
          id
        );
        processedIds.push(id);
        names.push(String(row.name));
      }

      if (processedIds.length > 0) {
        appendLogSync(
          db,
          actor,
          'customer_change',
          processedIds.length === 1
            ? `Moved customer "${names[0]}" to Trash`
            : `Moved ${processedIds.length} customer(s) to Trash`,
          processedIds[0],
          now
        );
      }

      return { processedIds, skipped };
    });
  },

  async restore(ids: string[], actor: PublicUser): Promise<BulkActionResult> {
    return runInTransaction((db) => {
      if (actor.role !== 'admin') {
        throw new Error('Admin privileges are required to restore customers.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      for (const id of uniqueIds) {
        const row = db.prepare('SELECT id, name, deleted_at FROM customers WHERE id = ?;').get(id);
        if (!row || !row.deleted_at) {
          skipped.push({ id, name: row ? String(row.name) : id, reason: 'Not in Trash.' });
          continue;
        }
        db.prepare('UPDATE customers SET deleted_at = NULL, updated_at = ? WHERE id = ?;').run(
          now,
          id
        );
        processedIds.push(id);
        names.push(String(row.name));
      }

      if (processedIds.length > 0) {
        appendLogSync(
          db,
          actor,
          'customer_change',
          processedIds.length === 1
            ? `Restored customer "${names[0]}" from Trash`
            : `Restored ${processedIds.length} customer(s) from Trash`,
          processedIds[0],
          now
        );
      }

      return { processedIds, skipped };
    });
  },

  async hardDelete(ids: string[], actor: PublicUser): Promise<BulkActionResult> {
    return runInTransaction((db) => {
      if (actor.role !== 'admin') {
        throw new Error('Admin privileges are required to permanently delete customers.');
      }
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      const now = new Date().toISOString();
      const processedIds: string[] = [];
      const skipped: BulkActionResult['skipped'] = [];
      const names: string[] = [];

      for (const id of uniqueIds) {
        const row = db.prepare('SELECT id, name FROM customers WHERE id = ?;').get(id);
        if (!row) {
          skipped.push({ id, name: id, reason: 'Customer not found.' });
          continue;
        }
        const balRow = db
          .prepare('SELECT COALESCE(SUM(amount), 0) AS balance FROM customer_ledger WHERE customer_id = ?;')
          .get(id);
        const outstandingUtang = roundCurrency(Math.max(0, Number(balRow?.balance ?? 0)));
        if (outstandingUtang > 0) {
          skipped.push({
            id,
            name: String(row.name),
            reason: `Cannot permanently delete while customer has an outstanding utang balance of ${outstandingUtang.toFixed(2)}.`,
          });
          continue;
        }
        // Preserve historical sale customer_name snapshots while detaching deleted customer ID.
        db.prepare('UPDATE sales SET customer_id = NULL WHERE customer_id = ?;').run(id);
        db.prepare('DELETE FROM customers WHERE id = ?;').run(id);
        processedIds.push(id);
        names.push(String(row.name));
      }

      if (processedIds.length > 0) {
        appendLogSync(
          db,
          actor,
          'customer_change',
          processedIds.length === 1
            ? `Permanently deleted customer "${names[0]}"`
            : `Permanently deleted ${processedIds.length} customer(s)`,
          processedIds[0],
          now
        );
      }

      return { processedIds, skipped };
    });
  },

  async getPurchaseHistory(customerId: string): Promise<TransactionDetail[]> {
    const db = getDatabase();
    const rows = db
      .prepare('SELECT * FROM sales WHERE customer_id = ? ORDER BY created_at DESC;')
      .all(customerId);
    return hydrateSalesBatchSync(db, rows);
  },

  async getLedger(customerId: string): Promise<CustomerLedgerEntry[]> {
    const rows = getDatabase()
      .prepare('SELECT * FROM customer_ledger WHERE customer_id = ? ORDER BY created_at DESC, rowid DESC;')
      .all(customerId);
    return rows.map(mapLedgerRow);
  },

  async recordManualUtang(
    input: RecordManualUtangInput,
    actor: PublicUser
  ): Promise<CustomerLedgerEntry> {
    return runInTransaction((db) => {
      if (actor.role !== 'admin') {
        throw new Error('Admin privileges are required to record manual utang entries.');
      }
      const cust = db
        .prepare('SELECT id, name FROM customers WHERE id = ? AND deleted_at IS NULL;')
        .get(input.customerId);
      if (!cust) throw new Error('Customer not found or currently in Trash.');

      const amount = roundCurrency(Number(input.amount));
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error('Utang amount must be greater than zero.');
      }

      const trimmedNotes = input.notes.trim();
      if (trimmedNotes.length < 2) {
        throw new Error('Enter what the customer took on utang or a verbal note.');
      }

      const balRow = db
        .prepare('SELECT COALESCE(SUM(amount), 0) AS balance FROM customer_ledger WHERE customer_id = ?;')
        .get(input.customerId);
      const currentBalance = roundCurrency(Math.max(0, Number(balRow?.balance ?? 0)));
      const balanceAfter = roundCurrency(currentBalance + amount);
      const now = new Date().toISOString();
      const id = generateId('ldg');
      const ref = input.referenceNumber?.trim() || null;

      db.prepare(
        `INSERT INTO customer_ledger (
          id, customer_id, sale_id, receipt_number, entry_type, amount, balance_after,
          payment_method, reference_number, notes, cash_paid_on_sale, sale_total_amount,
          user_id, user_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
      ).run(
        id,
        input.customerId,
        null,
        ref,
        'utang_charge',
        amount,
        balanceAfter,
        'credit',
        ref,
        trimmedNotes,
        0,
        amount,
        actor.id,
        actor.fullName,
        now
      );

      appendLogSync(
        db,
        actor,
        'customer_change',
        `Added manual utang of ${amount.toFixed(2)} for "${String(cust.name)}" (${trimmedNotes}; new balance: ${balanceAfter.toFixed(2)})`,
        id,
        now
      );

      const saved = db.prepare('SELECT * FROM customer_ledger WHERE id = ?;').get(id)!;
      return mapLedgerRow(saved);
    });
  },

  async recordRepayment(
    input: RecordUtangRepaymentInput,
    actor: PublicUser
  ): Promise<CustomerLedgerEntry> {
    return runInTransaction((db) => {
      const cust = db
        .prepare('SELECT id, name FROM customers WHERE id = ? AND deleted_at IS NULL;')
        .get(input.customerId);
      if (!cust) throw new Error('Customer not found or currently in Trash.');

      const amount = roundCurrency(Number(input.amount));
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error('Repayment amount must be greater than zero.');
      }

      const method = String(input.paymentMethod || 'cash').trim().toLowerCase();
      if (method === 'credit') {
        throw new Error('Utang repayment must use cash, card, e-wallet, or another paid method.');
      }

      const balRow = db
        .prepare('SELECT COALESCE(SUM(amount), 0) AS balance FROM customer_ledger WHERE customer_id = ?;')
        .get(input.customerId);
      const currentBalance = roundCurrency(Math.max(0, Number(balRow?.balance ?? 0)));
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
      const id = generateId('ldg');
      const ref = input.referenceNumber?.trim() || null;
      const notes = input.notes?.trim() || `Utang repayment via ${method}`;

      db.prepare(
        `INSERT INTO customer_ledger (
          id, customer_id, sale_id, receipt_number, entry_type, amount, balance_after,
          payment_method, reference_number, notes, cash_paid_on_sale, sale_total_amount,
          user_id, user_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
      ).run(
        id,
        input.customerId,
        null,
        ref,
        'utang_payment',
        -applied,
        balanceAfter,
        method,
        ref,
        notes,
        applied,
        0,
        actor.id,
        actor.fullName,
        now
      );

      appendLogSync(
        db,
        actor,
        'utang_repayment',
        `Recorded utang repayment of ${applied.toFixed(2)} for "${String(cust.name)}" via ${method} (remaining balance: ${balanceAfter.toFixed(2)})`,
        id,
        now
      );

      const saved = db.prepare('SELECT * FROM customer_ledger WHERE id = ?;').get(id)!;
      return mapLedgerRow(saved);
    });
  },
};
