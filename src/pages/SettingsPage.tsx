import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Save } from 'lucide-react';
import { toast } from 'sonner';
import type { StoreSettings } from '@/types/models';
import { repositories } from '@/data/repositories';
import { localStoreEngine } from '@/data/storage';
import { useAuthStore } from '@/store/useAuthStore';
import { useAppStore } from '@/store/useAppStore';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AdminPasswordModal } from '@/components/auth/AdminPasswordModal';
import { ReceiptSettingsTab } from '@/components/settings/ReceiptSettingsTab';
import { BackupSettingsTab } from '@/components/settings/BackupSettingsTab';
import { DiscountSettingsSection } from '@/components/settings/DiscountSettingsSection';

export function SettingsPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user)!;
  const logout = useAuthStore((s) => s.logout);
  const { loadAppContext, bumpDataVersion } = useAppStore();
  const [draft, setDraft] = useState<StoreSettings | null>(null);
  const [customMethodsInput, setCustomMethodsInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveConfirmOpen, setSaveConfirmOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [restoreAuthOpen, setRestoreAuthOpen] = useState(false);
  const [dbInfo, setDbInfo] = useState<{
    runtime: 'electron-sqlite';
    databasePath: string;
    defaultBackupDir: string;
  } | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    let active = true;
    setLoadError(null);
    void repositories.settings
      .get()
      .then((s) => {
        if (!active) return;
        setDraft(s);
        setCustomMethodsInput(s.pos.customPaymentMethods.join(', '));
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load store settings.');
      });
    if (window.posApi?.system.info) {
      void window.posApi.system
        .info()
        .then((info) => {
          if (active) setDbInfo(info);
        })
        .catch(() => {
          // Leave system path banner hidden if info lookup fails.
        });
    }
    return () => {
      active = false;
    };
  }, [retryTick]);

  if (loadError) {
    return (
      <Card className="p-6 text-center">
        <p className="text-sm font-medium text-red-700">{loadError}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => setRetryTick((t) => t + 1)}
        >
          Retry
        </Button>
      </Card>
    );
  }

  if (!draft) {
    return <div className="h-64 animate-pulse rounded-lg border border-border bg-card" />;
  }

  const handleSave = async () => {
    setSaving(true);
    try {
      const parsedCustom = customMethodsInput
        .split(',')
        .map((m) => m.trim().toLowerCase().replace(/\s+/g, '_'))
        .filter((m) => m && !['cash', 'card', 'ewallet', 'credit', 'split'].includes(m));

      const clampedTax = Math.min(50, Math.max(0, Number(draft.general.taxRatePercent) || 0));
      const clampedReorder = Math.max(0, Math.floor(Number(draft.inventory.defaultReorderLevel) || 0));
      const clampedTimeout = Math.min(
        480,
        Math.max(5, Math.floor(Number(draft.user.sessionTimeoutMinutes) || 60))
      );
      const clampedRetention = Math.min(
        30,
        Math.max(1, Math.floor(Number(draft.backup?.retentionCount) || 7))
      );

      const updated = await repositories.settings.update(
        {
          general: { ...draft.general, taxRatePercent: clampedTax },
          receipt: draft.receipt,
          pos: { ...draft.pos, customPaymentMethods: Array.from(new Set(parsedCustom)) },
          inventory: { ...draft.inventory, defaultReorderLevel: clampedReorder },
          user: { ...draft.user, sessionTimeoutMinutes: clampedTimeout },
          backup: draft.backup
            ? { ...draft.backup, retentionCount: clampedRetention }
            : undefined,
        },
        user
      );
      setDraft(updated);
      setCustomMethodsInput(updated.pos.customPaymentMethods.join(', '));
      await loadAppContext();
      bumpDataVersion();
      setSaveConfirmOpen(false);
      toast.success('Store settings saved.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDemo = async () => {
    try {
      localStoreEngine.resetToSeed();
      await loadAppContext();
      bumpDataVersion();
      const fresh = await repositories.settings.get();
      setDraft(fresh);
      setCustomMethodsInput(fresh.pos.customPaymentMethods.join(', '));
      setResetConfirmOpen(false);
      toast.success('Cleared local data and restored fresh empty store state.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to clear local data.');
    }
  };

  const handleSqliteBackup = async () => {
    if (!window.posApi?.system.backupDatabase) return;
    setBackupBusy(true);
    try {
      const res = await window.posApi.system.backupDatabase();
      if (!res.canceled && res.filePath) {
        toast.success(`SQLite backup saved to ${res.filePath}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Backup failed.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleSqliteRestore = async () => {
    if (!window.posApi?.system.restoreDatabase) return;
    setBackupBusy(true);
    try {
      const res = await window.posApi.system.restoreDatabase();
      if (!res.canceled && res.filePath) {
        bumpDataVersion();
        const safetyMsg = res.safetyBackupPath
          ? ` Safety backup saved to ${res.safetyBackupPath}.`
          : '';
        if (res.requiresRelogin) {
          toast.success(`Database restored.${safetyMsg} Please sign in again.`);
          await logout();
          navigate('/login', { replace: true });
          return;
        }
        await loadAppContext();
        const reloaded = await repositories.settings.get();
        setDraft(reloaded);
        setCustomMethodsInput(reloaded.pos.customPaymentMethods.join(', '));
        toast.success(`Database restored and verified successfully.${safetyMsg}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleSelectBackupDir = async () => {
    if (!window.posApi?.system.selectBackupDirectory) return;
    try {
      const res = await window.posApi.system.selectBackupDirectory();
      if (!res.canceled && res.directoryPath) {
        const currentBackup = draft.backup ?? {
          autoBackupEnabled: true,
          backupDirectory: '',
          retentionCount: 7,
          lastAutoBackupAt: null,
        };
        setDraft({
          ...draft,
          backup: { ...currentBackup, backupDirectory: res.directoryPath },
        });
        toast.info('Backup folder selected. Click Save All Changes to apply.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to select backup folder.');
    }
  };

  const handleRunAutoBackupNow = async () => {
    if (!window.posApi?.system.runAutoBackup) return;
    setBackupBusy(true);
    try {
      const res = await window.posApi.system.runAutoBackup();
      if (res.ok && res.filePath) {
        const refreshed = await repositories.settings.get();
        setDraft(refreshed);
        toast.success(`Auto-backup saved to ${res.filePath}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Auto-backup failed.');
    } finally {
      setBackupBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Store Settings"
        description="Configure store profile, silent thermal printing, POS rules, inventory defaults, role policies, and SQLite automatic backups."
        actions={
          <Button size="sm" onClick={() => setSaveConfirmOpen(true)} disabled={saving}>
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save All Changes'}
          </Button>
        }
      />

      <Tabs defaultValue="general">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="receipt">Receipt & Printer</TabsTrigger>
          <TabsTrigger value="pos">POS</TabsTrigger>
          <TabsTrigger value="inventory">Inventory</TabsTrigger>
          <TabsTrigger value="user">User & Roles</TabsTrigger>
          <TabsTrigger value="backup">Database & Backup</TabsTrigger>
        </TabsList>

        <TabsContent value="general">
          <Card>
            <CardHeader>
              <CardTitle>General Store Configuration</CardTitle>
              <CardDescription>Displayed on receipts, reports, and the sidebar header.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="st-name">Store Name</Label>
                <Input
                  id="st-name"
                  value={draft.general.storeName}
                  onChange={(e) =>
                    setDraft({ ...draft, general: { ...draft.general, storeName: e.target.value } })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="st-phone">Store Phone</Label>
                <Input
                  id="st-phone"
                  value={draft.general.storePhone}
                  onChange={(e) =>
                    setDraft({ ...draft, general: { ...draft.general, storePhone: e.target.value } })
                  }
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="st-addr">Store Address</Label>
                <Input
                  id="st-addr"
                  value={draft.general.storeAddress}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      general: { ...draft.general, storeAddress: e.target.value },
                    })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="st-currency">Currency Code</Label>
                <Input
                  id="st-currency"
                  value={draft.general.currencyCode}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      general: { ...draft.general, currencyCode: e.target.value.toUpperCase() },
                    })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="st-symbol">Currency Symbol</Label>
                <Input
                  id="st-symbol"
                  value={draft.general.currencySymbol}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      general: { ...draft.general, currencySymbol: e.target.value },
                    })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="st-tz">Timezone</Label>
                <Input
                  id="st-tz"
                  value={draft.general.timezone}
                  onChange={(e) =>
                    setDraft({ ...draft, general: { ...draft.general, timezone: e.target.value } })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="st-tax">Additional Tax Rate (%)</Label>
                <Input
                  id="st-tax"
                  type="number"
                  step="0.1"
                  min="0"
                  max="50"
                  value={draft.general.taxRatePercent}
                  onChange={(e) => {
                    const parsed = parseFloat(e.target.value);
                    const clamped = Number.isFinite(parsed)
                      ? Math.min(50, Math.max(0, parsed))
                      : 0;
                    setDraft({
                      ...draft,
                      general: { ...draft.general, taxRatePercent: clamped },
                    });
                  }}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="receipt">
          <ReceiptSettingsTab draft={draft} onChange={setDraft} />
        </TabsContent>

        <TabsContent value="pos" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>POS & Checkout Behavior</CardTitle>
              <CardDescription>
                Control Quick Sale, barcode registration permissions, payment methods, and stock
                enforcement.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  {
                    key: 'enableQuickSale',
                    label: 'Enable Quick Sale',
                    desc: 'Allow temporary non-catalog items during checkout.',
                  },
                  {
                    key: 'preventNegativeInventory',
                    label: 'Prevent Negative Inventory',
                    desc: 'Block selling or deducting more units than available stock.',
                  },
                ].map((item) => {
                  const k = item.key as keyof typeof draft.pos;
                  return (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-3 rounded-md border border-border bg-slate-50 px-3.5 py-2.5"
                    >
                      <div>
                        <p className="text-xs font-medium">{item.label}</p>
                        <p className="text-[11px] text-muted-foreground">{item.desc}</p>
                      </div>
                      <Switch
                        checked={Boolean(draft.pos[k])}
                        onCheckedChange={(checked) =>
                          setDraft({ ...draft, pos: { ...draft.pos, [k]: checked } })
                        }
                      />
                    </div>
                  );
                })}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Default Payment Method</Label>
                  <Select
                    value={draft.pos.defaultPaymentMethod}
                    onValueChange={(v) =>
                      setDraft({ ...draft, pos: { ...draft.pos, defaultPaymentMethod: v } })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cash">Cash</SelectItem>
                      <SelectItem value="card">Card</SelectItem>
                      <SelectItem value="ewallet">E-Wallet</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="pos-custom-pay">Extra Payment Methods (comma-separated)</Label>
                  <Input
                    id="pos-custom-pay"
                    placeholder="bank_transfer, voucher"
                    value={customMethodsInput}
                    onChange={(e) => setCustomMethodsInput(e.target.value)}
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <DiscountSettingsSection draft={draft} onChange={setDraft} />
        </TabsContent>

        <TabsContent value="inventory">
          <Card>
            <CardHeader>
              <CardTitle>Inventory Thresholds & Alerts</CardTitle>
              <CardDescription>Default reorder levels and low-stock sidebar alerts.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="inv-reorder">Default Reorder Level (New Products)</Label>
                <Input
                  id="inv-reorder"
                  type="number"
                  min="0"
                  value={draft.inventory.defaultReorderLevel}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    setDraft({
                      ...draft,
                      inventory: {
                        ...draft.inventory,
                        defaultReorderLevel: Number.isFinite(parsed) ? Math.max(0, parsed) : 0,
                      },
                    });
                  }}
                />
              </div>
              <div className="flex items-center justify-between rounded-md border border-border bg-slate-50 px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-medium">Enable Low-Stock Notifications</p>
                  <p className="text-[11px] text-muted-foreground">
                    Show alert indicator in the sidebar notifications panel.
                  </p>
                </div>
                <Switch
                  checked={draft.inventory.enableLowStockNotifications}
                  onCheckedChange={(checked) =>
                    setDraft({
                      ...draft,
                      inventory: { ...draft.inventory, enableLowStockNotifications: checked },
                    })
                  }
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="user">
          <Card>
            <CardHeader>
              <CardTitle>Role Permissions & Session Settings</CardTitle>
              <CardDescription>
                Configure idle auto-logout timeout and transaction oversight rules.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="usr-timeout">Idle Session Timeout (Minutes)</Label>
                  <Input
                    id="usr-timeout"
                    type="number"
                    min="5"
                    max="480"
                    value={draft.user.sessionTimeoutMinutes}
                    onChange={(e) => {
                      const parsed = parseInt(e.target.value, 10);
                      setDraft({
                        ...draft,
                        user: {
                          ...draft.user,
                          sessionTimeoutMinutes: Number.isFinite(parsed) ? parsed : 0,
                        },
                      });
                    }}
                    onBlur={() =>
                      setDraft({
                        ...draft,
                        user: {
                          ...draft.user,
                          sessionTimeoutMinutes: Math.min(
                            480,
                            Math.max(5, draft.user.sessionTimeoutMinutes || 60)
                          ),
                        },
                      })
                    }
                  />
                </div>
                <div className="flex items-center justify-between rounded-md border border-border bg-slate-50 px-3.5 py-2.5">
                  <div>
                    <p className="text-xs font-medium">Users Can View All Store Transactions</p>
                    <p className="text-[11px] text-muted-foreground">
                      When disabled, standard users only see their own receipts.
                    </p>
                  </div>
                  <Switch
                    checked={draft.user.cashierCanViewAllTransactions}
                    onCheckedChange={(checked) =>
                      setDraft({
                        ...draft,
                        user: { ...draft.user, cashierCanViewAllTransactions: checked },
                      })
                    }
                  />
                </div>
              </div>

              <div className="rounded-md border border-border bg-slate-50 p-3.5 text-xs">
                <p className="font-semibold text-foreground">Role Access Summary</p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <div>
                    <Badge>Admin</Badge>
                    <p className="mt-1 text-muted-foreground">
                      Full access across Dashboard, POS, Transactions, Products, Pricing,
                      Categories, Inventory, Stock Movements, Customer Ledger, Reports,
                      Users, Activity Logs, Settings, and Void/Refund authorization.
                    </p>
                  </div>
                  <div>
                    <Badge variant="secondary">User</Badge>
                    <p className="mt-1 text-muted-foreground">
                      POS terminal, barcode/QR scanning, sales checkout, permitted
                      transaction history, read-only product lookup, and Customer Ledger.
                    </p>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="backup">
          <BackupSettingsTab
            draft={draft}
            dbInfo={dbInfo}
            backupBusy={backupBusy}
            onChange={setDraft}
            onManualBackup={() => void handleSqliteBackup()}
            onManualRestore={() => setRestoreConfirmOpen(true)}
            onSelectAutoBackupDir={() => void handleSelectBackupDir()}
            onRunAutoBackupNow={() => void handleRunAutoBackupNow()}
            onRequestResetDemo={() => setResetConfirmOpen(true)}
          />
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={saveConfirmOpen}
        onOpenChange={setSaveConfirmOpen}
        title="Save all store settings?"
        description="Apply all pending changes across store profile, receipt printing, POS rules, inventory defaults, user roles, and backup settings?"
        confirmLabel="Save All Changes"
        cancelLabel="Cancel"
        variant="default"
        isLoading={saving}
        onConfirm={() => void handleSave()}
      />

      <ConfirmDialog
        open={restoreConfirmOpen}
        onOpenChange={setRestoreConfirmOpen}
        title="Restore database from backup?"
        description="This replaces all current products, sales, customer ledgers, and user accounts with the selected backup file. A safety backup of your current database will be saved automatically, and you will be signed out to reload accounts."
        confirmLabel="Continue to Verify"
        cancelLabel="Cancel"
        onConfirm={() => {
          setRestoreConfirmOpen(false);
          setRestoreAuthOpen(true);
        }}
      />

      <AdminPasswordModal
        open={restoreAuthOpen}
        onOpenChange={setRestoreAuthOpen}
        title="Verify Admin to Restore Database"
        description="Re-enter an admin password or override PIN before choosing a SQLite backup file."
        confirmLabel="Verify & Choose File"
        onAuthorized={() => void handleSqliteRestore()}
      />

      <ConfirmDialog
        open={resetConfirmOpen}
        onOpenChange={setResetConfirmOpen}
        title="Clear all local store data?"
        description="This permanently removes all products, categories, customers, transactions, and logs stored in your browser and resets to a fresh empty store."
        confirmLabel="Clear All Data"
        onConfirm={() => void handleResetDemo()}
      />
    </div>
  );
}
