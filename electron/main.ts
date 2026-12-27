import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {
  closeDatabase,
  getDatabase,
  openDatabase,
  runRotatingAutoBackup,
} from './db/connection';
import { initializeSchemaAndBootstrap } from './db/schema';
import { readSettingsSync } from './db/repositories/helpers';
import { registerIpcHandlers } from './ipc';
import {
  isAllowedNavigationUrl,
  resolveTrustedDevServerUrl,
  sanitizeBackupDirectory,
} from './security';

const trustedDevServerUrl = resolveTrustedDevServerUrl(
  process.env.VITE_DEV_SERVER_URL,
  app.isPackaged
);

// Resolves the packaged or local application icon for the desktop window and taskbar.
function resolveAppIconPath(): string | undefined {
  const candidates =
    process.platform === 'win32'
      ? [path.join(__dirname, '../build/icon.ico'), path.join(__dirname, '../build/icon.png')]
      : [path.join(__dirname, '../build/icon.png'), path.join(__dirname, '../build/icon.ico')];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function createMainWindow(): BrowserWindow {
  const iconPath = resolveAppIconPath();
  const win = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 768,
    minHeight: 640,
    title: 'Annie & Nitoy Store',
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const distDir = path.join(__dirname, '../dist');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isAllowedNavigationUrl(targetUrl, trustedDevServerUrl, distDir)) {
      event.preventDefault();
    }
  });

  if (trustedDevServerUrl) {
    void win.loadURL(trustedDevServerUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  return win;
}

// Performs a daily automatic SQLite backup on startup when enabled in store settings.
function runStartupAutoBackup(): void {
  try {
    const db = getDatabase();
    const settings = readSettingsSync(db);
    if (!settings.backup?.autoBackupEnabled) return;

    const sanitizedDir = sanitizeBackupDirectory(settings.backup.backupDirectory);
    const targetDir = sanitizedDir || path.join(app.getPath('userData'), 'backups');
    const result = runRotatingAutoBackup(targetDir, settings.backup.retentionCount ?? 7, false);
    if (!result.skipped) {
      const now = new Date().toISOString();
      const updated = {
        ...settings,
        backup: {
          ...settings.backup,
          lastAutoBackupAt: now,
        },
        updatedAt: now,
      };
      db.prepare('INSERT OR REPLACE INTO settings (id, config_json, updated_at) VALUES (?, ?, ?);').run(
        updated.id,
        JSON.stringify(updated),
        now
      );
    }
  } catch (err) {
    console.error('Automatic startup backup skipped:', err);
  }
}

app.whenReady().then(() => {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.annienitoystore.pos');
  }
  const dbPath =
    (!app.isPackaged && process.env.POS_DB_PATH) ||
    path.join(app.getPath('userData'), 'store.db');
  openDatabase(dbPath);
  initializeSchemaAndBootstrap();
  runStartupAutoBackup();
  registerIpcHandlers();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    closeDatabase();
    app.quit();
  }
});

app.on('before-quit', () => {
  closeDatabase();
});
