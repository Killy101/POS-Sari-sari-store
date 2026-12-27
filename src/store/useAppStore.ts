import { create } from 'zustand';
import type { ProductWithInventory, StoreSettings } from '@/types/models';
import { repositories } from '@/data/repositories';

const ALERT_STATE_STORAGE_KEY = 'minimart_pos_notifications_v1';

interface StoredAlertState {
  readAlerts: Record<string, string>;
  dismissedAlerts: Record<string, string>;
}

// Builds a change-sensitive signature so alerts resurface if stock drops further.
export function getAlertSignature(item: ProductWithInventory): string {
  return `${item.stockStatus}:${item.quantityOnHand}`;
}

function loadAlertState(): StoredAlertState {
  try {
    const raw = window.localStorage.getItem(ALERT_STATE_STORAGE_KEY);
    if (!raw) return { readAlerts: {}, dismissedAlerts: {} };
    const parsed = JSON.parse(raw) as Partial<StoredAlertState>;
    return {
      readAlerts: parsed.readAlerts && typeof parsed.readAlerts === 'object' ? parsed.readAlerts : {},
      dismissedAlerts:
        parsed.dismissedAlerts && typeof parsed.dismissedAlerts === 'object'
          ? parsed.dismissedAlerts
          : {},
    };
  } catch {
    return { readAlerts: {}, dismissedAlerts: {} };
  }
}

function saveAlertState(state: StoredAlertState) {
  try {
    window.localStorage.setItem(ALERT_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

function pruneAlertState(
  alerts: ProductWithInventory[],
  state: StoredAlertState
): StoredAlertState {
  const activeIds = new Set(alerts.map((a) => a.id));
  const readAlerts: Record<string, string> = {};
  const dismissedAlerts: Record<string, string> = {};
  for (const [id, sig] of Object.entries(state.readAlerts)) {
    if (activeIds.has(id)) readAlerts[id] = sig;
  }
  for (const [id, sig] of Object.entries(state.dismissedAlerts)) {
    if (activeIds.has(id)) dismissedAlerts[id] = sig;
  }
  return { readAlerts, dismissedAlerts };
}

interface AppState {
  sidebarCollapsed: boolean;
  mobileMenuOpen: boolean;
  globalSearchOpen: boolean;
  settings: StoreSettings | null;
  contextError: string | null;
  lowStockProducts: ProductWithInventory[];
  readAlerts: Record<string, string>;
  dismissedAlerts: Record<string, string>;
  dataVersion: number;
  toggleSidebar: () => void;
  setMobileMenuOpen: (open: boolean) => void;
  setGlobalSearchOpen: (open: boolean) => void;
  loadAppContext: () => Promise<void>;
  bumpDataVersion: () => void;
  markAlertsRead: (ids: string[]) => void;
  markAllAlertsRead: () => void;
  deleteAlerts: (ids: string[]) => void;
  deleteAllAlerts: () => void;
}

const initialAlertState = typeof window !== 'undefined' ? loadAlertState() : { readAlerts: {}, dismissedAlerts: {} };
let appAlertRequestSeq = 0;

export const useAppStore = create<AppState>((set, get) => ({
  sidebarCollapsed: false,
  mobileMenuOpen: false,
  globalSearchOpen: false,
  settings: null,
  contextError: null,
  lowStockProducts: [],
  readAlerts: initialAlertState.readAlerts,
  dismissedAlerts: initialAlertState.dismissedAlerts,
  dataVersion: 0,

  toggleSidebar() {
    set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed }));
  },

  setMobileMenuOpen(open) {
    set({ mobileMenuOpen: open });
  },

  setGlobalSearchOpen(open) {
    set({ globalSearchOpen: open });
  },

  async loadAppContext() {
    const seq = ++appAlertRequestSeq;
    try {
      const [settings, products] = await Promise.all([
        repositories.settings.get(),
        repositories.products.getAll({ activeOnly: true }),
      ]);
      if (seq !== appAlertRequestSeq) return;
      const alerts = products.filter(
        (p) => p.stockStatus === 'low_stock' || p.stockStatus === 'out_of_stock'
      );
      const pruned = pruneAlertState(alerts, {
        readAlerts: get().readAlerts,
        dismissedAlerts: get().dismissedAlerts,
      });
      saveAlertState(pruned);
      set({ settings, contextError: null, lowStockProducts: alerts, ...pruned });
    } catch (err) {
      if (seq !== appAlertRequestSeq) return;
      set({
        contextError: err instanceof Error ? err.message : 'Unable to load store configuration.',
      });
    }
  },

  bumpDataVersion() {
    set((state) => ({ dataVersion: state.dataVersion + 1 }));
    const seq = ++appAlertRequestSeq;
    void repositories.products
      .getAll({ activeOnly: true })
      .then((products) => {
        if (seq !== appAlertRequestSeq) return;
        const alerts = products.filter(
          (p) => p.stockStatus === 'low_stock' || p.stockStatus === 'out_of_stock'
        );
        const pruned = pruneAlertState(alerts, {
          readAlerts: get().readAlerts,
          dismissedAlerts: get().dismissedAlerts,
        });
        saveAlertState(pruned);
        set({ lowStockProducts: alerts, ...pruned });
      })
      .catch(() => {
        // Keep existing notification state when background refresh fails.
      });
  },

  markAlertsRead(ids) {
    if (!ids.length) return;
    const idSet = new Set(ids);
    const nextRead = { ...get().readAlerts };
    for (const item of get().lowStockProducts) {
      if (idSet.has(item.id)) {
        nextRead[item.id] = getAlertSignature(item);
      }
    }
    const nextState = { readAlerts: nextRead, dismissedAlerts: get().dismissedAlerts };
    saveAlertState(nextState);
    set(nextState);
  },

  markAllAlertsRead() {
    const { lowStockProducts, dismissedAlerts } = get();
    const nextRead = { ...get().readAlerts };
    for (const item of lowStockProducts) {
      const sig = getAlertSignature(item);
      if (dismissedAlerts[item.id] !== sig) {
        nextRead[item.id] = sig;
      }
    }
    const nextState = { readAlerts: nextRead, dismissedAlerts };
    saveAlertState(nextState);
    set(nextState);
  },

  deleteAlerts(ids) {
    if (!ids.length) return;
    const idSet = new Set(ids);
    const nextDismissed = { ...get().dismissedAlerts };
    const nextRead = { ...get().readAlerts };
    for (const item of get().lowStockProducts) {
      if (idSet.has(item.id)) {
        nextDismissed[item.id] = getAlertSignature(item);
        delete nextRead[item.id];
      }
    }
    const nextState = { readAlerts: nextRead, dismissedAlerts: nextDismissed };
    saveAlertState(nextState);
    set(nextState);
  },

  deleteAllAlerts() {
    const nextDismissed = { ...get().dismissedAlerts };
    for (const item of get().lowStockProducts) {
      nextDismissed[item.id] = getAlertSignature(item);
    }
    const nextState = { readAlerts: {}, dismissedAlerts: nextDismissed };
    saveAlertState(nextState);
    set(nextState);
  },
}));
