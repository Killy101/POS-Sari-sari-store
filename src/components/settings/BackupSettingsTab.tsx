import {
  CheckCircle2,
  Database,
  FolderOpen,
  HardDriveDownload,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import type { StoreSettings } from '@/types/models';
import { formatDateTime } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

interface BackupSettingsTabProps {
  draft: StoreSettings;
  dbInfo: { runtime: 'electron-sqlite'; databasePath: string; defaultBackupDir: string } | null;
  backupBusy: boolean;
  onChange: (next: StoreSettings) => void;
  onManualBackup: () => void;
  onManualRestore: () => void;
  onSelectAutoBackupDir: () => void;
  onRunAutoBackupNow: () => void;
  onRequestResetDemo: () => void;
}

export function BackupSettingsTab({
  draft,
  dbInfo,
  backupBusy,
  onChange,
  onManualBackup,
  onManualRestore,
  onSelectAutoBackupDir,
  onRunAutoBackupNow,
  onRequestResetDemo,
}: BackupSettingsTabProps) {
  const backup = draft.backup ?? {
    autoBackupEnabled: true,
    backupDirectory: '',
    retentionCount: 7,
    lastAutoBackupAt: null,
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Database className="h-4 w-4" />
              SQLite Database & Automatic Backups
            </CardTitle>
            <CardDescription>
              {dbInfo
                ? 'Connected to local SQLite desktop database with WAL mode and rotating daily backup support.'
                : 'Running in browser preview mode. Launch via Electron desktop mode to use SQLite.'}
            </CardDescription>
          </div>
          {dbInfo ? (
            <Badge variant="success">SQLite Connected</Badge>
          ) : (
            <Badge variant="warning">Browser Mode</Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {dbInfo ? (
          <div className="flex items-start gap-2.5 rounded-md border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0">
              <p className="font-semibold">Local SQLite Engine Active</p>
              <p className="mt-0.5 break-all font-mono text-[11px]">{dbInfo.databasePath}</p>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">Running in Web Preview (localStorage)</p>
              <p className="mt-0.5">
                Start the desktop app with <span className="font-mono font-semibold">npm run desktop:dev</span> to
                store all data permanently in SQLite and enable automatic `.db` backups.
              </p>
            </div>
          </div>
        )}

        <div className="space-y-3 rounded-md border border-border bg-slate-50 p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold">Automatic Daily Rotating Backup</p>
              <p className="text-[11px] text-muted-foreground">
                Creates a hot SQLite snapshot automatically each day the desktop app starts.
                {backup.lastAutoBackupAt
                  ? ` Last run: ${formatDateTime(backup.lastAutoBackupAt)}`
                  : ''}
              </p>
            </div>
            <Switch
              checked={backup.autoBackupEnabled}
              onCheckedChange={(checked) =>
                onChange({
                  ...draft,
                  backup: { ...backup, autoBackupEnabled: checked },
                })
              }
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-2">
              <Label className="text-xs">Backup Folder (Blank = App Data Backups)</Label>
              <div className="flex gap-2">
                <Input
                  value={backup.backupDirectory}
                  placeholder={dbInfo?.defaultBackupDir || 'Default desktop backups folder'}
                  onChange={(e) =>
                    onChange({
                      ...draft,
                      backup: { ...backup, backupDirectory: e.target.value },
                    })
                  }
                  className="bg-white font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!dbInfo}
                  onClick={onSelectAutoBackupDir}
                >
                  <FolderOpen className="h-4 w-4" />
                  Browse
                </Button>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="bak-keep" className="text-xs">
                Snapshots to Keep
              </Label>
              <Input
                id="bak-keep"
                type="number"
                min="1"
                max="30"
                value={backup.retentionCount}
                onChange={(e) => {
                  const parsed = parseInt(e.target.value, 10);
                  onChange({
                    ...draft,
                    backup: {
                      ...backup,
                      retentionCount: Number.isFinite(parsed) ? parsed : 0,
                    },
                  });
                }}
                onBlur={() =>
                  onChange({
                    ...draft,
                    backup: {
                      ...backup,
                      retentionCount: Math.min(30, Math.max(1, backup.retentionCount || 7)),
                    },
                  })
                }
                className="bg-white font-mono text-xs"
              />
            </div>
          </div>

          {dbInfo && (
            <div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={backupBusy}
                onClick={onRunAutoBackupNow}
              >
                <HardDriveDownload className="h-3.5 w-3.5" />
                {backupBusy ? 'Running...' : 'Run Auto-Backup Now'}
              </Button>
            </div>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-md border border-border p-4">
            <p className="text-xs font-semibold">Manual SQLite Backup Snapshot</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Save a consistent hot backup copy of store.db to any folder or USB drive.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              disabled={!dbInfo || backupBusy}
              onClick={onManualBackup}
            >
              <HardDriveDownload className="h-4 w-4" />
              {backupBusy ? 'Working...' : 'Backup Database (.db)'}
            </Button>
          </div>

          <div className="rounded-md border border-border p-4">
            <p className="text-xs font-semibold">Restore SQLite Backup</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Verifies SQLite integrity before replacing the active store database file.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              disabled={!dbInfo || backupBusy}
              onClick={onManualRestore}
            >
              <Database className="h-4 w-4" />
              {backupBusy ? 'Working...' : 'Restore Backup (.db)'}
            </Button>
          </div>
        </div>

        {!dbInfo && (
          <div className="flex items-center justify-between rounded-md border border-border bg-slate-50 p-3.5">
            <div>
              <p className="text-xs font-semibold">Clear Local Browser Data</p>
              <p className="text-[11px] text-muted-foreground">
                Wipe all local categories, products, customers, transactions, and logs back to a fresh empty store.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={onRequestResetDemo}>
              <RefreshCw className="h-3.5 w-3.5" />
              Clear Local Data
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
