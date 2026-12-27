import { createSeedDatabase, type DatabaseState } from './seed';

const STORAGE_KEY = 'minimart_pos_stage1_db_v3';

let memoryDb: DatabaseState | null = null;

function cloneState<T>(data: T): T {
  return JSON.parse(JSON.stringify(data)) as T;
}

// Local persistence engine that mirrors atomic SQLite transactions for Stage 1.
export const localStoreEngine = {
  load(): DatabaseState {
    if (memoryDb) return memoryDb;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DatabaseState;
        if (parsed && parsed.version === 3 && Array.isArray(parsed.products) && Array.isArray(parsed.sales)) {
          // Ensure newer operational collections exist on previously saved snapshots.
          if (!Array.isArray(parsed.customerLedger)) parsed.customerLedger = [];
          if (!parsed.settings.backup) {
            parsed.settings.backup = {
              autoBackupEnabled: true,
              backupDirectory: '',
              retentionCount: 7,
              lastAutoBackupAt: null,
            };
          }
          if (parsed.settings.receipt.silentPrint === undefined) {
            parsed.settings.receipt.silentPrint = true;
          }
          if (parsed.settings.receipt.printerName === undefined) {
            parsed.settings.receipt.printerName = '';
          }
          if (parsed.settings.pos.defaultDiscountType === undefined) {
            parsed.settings.pos.defaultDiscountType = 'percent';
          }
          if (typeof parsed.settings.pos.maxCashierDiscountAmount !== 'number') {
            parsed.settings.pos.maxCashierDiscountAmount = 0;
          }
          if (parsed.settings.pos.requireDiscountReason === undefined) {
            parsed.settings.pos.requireDiscountReason = false;
          }
          if (!Array.isArray(parsed.settings.pos.discountPresets)) {
            parsed.settings.pos.discountPresets = createSeedDatabase().settings.pos.discountPresets;
          }
          memoryDb = parsed;
          return memoryDb;
        }
      }
    } catch {
      // Fall back to fresh empty state when local storage is unavailable.
    }
    memoryDb = createSeedDatabase();
    this.persist(memoryDb);
    return memoryDb;
  },

  persist(state: DatabaseState): void {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (err) {
        const message =
          err instanceof Error && err.name === 'QuotaExceededError'
            ? 'Browser storage quota exceeded. Export a backup or clear old data before saving.'
            : 'Unable to persist data to browser storage.';
        throw new Error(message);
      }
    }
    memoryDb = state;
  },

  // Runs a state mutation atomically on a cloned snapshot.
  runTransaction<T>(fn: (draft: DatabaseState) => T): T {
    const current = this.load();
    const draft = cloneState(current);
    const result = fn(draft);
    this.persist(draft);
    return result;
  },

  resetToSeed(): DatabaseState {
    const fresh = createSeedDatabase();
    this.persist(fresh);
    return fresh;
  },
};
