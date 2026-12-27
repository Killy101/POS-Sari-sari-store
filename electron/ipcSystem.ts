import path from 'node:path';
import { app, BrowserWindow, dialog } from 'electron';
import {
  backupDatabaseTo,
  formatLocalDateTag,
  getDatabase,
  getDatabasePath,
  restoreDatabaseFrom,
  runRotatingAutoBackup,
} from './db/connection';
import { initializeSchemaAndBootstrap } from './db/schema';
import { readSettingsSync } from './db/repositories/helpers';
import { sqliteRepositories } from './db/repositories';
import { injectStrictPrintCsp, sanitizeBackupDirectory } from './security';
import {
  clearAdminOverride,
  clearSessionState,
  requireAdminSession,
  requireFreshAdminAuthorization,
  requireSessionUser,
} from './ipcSession';

const PRINT_JOB_TIMEOUT_MS = 30 * 1000;
const VIRTUAL_PRINTER_RE = /microsoft print to pdf|microsoft xps|onenote|\bfax\b/i;
const THERMAL_PRINTER_RE =
  /xprinter|xp-58|xp-80|pos-58|pos-80|thermal|receipt|epson|rongta|bixolon|star|goojprt|zjiang/i;

type IpcBinder = <T extends (...args: never[]) => unknown>(channel: string, fn: T) => void;

async function resolveTargetPrinter(
  win: BrowserWindow,
  deviceName?: string,
  silent?: boolean
): Promise<string | undefined> {
  const requested = deviceName?.trim();
  if (requested) return requested;
  if (!silent) return undefined;
  const printers = await win.webContents.getPrintersAsync();
  const defaultPhysical = printers.find(
    (p) => Boolean((p as { isDefault?: boolean }).isDefault) && !VIRTUAL_PRINTER_RE.test(p.name)
  );
  const thermalPrinter = printers.find((p) => THERMAL_PRINTER_RE.test(p.name));
  const anyPhysical = printers.find((p) => !VIRTUAL_PRINTER_RE.test(p.name));
  return (defaultPhysical ?? thermalPrinter ?? anyPhysical)?.name;
}

// Registers desktop system, SQLite backup/restore, and thermal/window print IPC handlers.
export function registerSystemIpcHandlers(bind: IpcBinder): void {
  const { settings } = sqliteRepositories;

  bind('pos:system:info', () => {
    requireAdminSession();
    return {
      runtime: 'electron-sqlite' as const,
      databasePath: getDatabasePath(),
      defaultBackupDir: path.join(app.getPath('userData'), 'backups'),
    };
  });

  bind('pos:system:backupDatabase', async () => {
    requireAdminSession();
    const win = BrowserWindow.getFocusedWindow();
    const dateTag = formatLocalDateTag();
    const saveOpts = {
      title: 'Save SQLite Store Backup',
      defaultPath: `annie-nitoy-store-backup-${dateTag}.db`,
      filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite'] }],
    };
    const result = win
      ? await dialog.showSaveDialog(win, saveOpts)
      : await dialog.showSaveDialog(saveOpts);
    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }
    backupDatabaseTo(result.filePath);
    return { canceled: false, filePath: result.filePath };
  });

  bind('pos:system:restoreDatabase', async () => {
    requireFreshAdminAuthorization();
    const win = BrowserWindow.getFocusedWindow();
    const openOpts: Electron.OpenDialogOptions = {
      title: 'Select SQLite Backup File to Restore',
      properties: ['openFile'],
      filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite'] }],
    };
    const result = win
      ? await dialog.showOpenDialog(win, openOpts)
      : await dialog.showOpenDialog(openOpts);
    if (result.canceled || !result.filePaths[0]) {
      return { canceled: true };
    }
    const db = getDatabase();
    const current = readSettingsSync(db);
    const safetyBackupDir =
      sanitizeBackupDirectory(current.backup?.backupDirectory) ||
      path.join(app.getPath('userData'), 'backups');
    clearAdminOverride();
    const { safetyBackupPath } = restoreDatabaseFrom(
      result.filePaths[0],
      () => {
        initializeSchemaAndBootstrap();
      },
      { safetyBackupDir }
    );
    clearSessionState();
    return {
      canceled: false,
      filePath: result.filePaths[0],
      safetyBackupPath,
      requiresRelogin: true,
    };
  });

  bind('pos:system:selectBackupDirectory', async () => {
    requireAdminSession();
    const win = BrowserWindow.getFocusedWindow();
    const dirOpts: Electron.OpenDialogOptions = {
      title: 'Choose Automatic Backup Folder',
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = win
      ? await dialog.showOpenDialog(win, dirOpts)
      : await dialog.showOpenDialog(dirOpts);
    if (result.canceled || !result.filePaths[0]) {
      return { canceled: true };
    }
    const safeDir = sanitizeBackupDirectory(result.filePaths[0]);
    return { canceled: false, directoryPath: safeDir };
  });

  bind('pos:system:runAutoBackup', async () => {
    const actor = requireAdminSession();
    const db = getDatabase();
    const current = readSettingsSync(db);
    const targetDir =
      sanitizeBackupDirectory(current.backup?.backupDirectory) ||
      path.join(app.getPath('userData'), 'backups');
    const result = runRotatingAutoBackup(targetDir, current.backup?.retentionCount ?? 7, true);
    const now = new Date().toISOString();
    const { id: _id, updatedAt: _updatedAt, ...restSettings } = current;
    await settings.update(
      {
        ...restSettings,
        backup: {
          autoBackupEnabled: current.backup?.autoBackupEnabled ?? true,
          backupDirectory: current.backup?.backupDirectory ?? '',
          retentionCount: current.backup?.retentionCount ?? 7,
          lastAutoBackupAt: now,
        },
      },
      actor
    );
    return { ok: true, filePath: result.filePath };
  });

  bind('pos:system:listPrinters', async () => {
    requireAdminSession();
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    if (!win) return [];
    const printers = await win.webContents.getPrintersAsync();
    return printers.map((p) => ({
      name: p.name,
      displayName: p.displayName || p.name,
      isDefault: Boolean((p as { isDefault?: boolean }).isDefault),
    }));
  });

  bind(
    'pos:system:printReceiptHtml',
    async (options: {
      html: string;
      width: '58mm' | '80mm';
      silent?: boolean;
      deviceName?: string;
    }) => {
      requireSessionUser();
      const mainWin = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
      if (!mainWin) return { ok: false, error: 'No active desktop window.' };

      const silent = options.silent !== false;
      const targetDevice = await resolveTargetPrinter(mainWin, options.deviceName, silent);
      const is58 = options.width === '58mm';
      const safeHtml = injectStrictPrintCsp(String(options.html ?? ''));
      const printWin = new BrowserWindow({
        show: false,
        width: is58 ? 220 : 302,
        height: 600,
        useContentSize: true,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      printWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      printWin.webContents.on('will-navigate', (event) => {
        event.preventDefault();
      });

      try {
        await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(safeHtml)}`);
        const heightPx = Number(
          await printWin.webContents.executeJavaScript(
            'Math.ceil(document.documentElement.scrollHeight || document.body.scrollHeight || 300)'
          )
        );
        const widthMicrons = is58 ? 58000 : 80000;
        const heightMicrons = Math.max(40000, Math.ceil(heightPx * 265) + 6000);

        return await new Promise<{ ok: boolean; error?: string }>((resolve) => {
          let settled = false;
          const finish = (result: { ok: boolean; error?: string }) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(result);
          };
          const timer = setTimeout(() => {
            finish({ ok: false, error: 'Receipt printing timed out.' });
          }, PRINT_JOB_TIMEOUT_MS);

          printWin.webContents.print(
            {
              silent,
              deviceName: targetDevice,
              printBackground: true,
              margins: { marginType: 'none' },
              pageSize: { width: widthMicrons, height: heightMicrons },
            },
            (success, failureReason) => {
              finish({ ok: success, error: success ? undefined : failureReason });
            }
          );
        });
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Receipt print failed.' };
      } finally {
        if (!printWin.isDestroyed()) {
          printWin.destroy();
        }
      }
    }
  );

  bind(
    'pos:system:printCurrentWindow',
    async (options?: { silent?: boolean; deviceName?: string }) => {
      requireSessionUser();
      const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
      if (!win) return { ok: false, error: 'No active desktop window.' };

      const targetDevice = await resolveTargetPrinter(win, options?.deviceName, options?.silent);

      return new Promise<{ ok: boolean; error?: string }>((resolve) => {
        let settled = false;
        const finish = (result: { ok: boolean; error?: string }) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(result);
        };
        const timer = setTimeout(() => {
          finish({ ok: false, error: 'Report printing timed out.' });
        }, PRINT_JOB_TIMEOUT_MS);

        win.webContents.print(
          {
            silent: Boolean(options?.silent),
            deviceName: targetDevice,
            printBackground: true,
            margins: { marginType: 'none' },
          },
          (success, failureReason) => {
            finish({ ok: success, error: success ? undefined : failureReason });
          }
        );
      });
    }
  );
}
