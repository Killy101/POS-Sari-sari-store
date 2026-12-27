import { ipcMain } from 'electron';
import type { PublicUser } from '../src/types/models';
import type { TransactionFilters } from '../src/types/repositories';
import { getDatabase } from './db/connection';
import { appendLogSync, readSettingsSync } from './db/repositories/helpers';
import { sqliteRepositories } from './db/repositories';
import { sanitizeBackupDirectory } from './security';
import {
  clearSessionState,
  loginRateLimiter,
  overrideRateLimiter,
  peekActiveSession,
  requireAdminOrOverride,
  requireAdminSession,
  requireSessionUser,
  setActiveSession,
  setVerifiedAdminOverride,
  syncActiveSessionUser,
  verifyActiveSession,
} from './ipcSession';
import { registerSystemIpcHandlers } from './ipcSystem';

// Registers all typed IPC handlers bridging the renderer repository layer to SQLite.
export function registerIpcHandlers(): void {
  const bind = <T extends (...args: never[]) => unknown>(channel: string, fn: T) => {
    ipcMain.handle(channel, async (_event, ...args) => {
      return await fn(...(args as Parameters<T>));
    });
  };

  const {
    products,
    categories,
    inventory,
    transactions,
    customers,
    users,
    reports,
    activityLogs,
    settings,
  } = sqliteRepositories;

  // Products
  bind('pos:products:getAll', async (filters?: Parameters<typeof products.getAll>[0]) => {
    requireSessionUser();
    return products.getAll(filters);
  });
  bind('pos:products:getDeleted', async () => {
    requireAdminSession();
    return products.getDeleted();
  });
  bind('pos:products:getById', async (id: string) => {
    requireSessionUser();
    return products.getById(id);
  });
  bind('pos:products:findByBarcode', async (barcode: string) => {
    requireSessionUser();
    return products.findByBarcode(barcode);
  });
  bind('pos:products:findBySku', async (sku: string) => {
    requireSessionUser();
    return products.findBySku(sku);
  });
  bind('pos:products:create', async (input: Parameters<typeof products.create>[0]) => {
    const actor = requireAdminSession();
    return products.create(input, actor);
  });
  bind(
    'pos:products:update',
    async (id: string, input: Parameters<typeof products.update>[1]) => {
      const actor = requireAdminSession();
      return products.update(id, input, actor);
    }
  );
  bind('pos:products:toggleActive', async (id: string, isActive: boolean) => {
    const actor = requireAdminSession();
    return products.toggleActive(id, isActive, actor);
  });
  bind('pos:products:softDelete', async (ids: string[]) => {
    const actor = requireAdminSession();
    return products.softDelete(ids, actor);
  });
  bind('pos:products:restore', async (ids: string[]) => {
    const actor = requireAdminSession();
    return products.restore(ids, actor);
  });
  bind('pos:products:hardDelete', async (ids: string[]) => {
    const actor = requireAdminSession();
    return products.hardDelete(ids, actor);
  });
  bind('pos:products:getPriceHistory', async (productId: string) => {
    requireSessionUser();
    return products.getPriceHistory(productId);
  });

  // Categories
  bind('pos:categories:getAll', async (search?: string) => {
    requireSessionUser();
    return categories.getAll(search);
  });
  bind('pos:categories:getDeleted', async () => {
    requireAdminSession();
    return categories.getDeleted();
  });
  bind('pos:categories:getById', async (id: string) => {
    requireSessionUser();
    return categories.getById(id);
  });
  bind('pos:categories:create', async (input: Parameters<typeof categories.create>[0]) => {
    const actor = requireAdminSession();
    return categories.create(input, actor);
  });
  bind(
    'pos:categories:update',
    async (id: string, input: Parameters<typeof categories.update>[1]) => {
      const actor = requireAdminSession();
      return categories.update(id, input, actor);
    }
  );
  bind('pos:categories:toggleActive', async (id: string, isActive: boolean) => {
    const actor = requireAdminSession();
    return categories.toggleActive(id, isActive, actor);
  });
  bind('pos:categories:delete', async (id: string, reassignToCategoryId: string | null) => {
    const actor = requireAdminSession();
    return categories.delete(id, reassignToCategoryId, actor);
  });
  bind(
    'pos:categories:softDelete',
    async (ids: string[], reassignToCategoryId: string | null) => {
      const actor = requireAdminSession();
      return categories.softDelete(ids, reassignToCategoryId, actor);
    }
  );
  bind('pos:categories:restore', async (ids: string[]) => {
    const actor = requireAdminSession();
    return categories.restore(ids, actor);
  });
  bind('pos:categories:hardDelete', async (ids: string[]) => {
    const actor = requireAdminSession();
    return categories.hardDelete(ids, actor);
  });

  // Inventory and Stock Movements
  bind('pos:inventory:getAll', async (filters?: Parameters<typeof inventory.getAll>[0]) => {
    requireAdminSession();
    return inventory.getAll(filters);
  });
  bind(
    'pos:inventory:adjustStock',
    async (input: Parameters<typeof inventory.adjustStock>[0], requestedActor?: PublicUser) => {
      const session = requireSessionUser();
      if (session.role === 'admin') {
        return inventory.adjustStock(input, session);
      }
      if (input.adjustmentType !== 'stock_in' && input.adjustmentType !== 'adjustment_add') {
        throw new Error('Admin privileges are required for stock deductions or corrections.');
      }
      const authorizedAdmin = requireAdminOrOverride(requestedActor);
      return inventory.adjustStock(input, authorizedAdmin);
    }
  );
  bind(
    'pos:inventory:getMovements',
    async (filters?: Parameters<typeof inventory.getMovements>[0]) => {
      requireAdminSession();
      return inventory.getMovements(filters);
    }
  );
  bind('pos:inventory:getProductHistory', async (productId: string) => {
    requireAdminSession();
    return inventory.getProductHistory(productId);
  });

  // Transactions
  bind('pos:transactions:getAll', async (filters?: TransactionFilters) => {
    const actor = requireSessionUser();
    const storeSettings = readSettingsSync(getDatabase());
    const restrictToSelf =
      actor.role !== 'admin' && !storeSettings.user.cashierCanViewAllTransactions;
    const effectiveFilters: TransactionFilters | undefined = restrictToSelf
      ? { ...(filters ?? {}), cashierId: actor.id }
      : filters;
    return transactions.getAll(effectiveFilters);
  });
  bind('pos:transactions:getById', async (id: string) => {
    const actor = requireSessionUser();
    const tx = await transactions.getById(id);
    if (!tx) return null;
    const storeSettings = readSettingsSync(getDatabase());
    if (
      actor.role !== 'admin' &&
      !storeSettings.user.cashierCanViewAllTransactions &&
      tx.cashierId !== actor.id
    ) {
      return null;
    }
    return tx;
  });
  bind(
    'pos:transactions:createSale',
    async (input: Parameters<typeof transactions.createSale>[0]) => {
      const cashier = requireSessionUser();
      return transactions.createSale(input, cashier);
    }
  );
  bind(
    'pos:transactions:voidTransaction',
    async (id: string, reason: string, requestedAdmin?: PublicUser) => {
      const authorizedBy = requireAdminOrOverride(requestedAdmin);
      return transactions.voidTransaction(id, reason, authorizedBy);
    }
  );
  bind(
    'pos:transactions:refundTransaction',
    async (id: string, reason: string, requestedAdmin?: PublicUser) => {
      const authorizedBy = requireAdminOrOverride(requestedAdmin);
      return transactions.refundTransaction(id, reason, authorizedBy);
    }
  );

  // Customers and Utang Ledger
  bind('pos:customers:getAll', async (search?: string) => {
    requireSessionUser();
    return customers.getAll(search);
  });
  bind('pos:customers:getDeleted', async () => {
    requireAdminSession();
    return customers.getDeleted();
  });
  bind('pos:customers:getById', async (id: string) => {
    requireSessionUser();
    return customers.getById(id);
  });
  bind('pos:customers:create', async (input: Parameters<typeof customers.create>[0]) => {
    const actor = requireSessionUser();
    if (input.initialUtangAmount && Number(input.initialUtangAmount) > 0 && actor.role !== 'admin') {
      throw new Error('Admin privileges are required to record manual utang balances.');
    }
    return customers.create(input, actor);
  });
  bind(
    'pos:customers:update',
    async (id: string, input: Parameters<typeof customers.update>[1]) => {
      const actor = requireSessionUser();
      return customers.update(id, input, actor);
    }
  );
  bind('pos:customers:softDelete', async (ids: string[]) => {
    const actor = requireAdminSession();
    return customers.softDelete(ids, actor);
  });
  bind('pos:customers:restore', async (ids: string[]) => {
    const actor = requireAdminSession();
    return customers.restore(ids, actor);
  });
  bind('pos:customers:hardDelete', async (ids: string[]) => {
    const actor = requireAdminSession();
    return customers.hardDelete(ids, actor);
  });
  bind('pos:customers:getPurchaseHistory', async (customerId: string) => {
    const actor = requireSessionUser();
    const history = await customers.getPurchaseHistory(customerId);
    if (actor.role === 'admin') return history;
    const storeSettings = await settings.get();
    if (!storeSettings.user.cashierCanViewAllTransactions) {
      return history.filter((tx) => tx.cashierId === actor.id);
    }
    return history;
  });
  bind('pos:customers:getLedger', async (customerId: string) => {
    requireSessionUser();
    return customers.getLedger(customerId);
  });
  bind(
    'pos:customers:recordManualUtang',
    async (input: Parameters<typeof customers.recordManualUtang>[0]) => {
      const actor = requireAdminSession();
      return customers.recordManualUtang(input, actor);
    }
  );
  bind(
    'pos:customers:recordRepayment',
    async (input: Parameters<typeof customers.recordRepayment>[0]) => {
      const actor = requireSessionUser();
      return customers.recordRepayment(input, actor);
    }
  );

  // Users and Verified Main-Process Session
  bind('pos:users:getAll', async (search?: string) => {
    requireAdminSession();
    return users.getAll(search);
  });
  bind('pos:users:getById', async (id: string) => {
    requireAdminSession();
    return users.getById(id);
  });
  bind('pos:users:isUsingDefaultAdminPassword', async () => {
    requireAdminSession();
    return users.isUsingDefaultAdminPassword();
  });
  bind('pos:users:authenticate', async (usernameOrEmail: string, password: string) => {
    const key = `login:${String(usernameOrEmail || '').trim().toLowerCase()}`;
    loginRateLimiter.assertAllowed(key);
    const authed = await users.authenticate(usernameOrEmail, password);
    if (authed) {
      loginRateLimiter.recordSuccess(key);
      setActiveSession(authed);
      return authed;
    }
    loginRateLimiter.recordFailure(key);
    try {
      const db = getDatabase();
      const now = new Date().toISOString();
      const safeId = String(usernameOrEmail || '').trim().slice(0, 64) || 'unknown';
      appendLogSync(
        db,
        {
          id: 'system',
          fullName: 'Unauthenticated',
          username: 'system',
          email: '',
          role: 'user',
          isActive: true,
          lastLoginAt: null,
          createdAt: now,
          updatedAt: now,
        },
        'login',
        `Failed login attempt for "${safeId}"`,
        null,
        now
      );
    } catch {
      // Do not mask authentication failure if audit write fails.
    }
    return null;
  });
  bind('pos:users:getCurrentSession', async () => {
    return verifyActiveSession(false);
  });
  bind('pos:users:logoutSession', async () => {
    const active = peekActiveSession();
    if (active) {
      await activityLogs.append?.({
        user: active,
        action: 'logout',
        description: `Signed out (${active.username})`,
        referenceId: active.id,
      });
    }
    clearSessionState();
  });
  bind(
    'pos:users:verifyAdminAuthorization',
    async (usernameOrEmail: string, passwordOrPin: string) => {
      const sessionActor = requireSessionUser();
      const key = `override:${String(usernameOrEmail || '').trim().toLowerCase()}`;
      overrideRateLimiter.assertAllowed(key);
      const admin = await users.verifyAdminAuthorization(usernameOrEmail, passwordOrPin);
      if (admin) {
        overrideRateLimiter.recordSuccess(key);
        setVerifiedAdminOverride(admin);
        return admin;
      }
      overrideRateLimiter.recordFailure(key);
      try {
        const safeId = String(usernameOrEmail || '').trim().slice(0, 64) || 'unknown';
        await activityLogs.append?.({
          user: sessionActor,
          action: 'login',
          description: `Failed admin override verification for "${safeId}"`,
          referenceId: sessionActor.id,
        });
      } catch {
        // Do not mask override failure if audit write fails.
      }
      return null;
    }
  );
  bind('pos:users:create', async (input: Parameters<typeof users.create>[0]) => {
    const actor = requireAdminSession();
    return users.create(input, actor);
  });
  bind('pos:users:update', async (id: string, input: Parameters<typeof users.update>[1]) => {
    const actor = requireAdminSession();
    const updated = await users.update(id, input, actor);
    syncActiveSessionUser(updated);
    return updated;
  });
  bind('pos:users:toggleActive', async (id: string, isActive: boolean) => {
    const actor = requireAdminSession();
    const updated = await users.toggleActive(id, isActive, actor);
    syncActiveSessionUser(updated);
    return updated;
  });
  bind('pos:users:resetPassword', async (id: string, newPassword: string) => {
    const actor = requireAdminSession();
    return users.resetPassword(id, newPassword, actor);
  });

  // Reports, Activity Logs, and Settings
  bind(
    'pos:reports:getDashboardSummary',
    async (range: Parameters<typeof reports.getDashboardSummary>[0]) => {
      requireAdminSession();
      return reports.getDashboardSummary(range);
    }
  );
  bind('pos:activityLogs:getAll', async (filters?: Parameters<typeof activityLogs.getAll>[0]) => {
    requireAdminSession();
    return activityLogs.getAll(filters);
  });
  bind('pos:settings:get', async () => {
    requireSessionUser();
    return settings.get();
  });
  bind('pos:settings:update', async (next: Parameters<typeof settings.update>[0]) => {
    const actor = requireAdminSession();
    const sanitized = next.backup
      ? {
          ...next,
          backup: {
            ...next.backup,
            backupDirectory: sanitizeBackupDirectory(next.backup.backupDirectory),
            retentionCount: Math.max(
              1,
              Math.min(90, Math.floor(Number(next.backup.retentionCount) || 7))
            ),
          },
        }
      : next;
    return settings.update(sanitized, actor);
  });

  // Desktop System, SQLite Backup, Auto-Backup, Restore, and Printing
  registerSystemIpcHandlers(bind);
}
